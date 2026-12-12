import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { pool } from './pool.js';
import { hashPassword } from '../utils/crypto.js';
import { calculateRoomFinance } from '../services/roomFinance.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export async function runSchema() {
  const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schemaSql);
}

export async function seedDatabase() {
  await runSchema();
  const { prizes_config } = calculateRoomFinance(0, 0);
  await pool.query(
    `UPDATE contest_rooms SET dynamic_prizes = TRUE, single_prize_per_player = TRUE,
                              prize_pool = 0, prizes_config = $1::jsonb
     WHERE NOT dynamic_prizes AND status = 'UPCOMING' AND tickets_sold = 0
       AND NOT EXISTS (SELECT 1 FROM tickets WHERE room_id = contest_rooms.id)
       AND NOT EXISTS (SELECT 1 FROM wallet_transactions WHERE reference_code = contest_rooms.room_code AND txn_type = 'TICKET_BUY')`,
    [JSON.stringify(prizes_config)]
  );

  // 1. Seed default Admin user from env
  const adminUser = process.env.ADMIN_USERNAME || 'tambola_win26';
  const adminPass = process.env.ADMIN_PASSWORD || 'TambolaAdmin@2026';

  await pool.query(
    `INSERT INTO admin_users (username, password_hash)
     VALUES ($1, $2)
     ON CONFLICT (username) DO UPDATE
     SET password_hash = EXCLUDED.password_hash`,
    [adminUser, hashPassword(adminPass)]
  );

  // 2. Seed site settings
  await pool.query(
    `INSERT INTO site_settings (key, value)
     VALUES ('support_widgets', $1::jsonb)
     ON CONFLICT (key) DO NOTHING`,
    [
      JSON.stringify({
        whatsapp_enabled: true,
        whatsapp_number: '919876543210',
        telegram_enabled: true,
        telegram_handle: 'tambola_pro',
        mega_jackpot_text: 'Daily 5Cr Pool is Active',
      }),
    ]
  );

  // 3. Seed default payment merchants
  const { rows: existingMerchants } = await pool.query('SELECT COUNT(*)::int AS cnt FROM payment_merchants');
  if (existingMerchants[0].cnt === 0) {
    await pool.query(
      `INSERT INTO payment_merchants (provider, merchant_name, upi_or_address, api_key_masked, is_active)
       VALUES
         ('Paytm Primary Merchant', 'TambolaWinPro', 'tambolawin@paytm', '••••9412', TRUE),
         ('USDT_BEP20', 'TambolaWinPro BEP20 Vault', '0x8CBDf6ea9C8E0c04Be895ff298B9c9dC8b9A6021', '••••6021', TRUE)`
    );
  }

  // 4. Seed demo player
  const demoEmail = 'player@tambolawin.com';
  const { rows: existingDemo } = await pool.query('SELECT id FROM users WHERE email = $1', [demoEmail]);
  if (!existingDemo[0]) {
    await pool.query(
      `INSERT INTO users (full_name, email, country_code, mobile, password_hash, referral_code, deposit_balance, winning_balance)
       VALUES ($1, $2, '+91', '9876543210', $3, 'TWP4821', 2500.00, 1250.00)`,
      ['Aarav Sharma', demoEmail, hashPassword('Player@123')]
    );
  }

  // 5. Seed contest rooms if empty
  const { rows: existingRooms } = await pool.query('SELECT COUNT(*)::int AS cnt FROM contest_rooms');
  if (existingRooms[0].cnt === 0) {
    const roomsToSeed = [
      {
        room_code: 'TWP-LIVE01',
        title: 'Evening Express 600-Player Cash Pool',
        tier: 'SILVER',
        ticket_price: 100,
        max_tickets: 600,
        starts_at: new Date(Date.now() + 2 * 60 * 1000),
        draw_interval_sec: 5,
      },
      {
        room_code: 'TWP-GOLD02',
        title: 'Gold Arena',
        tier: 'GOLD',
        ticket_price: 250,
        max_tickets: 600,
        starts_at: new Date(Date.now() + 8 * 60 * 1000),
        draw_interval_sec: 5,
      },
      {
        room_code: 'TWP-MEGA03',
        title: 'Mega Jackpot Finale',
        tier: 'MEGA_JACKPOT',
        ticket_price: 1000,
        max_tickets: 600,
        starts_at: new Date(Date.now() + 25 * 60 * 1000),
        draw_interval_sec: 4,
      },
      {
        room_code: 'TWP-STRT04',
        title: 'Quick Starter 90-Ball Arena',
        tier: 'STARTER',
        ticket_price: 50,
        max_tickets: 600,
        starts_at: new Date(Date.now() + 4 * 60 * 1000),
        draw_interval_sec: 5,
      },
    ];

    for (const r of roomsToSeed) {
      await pool.query(
        `INSERT INTO contest_rooms (
          room_code, title, tier, ticket_price, max_tickets, starts_at, draw_interval_sec,
          prizes_config, single_prize_per_player, dynamic_prizes
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, TRUE, TRUE)
        ON CONFLICT (room_code) DO NOTHING`,
        [
          r.room_code,
          r.title,
          r.tier,
          r.ticket_price,
          r.max_tickets,
          r.starts_at,
          r.draw_interval_sec,
          JSON.stringify(prizes_config),
        ]
      );
    }
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  seedDatabase()
    .then(() => {
      console.log('TambolaWinPro PostgreSQL schema & seed completed successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Database setup failed:', err);
      process.exit(1);
    });
}
