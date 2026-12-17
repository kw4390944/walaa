-- ==============================================================================
-- Optional: send automatic reminders every hour (run once, after 0006).
--
-- Each shop picks its own send time on the Alerts page. This job wakes the app
-- every hour; the app sends reminders for shops whose time is now, plus any
-- notification still waiting. Works on the Supabase free plan.
--
-- Run this whole file once in the SQL Editor. If your app moves to another
-- address (e.g. a custom domain), change the url below and run it again.
--
-- To stop it later:  select cron.unschedule('walaa-hourly-reminders');
-- ==============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Running it again replaces the old schedule instead of adding a second one
select cron.unschedule(jobid) from cron.job where jobname = 'walaa-hourly-reminders';

select cron.schedule(
  'walaa-hourly-reminders',
  '2 * * * *',
  $$
    select net.http_post(
      url := 'https://walaa-tau.vercel.app/api/push/flush',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := '{}'::jsonb
    );
  $$
);
