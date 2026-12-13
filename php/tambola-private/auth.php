<?php
declare(strict_types=1);

function secret(): string
{
    $secret = config('JWT_SECRET');
    if (strlen($secret) < 32) fail(503, 'Configure a session secret before signing in.');
    return $secret;
}

function base64url(string $value): string
{
    return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
}

function readBase64url(string $value): string
{
    if (!preg_match('/^[A-Za-z0-9_-]+$/D', $value)) throw new UnexpectedValueException('Invalid token encoding.');
    $decoded = base64_decode(strtr($value, '-_', '+/'), true);
    if ($decoded === false || base64url($decoded) !== $value) throw new UnexpectedValueException('Invalid token encoding.');
    return $decoded;
}

function tokenParts(string $token): array
{
    $parts = explode('.', $token);
    if (count($parts) !== 3 || strlen($token) > 12000) throw new UnexpectedValueException('Invalid token.');
    [$header, $claims, $signature] = $parts;
    return [
        decoded(readBase64url($header)), decoded(readBase64url($claims)),
        readBase64url($signature), $header . '.' . $claims,
    ];
}

function signToken(array $claims, int $lifetime): string
{
    $message = base64url(json(['alg' => 'HS256', 'typ' => 'JWT'])) . '.'
        . base64url(json($claims + ['iat' => time(), 'exp' => time() + $lifetime]));
    return $message . '.' . base64url(hash_hmac('sha256', $message, secret(), true));
}

function verifiedToken(string $token): ?array
{
    $secret = secret();
    try {
        [$header, $claims, $signature, $message] = tokenParts($token);
        if (($header['alg'] ?? null) !== 'HS256' || !is_int($claims['exp'] ?? null) || $claims['exp'] <= time()) return null;
        if (!hash_equals(hash_hmac('sha256', $message, $secret, true), $signature)) return null;
        return $claims;
    } catch (JsonException | UnexpectedValueException | TypeError) {
        return null;
    }
}

function bearerToken(): string
{
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    return preg_match('/^Bearer ([^\s]+)$/Di', $header, $parts) ? $parts[1] : '';
}

function requireRole(string $role, bool $optional = false): ?array
{
    $token = bearerToken();
    if ($token === '') {
        if ($optional) return null;
        fail(401, 'Sign in to continue.');
    }
    $claims = verifiedToken($token);
    if (!$claims) {
        if ($optional) return null;
        fail(401, 'Your session has expired. Please sign in again.');
    }
    if (($claims['role'] ?? null) !== $role) {
        if ($optional) return null;
        fail(403, 'You do not have access to this action.');
    }
    if ($role === 'admin') {
        $admin = row('SELECT id, username FROM admin_users WHERE id = ?', [(int) ($claims['adminId'] ?? 0)]);
        if (!$admin) fail(401, 'Admin session is no longer valid.');
        return $admin;
    }
    $user = row('SELECT * FROM users WHERE id = ?', [(int) ($claims['userId'] ?? 0)]);
    if (!$user || $user['status'] !== 'ACTIVE') {
        if ($optional) return null;
        fail(403, 'This account is not active.');
    }
    return $user;
}

function passwordInput(mixed $password): string
{
    if (!is_string($password) || strlen($password) < 6 || strlen($password) > 1024) {
        fail(400, 'Use a password between 6 and 1,024 bytes.');
    }
    return $password;
}

function passwordDigest(string $password): string
{
    return 'sha256:' . password_hash(hash('sha256', $password), PASSWORD_DEFAULT);
}

function checkPassword(mixed $password, ?string $stored): bool
{
    if (!is_string($password) || strlen($password) > 1024 || !$stored) return false;
    if (str_starts_with($stored, 'sha256:')) return password_verify(hash('sha256', $password), substr($stored, 7));
    if (preg_match('/^([0-9a-f]{32}):([0-9a-f]{128})$/D', $stored, $parts)) {
        if (!function_exists('sodium_crypto_pwhash_scryptsalsa208sha256')) return false;
        $key = sodium_crypto_pwhash_scryptsalsa208sha256(64, $password, $parts[1], 524288, 16777216);
        return hash_equals($parts[2], bin2hex($key));
    }
    return password_verify($password, $stored);
}

