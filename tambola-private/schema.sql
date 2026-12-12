CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  country_code VARCHAR(8) NOT NULL DEFAULT '+91',
  mobile VARCHAR(15) NOT NULL,
  password_hash VARCHAR(255),
  referral_code VARCHAR(24) NOT NULL UNIQUE,
  referred_by_user_id INT UNSIGNED,
  deposit_balance DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (deposit_balance >= 0),
  winning_balance DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (winning_balance >= 0),
  preferred_currency CHAR(3) NOT NULL DEFAULT 'INR',
  status ENUM('ACTIVE','SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
  reset_token VARCHAR(255),
  reset_expires_at DATETIME(3),
  firebase_google_identity VARCHAR(255) COLLATE utf8mb4_bin UNIQUE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (referred_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS contest_rooms (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_code VARCHAR(40) NOT NULL UNIQUE,
  title VARCHAR(160) NOT NULL,
  tier ENUM('STARTER','SILVER','GOLD','DIAMOND','MEGA_JACKPOT') NOT NULL,
  ticket_price DECIMAL(12,2) NOT NULL CHECK (ticket_price > 0),
  max_tickets INT UNSIGNED NOT NULL CHECK (max_tickets > 0),
  tickets_sold INT UNSIGNED NOT NULL DEFAULT 0,
  prize_pool DECIMAL(14,2) NOT NULL DEFAULT 0,
  total_collection DECIMAL(14,2) NOT NULL DEFAULT 0,
  merchant_commission DECIMAL(14,2) NOT NULL DEFAULT 0,
  refunded_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  status ENUM('UPCOMING','LIVE','PAUSED','COMPLETED','CANCELLED') NOT NULL DEFAULT 'UPCOMING',
  starts_at DATETIME(3) NOT NULL,
  draw_interval_sec INT UNSIGNED NOT NULL DEFAULT 5,
  auto_draw TINYINT(1) NOT NULL DEFAULT 1,
  auto_created TINYINT(1) NOT NULL DEFAULT 0,
  dynamic_prizes TINYINT(1) NOT NULL DEFAULT 1,
  single_prize_per_player TINYINT(1) NOT NULL DEFAULT 1,
  called_numbers JSON NOT NULL,
  current_ball TINYINT UNSIGNED,
  prizes_config JSON NOT NULL,
  finalized_at DATETIME(3),
  claims_close_at DATETIME(3),
  last_called_at DATETIME(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CHECK (tickets_sold <= max_tickets),
  CHECK (NOT dynamic_prizes OR (
    total_collection = merchant_commission + prize_pool + refunded_amount
    AND prize_pool >= 0 AND total_collection >= 0
    AND ((status = 'CANCELLED' AND refunded_amount = total_collection AND merchant_commission = 0)
         OR (status <> 'CANCELLED' AND refunded_amount = 0 AND merchant_commission = ROUND(total_collection * .30, 2)))
  )),
  INDEX room_schedule (status, starts_at),
  INDEX room_automation (auto_created, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tickets (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  ticket_code VARCHAR(80) NOT NULL UNIQUE,
  grid JSON NOT NULL,
  daubed_numbers JSON NOT NULL,
  purchase_transaction_id INT UNSIGNED,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX room_ticket_owner (room_id, user_id),
  INDEX ticket_purchase (purchase_transaction_id),
  FOREIGN KEY (room_id) REFERENCES contest_rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS prize_claims (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_id INT UNSIGNED NOT NULL,
  ticket_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  prize_key VARCHAR(40) NOT NULL,
  prize_label VARCHAR(80) NOT NULL,
  payout_amount DECIMAL(14,2) NOT NULL CHECK (payout_amount >= 0),
  exclusive_prize TINYINT(1) NOT NULL DEFAULT 1,
  claimed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  unique_pattern VARCHAR(40) GENERATED ALWAYS AS (IF(exclusive_prize, prize_key, NULL)) STORED,
  unique_player INT UNSIGNED GENERATED ALWAYS AS (IF(exclusive_prize, user_id, NULL)) STORED,
  UNIQUE (room_id, ticket_id, prize_key),
  UNIQUE (room_id, unique_pattern),
  UNIQUE (room_id, unique_player),
  FOREIGN KEY (room_id) REFERENCES contest_rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_merchants (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  provider VARCHAR(120) NOT NULL,
  merchant_name VARCHAR(160) NOT NULL,
  upi_or_address VARCHAR(200) NOT NULL,
  api_key_masked VARCHAR(20),
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wallet_transactions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  room_id INT UNSIGNED,
  txn_type ENUM('DEPOSIT','WITHDRAWAL','TICKET_BUY','TICKET_REFUND','PRIZE_WIN','REFERRAL_BONUS','ADMIN_ADJUST') NOT NULL,
  rail VARCHAR(20) NOT NULL DEFAULT 'INTERNAL',
  amount DECIMAL(14,2) NOT NULL CHECK (amount > 0),
  reference_code VARCHAR(200),
  destination VARCHAR(255),
  status ENUM('PENDING','APPROVED','REJECTED','COMPLETED') NOT NULL DEFAULT 'PENDING',
  admin_note TEXT,
  usdt_quote JSON,
  quote_id VARCHAR(36) GENERATED ALWAYS AS (JSON_UNQUOTE(JSON_EXTRACT(usdt_quote, '$.id'))) STORED UNIQUE,
  deposit_reference VARCHAR(230) GENERATED ALWAYS AS (
    IF(txn_type = 'DEPOSIT' AND status <> 'REJECTED', CONCAT(rail, ':', LOWER(reference_code)), NULL)
  ) STORED UNIQUE,
  deposit_amount DECIMAL(14,2),
  winning_amount DECIMAL(14,2),
  merchant_commission DECIMAL(14,2),
  purchase_request_id CHAR(36) UNIQUE,
  refunded_transaction_id INT UNSIGNED UNIQUE,
  prize_claim_id INT UNSIGNED UNIQUE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (room_id) REFERENCES contest_rooms(id) ON DELETE SET NULL,
  FOREIGN KEY (refunded_transaction_id) REFERENCES wallet_transactions(id) ON DELETE SET NULL,
  FOREIGN KEY (prize_claim_id) REFERENCES prize_claims(id) ON DELETE SET NULL,
  INDEX room_transactions (room_id, txn_type),
  INDEX user_transactions (user_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS support_tickets (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_number VARCHAR(40) NOT NULL UNIQUE,
  user_id INT UNSIGNED NOT NULL,
  category VARCHAR(100) NOT NULL,
  priority ENUM('LOW','MEDIUM','HIGH','URGENT') NOT NULL DEFAULT 'MEDIUM',
  ref_code VARCHAR(100),
  message TEXT NOT NULL,
  admin_reply TEXT,
  status ENUM('OPEN','IN_PROGRESS','RESOLVED') NOT NULL DEFAULT 'OPEN',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS site_settings (
  setting_key VARCHAR(100) PRIMARY KEY,
  value JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rate_limits (
  scope CHAR(64) PRIMARY KEY,
  window_started INT UNSIGNED NOT NULL,
  attempts INT UNSIGNED NOT NULL,
  INDEX rate_expiration (window_started)
) ENGINE=InnoDB DEFAULT CHARSET=ascii;
