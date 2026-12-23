-- Checks for the stamp core (0014). Run on a throw-away local database that has every migration:
--   psql -v ON_ERROR_STOP=1 -d <local db> -f tests/sql/stamping.sql
-- Makes its own made-up shop, raises on the first wrong number.
-- Every step is its own transaction on purpose: now() must move between stamps.
\set ON_ERROR_STOP on
\set QUIET on
\pset format unaligned
\pset tuples_only on
\o /dev/null

CREATE TEMP TABLE t_ids (k TEXT PRIMARY KEY, v UUID);
CREATE TEMP TABLE t_last (r JSONB);

CREATE FUNCTION pg_temp.id(p TEXT) RETURNS UUID LANGUAGE sql AS $$ SELECT v FROM t_ids WHERE k = p $$;
CREATE FUNCTION pg_temp.keep(p TEXT, i UUID) RETURNS VOID LANGUAGE sql AS $$
  INSERT INTO t_ids VALUES (p, i) ON CONFLICT (k) DO UPDATE SET v = i $$;
CREATE FUNCTION pg_temp.act_as(p TEXT) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.uid', COALESCE(pg_temp.id(p)::TEXT, ''), false) $$;
CREATE FUNCTION pg_temp.is(what TEXT, got ANYELEMENT, want ANYELEMENT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAILED: % (got %, wanted %)', what, got, want; END IF; END $$;
-- one card: "stamps/needed gifts visits"
CREATE FUNCTION pg_temp.card(p TEXT) RETURNS TEXT LANGUAGE sql AS $$
  SELECT (j->>'currentStamps') || '/' || (j->>'stampsRequired') || ' ' || (j->>'rewardsAvailable') || 'g ' || (j->>'totalVisits') || 'v'
         || CASE WHEN (j->>'rewardsAvailable')::INT <> jsonb_array_length(j->'rewards') THEN ' GIFT ROWS DIFFER' ELSE '' END
         || CASE WHEN (j->>'pending')::BOOLEAN THEN ' pending' ELSE '' END
  FROM (SELECT public.walaa_card_json(lc, bm, c) j FROM public.loyalty_cards lc
        JOIN public.business_memberships bm ON bm.id = lc.membership_id JOIN public.customers c ON c.id = bm.customer_id
        WHERE lc.id = pg_temp.id(p)) x $$;
CREATE FUNCTION pg_temp.stamp(p TEXT) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE r JSONB;
BEGIN
  r := public.owner_issue_stamp(pg_temp.id(p), p_confirm_cooldown => TRUE, p_source => 'phone');
  PERFORM pg_temp.keep('tx', (r->>'transaction_id')::UUID);
  RETURN r;
END $$;
CREATE FUNCTION pg_temp.fresh(p TEXT, phone TEXT) RETURNS VOID LANGUAGE sql AS $$
  SELECT pg_temp.keep(p, (public.owner_add_customer(phone, 'زبون ' || p, FALSE)->>'card_id')::UUID) $$;
CREATE FUNCTION pg_temp.need(n INT) RETURNS VOID LANGUAGE sql AS $$
  UPDATE public.loyalty_programs SET stamps_required = n WHERE business_id = pg_temp.id('shop') $$;

-- A shop, its owner and a cashier --------------------------------------------------
INSERT INTO auth.users (email, raw_user_meta_data) VALUES
  ('core-owner@x.eg', '{"shop_name":"Core test","full_name":"Owner"}');
SELECT pg_temp.keep('owner', id) FROM auth.users WHERE email = 'core-owner@x.eg';
UPDATE public.owner_profiles SET access_expires_at = now() + interval '30 days' WHERE id = pg_temp.id('owner');
SELECT pg_temp.keep('shop', business_id) FROM public.owner_profiles WHERE id = pg_temp.id('owner');
INSERT INTO auth.users (email, raw_user_meta_data, raw_app_meta_data) VALUES ('core-cashier@x.eg', '{"full_name":"Cashier"}', '{"walaa_role":"staff"}');
SELECT pg_temp.keep('cashier', id) FROM auth.users WHERE email = 'core-cashier@x.eg';
SELECT pg_temp.keep('cashier_member', (public.service_add_staff(pg_temp.id('owner'), pg_temp.id('cashier'), NULL, 'Cashier', 'cashier', NULL)->>'id')::UUID);
UPDATE public.loyalty_programs SET stamps_required = 5, reward_title = 'Haircut', reward_title_ar = 'حلاقة', stamp_cooldown_minutes = 10
WHERE business_id = pg_temp.id('shop');
SELECT pg_temp.act_as('owner');

-- 1. Plain counting, the fifth stamp gives the gift ---------------------------------
SELECT pg_temp.fresh('a', '+201000009001');
SELECT pg_temp.is('new card is empty', pg_temp.card('a'), '0/5 0g 0v');
SELECT pg_temp.stamp('a'); SELECT pg_temp.stamp('a'); SELECT pg_temp.stamp('a'); SELECT pg_temp.stamp('a');
SELECT pg_temp.is('four stamps', pg_temp.card('a'), '4/5 0g 4v');
SELECT pg_temp.is('fifth says gift', pg_temp.stamp('a')->>'reward_title_ar', 'حلاقة');
SELECT pg_temp.is('fifth stamp', pg_temp.card('a'), '0/5 1g 5v');

-- 2. The gift keeps its name after the shop changes it (35) -------------------------
UPDATE public.loyalty_programs SET reward_title = 'Beard', reward_title_ar = 'دقن' WHERE business_id = pg_temp.id('shop');
SELECT pg_temp.is('gift keeps its name', (SELECT title_ar FROM public.card_rewards WHERE card_id = pg_temp.id('a')), 'حلاقة');
INSERT INTO t_last SELECT public.owner_redeem_reward(pg_temp.id('a'));
SELECT pg_temp.is('handed out by its old name', (SELECT r->>'reward_title_ar' FROM t_last), 'حلاقة');
SELECT pg_temp.is('gift gone', pg_temp.card('a'), '0/5 0g 5v');
SELECT pg_temp.is('nothing left to redeem', public.owner_redeem_reward(pg_temp.id('a'))->>'code', 'NO_GIFT');

-- 3. Undo of a handed-out gift ------------------------------------------------------
SELECT pg_temp.is('undo redeem', public.owner_undo_transaction((SELECT (r->>'transaction_id')::UUID FROM t_last))->>'ok', 'true');
SELECT pg_temp.is('gift is back', pg_temp.card('a'), '0/5 1g 5v');
SELECT pg_temp.is('taken-out total back', (SELECT total_rewards_redeemed FROM public.loyalty_cards WHERE id = pg_temp.id('a')), 0);
SELECT pg_temp.is('undo twice', public.owner_undo_transaction((SELECT (r->>'transaction_id')::UUID FROM t_last))->>'code', 'ALREADY_UNDONE');

-- 4. Undo of the stamp that finished the card ---------------------------------------
SELECT pg_temp.is('undo the fifth', public.owner_undo_transaction(pg_temp.id('tx'))->>'current_stamps', '4');
SELECT pg_temp.is('back to four', pg_temp.card('a'), '4/5 0g 4v');
SELECT pg_temp.stamp('a');
SELECT public.owner_redeem_reward(pg_temp.id('a'));
SELECT pg_temp.is('gift already taken', public.owner_undo_transaction(pg_temp.id('tx'))->>'code', 'GIFT_TAKEN');
SELECT pg_temp.is('nothing changed', pg_temp.card('a'), '0/5 0g 5v');

-- 5. Undo an earlier stamp after the card was finished ------------------------------
SELECT pg_temp.fresh('b', '+201000009002');
SELECT pg_temp.stamp('b'); SELECT pg_temp.keep('early', pg_temp.id('tx'));
SELECT pg_temp.stamp('b'); SELECT pg_temp.stamp('b'); SELECT pg_temp.stamp('b'); SELECT pg_temp.stamp('b');
SELECT pg_temp.is('finished', pg_temp.card('b'), '0/5 1g 5v');
SELECT public.owner_undo_transaction(pg_temp.id('early'));
SELECT pg_temp.is('one short again', pg_temp.card('b'), '4/5 0g 4v');

-- 6. The number of stamps changes in the middle of a card (34) ----------------------
SELECT pg_temp.need(3);
SELECT pg_temp.is('started card keeps 5', pg_temp.card('b'), '4/5 0g 4v');
SELECT pg_temp.stamp('b');
SELECT pg_temp.is('finishes at 5, next card needs 3', pg_temp.card('b'), '0/3 1g 5v');
SELECT pg_temp.stamp('b'); SELECT pg_temp.need(8);
SELECT pg_temp.is('raising does not touch it either', pg_temp.card('b'), '1/3 1g 6v');
SELECT pg_temp.stamp('b'); SELECT pg_temp.stamp('b');
SELECT pg_temp.is('second gift at 3', pg_temp.card('b'), '0/8 2g 8v');
SELECT public.owner_undo_transaction(pg_temp.id('tx'));
SELECT pg_temp.is('undo reopens the card with its 3', pg_temp.card('b'), '2/3 1g 7v');
SELECT pg_temp.need(5);

-- 7. Double-stamp day, with the extra stamp carried over (63) -----------------------
SELECT pg_temp.fresh('d', '+201000009004');
SELECT pg_temp.stamp('d'); SELECT pg_temp.stamp('d'); SELECT pg_temp.stamp('d'); SELECT pg_temp.stamp('d');
UPDATE public.businesses SET double_stamp_day = EXTRACT(DOW FROM now() AT TIME ZONE 'Africa/Cairo')::INT WHERE id = pg_temp.id('shop');
SELECT pg_temp.is('double says 2', pg_temp.stamp('d')->>'delta', '2');
SELECT pg_temp.is('4 + 2 = gift and 1', pg_temp.card('d'), '1/5 1g 5v');
SELECT public.owner_undo_transaction(pg_temp.id('tx'));
SELECT pg_temp.is('undo a double', pg_temp.card('d'), '4/5 0g 4v');
UPDATE public.businesses SET double_stamp_day = (EXTRACT(DOW FROM now() AT TIME ZONE 'Africa/Cairo')::INT + 1) % 7 WHERE id = pg_temp.id('shop');
SELECT pg_temp.is('other days are single', pg_temp.stamp('d')->>'delta', '1');
UPDATE public.businesses SET double_stamp_day = NULL WHERE id = pg_temp.id('shop');

-- 8. Too soon (70) ------------------------------------------------------------------
SELECT pg_temp.fresh('e', '+201000009005');
SELECT pg_temp.is('first is free to go', public.owner_issue_stamp(pg_temp.id('e'))->>'cooldown_overridden', 'false');
TRUNCATE t_last; INSERT INTO t_last SELECT public.owner_issue_stamp(pg_temp.id('e'));
SELECT pg_temp.is('second asks', (SELECT r->>'code' FROM t_last), 'COOLDOWN');
SELECT pg_temp.is('minutes left', (SELECT (r->>'minutes_left')::INT BETWEEN 9 AND 10 AND r ? 'last_stamp_at' FROM t_last), true);
SELECT pg_temp.is('nothing added', pg_temp.card('e'), '1/5 0g 1v');
SELECT pg_temp.is('sure', public.owner_issue_stamp(pg_temp.id('e'), p_confirm_cooldown => TRUE)->>'cooldown_overridden', 'true');
SELECT pg_temp.is('the older app still stamps', public.owner_issue_stamp(pg_temp.id('e'), TRUE, 'phone', NULL)->>'ok', 'true');
SELECT pg_temp.is('both marked, with who', (SELECT count(*)::INT FROM public.stamp_transactions
  WHERE card_id = pg_temp.id('e') AND cooldown_overridden AND performed_by_member_id IS NOT NULL), 2);
UPDATE public.stamp_transactions SET created_at = created_at - interval '11 minutes' WHERE card_id = pg_temp.id('e');
SELECT pg_temp.is('after the wait it does not ask', public.owner_issue_stamp(pg_temp.id('e'))->>'cooldown_overridden', 'false');
SELECT public.owner_undo_transaction((SELECT id FROM public.stamp_transactions WHERE card_id = pg_temp.id('e') ORDER BY created_at DESC LIMIT 1));
SELECT pg_temp.is('an undone stamp does not hold the next one', public.owner_issue_stamp(pg_temp.id('e'))->>'ok', 'true');

-- 9. The same request twice stamps once ---------------------------------------------
SELECT pg_temp.fresh('f', '+201000009006');
SELECT public.owner_issue_stamp(pg_temp.id('f'), p_request_id => 'req-1');
SELECT pg_temp.is('repeat', public.owner_issue_stamp(pg_temp.id('f'), p_request_id => 'req-1')->>'repeated', 'true');
SELECT pg_temp.is('one stamp', pg_temp.card('f'), '1/5 0g 1v');

-- 10. Last visit goes back with the undone stamp ------------------------------------
UPDATE public.stamp_transactions SET created_at = now() - interval '6 days' WHERE card_id = pg_temp.id('f');
UPDATE public.business_memberships SET last_visit_at = now() - interval '6 days' WHERE id = (SELECT membership_id FROM public.loyalty_cards WHERE id = pg_temp.id('f'));
SELECT pg_temp.stamp('f'); SELECT public.owner_undo_transaction(pg_temp.id('tx'));
SELECT pg_temp.is('last visit is 6 days ago', (SELECT (now()::DATE - last_visit_at::DATE) FROM public.business_memberships bm
  JOIN public.loyalty_cards lc ON lc.membership_id = bm.id WHERE lc.id = pg_temp.id('f')), 6);

-- 11. Free first stamp (104) and waiting cards ---------------------------------------
UPDATE public.businesses SET first_stamp_gift = TRUE WHERE id = pg_temp.id('shop');
SELECT pg_temp.fresh('g', '+201000009007');
UPDATE public.business_memberships SET pending = TRUE WHERE id = (SELECT membership_id FROM public.loyalty_cards WHERE id = pg_temp.id('g'));
SELECT pg_temp.is('starts with one, not a visit', pg_temp.card('g'), '1/5 0g 0v pending');
SELECT pg_temp.is('given once only', public.walaa_first_stamp_gift(pg_temp.id('g')), false);
SELECT pg_temp.is('no wait after the free stamp', public.owner_issue_stamp(pg_temp.id('g'))->>'ok', 'true');
SELECT pg_temp.is('real stamp opens it', pg_temp.card('g'), '2/5 0g 1v');
SELECT public.owner_undo_transaction((SELECT id FROM public.stamp_transactions WHERE card_id = pg_temp.id('g') AND source = 'staff'));
SELECT pg_temp.is('undo makes it wait again', pg_temp.card('g'), '1/5 0g 0v pending');
UPDATE public.businesses SET first_stamp_gift = FALSE WHERE id = pg_temp.id('shop');

-- 12. A friend's first stamp pays the sender once (105) ------------------------------
UPDATE public.businesses SET referral_enabled = TRUE WHERE id = pg_temp.id('shop');
SELECT pg_temp.fresh('sender', '+201000009008'); SELECT pg_temp.fresh('friend', '+201000009009');
UPDATE public.business_memberships SET referred_by_membership_id = (SELECT membership_id FROM public.loyalty_cards WHERE id = pg_temp.id('sender'))
WHERE id = (SELECT membership_id FROM public.loyalty_cards WHERE id = pg_temp.id('friend'));
SELECT pg_temp.is('not before the friend comes', pg_temp.card('sender'), '0/5 0g 0v');
SELECT pg_temp.stamp('friend');
SELECT pg_temp.is('sender got one, not a visit', pg_temp.card('sender'), '1/5 0g 0v');
SELECT public.owner_undo_transaction(pg_temp.id('tx'));
SELECT pg_temp.is('undone together', pg_temp.card('sender'), '0/5 0g 0v');
SELECT pg_temp.stamp('friend'); SELECT pg_temp.stamp('friend'); SELECT pg_temp.stamp('friend');
SELECT pg_temp.is('once only', pg_temp.card('sender'), '1/5 0g 0v');

-- 13. Adding at the counter ----------------------------------------------------------
SELECT pg_temp.act_as('cashier');
TRUNCATE t_last; INSERT INTO t_last SELECT public.owner_add_customer('+201000009010', 'منى', TRUE);
SELECT pg_temp.is('cashier adds and stamps', (SELECT (r->>'ok') || ' ' || (r->>'current_stamps') || ' ' || (r->'card'->>'customerName') FROM t_last), 'true 1 منى');
SELECT pg_temp.keep('m', (SELECT (r->>'card_id')::UUID FROM t_last));
SELECT pg_temp.is('same number comes back with its card', public.owner_add_customer('+201000009010', 'x', TRUE)->>'card_id', pg_temp.id('m')::TEXT);
SELECT pg_temp.is('and no extra stamp', pg_temp.card('m'), '1/5 0g 1v');
UPDATE public.business_memberships SET hidden_at = now(), note = 'سر' WHERE id = (SELECT membership_id FROM public.loyalty_cards WHERE id = pg_temp.id('m'));
SELECT pg_temp.is('hidden is not found', public.owner_search_cards('9010')->>'total', '0');
SELECT pg_temp.is('hidden comes back when added', public.owner_add_customer('+201000009010', NULL, TRUE)->>'current_stamps', '2');

-- 14. Searching (73) -----------------------------------------------------------------
SELECT pg_temp.is('4 digits: end only', public.owner_search_cards('0100')->>'total', '0');
SELECT pg_temp.is('4 digits', public.owner_search_cards('٩٠١٠')->>'total', '1');
SELECT pg_temp.is('more digits: anywhere', (public.owner_search_cards('01000009')->>'total')::INT > 5, true);
SELECT pg_temp.is('names', public.owner_search_cards('مني')->>'total', '1');
SELECT pg_temp.is('cashier gets no list', public.owner_search_cards('')->>'total', '0');
SELECT pg_temp.is('cashier cannot read the note', public.owner_search_cards('9010')->'cards'->0 ? 'note', false);

-- 15. Who may undo what ---------------------------------------------------------------
SELECT pg_temp.is('ten minutes for the cashier', public.owner_undo_transaction((SELECT id FROM public.stamp_transactions WHERE card_id = pg_temp.id('e') ORDER BY created_at LIMIT 1))->>'code', 'TOO_LATE');
SELECT pg_temp.is('my day', (public.staff_my_day()->>'count')::INT, 2);
SELECT pg_temp.act_as('owner');
SELECT pg_temp.is('any time for the owner', public.owner_undo_transaction((SELECT id FROM public.stamp_transactions WHERE card_id = pg_temp.id('e') ORDER BY created_at LIMIT 1))->>'ok', 'true');
INSERT INTO auth.users (email, raw_user_meta_data) VALUES ('core-other@x.eg', '{"shop_name":"Other","full_name":"Other"}');
SELECT pg_temp.keep('other', id) FROM auth.users WHERE email = 'core-other@x.eg';
UPDATE public.owner_profiles SET access_expires_at = now() + interval '30 days' WHERE id = pg_temp.id('other');
SELECT pg_temp.act_as('other');
SELECT pg_temp.is('another shop finds nothing', public.owner_undo_transaction(pg_temp.id('tx'))->>'code', 'NOT_FOUND');
SELECT pg_temp.is('another shop: scan', public.staff_scan_stamp((SELECT stamp_code FROM public.loyalty_cards WHERE id = pg_temp.id('a')))->>'code', 'OTHER_SHOP');

-- 16. The counter code, and scanning --------------------------------------------------
SELECT pg_temp.act_as('owner');
SELECT pg_temp.fresh('h', '+201000009011');
TRUNCATE t_last; INSERT INTO t_last SELECT public.owner_create_stamp_token();
SELECT pg_temp.act_as('nobody');
SELECT pg_temp.is('customer claims', public.public_claim_stamp_token((SELECT r->>'token' FROM t_last), (SELECT qr_token FROM public.loyalty_cards WHERE id = pg_temp.id('h')))->>'currentStamps', '1');
SELECT pg_temp.act_as('owner');
SELECT pg_temp.is('the counter sees it', (SELECT x->>'used' || ' ' || (x->>'currentStamps') || ' ' || (x->>'transactionId' IS NOT NULL)::TEXT
  FROM public.owner_get_stamp_token_status((SELECT r->>'token' FROM t_last)) x), 'true 1 true');
SELECT pg_temp.is('scan right after asks', public.staff_scan_stamp('walaa:card:' || (SELECT stamp_code FROM public.loyalty_cards WHERE id = pg_temp.id('h')))->>'code', 'COOLDOWN');
SELECT pg_temp.is('scan, sure', public.staff_scan_stamp((SELECT stamp_code FROM public.loyalty_cards WHERE id = pg_temp.id('h')), NULL, TRUE)->'card'->>'currentStamps', '2');
SELECT pg_temp.is('logged as a scan', (SELECT source FROM public.stamp_transactions WHERE card_id = pg_temp.id('h') ORDER BY created_at DESC LIMIT 1), 'staff_scan');

-- 17. Stamps per service: a balance that buys gifts -----------------------------------
UPDATE public.owner_profiles SET plan_id = 'pro' WHERE id = pg_temp.id('owner');
SELECT public.owner_save_catalog('[{"name":"Wash","stamps":3},{"name":"Colour","stamps":7}]', '[{"title":"Mask","cost":8}]');
SELECT public.owner_set_feature('service_stamps', TRUE);
SELECT pg_temp.fresh('s', '+201000009012');
SELECT pg_temp.is('must pick first', public.owner_issue_stamp(pg_temp.id('s'))->>'code', 'PICK_SERVICE');
TRUNCATE t_last; INSERT INTO t_last SELECT public.owner_issue_stamp(pg_temp.id('s'), p_services =>
  (SELECT jsonb_agg(jsonb_build_object('id', id, 'qty', 1)) FROM public.shop_services WHERE business_id = pg_temp.id('shop')));
SELECT pg_temp.is('3 + 7 reaches the gift', (SELECT r->>'current_stamps' || ' ' || (r->>'gift') FROM t_last), '10 Mask');
INSERT INTO t_last SELECT public.owner_redeem_gift(pg_temp.id('s'), (SELECT id FROM public.shop_gifts WHERE business_id = pg_temp.id('shop')));
SELECT pg_temp.is('paid with stamps', (SELECT current_stamps FROM public.loyalty_cards WHERE id = pg_temp.id('s')), 2);
SELECT pg_temp.is('stamps already spent', public.owner_undo_transaction((SELECT id FROM public.stamp_transactions WHERE card_id = pg_temp.id('s') AND type = 'stamp_add'))->>'code', 'GIFT_TAKEN');
SELECT public.owner_undo_transaction((SELECT id FROM public.stamp_transactions WHERE card_id = pg_temp.id('s') AND type = 'reward_redeem'));
SELECT pg_temp.is('stamps back', (SELECT current_stamps FROM public.loyalty_cards WHERE id = pg_temp.id('s')), 10);

-- One card by its id; a shop with no gift written takes nobody
SELECT pg_temp.is('card by id', public.staff_get_card(pg_temp.id('s'))->'card'->>'id', pg_temp.id('s')::text);
SELECT pg_temp.is('not another card', public.staff_get_card(gen_random_uuid())->>'code', 'CARD_NOT_FOUND');

\o
\echo stamping: all good