function upgradePassword(string $table, array $account, string $password): void
{
    if (!str_starts_with($account['password_hash'], 'sha256:')) {
        sql("UPDATE $table SET password_hash = ? WHERE id = ? AND password_hash = ?",
            [passwordDigest($password), $account['id'], $account['password_hash']]);
    }
}

function userView(array $user): array
{
    $fields = array_flip(['id', 'full_name', 'email', 'country_code', 'mobile', 'referral_code',
        'preferred_currency', 'status', 'created_at', 'tickets_count', 'referrals_count']);
    return dates(array_intersect_key($user, $fields)) + walletBalances($user);
}

function playerSession(array $user): array
{
    if ($user['status'] !== 'ACTIVE') fail(403, 'Account is suspended. Please contact support.');
    return ['user' => userView($user), 'token' => signToken(['role' => 'player', 'userId' => (int) $user['id']], 604800)];
}

function createPlayer(array $body, ?string $passwordHash, ?string $google = null): array
{
    $name = inputText($body, 'full_name', '', 160);
    $email = strtolower(inputText($body, 'email', '', 254));
    $mobile = preg_replace('/\D/', '', inputText($body, 'mobile', '', 40));
    $country = inputText($body, 'country_code', '+91', 8);
    $referral = strtoupper(inputText($body, 'referral_code', '', 24));
    if (strlen($name) < 2 || !filter_var($email, FILTER_VALIDATE_EMAIL) || !preg_match('/^\d{7,15}$/D', $mobile) || !preg_match('/^\+\d{1,6}$/D', $country)) {
        fail(400, 'Enter a valid name, email address, country code and mobile number.');
    }
    $referrer = $referral !== '' ? row('SELECT id FROM users WHERE referral_code = ?', [$referral]) : null;
    if ($referral !== '' && !$referrer) fail(400, 'Referral code not found.');
    for ($attempt = 0; $attempt < 5; $attempt++) {
        $code = 'TWP' . strtoupper(bin2hex(random_bytes(4)));
        try {
            $id = insert('INSERT INTO users (full_name, email, country_code, mobile, password_hash, referral_code,
                referred_by_user_id, deposit_balance, firebase_google_identity) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)',
                [$name, $email, $country, $mobile, $passwordHash, $code, $referrer['id'] ?? null, $google]);
            return walletUser($id);
        } catch (PDOException $error) {
            if (!duplicate($error)) throw $error;
            if (row('SELECT id FROM users WHERE email = ?', [$email])) fail(409, 'An account with this email already exists.');
            if (!row('SELECT id FROM users WHERE referral_code = ?', [$code])) fail(409, 'The account was already linked.');
        }
    }
    fail(503, 'Please try creating the account again.');
}

function authLogin(array $body, bool $admin = false): array
{
    limitRequests($admin ? 'admin-login' : 'player-login', $admin ? 20 : 40, 900);
    $field = $admin ? 'username' : 'email';
    $table = $admin ? 'admin_users' : 'users';
    $identity = inputText($body, $field);
    $account = row("SELECT * FROM $table WHERE $field = ?", [$identity]);
    $password = $body['password'] ?? null;
    if (!$account || !checkPassword($password, $account['password_hash'])) fail(401, 'Invalid credentials.');
    upgradePassword($table, $account, $password);
    if (!$admin) return playerSession($account);
    return [
        'admin' => array_intersect_key($account, array_flip(['id', 'username'])),
        'token' => signToken(['role' => 'admin', 'adminId' => (int) $account['id']], 43200),
    ];
}

