# Tany (تاني) — Digital Loyalty & Return Reminders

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

## Daily backup

Every night from 4:00 (Cairo) the app writes the whole database into one encrypted file and puts it in a **private Vercel Blob store**, away from the database. It keeps 30 days and removes the oldest copies before the store fills up. The database schedule that sends reminders also starts it, so there is nothing else to schedule; a failed copy is tried again every hour and shows in red on the admin's System page.

To turn it on: in Vercel → Storage create a Blob store with **Private** access and connect it to the project, add `BACKUP_KEY` (`openssl rand -hex 32`), redeploy. Keep the key outside Vercel too: without it a copy can never be opened. Phone sign-in codes (two-step) and settings in Vercel and Supabase are not in the copy.

To put a copy back:

1. Download the file from the System page, or from the store in Vercel.
2. Make a new Supabase project and apply every file in `supabase/migrations` in number order.
3. `BACKUP_KEY=... node scripts/open-backup.mjs <file> > restore.sql`
4. `psql "<the new database>" -v ON_ERROR_STOP=1 -f restore.sql`, then delete `restore.sql`: it holds real customer data.

## Email (optional)

With `SMTP_USER` and `SMTP_PASS` set (a Gmail address and its app password), a new owner gets a link to confirm their email and new faults are sent to `ALERTS_EMAIL`, one message an hour at most. Without them nothing is sent and nobody is asked to confirm.

## Registering a shop

Shops register through `/api/signup`, which refuses programs (Vercel BotID and a hidden box), weak passwords and too many tries. For this to be the only way in, turn off **Allow new users to sign up** in Supabase → Authentication → Sign In / Providers, after this version is live. The app itself still creates accounts.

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
npm run test:sql     # the database rules, needs a local Postgres
npm run test:flows   # register, join, staff sign-in, stamp, gift, in a real browser
npm run build
```

`.github/workflows/tests.yml` runs all of them on every push. To make a failure stop a release: Vercel → the project → Settings → Build and Deployment → Deployment Checks → Add Checks → GitHub → `tests`. From then on a push to `main` is built but only goes to the public address when the check passes.

## Trial copy

A second copy with made-up shops, to try a change before real shops get it. It needs its own Supabase project and its own Vercel project; nothing in it is shared with the live one.

1. New Supabase project. Apply every file in `supabase/migrations` in number order, then `supabase/setup/trial_data.sql` (put a password in first; the file lists the logins).
2. New Vercel project from this repository, production branch `staging`, with `NEXT_PUBLIC_STAGE=staging` (shows the yellow "trial copy" strip and keeps search engines out), the new project's `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`, and `NEXT_PUBLIC_APP_URL` set to its own address. Leave the email, alerts and backup settings empty.
3. To try a change: `git push origin <branch>:staging`, look at the trial address, then push `main`.
4. A change with a new database file: apply the file to the trial project first.

A free Supabase project goes to sleep after a week without use; "Restore" in its dashboard wakes it.
