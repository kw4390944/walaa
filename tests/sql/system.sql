-- Only what changed, the daily copy, sign-up limits, email checks, faults by email and rights (0018).
-- Run on a database made by tools/db.sh:  psql -d a1 -v ON_ERROR_STOP=1 -f tests/sql/system.sql
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.me(p UUID) RETURNS VOID LANGUAGE sql AS
$$ SELECT set_config('request.jwt.claims', CASE WHEN p IS NULL THEN '' ELSE jsonb_build_object('sub', p)::text END, true); $$;

BEGIN;
DO $$
DECLARE
  s1 UUID := (SELECT id FROM owner_profiles WHERE email = 's1@x.eg'); s6 UUID := (SELECT id FROM owner_profiles WHERE email = 's6@x.eg');
  v_admin UUID := (SELECT id FROM owner_profiles WHERE role = 'admin' LIMIT 1);
  v_biz UUID := (SELECT business_id FROM owner_profiles WHERE email = 's1@x.eg');
  r JSONB; p JSONB; b RECORD; n INT; v_card UUID; v_mem UUID; v_err UUID; v_after JSONB; v_token TEXT;
BEGIN
  -- Rights: no table is open, private helpers are closed, the app's own functions are not
  ASSERT NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated', 'PUBLIC'));
  ASSERT NOT EXISTS (SELECT 1 FROM pg_proc q WHERE q.pronamespace = 'public'::regnamespace AND (q.proname ~ '^(walaa_|service_)' OR q.proname IN ('is_admin', 'has_active_owner_access'))
                     AND (has_function_privilege('anon', q.oid, 'EXECUTE') OR has_function_privilege('authenticated', q.oid, 'EXECUTE')));
  ASSERT NOT EXISTS (SELECT 1 FROM pg_proc q WHERE q.pronamespace = 'public'::regnamespace AND q.proname ~ '^(owner_|admin_|staff_)' AND NOT has_function_privilege('authenticated', q.oid, 'EXECUTE'));
  ASSERT NOT EXISTS (SELECT 1 FROM pg_proc q WHERE q.pronamespace = 'public'::regnamespace AND q.proname LIKE 'service\_%' AND NOT has_function_privilege('service_role', q.oid, 'EXECUTE'));

  -- The shop's data: everything, then only what changed
  UPDATE business_memberships SET changed_at = NOW() WHERE FALSE;
  ALTER TABLE business_memberships DISABLE TRIGGER trg_memberships_changed; ALTER TABLE loyalty_cards DISABLE TRIGGER trg_cards_changed;
  UPDATE business_memberships SET changed_at = NOW() - INTERVAL '3 hours'; UPDATE loyalty_cards SET changed_at = NOW() - INTERVAL '3 hours'; UPDATE customers SET updated_at = NOW() - INTERVAL '3 hours';
  ALTER TABLE business_memberships ENABLE TRIGGER trg_memberships_changed; ALTER TABLE loyalty_cards ENABLE TRIGGER trg_cards_changed;
  PERFORM pg_temp.me(s1);
  r := owner_get_workspace();
  n := jsonb_array_length(r->'cards');
  ASSERT n > 5 AND NOT (r->>'changesOnly')::BOOLEAN AND (r->>'cardsTotal')::INT = n;
  p := owner_get_workspace(NOW() - INTERVAL '1 hour');
  ASSERT (p->>'changesOnly')::BOOLEAN AND jsonb_array_length(p->'cards') = 0 AND jsonb_array_length(p->'gone') = 0 AND (p->>'cardsTotal')::INT = n, p->>'gone';
  SELECT lc.id, lc.membership_id INTO v_card, v_mem FROM loyalty_cards lc WHERE lc.id = (r->'cards'->3->>'id')::UUID;
  UPDATE loyalty_cards SET rewards_available = rewards_available + 1 WHERE id = v_card;
  p := owner_get_workspace(NOW() - INTERVAL '1 hour');
  ASSERT jsonb_array_length(p->'cards') = 1 AND p->'cards'->0->>'id' = v_card::text;
  UPDATE business_memberships SET hidden_at = NOW() WHERE id = v_mem;
  p := owner_get_workspace(NOW() - INTERVAL '1 hour');
  ASSERT jsonb_array_length(p->'cards') = 0 AND p->'gone' = jsonb_build_array(v_card) AND (p->>'cardsTotal')::INT = n - 1;
  ASSERT NOT (owner_get_workspace(NOW() - INTERVAL '2 days')->>'changesOnly')::BOOLEAN, 'too long ago: everything';
  UPDATE business_memberships SET hidden_at = NULL WHERE id = v_mem;

  -- The daily copy
  DELETE FROM system_beats;
  r := service_backup_start();
  ASSERT r @> '[{"table": "auth.users"}]' AND r @> '[{"table": "public.stamp_transactions"}]' AND NOT r @> '[{"table": "public.stamp_qr_tokens"}]';
  ASSERT service_backup_start() IS NULL, 'one at a time';
  UPDATE system_beats SET at = NOW() - INTERVAL '61 minutes' WHERE name = 'backup_try';
  ASSERT service_backup_start() IS NOT NULL, 'again an hour after one that did not finish';
  FOR b IN SELECT * FROM walaa_backup_tables() LOOP
    EXECUTE format('SELECT COUNT(*) FROM %s', b.tbl) INTO n;
    v_after := NULL;
    LOOP
      p := service_backup_page(b.tbl::text, v_after);
      n := n - (p->>'n')::INT; v_after := p->'after';
      ASSERT jsonb_array_length((p->>'rows')::jsonb) = (p->>'n')::INT;
      EXIT WHEN NOT (p->>'more')::BOOLEAN;
    END LOOP;
    ASSERT n = 0, b.tbl || ' off by ' || n;
  END LOOP;
  BEGIN PERFORM service_backup_page('public.stamp_qr_tokens'); RAISE EXCEPTION 'open'; EXCEPTION WHEN OTHERS THEN ASSERT SQLERRM = 'NOT_IN_BACKUP'; END;
  PERFORM service_backup_done(0, 0, 'no room');
  PERFORM pg_temp.me(v_admin);
  ASSERT admin_get_system()->'backup'->>'failed' = 'no room';
  PERFORM service_backup_done(1234, 10);
  -- (this test is one moment in time, so the try is put a minute back)
  UPDATE system_beats SET at = NOW() - INTERVAL '1 minute' WHERE name = 'backup_try';
  ASSERT (admin_get_system()->'backup'->>'bytes')::INT = 1234 AND admin_get_system()->'backup'->>'failed' IS NULL;
  UPDATE system_beats SET at = NOW() - INTERVAL '2 hours' WHERE name = 'backup_try';
  ASSERT service_backup_start() IS NULL, 'done for today';

  -- Registering
  ASSERT (SELECT bool_and(service_signup_allowed('a')) FROM generate_series(1, 10));
  ASSERT NOT service_signup_allowed('a') AND service_signup_allowed('b');
  ASSERT (SELECT COUNT(*) FROM generate_series(1, 80) g WHERE service_signup_allowed('x' || g)) = 49;

  -- Is the email theirs?
  PERFORM pg_temp.me(s6);
  ASSERT NOT (owner_get_workspace()->>'emailWaiting')::BOOLEAN, 'older shops are not asked';
  r := service_email_check(s6); v_token := r->>'token';
  ASSERT (r->>'ok')::BOOLEAN AND r->>'email' = 's6@x.eg' AND (owner_get_workspace()->>'emailWaiting')::BOOLEAN;
  ASSERT position(v_token IN owner_get_workspace()::text) = 0;
  ASSERT service_email_check(s6)->>'code' = 'TOO_MANY';
  UPDATE owner_email_checks SET sent_at = NOW() - INTERVAL '2 minutes';
  r := service_email_check(s6);
  ASSERT NOT service_confirm_email(v_token), 'only the newest link works';
  PERFORM pg_temp.me(v_admin);
  ASSERT (admin_get_shop(s6)->'shop'->>'emailWaiting')::BOOLEAN;
  ASSERT service_confirm_email(r->>'token') AND service_confirm_email(r->>'token') AND NOT service_confirm_email('x');
  ASSERT NOT (admin_get_shop(s6)->'shop'->>'emailWaiting')::BOOLEAN AND service_email_check(s6)->>'code' = 'CONFIRMED';

  -- Faults by email
  DELETE FROM app_errors;
  ASSERT service_errors_to_mail() = '[]'::jsonb;
  PERFORM public_report_error('server', 'owner', 'Something broke');
  r := service_errors_to_mail(); v_err := (r->0->>'id')::UUID;
  ASSERT jsonb_array_length(r) = 1;
  PERFORM public_report_error('server', 'owner', 'Another one');
  ASSERT service_errors_to_mail() = '[]'::jsonb, 'one message an hour';
  UPDATE system_beats SET at = NOW() - INTERVAL '2 hours' WHERE name = 'error_mail';
  ASSERT jsonb_array_length(service_errors_to_mail()) = 1, 'only the new one';
  PERFORM service_errors_not_mailed(ARRAY[v_err]);
  UPDATE system_beats SET at = NOW() - INTERVAL '2 hours' WHERE name = 'error_mail';
  ASSERT service_errors_to_mail()->0->>'id' = v_err::text;
  UPDATE app_errors SET resolved_at = NOW() WHERE id = v_err;
  PERFORM public_report_error('server', 'owner', 'Something broke');
  UPDATE system_beats SET at = NOW() - INTERVAL '2 hours' WHERE name = 'error_mail';
  ASSERT jsonb_array_length(service_errors_to_mail()) = 1, 'solved and came back';
  RAISE NOTICE 'system.sql passed';
END $$;
ROLLBACK;
