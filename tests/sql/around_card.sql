-- Checks for what sits around the customer's card (0015): alerts, history, name, deleting, bringing a friend.
-- Run on a throw-away local database:
--   psql -v ON_ERROR_STOP=1 -d <local db> -f tests/sql/around_card.sql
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
  ('card-a@x.eg', '{"shop_name":"Card A","full_name":"A","category":"cafe"}'),
  ('card-b@x.eg', '{"shop_name":"Card B","full_name":"B","category":"cafe"}');
SELECT pg_temp.put('a', id::TEXT) FROM auth.users WHERE email = 'card-a@x.eg';
SELECT pg_temp.put('b', id::TEXT) FROM auth.users WHERE email = 'card-b@x.eg';
SELECT pg_temp.put('shop-' || k, b.slug), pg_temp.put('biz-' || k, b.id::TEXT)
FROM (VALUES ('a'), ('b')) x(k) JOIN public.owner_profiles op ON op.id::TEXT = pg_temp.g(k) JOIN public.businesses b ON b.id = op.business_id;

UPDATE public.owner_profiles SET access_expires_at = now() + interval '30 days' WHERE id::TEXT IN (pg_temp.g('a'), pg_temp.g('b'));
UPDATE public.loyalty_programs SET stamps_required = 5, reward_title = 'Coffee', reward_title_ar = 'قهوة', is_active = TRUE
WHERE business_id::TEXT IN (pg_temp.g('biz-a'), pg_temp.g('biz-b'));

CREATE FUNCTION pg_temp.stamp(who TEXT, tok TEXT) RETURNS JSONB LANGUAGE plpgsql AS $$
BEGIN PERFORM pg_temp.act_as(who);
  RETURN public.owner_issue_stamp((SELECT id FROM public.loyalty_cards WHERE qr_token = tok), TRUE, 'phone', NULL); END $$;
CREATE FUNCTION pg_temp.mem(tok TEXT) RETURNS UUID LANGUAGE sql AS $$ SELECT membership_id FROM public.loyalty_cards WHERE qr_token = tok $$;
CREATE FUNCTION pg_temp.subs(tok TEXT) RETURNS TEXT LANGUAGE sql AS $$
  SELECT count(*)::TEXT FROM public.push_subscriptions WHERE membership_id = pg_temp.mem(tok) AND is_active $$;

-- One phone number, a card in each shop
SELECT pg_temp.put('ca', pg_temp.join_as('shop-a', '+201000000801', 'Mona Said')->>'qrToken');
SELECT pg_temp.put('cb', pg_temp.join_as('shop-b', '+201000000801', 'Mona S')->>'qrToken');
SELECT pg_temp.stamp('a', pg_temp.g('ca'));
SELECT pg_temp.stamp('b', pg_temp.g('cb'));

-- 91: the same phone gets alerts from both; turning one off leaves the other
SELECT pg_temp.is('save ' || k, public.public_save_push_subscription(pg_temp.g(k), 'https://push.example/one', repeat('k', 60), repeat('a', 22))->>'ok', 'true') FROM (VALUES ('ca'), ('cb')) x(k);
SELECT pg_temp.is('first card kept its alerts', pg_temp.subs(pg_temp.g('ca')) || pg_temp.subs(pg_temp.g('cb')), '11');
SELECT pg_temp.is('card says so', pg_temp.card(pg_temp.g('ca'), 'hasPush'), 'true');
SELECT pg_temp.stamp('a', pg_temp.g('ca'));
SELECT pg_temp.stamp('b', pg_temp.g('cb'));
SELECT pg_temp.put('batch', public.push_claim_batch(100)::TEXT);
SELECT pg_temp.is('two shops, two tags', count(DISTINCT m->>'tag')::TEXT || count(DISTINCT m->>'kind')::TEXT, '21')
FROM jsonb_array_elements(pg_temp.g('batch')::jsonb) m WHERE m->'subscriptions'->0->>'endpoint' = 'https://push.example/one';
SELECT public.public_remove_push_subscription(pg_temp.g('ca'), 'https://push.example/one');
SELECT pg_temp.is('only one switched off', pg_temp.subs(pg_temp.g('ca')) || pg_temp.subs(pg_temp.g('cb')), '01');

