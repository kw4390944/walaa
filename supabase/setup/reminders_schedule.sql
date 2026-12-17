-- ==============================================================================
-- Optional: send automatic reminders (run once, after 0010).
--
-- This job wakes the app every 15 minutes. The app sends each client's
-- reminder when it is due by their own routine (at the hour they usually come),
-- plus any notification still waiting. Nothing goes out between 23:00 and
-- 09:00 Cairo time. Works on the Supabase free plan.
--
-- Run this whole file once in the SQL Editor. If your app moves to another
-- address (e.g. a custom domain), change the url below and run it again.
--
-- To stop it later:  select cron.unschedule('walaa-reminders');
-- ==============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Running it again replaces the old schedule instead of adding a second one
select cron.unschedule(jobid) from cron.job where jobname in ('walaa-hourly-reminders', 'walaa-reminders');

select cron.schedule(
  'walaa-reminders',
  '*/15 * * * *',
  $$
    select net.http_post(
      url := 'https://walaa-tau.vercel.app/api/push/flush',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := '{}'::jsonb
    );
  $$
);