function resetPassword(array $body, bool $request): array
{
    limitRequests($request ? 'reset-request' : 'reset-confirm', $request ? 8 : 20, 900);
    $email = strtolower(inputText($body, 'email', '', 254));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail(400, 'Enter a valid email address.');
    if ($request) {
        $code = (string) random_int(100000, 999999);
        $sender = config('MAIL_FROM');
        if (!filter_var($sender, FILTER_VALIDATE_EMAIL)) fail(503, 'Password reset email is temporarily unavailable.');
        $changed = sql('UPDATE users SET reset_token = ?, reset_expires_at = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 15 MINUTE)
            WHERE email = ? AND password_hash IS NOT NULL',
            [hash_hmac('sha256', $email . ':' . $code, secret()), $email])->rowCount();
        if ($changed && !mail($email, 'TambolaWin password reset', "Your reset code is $code. It expires in 15 minutes.", ['From' => $sender])) {
            error_log('Could not send a TambolaWin password reset email.');
        }
        return ['message' => 'If the email matches an account, a reset code will be sent.'];
    }
    $code = inputText($body, 'code', '', 6);
    $password = passwordDigest(passwordInput($body['new_password'] ?? null));
    $changed = sql('UPDATE users SET password_hash = ?, reset_token = NULL, reset_expires_at = NULL
        WHERE email = ? AND reset_token = ? AND reset_expires_at > UTC_TIMESTAMP(3)',
        [$password, $email, hash_hmac('sha256', $email . ':' . $code, secret())])->rowCount();
    if (!$changed) fail(400, 'Invalid or expired reset code.');
    return ['message' => 'Password updated successfully. Please sign in.'];
}

function getJsonFromHttps(string $url): array
{
    $curl = curl_init($url);
    curl_setopt_array($curl, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 6, CURLOPT_CONNECTTIMEOUT => 3,
        CURLOPT_FOLLOWLOCATION => false, CURLOPT_HEADER => true, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS]);
    $response = curl_exec($curl);
    $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    $headerSize = curl_getinfo($curl, CURLINFO_HEADER_SIZE);
    curl_close($curl);
    if (!is_string($response) || $status !== 200) throw new RuntimeException('External provider unavailable.');
    return [decoded(substr($response, $headerSize)), substr($response, 0, $headerSize)];
}

