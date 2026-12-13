# Tambola Win Pro (`tambolawin`)

Full-stack 90-ball Tambola (Housie) multi-winner cash contest platform built with **React**, **Node.js**, **Express**, and **PostgreSQL**.

## Tech Stack
- **Frontend:** React 18, Vite, Tailwind CSS, Font Awesome, QRCode (UPI QR generation)
- **Backend:** Node.js, Express, Server-Sent Events (live ball draw stream), JWT + scrypt auth, RFC 6238 TOTP Admin 2FA
- **Database:** PostgreSQL (`pg`) with atomic transactions for ticket purchases, prize claims, and wallet approvals

## Project Structure
- `client/` — React + Tailwind SPA matching Tambola Win Pro's emerald/teal/amber UI, lobby, live 1–90 board, 3×9 Tambola tickets, wallet modal, account/referral/support views, and admin control panel
- `server/` — Express REST & SSE API, PostgreSQL schema/seed scripts, live ball caller loop, and Tambola ticket/claim validator

## Quick Start

1. **Ensure PostgreSQL is running** and configure `server/.env` (copy from `server/.env.example`):
   ```bash
   cp server/.env.example server/.env
   ```
2. **Install dependencies:**
   ```bash
   npm run install:all
   ```
3. **Create schema & seed sample data:**
   ```bash
   npm run db:setup
   ```
4. **Run development servers (Express API on `:5000` + Vite React on `:5173`):**
   ```bash
   npm run dev
   ```
5. **Run backend tests:**
   ```bash
   npm test
   ```

## Seeded Local Development Accounts
- **Demo Player (`/`):** `player@tambolawin.com` / `Player@123` (Referral code: `TWP4821`)
- **Admin Panel (`/admin`):** Open `http://localhost:5173/admin` (or click `Admin` in the footer). Credentials are configured via `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `ADMIN_TOTP_SECRET` in `server/.env`. To generate a live 6-digit Google Authenticator TOTP code locally for testing:
  ```bash
  npm run admin:totp --prefix server
  ```
