-- The admin's shops and money (0017). Run on a database made by tools/db.sh:  psql -d a1 -v ON_ERROR_STOP=1 -f tests/sql/control_room.sql
BEGIN;
DO $$
DECLARE
  v_admin UUID := (SELECT id FROM owner_profiles WHERE role = 'admin' LIMIT 1);
  v_a UUID := gen_random_uuid(); v_b UUID := gen_random_uuid(); v_req UUID := gen_random_uuid();
  r JSONB; s JSONB; v_end TIMESTAMPTZ; v_g UUID; v_old UUID; v_token TEXT; v_before JSONB; v_contact UUID; v_month NUMERIC; f TEXT;
BEGIN
  INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
    (v_a, 'adm-a@x.eg', '{"shop_name":"A","category":"cafe","phone_wa":"01099990001"}'), (v_b, 'adm-b@x.eg', '{"shop_name":"B","category":"cafe"}');

  -- Nobody but the admin
  PERFORM set_config('request.uid', v_a::text, true);
  FOREACH f IN ARRAY ARRAY['admin_get_home()', 'admin_get_money()', 'admin_get_roster()', 'admin_get_system()',
    format('admin_get_shop(%L)', v_a), format('admin_renew(%L, ''free'', 1)', v_a), format('admin_suspend(%L)', v_b),
    format('admin_set_end_date(%L, ''2030-01-01'')', v_a), format('admin_create_invite(%L)', v_b), format('admin_set_feature(%L, ''menu'', true)', v_a)] LOOP
    BEGIN EXECUTE 'SELECT ' || f; RAISE EXCEPTION 'open: %', f;
    EXCEPTION WHEN OTHERS THEN ASSERT SQLERRM = 'FORBIDDEN', f || ': ' || SQLERRM; END;
  END LOOP;
  ASSERT NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(admin_|service_|walaa_admin|walaa_extend|walaa_payment|walaa_crm|walaa_contacts|walaa_store)'
                       AND has_function_privilege('anon', p.oid, 'EXECUTE')), 'anon may call an admin function';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(service_|walaa_admin|walaa_extend|walaa_payment|walaa_crm|walaa_contacts|walaa_store)'
                       AND has_function_privilege('authenticated', p.oid, 'EXECUTE')), 'an owner may call an inner function';
  ASSERT NOT has_table_privilege('authenticated', 'payment_receipts', 'SELECT') AND NOT has_table_privilege('authenticated', 'owner_invites', 'SELECT') AND NOT has_table_privilege('authenticated', 'admin_log', 'SELECT');

  PERFORM set_config('request.uid', v_admin::text, true);
  v_month := (admin_get_home()->'money'->>'month')::NUMERIC;

  -- Nothing is saved without an answer, an amount and a way of paying (1, 9)
  ASSERT admin_renew(v_a, NULL, 1)->>'code' = 'STATUS_REQUIRED';
  ASSERT admin_renew(v_a, 'paid', 1, NULL, NULL, 'cash')->>'code' = 'AMOUNT_REQUIRED';
  ASSERT admin_renew(v_a, 'paid', 1, NULL, 100)->>'code' = 'METHOD_REQUIRED';
  ASSERT admin_renew(v_a, 'owed', 1)->>'code' = 'AMOUNT_REQUIRED';
  ASSERT admin_renew(v_a, 'paid', 1, NULL, 100, 'cash', NULL, 'data:text/html;base64,AA')->>'code' = 'BAD_IMAGE';
  ASSERT admin_get_shop(v_a)->'shop'->>'status' = 'new';

  -- Paid, sent twice: the time and the money count once
  r := admin_renew(v_a, 'paid', 1, 0, 350, 'instapay', ' 123 ', 'data:image/jpeg;base64,AAAA', v_req);
  ASSERT admin_renew(v_a, 'paid', 1, 0, 350, 'instapay', '123', NULL, v_req)->>'expiresAt' = r->>'expiresAt';
  v_g := (r->'payment'->>'id')::UUID;
  ASSERT r->'payment'->>'ref' = '123' AND (r->'payment'->>'hasReceipt')::BOOLEAN AND admin_get_receipt(v_g)->>'image' LIKE 'data:image%';
  ASSERT (SELECT access_expires_at FROM owner_profiles WHERE id = v_a) = NOW() + INTERVAL '1 month';
  ASSERT (admin_get_home()->'money'->>'month')::NUMERIC = v_month + 350;
  ASSERT admin_get_shop(v_a)->'shop'->>'stage' = 'subscribed';

  -- Stop keeps the days, resume gives them back (3)
  v_end := (SELECT access_expires_at FROM owner_profiles WHERE id = v_a);
  ASSERT (admin_suspend(v_a)->>'ok')::BOOLEAN;
  s := admin_get_shop(v_a)->'shop';
  ASSERT s->>'status' = 'suspended' AND (s->>'suspendedDays')::INT BETWEEN 28 AND 31;
  ASSERT admin_suspend(v_a)->>'code' = 'NOT_ACTIVE';
  ASSERT admin_set_end_date(v_a, CURRENT_DATE + 5)->>'code' = 'SUSPENDED';
  PERFORM admin_resume(v_a);
  ASSERT ABS(EXTRACT(EPOCH FROM (SELECT access_expires_at FROM owner_profiles WHERE id = v_a) - v_end)) < 2;
  ASSERT admin_resume(v_a)->>'code' = 'NOTHING_LEFT';
  -- A stopped shop that renews has both
  PERFORM admin_suspend(v_a);
  UPDATE owner_profiles SET suspended_seconds = 5 * 86400 WHERE id = v_a;
  r := admin_renew(v_a, 'owed', NULL, 10, 200);
  ASSERT (r->>'expiresAt')::timestamptz = NOW() + INTERVAL '15 days';
  ASSERT (admin_get_shop(v_a)->'shop'->>'owed')::NUMERIC = 200;
  ASSERT (admin_get_home()->'money'->>'month')::NUMERIC = v_month + 350, 'owed money is not income';

  -- Only the last renewal can be taken back, and the shop is exactly as before it (10)
  UPDATE access_grants SET granted_at = granted_at - INTERVAL '1 hour' WHERE id = v_g;
  ASSERT admin_undo_renewal(v_g)->>'code' = 'NOT_THE_LAST';
  PERFORM admin_undo_renewal((r->'payment'->>'id')::UUID);
  s := admin_get_shop(v_a)->'shop';
  ASSERT s->>'status' = 'suspended' AND (s->>'suspendedDays')::INT = 5 AND (s->>'owed')::NUMERIC = 0;
  PERFORM admin_resume(v_a);
  PERFORM admin_undo_renewal(v_g);
  ASSERT (admin_get_home()->'money'->>'month')::NUMERIC = v_month, 'money taken back';
  ASSERT admin_fix_payment(v_g, 'free')->>'code' = 'PAYMENT_NOT_FOUND';

  -- Taking back the only renewal: a new shop again
  r := admin_renew(v_b, 'free', 1);
  ASSERT (r->'payment'->>'amount')::NUMERIC = 0;
  PERFORM admin_undo_renewal((r->'payment'->>'id')::UUID);
  s := admin_get_shop(v_b)->'shop';
  ASSERT s->>'status' = 'new' AND s->>'stage' = 'new';

  -- Set the date by hand: until the end of that day in Cairo
  PERFORM admin_renew(v_b, 'owed', 1, NULL, 300);
  PERFORM admin_set_end_date(v_b, walaa_cairo_day() + 3);
  v_end := (SELECT access_expires_at FROM owner_profiles WHERE id = v_b);
  ASSERT walaa_cairo_day(v_end) = walaa_cairo_day() + 3 AND walaa_cairo_day(v_end + INTERVAL '2 seconds') = walaa_cairo_day() + 4;
  ASSERT admin_set_end_date(v_b, NULL)->>'code' = 'INVALID_DATE';

  -- The old button: its rows are not income until somebody writes the amount (1)
  PERFORM admin_grant_access(v_b, 30, 'instapay', 350);
  SELECT id INTO v_old FROM access_grants WHERE owner_id = v_b AND NOT verified;
  ASSERT (admin_get_home()->'money'->>'month')::NUMERIC = v_month;
  ASSERT (admin_get_shop(v_b)->'shop'->>'unverified')::INT = 1;
  ASSERT admin_fix_payment(v_old, 'paid', 500, 'cash', NULL, walaa_cairo_day() + 1)->>'code' = 'DATE_IN_FUTURE';
  PERFORM admin_fix_payment(v_old, 'paid', 500, 'cash');
  ASSERT (admin_get_home()->'money'->>'month')::NUMERIC = v_month + 500;
  -- An owed one gets paid
  PERFORM admin_fix_payment((SELECT id FROM access_grants WHERE owner_id = v_b AND status = 'owed'), 'paid', 300, 'vodafone_cash');
  ASSERT (admin_get_home()->'money'->>'month')::NUMERIC = v_month + 800;
  ASSERT EXISTS (SELECT 1 FROM admin_log WHERE owner_id = v_b AND action = 'owed_paid');

  -- Called: away for 3 days and back as it was; not staying: stays off until a renewal (6)
  v_contact := (admin_get_shop(v_b)->'shop'->>'contactId')::UUID;
  r := admin_add_note(v_contact, 'call', NULL, 3);
  ASSERT (admin_get_shop(v_b)->'shop'->>'snoozedUntil')::DATE = walaa_cairo_day() + 3;
  PERFORM admin_delete_note((r->>'noteId')::UUID); PERFORM admin_save_contact(v_contact, r->'before');
  ASSERT admin_get_shop(v_b)->'shop'->>'snoozedUntil' IS NULL AND admin_get_shop(v_b)->'shop'->>'lastContactAt' IS NULL;
  PERFORM admin_save_contact(v_contact, '{"stage":"not_interested"}');
  PERFORM admin_renew(v_b, 'free', NULL, 7);
  ASSERT admin_get_shop(v_b)->'shop'->>'stage' = 'subscribed';

  -- One switch for one shop, over the offer (12)
  PERFORM admin_set_feature(v_b, 'menu', FALSE);
  ASSERT NOT (walaa_plan_features((SELECT business_id FROM owner_profiles WHERE id = v_b))->>'menu')::BOOLEAN;
  ASSERT (walaa_plan_features((SELECT business_id FROM owner_profiles WHERE id = v_a))->>'menu')::BOOLEAN;
  PERFORM admin_set_feature(v_b, 'menu', TRUE);
  ASSERT (SELECT feature_overrides FROM owner_profiles WHERE id = v_b) = '{}'::jsonb;
  ASSERT admin_set_feature(v_b, 'nope', TRUE)->>'code' = 'UNKNOWN_FEATURE';

  -- A link works once, only the newest one, and can be given back when the password failed (23)
  v_token := admin_create_invite(v_b, TRUE)->>'token';
  r := admin_create_invite(v_b);
  ASSERT service_invite_info(v_token) IS NULL;
  v_token := r->>'token';
  ASSERT service_invite_info(v_token)->>'email' = 'adm-b@x.eg';
  ASSERT service_use_invite(v_token) = v_b;
  ASSERT service_use_invite(v_token) IS NULL;
  ASSERT service_invite_info(v_token) IS NULL;
  ASSERT service_use_invite(v_token, TRUE) = v_b;
  ASSERT service_use_invite(v_token) = v_b;
  ASSERT NOT EXISTS (SELECT 1 FROM owner_invites WHERE token_hash = v_token), 'the link itself is not stored';
  ASSERT admin_create_invite(v_admin)->>'code' = 'OWNER_NOT_FOUND';

  -- All of it is in the log (24)
  ASSERT (SELECT COUNT(DISTINCT action) FROM admin_log WHERE owner_id IN (v_a, v_b)
          AND action IN ('renew', 'undo_renew', 'suspend', 'resume', 'end_date', 'payment_fixed', 'owed_paid', 'feature', 'shop_added', 'password_link')) = 10;
  RAISE NOTICE 'control room ok';
END $$;
ROLLBACK;

-- Moving everybody to the one offer changes nothing for them
BEGIN;
UPDATE owner_profiles SET plan_id = 'basic' WHERE email = 's2@x.eg';
CREATE TEMP TABLE was AS SELECT op.id, walaa_plan_features(op.business_id) f FROM owner_profiles op WHERE role = 'owner';
\i supabase/migrations/0017_control_room.sql
DO $$ BEGIN
  ASSERT (SELECT plan_id FROM owner_profiles WHERE email = 's2@x.eg') = 'pro';
  ASSERT (SELECT NOT (f->>'menu')::BOOLEAN FROM was JOIN owner_profiles op USING (id) WHERE op.email = 's2@x.eg'), 'the test needs a shop without the menu';
  ASSERT NOT EXISTS (SELECT 1 FROM was JOIN owner_profiles op USING (id) WHERE walaa_plan_features(op.business_id) <> was.f);
END $$;
ROLLBACK;
UPDATE owner_profiles SET feature_overrides = '{}' WHERE email = 's2@x.eg';
