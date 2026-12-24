# Deploying `pricing-team-next` to Vercel (Free Tier) + NeonDB

100% serverless Next.js 15 App Router deployment — **zero LibreOffice, zero SQLite, zero disk writes, zero long-polling**.

## 1. Create a Free NeonDB PostgreSQL Database
1. Sign up at [neon.tech](https://neon.tech) (no credit card required).
2. Create a new project (PostgreSQL 16/17).
3. Copy the **`DATABASE_URL`** connection string (`postgresql://...?sslmode=require`).

## 2. Push Schema & Seed Initial Data from Excel (One-Time, Local)
```bash
cd pricing-team-next
cp .env.example .env
# Paste your DATABASE_URL and TELEGRAM_USERS into .env

npm install
npm run db:push
npm run seed
```

## 3. Deploy to Vercel (Free Tier)
1. Push `pricing-team-next/` to a **private** GitHub repository (never commit `.env`).
2. Import the repository in [vercel.com](https://vercel.com).
3. Add these **Environment Variables** in Vercel Project Settings:
   - `DATABASE_URL`
   - `TELEGRAM_BOT_TOKEN` (Customer bot `Cost`)
   - `TELEGRAM_ADMIN_BOT_TOKEN` (Admin bot `@Pricing2026_bot`)
   - `TELEGRAM_QUOTE_BOT_TOKEN` (PDF Quotation bot `PRICE QUOTATION`)
   - `TELEGRAM_WEBHOOK_SECRET` (random hex string, e.g. `openssl rand -hex 32`)
   - `TELEGRAM_USERS` (e.g. `865228490:manager,8706206794:staff`)
   - `TELEGRAM_TEAM_CHAT_ID` (optional group/chat ID for alerts)
   - `CRON_SECRET` (random hex string — Vercel sends it automatically to `/api/cron/fx-check`)
   - `ADMIN_API_SECRET` (random hex string to protect `/api/webhooks/setup` and `/api/export/xlsx`)
   - `APP_BASE_URL` (your deployed URL, e.g. `https://pricing-team.vercel.app`)
   - `GEMINI_API_KEY` (optional)
4. Deploy!

## 4. Register All 3 Telegram Webhooks Automatically
After deployment, send one protected POST request:
```bash
curl -X POST https://your-project.vercel.app/api/webhooks/setup \
  -H "Authorization: Bearer YOUR_ADMIN_API_SECRET"
```
This registers:
- `/api/webhooks/customer`
- `/api/webhooks/admin`
- `/api/webhooks/quote`

All 3 webhooks verify the `X-Telegram-Bot-Api-Secret-Token` header on every request.

## 5. Verify Endpoints
- **Mini App:** `https://your-project.vercel.app/miniapp`
- **Public Prices JSON (15% only):** `https://your-project.vercel.app/api/prices/public`
- **Export Excel (protected):**
  ```bash
  curl -H "Authorization: Bearer YOUR_ADMIN_API_SECRET" \
    https://your-project.vercel.app/api/export/xlsx -o FarmFreez_Pricing.xlsx
  ```
- **Daily FX Cron:** runs automatically every day at `08:00 UTC` (`10:00 Africa/Cairo`) via `vercel.json`.

## 6. Arabic Font for PDF Quotations on Vercel
To ensure Arabic customer names shape crisply inside serverless Linux containers, place a TTF Arabic font (e.g. `Cairo-Regular.ttf` or `Amiri-Regular.ttf`) at:
```
public/fonts/Cairo-Regular.ttf
```
Letterhead PNGs are already placed in `public/templates/`.
