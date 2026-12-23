-- Checks for the first steps of a new shop (0016b).
--   psql -v ON_ERROR_STOP=1 -d <local db> -f tests/sql/home.sql
-- Makes its own made-up shop inside a transaction that is rolled back.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
BEGIN;
INSERT INTO auth.users (email, raw_user_meta_data)
VALUES ('home-a@x.eg', '{"shop_name":"Home A","full_name":"A","category":"cafe"}');
UPDATE public.owner_profiles SET access_expires_at = NOW() + INTERVAL '30 days' WHERE email = 'home-a@x.eg';
SELECT set_config('request.uid', (SELECT id::text FROM auth.users WHERE email = 'home-a@x.eg'), true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE j JSONB;
BEGIN
  j := public.owner_get_setup();
  IF (j->>'done')::boolean OR (j->>'gift')::boolean OR (j->>'poster')::boolean OR (j->>'stamp')::boolean THEN RAISE EXCEPTION 'new shop: %', j; END IF;
  IF public.owner_mark_setup('nonsense')->>'code' <> 'INVALID_STEP' THEN RAISE EXCEPTION 'bad step accepted'; END IF;
  PERFORM public.owner_mark_setup('gift');
  PERFORM public.owner_mark_setup('poster');
  j := public.owner_get_setup();
  IF NOT (j->>'gift')::boolean OR NOT (j->>'poster')::boolean OR (j->>'done')::boolean THEN RAISE EXCEPTION 'marked: %', j; END IF;
  PERFORM public.owner_mark_setup('done');
  IF NOT (public.owner_get_setup()->>'done')::boolean THEN RAISE EXCEPTION 'not done'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF has_function_privilege('anon', 'public.owner_get_setup()', 'execute')
     OR has_function_privilege('anon', 'public.owner_mark_setup(text)', 'execute') THEN RAISE EXCEPTION 'anon may call setup'; END IF;
END $$;
ROLLBACK;
\o
\echo home.sql passed
