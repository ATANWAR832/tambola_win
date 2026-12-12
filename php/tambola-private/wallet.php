<?php
declare(strict_types=1);

const UPI_LIMIT = 10_000;
const UPI_LIMIT_MESSAGE = 'UPI withdrawals are limited to ₹10,000. For amounts exceeding ₹10,000, please select USDT as your withdrawal method.';
const UPI_WAIT_MESSAGE = 'UPI withdrawals unlock 24 hours after account creation.';

function merchantView(array $merchant): array
{
    $merchant['is_active'] = (bool) $merchant['is_active'];
    return dates($merchant);
}

function paymentMerchants(bool $admin = false): array
{
    $fields = $admin ? '*' : 'id, provider, merchant_name, upi_or_address, is_active';
    return array_map(merchantView(...), rows("SELECT $fields FROM payment_merchants ORDER BY id"));
}

function activeMerchants(array $merchants, array $config): array
{
    $active = ['upi' => null, 'usdt' => null];
    foreach ($merchants as $merchant) {
        if (!$merchant['is_active']) continue;
        $type = $merchant['provider'] === 'USDT_BEP20' ? 'usdt' : 'upi';
        if (!$active[$type] || (int) ($config['active_' . $type . '_merchant_id'] ?? 0) === (int) $merchant['id']) {
            $active[$type] = $merchant;
        }
    }
    return $active;
}

function upiEligibility(array $user): array
{
    $eligible = (new DateTimeImmutable($user['created_at']))->modify('+24 hours');
    $remaining = max(0, (int) ceil(((float) $eligible->format('U.u') - microtime(true)) * 1000));
    return ['eligible' => $remaining === 0, 'eligible_at' => $eligible->format('Y-m-d\TH:i:s.v\Z'), 'remaining_ms' => $remaining];
}

function walletView(array $user): array
{
    $merchants = paymentMerchants();
    $config = setting('payment_config');
    $active = activeMerchants($merchants, $config);
    $legacy = in_array('USDT_BEP20', array_column($merchants, 'provider'), true) ? null : ($config['usdt_bep20_address'] ?? null);
    return ['balances' => walletBalances($user), 'active_upi_merchant' => $active['upi'],
        'active_usdt_address' => $active['usdt']['upi_or_address'] ?? $legacy,
        'upi_withdrawal' => upiEligibility($user) + ['limit_inr' => UPI_LIMIT, 'limit_message' => UPI_LIMIT_MESSAGE],
        'transactions' => array_map(transactionView(...), rows('SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 30', [$user['id']])),
    ];
}

