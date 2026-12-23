-- The admin's follow-up, view-only dashboards, phone alerts, faults and messages (0017b).
-- Run on a database made by tools/db.sh:  psql -d a1 -v ON_ERROR_STOP=1 -f tests/sql/admin_crm.sql
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.me(p UUID, p_aal TEXT DEFAULT 'aal1') RETURNS VOID LANGUAGE sql AS
$$ SELECT set_config('request.jwt.claims', CASE WHEN p IS NULL THEN '' ELSE jsonb_build_object('sub', p, 'aal', p_aal)::text END, true); $$;

BEGIN;
DO $$
DECLARE
  v_admin UUID := (SELECT id FROM owner_profiles WHERE role = 'admin' LIMIT 1);
  s1 UUID := (SELECT id FROM owner_profiles WHERE email = 's1@x.eg'); s2 UUID := (SELECT id FROM owner_profiles WHERE email = 's2@x.eg');
  s4 UUID := (SELECT id FROM owner_profiles WHERE email = 's4@x.eg'); v_new UUID := gen_random_uuid(); v_added UUID := gen_random_uuid();
  r JSONB; v_id UUID; v_lead UUID; f TEXT; n INT; v_dev UUID;
BEGIN
  -- Nobody but the admin
  PERFORM pg_temp.me(s1);
  FOREACH f IN ARRAY ARRAY['admin_get_system()', 'admin_list_announcements()', 'admin_send_announcement(''x'')', format('admin_open_view(%L)', s2),
    format('admin_view(%L, ''owner_get_workspace'')', s2), 'admin_save_device(''https://x'', ''a'', ''b'')', 'admin_has_device(''https://x'')'] LOOP
    BEGIN EXECUTE 'SELECT ' || f; RAISE EXCEPTION 'open: %', f;
    EXCEPTION WHEN OTHERS THEN ASSERT SQLERRM = 'FORBIDDEN', f || ': ' || SQLERRM; END;
  END LOOP;
  ASSERT NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(admin_|service_|owner_)' AND has_function_privilege('anon', p.oid, 'EXECUTE'));
  ASSERT NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'service\_%' AND has_function_privilege('authenticated', p.oid, 'EXECUTE'));
  ASSERT NOT has_table_privilege('authenticated', 'admin_devices', 'SELECT') AND NOT has_table_privilege('anon', 'announcements', 'SELECT');

  -- The second step (26): once an app is added, a password alone opens nothing
  PERFORM pg_temp.me(v_admin);
  ASSERT admin_me() = '{"admin": true, "twoStep": false, "needsCode": false}'::jsonb;
  INSERT INTO auth.mfa_factors (user_id, status) VALUES (v_admin, 'unverified');
  ASSERT NOT (admin_me()->>'needsCode')::BOOLEAN, 'an unfinished app must not lock the admin out';
  UPDATE auth.mfa_factors SET status = 'verified';
  ASSERT (admin_me()->>'needsCode')::BOOLEAN AND NOT is_admin();
  BEGIN PERFORM admin_view(s1, 'owner_get_workspace'); RAISE EXCEPTION 'open'; EXCEPTION WHEN OTHERS THEN ASSERT SQLERRM = 'FORBIDDEN'; END;
  PERFORM pg_temp.me(v_admin, 'aal2');
  ASSERT is_admin() AND NOT (admin_me()->>'needsCode')::BOOLEAN;
  DELETE FROM auth.mfa_factors;

  -- People to follow up (15, 16)
  r := admin_save_contact(NULL, '{"name":"Lead","shopName":"Lead cafe","phone":"01055550001"}'); ASSERT (r->>'ok')::BOOLEAN; v_lead := (r->'contact'->>'id')::UUID;
  ASSERT admin_save_contact(NULL, '{"name":"Again","phone":"+20 105 555 0001"}')->>'code' = 'PHONE_EXISTS';
  PERFORM admin_save_contact(v_lead, jsonb_build_object('followUpOn', walaa_cairo_day() + 1)); ASSERT jsonb_array_length(admin_get_home()->'leads') = 0;
  PERFORM admin_save_contact(v_lead, jsonb_build_object('followUpOn', walaa_cairo_day())); ASSERT jsonb_array_length(admin_get_home()->'leads') = 1;
  PERFORM admin_add_note(v_lead, 'call', 'said maybe'); ASSERT jsonb_array_length(admin_get_home()->'leads') = 0, 'calling clears the date';
  ASSERT (SELECT stage FROM crm_contacts WHERE id = v_lead) = 'contacted';
  -- Signing up with the same number makes the lead that shop, with its notes
  INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES (v_new, 'lead@x.eg', '{"shop_name":"Lead cafe","category":"cafe","phone_wa":"01055550001"}');
  r := admin_get_shop(v_new); ASSERT (r->'shop'->>'contactId')::UUID = v_lead; ASSERT r->'timeline' @> '[{"type":"call","text":"said maybe"}]';

  -- Phone alerts (21)
  UPDATE owner_profiles SET created_at = NOW() - INTERVAL '3 days' WHERE role = 'owner';
  ASSERT service_admin_alerts() = '[]'::jsonb; ASSERT NOT EXISTS (SELECT 1 FROM admin_alerts), 'nothing is written while no phone is on';
  PERFORM admin_save_device('https://push.example/1', 'k', 'a'); PERFORM admin_save_device('https://push.example/1', 'k2', 'a');
  ASSERT (SELECT COUNT(*) FROM admin_devices) = 1 AND (admin_has_device('https://push.example/1')->>'on')::BOOLEAN;
  UPDATE admin_devices SET created_at = NOW() - INTERVAL '1 hour';
  UPDATE owner_profiles SET created_at = NOW() WHERE id = v_new;
  INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES (v_added, 'added@x.eg', '{"shop_name":"Added","category":"cafe"}');
  PERFORM admin_create_invite(v_added, TRUE);
  r := service_admin_alerts();
  ASSERT r @> jsonb_build_array(jsonb_build_object('tag', 'signup:' || v_new, 'body', 'Lead cafe', 'url', '/admin/shops/' || v_new)), r::text;
  ASSERT NOT r::text LIKE '%signup:' || v_added || '%', 'a shop the admin added is no news';
  ASSERT (EXTRACT(HOUR FROM NOW() AT TIME ZONE 'Africa/Cairo') BETWEEN 9 AND 21) = (r::text LIKE '%ending:%'), 'ending shops by day only';
  ASSERT service_admin_alerts() = '[]'::jsonb, 'handed over once';
  SELECT id INTO v_dev FROM admin_devices;
  SELECT id INTO v_id FROM admin_alerts WHERE key = 'signup:' || v_new;
  PERFORM service_admin_alerts_done(jsonb_build_array(jsonb_build_object('id', v_id, 'ok', false, 'error', '500')));
  UPDATE admin_alerts SET claimed_at = NOW() - INTERVAL '11 minutes' WHERE id = v_id;
  r := service_admin_alerts(); ASSERT jsonb_array_length(r) = 1 AND (r->0->>'id')::UUID = v_id, 'a failed one is tried again';
  PERFORM service_admin_alerts_done(jsonb_build_array(jsonb_build_object('id', v_id, 'ok', true, 'gone', jsonb_build_array(v_dev))));
  ASSERT NOT EXISTS (SELECT 1 FROM admin_devices) AND (SELECT sent_at IS NOT NULL FROM admin_alerts WHERE id = v_id);

  -- System page (25)
  PERFORM pg_temp.me(NULL);
  PERFORM public_report_error('browser', 'customer', 'TypeError for a@b.co and 01012345678', 'x', '/card/a?t=secret');
  PERFORM public_report_error('browser', 'customer', 'TypeError for a@b.co and 01012345678', 'x', '/card/a?t=secret');
  SELECT COUNT(*) INTO n FROM app_errors WHERE message = 'TypeError for [email] and [number]' AND path = '/card/a' AND times = 2; ASSERT n = 1;
  FOR i IN 1..150 LOOP PERFORM public_report_error('browser', 'x', 'fault ' || i); END LOOP; ASSERT (SELECT COUNT(*) FROM app_errors) <= 100, 'flood is limited';
  PERFORM pg_temp.me(v_admin);
  r := admin_get_system(); ASSERT (r->>'errorsToday')::INT = 100 AND (r->>'dbBytes')::BIGINT > 0 AND r->>'lastRunAt' IS NOT NULL;

  -- Messages (31)
  ASSERT admin_send_announcement('  ')->>'code' = 'MESSAGE_REQUIRED';
  UPDATE owner_profiles SET created_at = NOW() - INTERVAL '3 days' WHERE id = v_new;
  r := admin_send_announcement('First'); v_id := (r->>'id')::UUID; ASSERT admin_send_announcement('First')->>'id' = v_id::text, 'sent once';
  PERFORM pg_temp.me(s1); ASSERT owner_get_announcement()->'message'->>'body' = 'First'; PERFORM owner_close_announcement(v_id); ASSERT owner_get_announcement()->'message' = 'null'::jsonb;
  PERFORM pg_temp.me(s2); ASSERT owner_get_announcement()->'message'->>'body' = 'First', 'closing is for one owner only';
  PERFORM pg_temp.me((SELECT user_id FROM business_members WHERE role = 'staff' AND user_id IS NOT NULL LIMIT 1));
  BEGIN PERFORM owner_get_announcement(); RAISE EXCEPTION 'open'; EXCEPTION WHEN OTHERS THEN ASSERT SQLERRM = 'PERMISSION_DENIED', SQLERRM; END;
  PERFORM pg_temp.me(v_admin); ASSERT admin_list_announcements()->'items'->0->>'closed' = '1'; PERFORM admin_end_announcement(v_id);
  PERFORM pg_temp.me(s2); ASSERT owner_get_announcement()->'message' = 'null'::jsonb;

  PERFORM pg_temp.me(v_admin);
  ASSERT admin_open_view(s4)->>'code' = 'NOT_ACTIVE'; ASSERT (admin_open_view(s1)->>'ok')::BOOLEAN; ASSERT EXISTS (SELECT 1 FROM admin_log WHERE action = 'view' AND owner_id = s1);
