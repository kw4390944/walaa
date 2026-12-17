-- ==============================================================================
-- Optional: send automatic reminders every hour (run once, after 0006).
--
-- Each shop picks its own send time on the Alerts page. This job wakes the app
-- every hour; the app sends reminders for shops whose time is now, plus any
-- notification still waiting. Works on the Supabase free plan.
--
-- 1. Database → Extensions: turn on "pg_cron" and "pg_net".
-- 2. Replace YOUR-APP-ADDRESS below with your app's address (e.g. walaa-tau.vercel.app).
-- 3. Run this in the SQL Editor.
--
-- To stop it later:  select cron.unschedule('walaa-hourly-reminders');
-- ==============================================================================

select cron.schedule(
  'walaa-hourly-reminders',
  '2 * * * *',
  $$
    select net.http_post(
      url := 'https://YOUR-APP-ADDRESS/api/push/flush',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := '{}'::jsonb
    );
  $$
);