function googleCredentials(string $token, string $project): array
{
    $invalid = ['code' => 'invalid_google_token'];
    try {
        [$header, $claims, $signature, $message] = tokenParts($token);
    } catch (JsonException | UnexpectedValueException | TypeError) {
        fail(401, 'Invalid Google sign-in token.', $invalid);
    }
    $kid = $header['kid'] ?? null;
    $subject = $claims['sub'] ?? null;
    if (($header['alg'] ?? null) !== 'RS256' || !is_string($kid) || !preg_match('/^[A-Za-z0-9_-]{1,100}$/D', $kid)
        || ($claims['aud'] ?? null) !== $project || ($claims['iss'] ?? null) !== "https://securetoken.google.com/$project"
        || !is_string($subject) || $subject === '' || strlen($subject) > 128
        || !is_int($claims['exp'] ?? null) || $claims['exp'] <= time()
        || !is_int($claims['iat'] ?? null) || $claims['iat'] > time() + 30
        || !is_int($claims['auth_time'] ?? null) || $claims['auth_time'] > time() + 30) {
        fail(401, 'Invalid or expired Google sign-in token.', $invalid);
    }
    $cached = setting('firebase_certificates');
    if (($cached['expires'] ?? 0) <= time()) {
        try {
            [$keys, $headers] = getJsonFromHttps('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
            preg_match('/max-age=(\d+)/i', $headers, $matches);
            $cached = ['expires' => time() + max(1, (int) ($matches[1] ?? 60)), 'keys' => $keys];
            putSetting('firebase_certificates', $cached);
        } catch (RuntimeException) {
            fail(503, 'Google sign-in verification is temporarily unavailable.');
        }
    }
    $certificate = $cached['keys'][$kid] ?? null;
    if (!$certificate || openssl_verify($message, $signature, $certificate, OPENSSL_ALGO_SHA256) !== 1) {
        fail(401, 'Invalid Google sign-in token.', $invalid);
    }
    if (($claims['firebase']['sign_in_provider'] ?? null) !== 'google.com' || ($claims['email_verified'] ?? false) !== true
        || !filter_var($claims['email'] ?? '', FILTER_VALIDATE_EMAIL)) {
        fail(403, 'Sign in with a verified Google email address.');
    }
    return $claims;
}

function googleSignIn(array $body): array
{
    limitRequests('google-login', 80, 900);
    $project = config('FIREBASE_PROJECT_ID');
    if ($project === '') fail(503, 'Google sign-in is unavailable until Firebase is configured.');
    $token = inputText($body, 'id_token', '', 12000);
    if ($token === '') fail(400, 'A Firebase ID token is required.');
    $claims = googleCredentials($token, $project);
    $email = strtolower($claims['email']);
    $identity = $project . ':' . $claims['sub'];
    return atomic(function () use ($body, $email, $identity, $claims): array {
        $linked = row('SELECT * FROM users WHERE firebase_google_identity = ? FOR UPDATE', [$identity]);
        if ($linked) return [playerSession($linked), 200];
        $account = row('SELECT * FROM users WHERE email = ? FOR UPDATE', [$email]);
        if ($account) {
            if ($account['status'] !== 'ACTIVE') fail(403, 'Account is suspended. Please contact support.');
            if ($account['firebase_google_identity']) fail(409, 'A different Google account is already linked.');
            if (empty($body['password'])) return [['next' => 'password', 'email' => $email], 200];
            if (!checkPassword($body['password'], $account['password_hash'])) fail(401, 'Incorrect TambolaWin password.');
            upgradePassword('users', $account, $body['password']);
            sql('UPDATE users SET firebase_google_identity = ? WHERE id = ?', [$identity, $account['id']]);
            return [playerSession($account), 200];
        }
        if (!isset($body['full_name'], $body['mobile'])) {
            return [['next' => 'profile', 'email' => $email, 'full_name' => $claims['name'] ?? ''], 200];
        }
        return [playerSession(createPlayer(['email' => $email] + $body, null, $identity)), 201];
    });
}

function playerProfile(array $user): array
{
    $id = (int) $user['id'];
    $referrals = rows(
        "SELECT u.id, u.full_name, u.created_at,
                COALESCE(c.commission_earned, 0) AS commission_earned,
                COALESCE(t.tickets_bought, 0) AS tickets_bought
         FROM users u
         LEFT JOIN (
           SELECT reference_code, SUM(amount) AS commission_earned
           FROM wallet_transactions
           WHERE user_id = ? AND txn_type = 'REFERRAL_BONUS' AND status = 'COMPLETED'
           GROUP BY reference_code
         ) c ON c.reference_code = u.referral_code
         LEFT JOIN (
           SELECT tk.user_id, COUNT(*) AS tickets_bought
           FROM tickets tk
           INNER JOIN users ru ON ru.id = tk.user_id
           WHERE ru.referred_by_user_id = ?
           GROUP BY tk.user_id
         ) t ON t.user_id = u.id
         WHERE u.referred_by_user_id = ?
         ORDER BY u.id DESC",
        [$id, $id, $id]
    );
    $totalCommissionCents = 0;
    $referrals = array_map(static function (array $row) use (&$totalCommissionCents): array {
        $cents = paise($row['commission_earned']);
        $totalCommissionCents += $cents;
        $row['commission_earned'] = (float) money($cents);
        $row['tickets_bought'] = (int) $row['tickets_bought'];
        return dates($row);
    }, $referrals);
    $tickets = rows('SELECT t.id, t.ticket_code, t.room_id, t.created_at, r.room_code, r.title AS room_title,
        r.status AS room_status, r.ticket_price FROM tickets t JOIN contest_rooms r ON r.id = t.room_id
        WHERE t.user_id = ? ORDER BY t.id DESC LIMIT 25', [$id]);
    $wins = row('SELECT COUNT(*) AS total_wins, COALESCE(SUM(payout_amount), 0) AS total_winnings FROM prize_claims WHERE user_id = ?', [$id]);
    return ['user' => userView($user), 'referrals' => $referrals,
        'recent_tickets' => array_map(dates(...), $tickets), 'stats' => [
            'total_tickets' => (int) row('SELECT COUNT(*) AS count FROM tickets WHERE user_id = ?', [$id])['count'],
            'total_wins' => (int) $wins['total_wins'], 'total_winnings' => (float) $wins['total_winnings'],
            'referral_count' => count($referrals), 'referral_commission_pct' => 5,
            'total_referral_commission' => (float) money($totalCommissionCents),
        ]];
}
