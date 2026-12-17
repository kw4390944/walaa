# Walaa (ولاء) — Digital Loyalty & Return Reminders

Digital stamp cards and "come back" reminders for local shops in Egypt (barbershops, salons, cafés, car washes…).
Customers keep their card on their phone (it can be added to the home screen); shop owners stamp, track and remind clients from a dashboard.

## Stack
- **App:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4 — hosted on Vercel
- **Database & auth:** Supabase Postgres (row-level security + `SECURITY DEFINER` functions called with `.rpc()`)
- **Notifications:** Web Push (`web-push`) sent by `/api/push/flush`, plus one-tap WhatsApp reminders
- **Tests:** Vitest (`npm test`)

Without Supabase keys the app runs in **demo mode** with sample shops, stored in the browser only.

## Run locally

```bash
cp .env.example .env.local   # fill in the values
npm install
npm run dev                  # http://localhost:3000
```

## Database setup (Supabase → SQL Editor)

Run the files in `supabase/migrations/` **in order**, once each:

| File | What it does |
|---|---|
| `0001_initial_schema.sql` | Tables and base security |
| `0002_owner_access_and_admin.sql` | Owner accounts, subscriptions, admin |
| `0003_live_rpcs_and_stamp_tokens.sql` | Dashboard functions and the live counter QR |
| `0004_security_hardening.sql` | Locks tables down, cooldown, safer admin |
| `0005_ux_reliability.sql` | Counter auto-detect, monthly chart, race-safe sign-up |
| `0006_growth_features.sql` | Paging for big shops, join limit, push, WhatsApp reminders, staff scan, admin password reset |

Optional: `supabase/setup/reminders_schedule.sql` sends automatic reminders every hour (needs the `pg_cron` and `pg_net` extensions; edit the app address first).

## Phone notifications (optional)

1. `npx web-push generate-vapid-keys`
2. In Vercel add `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` and `SUPABASE_SERVICE_ROLE_KEY`, then redeploy.
3. Run `supabase/setup/reminders_schedule.sql` for hourly reminders.

On iPhone, customers must add the card to the home screen before they can turn alerts on (iOS 16.4+). Clients without alerts appear in the dashboard's WhatsApp reminder list.

## Where things are

- `src/app/card`, `src/app/join` — customer card and sign-up
- `src/app/dashboard` — owner dashboard (stamp counter, clients, card settings, alerts)
- `src/app/admin` — your control room: activate subscriptions, set temporary passwords
- `src/app/api/manifest` — per-card home-screen manifest; `src/app/api/push/flush` — notification sender
- `src/lib/design-context.tsx` — app state and all calls to the database

## Quality checks

```bash
npm run typecheck
npm test
npm run build
```
