# Tambola Win Pro (`tambolawin`)

Full-stack 90-ball Tambola (Housie) multi-winner cash contest platform built with **React**, **Node.js**, **Express**, and **PostgreSQL**.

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

## Seeded Local Development Accounts
- **Demo Player (`/`):** `player@tambolawin.com` / `Player@123` (Referral code: `TWP4821`)
- **Admin Panel (`/admin`):** Open `http://localhost:5173/admin` (or click `Admin` in the footer). Credentials are configured via `ADMIN_USERNAME` and `ADMIN_PASSWORD` in `server/.env`.
