-- Checks for joining a shop and getting a card back on a new phone (0015). Run on a throw-away local database:
--   psql -v ON_ERROR_STOP=1 -d <local db> -f tests/sql/joining.sql
-- Makes its own made-up shops, raises on the first wrong answer.
-- Every step is its own transaction on purpose: now() must move between stamps.
\set ON_ERROR_STOP on
\set QUIET on
\pset format unaligned
\pset tuples_only on
\o /dev/null

CREATE TEMP TABLE t (k TEXT PRIMARY KEY, v TEXT);
GRANT ALL ON t TO anon, authenticated;
CREATE FUNCTION pg_temp.g(p TEXT) RETURNS TEXT LANGUAGE sql AS $$ SELECT v FROM t WHERE k = p $$;
CREATE FUNCTION pg_temp.put(p TEXT, x TEXT) RETURNS VOID LANGUAGE sql AS $$
  INSERT INTO t VALUES (p, x) ON CONFLICT (k) DO UPDATE SET v = x $$;
CREATE FUNCTION pg_temp.is(what TEXT, got TEXT, want TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAILED: % (got %, wanted %)', what, got, want; END IF; END $$;
CREATE FUNCTION pg_temp.act_as(p TEXT) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.uid', COALESCE(pg_temp.g(p), ''), false) $$;
CREATE FUNCTION pg_temp.join_as(shop TEXT, phone TEXT, who TEXT, code TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE sql AS $$
  SELECT public.public_enroll_customer(pg_temp.g(shop), phone, who, code) $$;
CREATE FUNCTION pg_temp.card(tok TEXT, field TEXT) RETURNS TEXT LANGUAGE sql AS $$
  SELECT COALESCE(j->'card'->>field, j->>'error') FROM (SELECT public.public_get_card_by_token(tok) j) x $$;
CREATE FUNCTION pg_temp.new_code(who TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN PERFORM pg_temp.act_as(who); RETURN public.owner_create_stamp_token()->>'token'; END $$;

INSERT INTO auth.users (email, raw_user_meta_data) VALUES
  ('join-a@x.eg', '{"shop_name":"Join A","full_name":"A","category":"cafe"}'),
  ('join-b@x.eg', '{"shop_name":"Join B","full_name":"B","category":"cafe"}');
SELECT pg_temp.put('a', id::TEXT) FROM auth.users WHERE email = 'join-a@x.eg';
SELECT pg_temp.put('b', id::TEXT) FROM auth.users WHERE email = 'join-b@x.eg';
SELECT pg_temp.put('shop-' || k, b.slug), pg_temp.put('biz-' || k, b.id::TEXT)
FROM (VALUES ('a'), ('b')) x(k) JOIN public.owner_profiles op ON op.id::TEXT = pg_temp.g(k) JOIN public.businesses b ON b.id = op.business_id;

-- 89: never activated, then expired, then running
SELECT pg_temp.is('new shop takes no cards', public.public_get_shop(pg_temp.g('shop-a'))->'business'->>'takesCards', 'false');
SELECT pg_temp.is('new shop refuses', pg_temp.join_as('shop-a', '+201000000901', 'x')->>'code', 'SHOP_NOT_ACTIVE');
UPDATE public.owner_profiles SET access_expires_at = now() - interval '1 minute' WHERE id::TEXT = pg_temp.g('a');
SELECT pg_temp.is('ended shop refuses', pg_temp.join_as('shop-a', '+201000000901', 'x')->>'code', 'SHOP_NOT_ACTIVE');
SELECT pg_temp.is('nobody was saved', count(*)::TEXT, '0') FROM public.customers WHERE phone_e164 = '+201000000901';
UPDATE public.owner_profiles SET access_expires_at = now() + interval '30 days' WHERE id::TEXT IN (pg_temp.g('a'), pg_temp.g('b'));
UPDATE public.loyalty_programs SET reward_title_ar = '' WHERE business_id::TEXT = pg_temp.g('biz-a');
SELECT pg_temp.is('no gift written', pg_temp.join_as('shop-a', '+201000000901', 'x')->>'code', 'GIFT_NOT_SET');
SELECT pg_temp.is('no gift: closed page', public.public_get_shop(pg_temp.g('shop-a'))->'business'->>'takesCards', 'false');
UPDATE public.loyalty_programs SET reward_title_ar = 'قهوة', stamps_required = 5 WHERE business_id::TEXT = pg_temp.g('biz-a');
SELECT pg_temp.is('running shop', public.public_get_shop(pg_temp.g('shop-a'))->'business'->>'takesCards', 'true');

-- 87: from the poster the card waits, and a waiting number can be taken again by its owner
SELECT pg_temp.put('t1', pg_temp.join_as('shop-a', '+201000000901', 'غريب')->>'qrToken');
SELECT pg_temp.is('waits', pg_temp.card(pg_temp.g('t1'), 'pending'), 'true');
SELECT pg_temp.put('t2', pg_temp.join_as('shop-a', '+201000000901', 'منى')->>'qrToken');
SELECT pg_temp.is('first phone lost it', pg_temp.card(pg_temp.g('t1'), 'pending'), 'NOT_FOUND');
SELECT pg_temp.is('second has it', pg_temp.card(pg_temp.g('t2'), 'customerName'), 'منى');
SELECT pg_temp.put('c1', pg_temp.new_code('a'));
SELECT pg_temp.is('stamped', public.public_claim_stamp_token(pg_temp.g('c1'), pg_temp.g('t2'))->>'ok', 'true');
SELECT pg_temp.is('not waiting now', pg_temp.card(pg_temp.g('t2'), 'pending'), 'false');
SELECT pg_temp.is('safe now', pg_temp.join_as('shop-a', '+201000000901', 'غريب')->>'code', 'EXISTING_NEEDS_RECOVERY');
-- never stamped in 30 days: gone; a stamped one stays
SELECT pg_temp.put('t3', pg_temp.join_as('shop-a', '+201000000902', 'x')->>'qrToken');
UPDATE public.business_memberships SET created_at = created_at - interval '31 days' WHERE business_id::TEXT = pg_temp.g('biz-a');
SELECT public.walaa_clean_pending_cards();
SELECT pg_temp.is('unused card removed', pg_temp.card(pg_temp.g('t3'), 'pending'), 'NOT_FOUND');
SELECT pg_temp.is('its number removed', count(*)::TEXT, '0') FROM public.customers WHERE phone_e164 = '+201000000902';
SELECT pg_temp.is('used card stays', pg_temp.card(pg_temp.g('t2'), 'currentStamps'), '1');

-- 88: each shop keeps the name written there
SELECT pg_temp.put('t4', pg_temp.join_as('shop-b', '+201000000901', 'أم أحمد')->>'qrToken');
SELECT pg_temp.is('name in b', pg_temp.card(pg_temp.g('t4'), 'customerName'), 'أم أحمد');
SELECT pg_temp.is('name in a', pg_temp.card(pg_temp.g('t2'), 'customerName'), 'منى');
UPDATE public.customers SET full_name = 'من محل تاني' WHERE phone_e164 = '+201000000901';
INSERT INTO public.notification_logs (business_id, customer_id, membership_id, kind, channel, status, title, body)
SELECT lc.business_id, bm.customer_id, bm.id, 'inactivity_reminder', 'whatsapp', 'sent', 'x', 'x'
FROM public.loyalty_cards lc JOIN public.business_memberships bm ON bm.id = lc.membership_id WHERE lc.qr_token = pg_temp.g('t2');
SELECT pg_temp.act_as('a');
SELECT pg_temp.is('no name from elsewhere in the dashboard', (public.owner_get_workspace()::TEXT LIKE '%من محل تاني%')::TEXT, 'false');
SELECT pg_temp.is('own name is there', (public.owner_get_workspace()::TEXT LIKE '%منى%')::TEXT, 'true');

-- 104: first stamp is a gift
UPDATE public.businesses SET first_stamp_gift = TRUE WHERE id::TEXT = pg_temp.g('biz-a');
SELECT pg_temp.put('t5', pg_temp.join_as('shop-a', '+201000000903', 'هدية')->>'qrToken');
SELECT pg_temp.is('starts with one', pg_temp.card(pg_temp.g('t5'), 'currentStamps') || pg_temp.card(pg_temp.g('t5'), 'pending'), '1true');
SELECT pg_temp.put('c2', pg_temp.new_code('a'));
SELECT pg_temp.put('t6', pg_temp.join_as('shop-a', '+201000000904', 'هدية', pg_temp.g('c2'))->>'qrToken');
SELECT pg_temp.is('counter code adds to it', pg_temp.card(pg_temp.g('t6'), 'currentStamps') || pg_temp.card(pg_temp.g('t6'), 'pending'), '2false');
UPDATE public.businesses SET first_stamp_gift = FALSE WHERE id::TEXT = pg_temp.g('biz-a');

-- 86: a new phone. Only with a live code of this shop, only that cashier answers, the old link dies.
UPDATE public.stamp_transactions SET created_at = created_at - interval '2 days' WHERE business_id::TEXT = pg_temp.g('biz-a');
SELECT pg_temp.is('no code, no question', public.public_request_recovery(pg_temp.g('shop-a'), '+201000000901', 'x')->>'code', 'NEEDS_LIVE_CODE');
SELECT pg_temp.put('cb', pg_temp.new_code('b'));
SELECT pg_temp.is('another shop''s code', public.public_request_recovery(pg_temp.g('shop-a'), '+201000000901', pg_temp.g('cb'))->>'code', 'NEEDS_LIVE_CODE');
SELECT pg_temp.put('c3', pg_temp.new_code('a'));
SELECT pg_temp.is('held', public.public_hold_stamp_token(pg_temp.g('shop-a'), pg_temp.g('c3'))->>'ok', 'true');
UPDATE public.stamp_qr_tokens SET expires_at = now() - interval '1 second' WHERE token = pg_temp.g('c3');
SELECT pg_temp.is('can ask', pg_temp.join_as('shop-a', '+201000000901', NULL, pg_temp.g('c3'))->>'canAskCashier', 'true');
SELECT pg_temp.put('q', public.public_request_recovery(pg_temp.g('shop-a'), '+201000000901', pg_temp.g('c3'))->>'request');
SELECT pg_temp.is('waiting', public.public_check_recovery(pg_temp.g('q'))->>'status', 'waiting');
SELECT pg_temp.is('nothing given away', public.public_check_recovery(pg_temp.g('q'))->>'qrToken', NULL);
SELECT pg_temp.act_as('a');
SELECT pg_temp.is('counter sees the question', public.owner_get_stamp_token_status(pg_temp.g('c3'))->'question'->>'phoneLast4', '0901');
SELECT pg_temp.is('and that it is held', public.owner_get_stamp_token_status(pg_temp.g('c3'))->>'held', 'true');
SELECT pg_temp.put('qid', public.owner_list_recovery_requests()->0->>'id');
SELECT pg_temp.act_as('b');
SELECT pg_temp.is('another owner can''t answer', public.owner_answer_recovery(pg_temp.g('qid')::UUID, TRUE)->>'code', 'NOT_FOUND');
SELECT pg_temp.act_as('a');
SELECT pg_temp.is('yes', public.owner_answer_recovery(pg_temp.g('qid')::UUID, TRUE)->>'stamped', 'true');
SELECT pg_temp.is('only once', public.owner_answer_recovery(pg_temp.g('qid')::UUID, TRUE)->>'code', 'ALREADY_ANSWERED');
SELECT pg_temp.put('t7', public.public_check_recovery(pg_temp.g('q'))->>'qrToken');
SELECT pg_temp.is('old card, plus this visit', pg_temp.card(pg_temp.g('t7'), 'currentStamps'), '2');
SELECT pg_temp.is('old link is dead', pg_temp.card(pg_temp.g('t2'), 'currentStamps'), 'NOT_FOUND');
SELECT pg_temp.is('the code was used', public.owner_get_stamp_token_status(pg_temp.g('c3'))->>'used', 'true');
-- a no gives nothing, and a second yes soon after gives no second stamp
SELECT pg_temp.put('c4', pg_temp.new_code('a'));
SELECT pg_temp.put('q', public.public_request_recovery(pg_temp.g('shop-a'), '+201000000901', pg_temp.g('c4'))->>'request');
SELECT public.owner_answer_recovery((public.owner_list_recovery_requests()->0->>'id')::UUID, FALSE);
SELECT pg_temp.is('no', public.public_check_recovery(pg_temp.g('q'))->>'status', 'denied');
SELECT pg_temp.is('card untouched', pg_temp.card(pg_temp.g('t7'), 'currentStamps'), '2');
SELECT pg_temp.put('c5', pg_temp.new_code('a'));
SELECT pg_temp.put('q', public.public_request_recovery(pg_temp.g('shop-a'), '+201000000901', pg_temp.g('c5'))->>'request');
SELECT pg_temp.is('yes without a stamp', public.owner_answer_recovery((public.owner_list_recovery_requests()->0->>'id')::UUID, TRUE)->>'stamped', 'false');
SELECT pg_temp.is('still two', pg_temp.card(public.public_check_recovery(pg_temp.g('q'))->>'qrToken', 'currentStamps'), '2');

-- 116: an older address still joins the same shop
INSERT INTO public.business_slug_aliases (slug, business_id) VALUES ('join-old-address', pg_temp.g('biz-a')::UUID);
SELECT pg_temp.is('old address', public.public_get_shop('join-old-address')->'business'->>'slug', pg_temp.g('shop-a'));
SELECT pg_temp.is('old address listed', public.public_get_shop(pg_temp.g('shop-a'))->'business'->'oldSlugs'->>0, 'join-old-address');
SELECT pg_temp.is('joins', public.public_enroll_customer('join-old-address', '+201000000905')->>'ok', 'true');

-- Who may call what
SELECT pg_temp.is('customers can''t answer', has_function_privilege('anon', f, 'execute')::TEXT, 'false')
FROM unnest(ARRAY['public.owner_answer_recovery(uuid,boolean)', 'public.owner_list_recovery_requests()',
                  'public.owner_get_stamp_token_status(text)', 'public.owner_get_workspace(timestamptz)']) f;
SELECT pg_temp.is('customers can call', has_function_privilege('anon', f, 'execute')::TEXT, 'true')
FROM unnest(ARRAY['public.public_get_shop(text)', 'public.public_request_recovery(text,text,text)',
                  'public.public_check_recovery(text)', 'public.public_hold_stamp_token(text,text)']) f;
\o
\echo joining: all checks passed