-- 98: visits, an undone one left out, a gift with its name
SELECT pg_temp.stamp('a', pg_temp.g('ca')) FROM generate_series(1, 3);
SELECT pg_temp.act_as('a');
SELECT public.owner_redeem_reward((SELECT id FROM public.loyalty_cards WHERE qr_token = pg_temp.g('ca')));
SELECT pg_temp.is('history', (SELECT string_agg(k || ':' || c, ',' ORDER BY k) FROM (SELECT h->>'kind' k, count(*) c FROM jsonb_array_elements(public.public_get_card_history(pg_temp.g('ca'))) h GROUP BY 1) x), 'gift:1,visit:5');
SELECT pg_temp.is('gift name', (SELECT h->>'titleAr' FROM jsonb_array_elements(public.public_get_card_history(pg_temp.g('ca'))) h WHERE h->>'kind' = 'gift'), 'قهوة');
SELECT pg_temp.is('unknown card has no history', public.public_get_card_history(repeat('0', 32))::TEXT, '[]');

-- 101: the name changes in one shop only
SELECT pg_temp.is('new name', public.public_update_my_name(pg_temp.g('ca'), '  Mona Ali ')->>'name', 'Mona Ali');
SELECT pg_temp.is('here', pg_temp.card(pg_temp.g('ca'), 'customerName'), 'Mona Ali');
SELECT pg_temp.is('not there', pg_temp.card(pg_temp.g('cb'), 'customerName'), 'Mona S');
SELECT pg_temp.is('empty name', public.public_update_my_name(pg_temp.g('ca'), '  ')->>'code', 'NAME_REQUIRED');

-- 105: off, then on
SELECT pg_temp.is('off', public.public_get_share_code(pg_temp.g('ca'))->>'code', 'NOT_AVAILABLE');
SELECT pg_temp.act_as('a');
SELECT public.owner_update_settings(p_referral_enabled => TRUE);
CREATE FUNCTION pg_temp.numbers() RETURNS TEXT LANGUAGE sql AS $$
  SELECT b.inactivity_days || '/' || lp.stamps_required FROM public.businesses b JOIN public.loyalty_programs lp ON lp.business_id = b.id WHERE b.id::TEXT = pg_temp.g('biz-a') $$;
