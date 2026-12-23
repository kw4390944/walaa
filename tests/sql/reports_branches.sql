-- Reports and branches (0016e). Run on a database made by tools/db.sh:  psql -d a1 -v ON_ERROR_STOP=1 -f tests/sql/reports_branches.sql
BEGIN;
DO $$
DECLARE
  v_uid UUID := gen_random_uuid(); v_staff_uid UUID := gen_random_uuid(); v_other_uid UUID := gen_random_uuid();
  v_biz UUID; v_owner UUID; v_staff UUID; v_main UUID; v_two UUID; v_other_branch UUID;
  v_cards UUID[] := '{}'; r JSONB; i INT; v_slug TEXT;
  v_day TIMESTAMP := date_trunc('day', now() AT TIME ZONE 'Africa/Cairo');
  v_week TIMESTAMP; v_month TIMESTAMP;
BEGIN
  v_week := v_day - make_interval(days => ((EXTRACT(DOW FROM v_day)::INT + 1) % 7));
  v_month := date_trunc('month', v_day);
  INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
    (v_uid, 'rep@x.eg', '{"shop_name":"Report","category":"cafe"}'), (v_other_uid, 'rep2@x.eg', '{"shop_name":"Other","category":"cafe"}');
  UPDATE owner_profiles SET access_expires_at = NOW() + INTERVAL '30 days' WHERE id IN (v_uid, v_other_uid);
  SELECT business_id INTO v_biz FROM owner_profiles WHERE id = v_uid;
  SELECT slug INTO v_slug FROM businesses WHERE id = v_biz;
  SELECT id INTO v_owner FROM business_members WHERE business_id = v_biz;
  UPDATE businesses SET created_at = NOW() - INTERVAL '200 days', phone = '+201012345678' WHERE id = v_biz;
  PERFORM set_config('request.uid', v_uid::text, true);

  -- One place: no branches anywhere
  ASSERT owner_list_branches()->'branches' = '[]'::jsonb;
  ASSERT walaa_public_extras(v_biz)->'branches' = '[]'::jsonb;

  FOR i IN 1..4 LOOP
    r := owner_add_customer('+20101234010' || i, 'C' || i, FALSE);
    v_cards := v_cards || (SELECT lc.id FROM loyalty_cards lc JOIN business_memberships bm ON bm.id = lc.membership_id
      JOIN customers c ON c.id = bm.customer_id WHERE lc.business_id = v_biz AND c.phone_e164 = '+20101234010' || i);
  END LOOP;
  DELETE FROM stamp_transactions WHERE business_id = v_biz;
  UPDATE business_memberships SET pending = FALSE, created_at = (v_week - INTERVAL '20 days') AT TIME ZONE 'Africa/Cairo' WHERE business_id = v_biz;
  -- c4 is new last week
  UPDATE business_memberships SET created_at = (v_week - INTERVAL '3 days') AT TIME ZONE 'Africa/Cairo'
  WHERE id = (SELECT membership_id FROM loyalty_cards WHERE id = v_cards[4]);

  -- Last week: c1 three times on two days (two visits), c2 once, c4 once. c1 was here before.
  -- Not visits: a free first stamp, a friend's stamp, a stamp taken back.
  INSERT INTO stamp_transactions (business_id, card_id, membership_id, performed_by_member_id, type, delta, stamps_after, rewards_after, source, created_at, reversed_at)
  SELECT v_biz, v_cards[k], (SELECT membership_id FROM loyalty_cards WHERE id = v_cards[k]), v_owner, 'stamp_add', 1, 1, 0, s, at AT TIME ZONE 'Africa/Cairo', rev
  FROM (VALUES
    (1, 'phone', v_week - INTERVAL '10 days' + INTERVAL '12 hours', NULL::timestamptz),
    (1, 'phone', v_week - INTERVAL '6 days' + INTERVAL '18 hours', NULL),
    (1, 'phone', v_week - INTERVAL '6 days' + INTERVAL '19 hours', NULL),
    (1, 'phone', v_week - INTERVAL '5 days' + INTERVAL '18 hours', NULL),
    (2, 'phone', v_week - INTERVAL '5 days' + INTERVAL '20 hours', NULL),
    (4, 'phone', v_week - INTERVAL '3 days' + INTERVAL '23 hours 50 minutes', NULL),
    (3, 'welcome', v_week - INTERVAL '3 days' + INTERVAL '10 hours', NULL),
    (3, 'referral', v_week - INTERVAL '3 days' + INTERVAL '11 hours', NULL),
    (3, 'phone', v_week - INTERVAL '3 days' + INTERVAL '12 hours', NOW()),
    -- the first and last minute belong to their own weeks
    (2, 'phone', v_week - INTERVAL '7 days', NULL),
    (3, 'phone', v_week - INTERVAL '7 days' - INTERVAL '1 minute', NULL)
  ) x(k, s, at, rev);
  r := owner_get_report('week', 1);
  ASSERT (r->>'from')::date = (v_week - INTERVAL '7 days')::date AND (r->>'to')::date = (v_week - INTERVAL '1 day')::date, r::text;
  ASSERT r->'now' = '{"visits": 5, "returned": 2, "newClients": 1}'::jsonb, r::text;
  ASSERT r->'before'->>'visits' = '2' AND r->'before'->>'returned' = '0', r::text;
  ASSERT r->'hours' = '{"0": 1, "18": 2, "20": 1, "23": 1}'::jsonb, r::text;
  ASSERT r->'staff'->0->>'stamps' = '6' AND jsonb_array_length(r->'staff') = 1, r::text;
  ASSERT (r->>'more')::boolean;
  ASSERT owner_get_report('year')->>'code' = 'INVALID_KIND';
  -- This week is compared with the same part of last week
  r := owner_get_report('week', 0);
  ASSERT (r->>'from')::date = v_week::date, r::text;
  ASSERT (r->'before'->>'visits')::int <= 5, r::text;
  r := owner_get_report('month', 0);
  ASSERT (r->>'from')::date = v_month::date AND (r->>'to')::date = (v_month + INTERVAL '1 month' - INTERVAL '1 day')::date, r::text;
  UPDATE businesses SET created_at = NOW() WHERE id = v_biz;
  ASSERT jsonb_typeof(owner_get_report('month', 60)->'before') = 'null', 'nothing to compare with';
  ASSERT NOT (owner_get_report('month', 60)->>'more')::boolean;

  -- The first branch takes what was done so far
  ASSERT owner_save_branch(p_name => 'B')->>'code' = 'MAIN_NAME_REQUIRED';
  ASSERT owner_save_branch(p_name => ' ', p_main_name => 'A')->>'code' = 'NAME_REQUIRED';
  ASSERT owner_save_branch(p_name => 'a', p_main_name => 'A')->>'code' = 'NAME_TAKEN';
  ASSERT owner_save_branch(p_name => 'B', p_main_name => 'A', p_phone => 'xx')->>'code' = 'INVALID_PHONE';
  ASSERT owner_save_branch(p_name => 'B', p_main_name => 'A', p_map_url => 'javascript:x')->>'code' = 'INVALID_MAP_URL';
  ASSERT NOT EXISTS (SELECT 1 FROM branches WHERE business_id = v_biz), 'a refusal leaves nothing';
  r := owner_save_branch(p_name => 'B', p_main_name => 'A', p_phone => '٠١٠١٢٣٤٥٦٧٩', p_map_url => 'https://maps.app.goo.gl/x');
  ASSERT (r->>'ok')::boolean AND jsonb_array_length(r->'branches') = 2, r::text;
  v_two := (r->>'id')::uuid;
  v_main := (r->'branches'->0->>'id')::uuid;
  ASSERT r->'branches'->0->>'name' = 'A' AND (r->'branches'->0->>'main')::boolean AND r->'branches'->0->>'phone' = '+201012345678', r::text;
  ASSERT r->'branches'->1->>'phone' = '+201012345679', r::text;
  ASSERT NOT EXISTS (SELECT 1 FROM stamp_transactions WHERE business_id = v_biz AND branch_id IS DISTINCT FROM v_main);
  ASSERT owner_list_branches()->>'mine' = v_main::text;
  ASSERT jsonb_array_length(walaa_public_extras(v_biz)->'branches') = 2;
  ASSERT owner_save_branch(p_name => 'b')->>'code' = 'NAME_TAKEN';

  -- The main branch's phone is the shop's phone
  r := owner_save_branch(p_id => v_main, p_name => 'A1', p_phone => '01112345678');
  ASSERT (SELECT phone = '+201112345678' FROM businesses WHERE id = v_biz) AND r->'branches'->0->>'name' = 'A1', r::text;

  -- The owner moves: the next stamp is for the second branch, on the same card
  ASSERT (owner_set_my_branch(v_two)->>'ok')::boolean;
  r := owner_issue_stamp(v_cards[2], TRUE, 'phone');
  ASSERT (SELECT branch_id = v_two FROM stamp_transactions WHERE card_id = v_cards[2] ORDER BY created_at DESC LIMIT 1), r::text;
  r := owner_get_branch_day(v_two);
  ASSERT r->'today'->>'visits' = '1', r::text;
  ASSERT owner_get_branch_day(v_main)->'today'->>'visits' = '0';
  ASSERT owner_get_overview()->'today'->>'visits' = '1';
  r := owner_get_report('week', 0, v_two);
  ASSERT r->'now'->>'visits' = '1' AND r->'now'->>'returned' = '1', r::text;

  -- A friend's stamp is not a visit on the home page either
  INSERT INTO stamp_transactions (business_id, card_id, membership_id, type, delta, stamps_after, rewards_after, source, branch_id)
  SELECT v_biz, id, membership_id, 'stamp_add', 1, 1, 0, 'referral', v_two FROM loyalty_cards WHERE id = v_cards[3];
  ASSERT owner_get_overview()->'today'->>'visits' = '1' AND owner_get_overview()->'today'->>'stamps' = '2';

  -- A new helper starts in the first branch, and moves with the branch when it closes
  INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES (v_staff_uid, 'rep-staff@x.eg', '{"walaa_role":"staff"}');
  INSERT INTO business_members (business_id, user_id, role, display_name, display_name_ar, staff_role, permissions)
  VALUES (v_biz, v_staff_uid, 'staff', 'S', 'S', 'cashier', walaa_role_permissions('cashier')) RETURNING id INTO v_staff;
  ASSERT (SELECT branch_id = v_main FROM business_members WHERE id = v_staff);
  PERFORM owner_update_staff(p_member_id => v_staff, p_branch_id => v_two);
  r := owner_get_report('week', 0, v_two);
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'staff') s WHERE s->>'name' = 'S' AND s->>'stamps' = '0'), r::text;

  -- Helpers see names of branches but change nothing
  PERFORM set_config('request.uid', v_staff_uid::text, true);
  r := owner_list_branches();
  ASSERT jsonb_array_length(r->'branches') = 2 AND r->>'mine' = v_two::text, r::text;
  FOR i IN 1..5 LOOP
    BEGIN
      IF i = 1 THEN PERFORM owner_save_branch(p_name => 'X');
      ELSIF i = 2 THEN PERFORM owner_remove_branch(v_two);
      ELSIF i = 3 THEN PERFORM owner_set_my_branch(v_main);
      ELSIF i = 4 THEN PERFORM owner_get_report();
      ELSE PERFORM owner_get_branch_day(v_two); END IF;
      RAISE EXCEPTION 'allowed %', i;
    EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'PERMISSION_DENIED', SQLERRM;
    END;
  END LOOP;

  -- Another shop can't touch or read them
  PERFORM set_config('request.uid', v_other_uid::text, true);
  ASSERT owner_save_branch(p_id => v_two, p_name => 'Z')->>'code' = 'BRANCH_NOT_FOUND';
  ASSERT owner_remove_branch(v_two)->>'code' = 'BRANCH_NOT_FOUND';
  ASSERT owner_set_my_branch(v_two)->>'code' = 'BRANCH_NOT_FOUND';
  ASSERT owner_get_report('week', 0, v_two)->>'code' = 'BRANCH_NOT_FOUND';
  ASSERT owner_get_branch_day(v_two)->>'code' = 'BRANCH_NOT_FOUND';
  ASSERT owner_list_branches()->'branches' = '[]'::jsonb;

  -- Closing: the first can't be, the second hands its people back; coming back keeps its numbers
  PERFORM set_config('request.uid', v_uid::text, true);
  ASSERT owner_remove_branch(v_main)->>'code' = 'BRANCH_NOT_FOUND';
  r := owner_remove_branch(v_two);
  ASSERT (r->>'ok')::boolean AND r->'branches' = '[]'::jsonb, r::text;
  ASSERT NOT EXISTS (SELECT 1 FROM business_members WHERE business_id = v_biz AND branch_id IS DISTINCT FROM v_main);
  ASSERT owner_get_overview()->'today'->>'visits' = '1', 'totals stay';
  r := owner_save_branch(p_name => 'b', p_main_name => 'A2');
  ASSERT r->>'id' = v_two::text AND r->'branches'->0->>'name' = 'A2', r::text;
  ASSERT owner_get_branch_day(v_two)->'today'->>'visits' = '1';

  ASSERT NOT has_function_privilege('anon', 'owner_get_report(text,int,uuid)', 'execute') AND NOT has_function_privilege('anon', 'owner_list_branches()', 'execute');
  ASSERT NOT has_function_privilege('authenticated', 'walaa_day_numbers(uuid,timestamptz,timestamptz,uuid)', 'execute');
  ASSERT NOT has_function_privilege('authenticated', 'walaa_period_numbers(uuid,timestamptz,timestamptz,uuid)', 'execute');
  ASSERT has_function_privilege('authenticated', 'owner_get_report(text,int,uuid)', 'execute');
END $$;
ROLLBACK;
\echo reports_branches.sql passed