END $$;
ROLLBACK;

-- Seeing a shop's dashboard (22). Each call is its own request, as on the live site.
SELECT id AS admin FROM owner_profiles WHERE role = 'admin' LIMIT 1 \gset
SELECT id AS s1, business_id AS b1 FROM owner_profiles WHERE email = 's1@x.eg' \gset
SELECT id AS card FROM loyalty_cards WHERE business_id = :'b1' ORDER BY created_at, id LIMIT 1 \gset
SELECT md5(string_agg(t::text, '|' ORDER BY t.id)) AS before FROM businesses t \gset
BEGIN; SELECT pg_temp.me(:'admin'); SET LOCAL ROLE authenticated;
SELECT (admin_view(:'s1', 'owner_get_workspace')->'profile'->>'id') = :'s1' AS sees_the_shop \gset
COMMIT;
\if :sees_the_shop
\else
  \echo FAILED: view shows another shop
  \quit 3
\endif
BEGIN; SELECT pg_temp.me(:'admin');
CREATE FUNCTION pg_temp.refused(p_owner UUID, p_fn TEXT, p_args JSONB) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN PERFORM admin_view(p_owner, p_fn, p_args); RETURN 'done'; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT bool_and(x = 'VIEW_ONLY') AS all_refused, string_agg(x, ' ') AS answers FROM (VALUES
  (pg_temp.refused(:'s1', 'owner_update_settings', '{"p_name_ar":"X"}')),
  (pg_temp.refused(:'s1', 'owner_issue_stamp', jsonb_build_object('p_card_id', :'card', 'p_override_cooldown', true))),
  (pg_temp.refused(:'s1', 'owner_delete_card', jsonb_build_object('p_card_id', :'card'))),
  (pg_temp.refused(:'s1', 'owner_set_feature', '{"p_key":"menu","p_on":false}')),
  (pg_temp.refused(:'s1', 'owner_create_stamp_token', '{}')),
  (pg_temp.refused(:'s1', 'owner_save_catalog', '{"p_services":[],"p_gifts":[]}')),
  (pg_temp.refused(:'s1', 'owner_set_slug', '{"p_slug":"another-name"}')),
  (pg_temp.refused(:'s1', 'admin_suspend', jsonb_build_object('p_owner_id', :'s1'))),
  (pg_temp.refused(:'s1', 'redeem_access_code', '{"p_code":"x"}')),
  (pg_temp.refused(:'s1', 'owner_get_overview', '{"nope":1}'))) v(x) \gset
COMMIT;
\echo :answers
SELECT :'before' = md5(string_agg(t::text, '|' ORDER BY t.id)) AND EXISTS (SELECT 1 FROM loyalty_cards WHERE id = :'card') AS nothing_changed FROM businesses t \gset
\if :all_refused
\else
  \echo FAILED: a change got through
  \quit 3
\endif
\if :nothing_changed
  \echo admin_crm: all good
\else
  \echo FAILED: something changed
  \quit 3
\endif
