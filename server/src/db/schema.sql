CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  country_code TEXT NOT NULL DEFAULT '+91',
  mobile TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  referral_code TEXT NOT NULL UNIQUE,
  referred_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  deposit_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (deposit_balance >= 0),
  winning_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (winning_balance >= 0),
  preferred_currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
  reset_token TEXT,
  reset_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS firebase_google_identity TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_firebase_google_identity_idx ON users (firebase_google_identity);

CREATE TABLE IF NOT EXISTS admin_users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  totp_secret TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE admin_users ALTER COLUMN totp_secret DROP NOT NULL;
ALTER TABLE admin_users ALTER COLUMN totp_secret SET DEFAULT '';

CREATE TABLE IF NOT EXISTS contest_rooms (
  id SERIAL PRIMARY KEY,
  room_code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('STARTER', 'SILVER', 'GOLD', 'DIAMOND', 'MEGA_JACKPOT')),
  ticket_price NUMERIC(12, 2) NOT NULL CHECK (ticket_price > 0),
  max_tickets INTEGER NOT NULL DEFAULT 600 CHECK (max_tickets > 0),
  tickets_sold INTEGER NOT NULL DEFAULT 0 CHECK (tickets_sold >= 0),
  prize_pool NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'UPCOMING' CHECK (status IN ('UPCOMING', 'LIVE', 'PAUSED', 'COMPLETED')),
  starts_at TIMESTAMPTZ NOT NULL,
  draw_interval_sec INTEGER NOT NULL DEFAULT 5,
  auto_draw BOOLEAN NOT NULL DEFAULT TRUE,
  called_numbers JSONB NOT NULL DEFAULT '[]'::jsonb,
  current_ball INTEGER,
  prizes_config JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE contest_rooms ADD COLUMN IF NOT EXISTS auto_created BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE contest_rooms ADD COLUMN IF NOT EXISTS single_prize_per_player BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE contest_rooms ADD COLUMN IF NOT EXISTS dynamic_prizes BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE contest_rooms ADD COLUMN IF NOT EXISTS total_collection NUMERIC(14, 2) NOT NULL DEFAULT 0;
ALTER TABLE contest_rooms ADD COLUMN IF NOT EXISTS merchant_commission NUMERIC(14, 2) NOT NULL DEFAULT 0;
ALTER TABLE contest_rooms ADD COLUMN IF NOT EXISTS refunded_amount NUMERIC(14, 2) NOT NULL DEFAULT 0;
ALTER TABLE contest_rooms ADD COLUMN IF NOT EXISTS finalized_at TIMESTAMPTZ;
ALTER TABLE contest_rooms ADD COLUMN IF NOT EXISTS claims_close_at TIMESTAMPTZ;
ALTER TABLE contest_rooms DROP CONSTRAINT IF EXISTS contest_rooms_status_check;
ALTER TABLE contest_rooms ADD CONSTRAINT contest_rooms_status_check
  CHECK (status IN ('UPCOMING', 'LIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'));
ALTER TABLE contest_rooms DROP CONSTRAINT IF EXISTS contest_rooms_finance_check;
ALTER TABLE contest_rooms ADD CONSTRAINT contest_rooms_finance_check CHECK (
  NOT dynamic_prizes OR (total_collection >= 0 AND merchant_commission >= 0 AND refunded_amount >= 0
    AND prize_pool >= 0 AND total_collection = merchant_commission + prize_pool + refunded_amount
    AND ((status = 'CANCELLED' AND refunded_amount = total_collection)
      OR (status <> 'CANCELLED' AND refunded_amount = 0 AND merchant_commission = ROUND(total_collection * 0.30, 2))))
);

CREATE INDEX IF NOT EXISTS idx_active_automatic_rooms
  ON contest_rooms (id) WHERE auto_created AND status <> 'COMPLETED';

