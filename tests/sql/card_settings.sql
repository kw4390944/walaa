-- Card settings (0016d). Run on a database made by tools/db.sh:  psql -d a1 -v ON_ERROR_STOP=1 -f tests/sql/card_settings.sql
BEGIN;
DO $$
DECLARE
  v_uid UUID := gen_random_uuid();
  v_owner UUID; v_biz UUID; v_card UUID; r JSONB; n INT; m INT; v_slug TEXT;
BEGIN
  -- A new shop of type "other"
  INSERT INTO auth.users (id, email, raw_user_meta_data)
  VALUES (v_uid, 'gym@x.eg', '{"shop_name":"صالون الأناقة","category":"other"}');
  SELECT b.id, b.slug INTO v_biz, v_slug FROM owner_profiles o JOIN businesses b ON b.id = o.business_id WHERE o.id = v_uid;
  ASSERT v_slug LIKE 'salon-elanaqa%', v_slug;
  ASSERT (SELECT reward_title_ar = '' AND reward_title = '' FROM loyalty_programs WHERE business_id = v_biz), 'no gift';
  ASSERT (SELECT reminder_message_ar NOT LIKE '%حلاقة%' FROM businesses WHERE id = v_biz), 'neutral reminder';
  UPDATE owner_profiles SET access_expires_at = NOW() + INTERVAL '30 days' WHERE id = v_uid;
  r := public_enroll_customer(v_slug, '+201012340099', 'x');
  ASSERT r->>'code' = 'GIFT_NOT_SET', r::text;
  PERFORM set_config('request.uid', v_uid::text, true);
  PERFORM owner_update_settings(p_reward_title_ar => 'حصة مجانية', p_reward_title => 'حصة مجانية');
  PERFORM owner_update_settings(p_phone => '01012345678');
  ASSERT (SELECT stamps_required = 5 FROM loyalty_programs WHERE business_id = v_biz), 'gift alone leaves the number';
  ASSERT (SELECT inactivity_days = 20 FROM businesses WHERE id = v_biz), 'phone alone leaves the days';
  r := public_enroll_customer(v_slug, '+201012340099', 'x');
  ASSERT (r->>'ok')::boolean, r::text;

  -- Logo
  ASSERT owner_set_logo('https://x.eg/a.png')->>'code' = 'INVALID_LOGO';
  ASSERT owner_set_logo('data:image/svg+xml;base64,AAAA')->>'code' = 'INVALID_LOGO';
  ASSERT owner_set_logo('data:image/png;base64,AA"><script>')->>'code' = 'INVALID_LOGO';
  ASSERT owner_set_logo('data:image/png;base64,' || repeat('A', 130000))->>'code' = 'LOGO_TOO_BIG';
  ASSERT (owner_set_logo('data:image/png;base64,AAAA')->>'ok')::boolean;
  ASSERT public_get_shop(v_slug)->'business'->>'logoUrl' = 'data:image/png;base64,AAAA';
  PERFORM owner_set_logo('');
  ASSERT public_get_shop(v_slug)->'business'->>'logoUrl' IS NULL;

  -- Two-stamp day: today gives two, another day gives one; switched off gives one
  SELECT lc.id INTO v_card FROM loyalty_cards lc WHERE lc.business_id = v_biz;
  n := EXTRACT(DOW FROM NOW() AT TIME ZONE 'Africa/Cairo');
  PERFORM owner_update_settings(p_double_stamp_day => n, p_first_stamp_gift => false);
  ASSERT (public_get_shop(v_slug)->'business'->>'doubleStampDay')::int = n;
  r := owner_issue_stamp(v_card, true, 'phone', NULL); ASSERT (r->>'ok')::boolean, r::text;
  ASSERT (SELECT current_stamps = 2 FROM loyalty_cards WHERE id = v_card), 'two stamps: ' || r::text;

  -- The number of stamps changes: the open card keeps the old one, the gift too
  m := (SELECT stamps_required FROM loyalty_programs WHERE business_id = v_biz);
  PERFORM owner_update_settings(p_stamps_required => 3, p_double_stamp_day => -1);
  ASSERT (SELECT stamps_required = m FROM loyalty_cards WHERE id = v_card), 'keeps its number';
  ASSERT (owner_get_shop_info()->>'openCards')::int = 1;
  ASSERT owner_get_shop_info()->>'doubleStampDay' IS NULL;
  FOR i IN 3..m LOOP PERFORM owner_issue_stamp(v_card, true, 'phone', NULL); END LOOP;
  ASSERT (SELECT rewards_available = 1 AND current_stamps = 0 FROM loyalty_cards WHERE id = v_card), 'gift at the old number';
  PERFORM owner_update_settings(p_reward_title_ar => 'حاجة تانية');
  ASSERT (SELECT title_ar = 'حصة مجانية' FROM card_rewards WHERE card_id = v_card ORDER BY earned_at LIMIT 1), 'earned gift keeps its name';
  RAISE NOTICE 'card settings ok';
END $$;
-- Closed to strangers
DO $$ BEGIN
  ASSERT NOT has_function_privilege('anon', 'owner_set_logo(text)', 'execute');
  ASSERT NOT has_function_privilege('authenticated', 'walaa_public_extras(uuid)', 'execute');
  ASSERT NOT has_function_privilege('authenticated', 'handle_new_owner()', 'execute');
END $$;
ROLLBACK;
