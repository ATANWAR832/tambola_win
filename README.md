# Tambola Win Pro (`tambolawin`)

Full-stack 90-ball Tambola (Housie) multi-winner cash contest platform built with **React**, **Node.js**, **Express**, and **PostgreSQL**.

The **PHP and MariaDB** version runs on Hostinger Premium Web Hosting using the same React screens. See the [Hostinger deployment guide](php/HOSTINGER.md).

## Tech Stack
- **Frontend:** React 18, Vite, Tailwind CSS, Font Awesome, QRCode (UPI QR generation)
- **Backend:** Node.js, Express, Server-Sent Events (live ball draw stream), JWT + scrypt auth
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

## Google Sign-In with Firebase

1. In the [Firebase console](https://console.firebase.google.com/), open or create a Firebase project and register a Web app under **Project settings → General → Your apps**.
2. In **Authentication → Sign-in method**, enable **Google**, choose a support email, and save. In **Authentication → Settings → Authorized domains**, add `localhost` for local development if it is missing.
3. In PowerShell, copy the client settings template with `Copy-Item client/.env.example client/.env` if `client/.env` does not exist. Fill it in from the Firebase Web app configuration.

   | Firebase config | `client/.env` |
   | --- | --- |
   | `apiKey` | `VITE_FIREBASE_API_KEY` |
   | `authDomain` | `VITE_FIREBASE_AUTH_DOMAIN` |
   | `projectId` | `VITE_FIREBASE_PROJECT_ID` |
   | `appId` | `VITE_FIREBASE_APP_ID` |

4. Add the same project ID to the existing `server/.env` as `FIREBASE_PROJECT_ID`. Restart `npm run dev`, then open `http://localhost:5173` and select **Continue with Google Account**.

New players finish their profile after choosing a Google account. Existing players enter their TambolaWin password once to connect Google to their existing profile and wallet.

## Deploy the Frontend on Netlify

1. Run `npm start` on a Node.js host for the Express API. Configure `DATABASE_URL` for the hosted PostgreSQL database and set the server variables from `server/.env.example` on that host. Set `CLIENT_ORIGIN` to the exact Netlify site origin, such as `https://tambolawin.netlify.app`.
2. Add `VITE_API_ORIGIN` to the Netlify build environment with the backend's public HTTPS origin, such as `https://api.example.com`. Redeploy the site to include it in the Vite build. Login requests and live draws use this origin.
3. For Google sign-in, set the four `VITE_FIREBASE_*` variables in the Netlify build environment and set the matching `FIREBASE_PROJECT_ID` on the backend. Add the Netlify hostname to **Firebase Authentication → Settings → Authorized domains**.
4. Open `/api/health` on the backend URL and verify that it returns `200` with `"ok": true` before testing sign-in from Netlify.

## Contest Finance

- Every room needs at least 50% of its ticket capacity sold before play can start. For example, 300 of 600 tickets or 6 of 11 qualify. Admins can start a qualifying draw early. At the scheduled start, an undersold room is cancelled and each purchase is refunded in full, including the commission share.
- Ticket sales close when the draw starts. The server allocates 30% of paid sales to merchant commission and 70% to the eight prizes, then locks prize amounts for the draw. Amounts are rounded in paise, with leftover paise assigned by largest fractional share in pattern order.
- The first valid claim processed under the room's database lock wins. Each pattern and each player can receive one prize per room. Claims close 60 seconds after the final ball or as soon as all funded prizes are claimed.
- Admins can cancel a room before any prize is paid. The system reverses its commission and restores each purchase to its original deposit and winning balances. After the claim window, unclaimed amounts are reported separately and remain unallocated to winners or commission.
- **Admin → Contest Finance** is a read-only report. Select all time, a day, month, year, or a custom date and time range. All filters use IST (UTC+05:30) and include the final selected minute.
- The cards and room table include the full amounts for rooms scheduled to start in the selected period. Transaction history uses each purchase, refund, or payout's recorded time, so a transaction can appear in a different period from its room.
- Commission is accrued in the ledger. The app has no external merchant settlement integration. Gateway management and payment approvals remain under **Payment Gateways & Payouts**.
- Legacy rooms retain their recorded prize terms and payout history. Sales remain closed for these rooms. For verified purchases without a recorded wallet split, the full refund goes to the deposit balance. If purchases do not match the tickets held by each player, the refund transaction rolls back for review.

## Seeded Local Development Accounts

- **Demo Player (`/`):** `player@tambolawin.com` / `Player@123` (Referral code: `TWP4821`)
- **Admin Panel (`/admin`):** Open `http://localhost:5173/admin` (or click `Admin` in the footer). Credentials are configured via `ADMIN_USERNAME` and `ADMIN_PASSWORD` in `server/.env`.