function submitDeposit(int $userId, array $body): array
{
    $rail = strtoupper(inputText($body, 'rail', 'UPI', 20));
    $reference = inputText($body, 'reference_code', '', 200);
    if (!in_array($rail, ['UPI', 'USDT_BEP20'], true) || strlen($reference) < 6) fail(400, 'Enter a valid deposit method and payment reference.');
    $cents = amount($body['amount'] ?? null, 5000, 50_000_000);
    try {
        $id = insert("INSERT INTO wallet_transactions (user_id, txn_type, rail, amount, reference_code, admin_note)
            VALUES (?, 'DEPOSIT', ?, ?, ?, 'Awaiting finance verification')", [$userId, $rail, money($cents), $reference]);
    } catch (PDOException $error) {
        if (duplicate($error)) fail(409, 'This payment reference has already been submitted.');
        throw $error;
    }
    return ['message' => 'Deposit submitted for verification.', 'transaction' => transactionView(row('SELECT * FROM wallet_transactions WHERE id = ?', [$id]))];
}

function withdrawalRules(string $rail, int $cents, array $user): void
{
    if ($rail !== 'USDT_BEP20' && $cents > UPI_LIMIT * 100) {
        fail(400, $rail === 'UPI' ? UPI_LIMIT_MESSAGE : 'For amounts exceeding ₹10,000, please select USDT.');
    }
    if ($rail === 'UPI') {
        $eligibility = upiEligibility($user);
        if (!$eligibility['eligible']) fail(403, UPI_WAIT_MESSAGE, ['upi_eligibility' => $eligibility]);
    }
}

function uuid(): string
{
    $bytes = random_bytes(16);
    $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
    $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
}

function usdtQuote(int $userId, array $body): array
{
    $cents = amount($body['amount'] ?? null, 10000);
    limitRequests('usdt-quote', 90, 60);
    $cached = setting('usdt_ticker');
    if (($cached['expires'] ?? 0) <= time()) {
        try {
            [$tickers] = getJsonFromHttps('https://api.coindcx.com/exchange/ticker');
            $market = null;
            foreach ($tickers as $entry) {
                if (($entry['market'] ?? '') === 'USDTINR') { $market = $entry; break; }
            }
            $price = (float) ($market['last_price'] ?? 0);
            $time = (float) ($market['timestamp'] ?? 0);
            if ($time > 1e12) $time /= 1000;
            if (!is_finite($price) || $price <= 0 || $time > time() + 30 || $time <= time() - 120) {
                throw new RuntimeException('Invalid or stale ticker data.');
            }
            $cached = ['price' => sprintf('%.10F', $price), 'at' => (int) $time, 'expires' => min(time() + 30, (int) $time + 120)];
            putSetting('usdt_ticker', $cached);
        } catch (RuntimeException | JsonException) {
            fail(503, 'The USDT conversion rate is temporarily unavailable.');
        }
    }
    if (!function_exists('bcdiv')) fail(503, 'The USDT quote service requires PHP BCMath.');
    $fee = config('USDT_WITHDRAWAL_FEE', '0');
    if (!preg_match('/^\d{1,12}(?:\.\d{1,6})?$/D', $fee)) fail(503, 'The USDT transaction fee is unavailable.');
    $fee = bcadd($fee, '0', 6);
    $gross = bcadd(bcdiv(money($cents), $cached['price'], 7), '0.0000005', 6);
    $net = bcsub($gross, $fee, 6);
    if (bccomp($net, '0', 6) <= 0) fail(400, 'Increase the withdrawal amount to cover the transaction fee.');
    $quote = ['id' => uuid(), 'amount_inr' => $cents / 100, 'inr_per_usdt' => (float) $cached['price'],
        'gross_usdt' => $gross, 'fee_usdt' => $fee, 'net_usdt' => $net,
        'rate_updated_at' => gmdate('Y-m-d\TH:i:s\Z', $cached['at'])];
    return $quote + ['expires_in_seconds' => 120, 'token' => signToken(['type' => 'usdt_withdrawal', 'userId' => $userId, 'quote' => $quote], 120)];
}

function submitWithdrawal(array $user, array $body): array
{
    $id = (int) $user['id'];
    $rail = strtoupper(inputText($body, 'rail', 'UPI', 20));
    $destination = inputText($body, 'destination', '', 255);
    if (!in_array($rail, ['UPI', 'USDT_BEP20', 'BANK'], true)) fail(400, 'Invalid withdrawal method.');
    $cents = amount($body['amount'] ?? null, 10000);
    withdrawalRules($rail, $cents, $user);
    $valid = match ($rail) {
        'UPI' => preg_match('/^[a-z0-9._-]+@[a-z0-9.-]+$/Di', $destination),
        'USDT_BEP20' => preg_match('/^0x[0-9a-f]{40}$/Di', $destination),
        default => strlen($destination) >= 5,
    };
    if (!$valid) fail(400, 'Enter a valid withdrawal destination.');
    $quote = null;
    if ($rail === 'USDT_BEP20') {
        $claims = verifiedToken(inputText($body, 'quote_token', '', 12000));
        $quote = $claims['quote'] ?? null;
        if (($claims['type'] ?? null) !== 'usdt_withdrawal' || ($claims['userId'] ?? null) !== $id
            || !is_numeric($quote['amount_inr'] ?? null) || paise($quote['amount_inr']) !== $cents) {
            fail(409, 'Get and review a new USDT quote for this withdrawal amount.');
        }
    }
    return atomic(function () use ($id, $rail, $destination, $cents, $quote): array {
        $account = walletUser($id, true);
        if ($quote && row('SELECT id FROM wallet_transactions WHERE quote_id = ?', [$quote['id']])) {
            fail(409, 'This USDT quote has already been used.');
        }
        if (paise($account['winning_balance']) < $cents) fail(400, 'Insufficient winning balance.');
        try {
            $transaction = insert("INSERT INTO wallet_transactions (user_id, txn_type, rail, amount, destination, admin_note, usdt_quote)
                VALUES (?, 'WITHDRAWAL', ?, ?, ?, 'Awaiting finance approval', ?)", [$id, $rail, money($cents), $destination, $quote ? json($quote) : null]);
        } catch (PDOException $error) {
            if (duplicate($error)) fail(409, 'This USDT quote has already been used.');
            throw $error;
        }
        sql('UPDATE users SET winning_balance = winning_balance - ? WHERE id = ?', [money($cents), $id]);
        return ['message' => 'Withdrawal request submitted for finance approval.',
            'transaction' => transactionView(row('SELECT * FROM wallet_transactions WHERE id = ?', [$transaction])),
            'balances' => walletBalances(walletUser($id))];
    });
}

function decideWalletTransaction(int $id, array $body): array
{
    $decision = strtoupper(inputText($body, 'decision', '', 20));
    $newStatus = ['APPROVE' => 'APPROVED', 'REJECT' => 'REJECTED', 'MARK_PAID' => 'COMPLETED'][$decision] ?? null;
    if (!$newStatus) fail(400, 'Decision must be APPROVE, REJECT or MARK_PAID.');
    $note = inputText($body, 'note', ucfirst(strtolower(str_replace('_', ' ', $decision))) . ' by Finance Admin', 500);
    return atomic(function () use ($id, $decision, $newStatus, $note): array {
        $entry = row('SELECT * FROM wallet_transactions WHERE id = ? FOR UPDATE', [$id]);
        if (!$entry) fail(404, 'Transaction not found.');
        $withdrawal = $entry['txn_type'] === 'WITHDRAWAL';
        if ($decision === 'MARK_PAID' ? (!$withdrawal || $entry['status'] !== 'APPROVED')
            : (!in_array($entry['txn_type'], ['DEPOSIT', 'WITHDRAWAL'], true) || $entry['status'] !== 'PENDING')) {
            fail(409, 'This transaction cannot accept that decision.');
        }
        if ($withdrawal && $decision !== 'REJECT') {
            $user = row('SELECT * FROM users WHERE id = ?', [$entry['user_id']]);
            withdrawalRules($entry['rail'], paise($entry['amount']), $user);
        }
        if ($entry['txn_type'] === 'DEPOSIT' && $decision === 'APPROVE') {
            sql('UPDATE users SET deposit_balance = deposit_balance + ? WHERE id = ?', [$entry['amount'], $entry['user_id']]);
        } elseif ($withdrawal && $decision === 'REJECT') {
            sql('UPDATE users SET winning_balance = winning_balance + ? WHERE id = ?', [$entry['amount'], $entry['user_id']]);
        }
        sql('UPDATE wallet_transactions SET status = ?, admin_note = ? WHERE id = ?', [$newStatus, $note, $id]);
        return transactionView(row('SELECT * FROM wallet_transactions WHERE id = ?', [$id]));
    });
}