SELECT pg_temp.is('a switch saves nothing else', pg_temp.numbers(), '7/5');
SELECT public.owner_update_settings(p_reward_title_ar => 'قهوة');
SELECT pg_temp.is('nor does the gift name', pg_temp.numbers(), '7/5');
SELECT public.owner_update_settings(p_inactivity_days => 1, p_stamps_required => 50);
SELECT pg_temp.is('sent numbers keep their limits', pg_temp.numbers(), '2/12');
SELECT public.owner_update_settings(p_inactivity_days => 9, p_stamps_required => 5);
SELECT pg_temp.is('and are saved', pg_temp.numbers(), '9/5');
SELECT pg_temp.is('switch saved', public.owner_get_shop_info()->>'referralEnabled', 'true');
SELECT pg_temp.put('ref', public.public_get_share_code(pg_temp.g('ca'))->>'code');
SELECT pg_temp.is('same code again', public.public_get_share_code(pg_temp.g('ca'))->>'code', pg_temp.g('ref'));
SELECT pg_temp.is('greeting is the first name', public.public_get_referrer(pg_temp.g('shop-a'), lower(pg_temp.g('ref'))), 'Mona');
SELECT pg_temp.is('no greeting in another shop', public.public_get_referrer(pg_temp.g('shop-b'), pg_temp.g('ref')), NULL);
SELECT public.public_save_push_subscription(pg_temp.g('ca'), 'https://push.example/one', repeat('k', 60), repeat('a', 22));
SELECT pg_temp.put('friend', public.public_enroll_customer(pg_temp.g('shop-a'), '+201000000802', 'Omar', NULL, pg_temp.g('ref'))->>'qrToken');
SELECT pg_temp.is('nothing before the first stamp', pg_temp.card(pg_temp.g('ca'), 'currentStamps'), '0');
SELECT pg_temp.put('friend-1', (pg_temp.stamp('a', pg_temp.g('friend')))::TEXT);
SELECT pg_temp.is('both have one', pg_temp.card(pg_temp.g('ca'), 'currentStamps') || pg_temp.card(pg_temp.g('friend'), 'currentStamps'), '11');
SELECT pg_temp.is('not a visit', pg_temp.card(pg_temp.g('ca'), 'totalVisits'), '5');
SELECT pg_temp.is('not a visit on her page', (public.owner_get_customer((SELECT id FROM public.loyalty_cards WHERE qr_token = pg_temp.g('ca')))->'months'->5->>'visits'), '5');
-- She moves out of today, so only the friend was in the shop
ALTER TABLE public.stamp_transactions DISABLE TRIGGER USER;
UPDATE public.stamp_transactions SET created_at = created_at - interval '2 days' WHERE membership_id = pg_temp.mem(pg_temp.g('ca')) AND source <> 'referral';
ALTER TABLE public.stamp_transactions ENABLE TRIGGER USER;
SELECT pg_temp.is('not a visit in the day numbers', public.walaa_day_numbers(pg_temp.g('biz-a')::UUID, now() - interval '1 day', now() + interval '1 minute')->>'visits', '1');
SELECT pg_temp.is('history says why', public.public_get_card_history(pg_temp.g('ca'))->0->>'kind', 'friend');
SELECT pg_temp.is('alert says why', (body LIKE 'صاحبك أخد أول ختم%')::TEXT, 'true')
FROM public.notification_logs WHERE membership_id = pg_temp.mem(pg_temp.g('ca')) ORDER BY created_at DESC LIMIT 1;
SELECT pg_temp.stamp('a', pg_temp.g('friend'));
SELECT pg_temp.is('only once', pg_temp.card(pg_temp.g('ca'), 'currentStamps'), '1');
SELECT pg_temp.is('own number is no friend', (SELECT referred_by_membership_id::TEXT FROM public.business_memberships WHERE id = pg_temp.mem(
  public.public_enroll_customer(pg_temp.g('shop-a'), '+201000000803', 'Z', NULL, 'NOTACODE')->>'qrToken')), NULL);

-- 101: deleting takes this shop's data only, and leaves day totals for its reports
SELECT pg_temp.is('deleted', public.public_delete_my_card(pg_temp.g('ca'))->>'ok', 'true');
SELECT pg_temp.is('card gone', pg_temp.card(pg_temp.g('ca'), 'id'), 'NOT_FOUND');
SELECT pg_temp.is('other shop untouched', pg_temp.card(pg_temp.g('cb'), 'currentStamps') || pg_temp.subs(pg_temp.g('cb')), '21');
SELECT pg_temp.is('friend untouched', pg_temp.card(pg_temp.g('friend'), 'currentStamps'), '2');
SELECT pg_temp.is('totals kept', sum(visits) || '/' || sum(gifts), '5/1') FROM public.erased_visit_counts WHERE business_id::TEXT = pg_temp.g('biz-a');
SELECT public.public_delete_my_card(pg_temp.g('cb'));
SELECT pg_temp.is('number gone with the last card', count(*)::TEXT, '0') FROM public.customers WHERE phone_e164 = '+201000000801';

-- Nobody outside reaches the tables
SELECT public.public_save_push_subscription(pg_temp.g('friend'), 'https://push.example/two', repeat('k', 60), repeat('a', 22));
SELECT pg_temp.is('anon reads no subscriptions', has_table_privilege('anon', 'public.push_subscriptions', 'select')::TEXT, 'false');
SELECT pg_temp.is('anon reads no totals', has_table_privilege('anon', 'public.erased_visit_counts', 'select')::TEXT, 'false');
\o
SELECT 'around_card: all good';