CREATE TABLE IF NOT EXISTS tickets (
  id SERIAL PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES contest_rooms(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ticket_code TEXT NOT NULL UNIQUE,
  grid JSONB NOT NULL,
  daubed_numbers JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tickets_room_user ON tickets(room_id, user_id);

CREATE TABLE IF NOT EXISTS prize_claims (
  id SERIAL PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES contest_rooms(id) ON DELETE CASCADE,
  ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prize_key TEXT NOT NULL,
  prize_label TEXT NOT NULL,
  payout_amount NUMERIC(12, 2) NOT NULL CHECK (payout_amount >= 0),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (room_id, ticket_id, prize_key)
);

CREATE INDEX IF NOT EXISTS idx_prize_claims_room ON prize_claims(room_id);
ALTER TABLE prize_claims ALTER COLUMN payout_amount TYPE NUMERIC(14, 2);
ALTER TABLE prize_claims ADD COLUMN IF NOT EXISTS exclusive_prize BOOLEAN NOT NULL DEFAULT FALSE;
CREATE UNIQUE INDEX IF NOT EXISTS idx_prize_claims_one_per_pattern ON prize_claims(room_id, prize_key) WHERE exclusive_prize;
CREATE UNIQUE INDEX IF NOT EXISTS idx_prize_claims_one_per_player ON prize_claims(room_id, user_id) WHERE exclusive_prize;

CREATE TABLE IF NOT EXISTS payment_merchants (
  id SERIAL PRIMARY KEY,
  provider TEXT NOT NULL,
  merchant_name TEXT NOT NULL,
  upi_or_address TEXT NOT NULL,
  api_key_masked TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet_transactions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  txn_type TEXT NOT NULL CHECK (txn_type IN ('DEPOSIT', 'WITHDRAWAL', 'TICKET_BUY', 'PRIZE_WIN', 'REFERRAL_BONUS', 'ADMIN_ADJUST')),
  rail TEXT NOT NULL DEFAULT 'INTERNAL',
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  reference_code TEXT,
  destination TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'COMPLETED')),
  admin_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_txn_user ON wallet_transactions(user_id, created_at DESC);

ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS usdt_quote JSONB;
ALTER TABLE wallet_transactions DROP CONSTRAINT IF EXISTS wallet_transactions_txn_type_check;
ALTER TABLE wallet_transactions ADD CONSTRAINT wallet_transactions_txn_type_check
  CHECK (txn_type IN ('DEPOSIT', 'WITHDRAWAL', 'TICKET_BUY', 'TICKET_REFUND', 'PRIZE_WIN', 'REFERRAL_BONUS', 'ADMIN_ADJUST'));
ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS room_id INTEGER REFERENCES contest_rooms(id) ON DELETE SET NULL;
ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS deposit_amount NUMERIC(14, 2);
ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS winning_amount NUMERIC(14, 2);
ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS merchant_commission NUMERIC(14, 2);
ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS purchase_request_id UUID;
ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS refunded_transaction_id INTEGER REFERENCES wallet_transactions(id) ON DELETE SET NULL;
ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS prize_claim_id INTEGER REFERENCES prize_claims(id) ON DELETE SET NULL;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS purchase_transaction_id INTEGER REFERENCES wallet_transactions(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_wallet_txn_room ON wallet_transactions(room_id) WHERE room_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tickets_purchase ON tickets(purchase_transaction_id) WHERE purchase_transaction_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_txn_refund ON wallet_transactions(refunded_transaction_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_txn_claim ON wallet_transactions(prize_claim_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_txn_purchase_request ON wallet_transactions(room_id, user_id, purchase_request_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_txn_usdt_quote
  ON wallet_transactions ((usdt_quote->>'id')) WHERE usdt_quote IS NOT NULL;

CREATE TABLE IF NOT EXISTS support_tickets (
  id SERIAL PRIMARY KEY,
  ticket_number TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'MEDIUM',
  ref_code TEXT,
  message TEXT NOT NULL,
  admin_reply TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
