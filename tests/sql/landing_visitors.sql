-- The landing page's visitors and the links of posts (0019).
-- Run on a database made by tools/db.sh:  psql -d a1 -v ON_ERROR_STOP=1 -f tests/sql/landing_visitors.sql
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.me(p UUID) RETURNS VOID LANGUAGE sql AS
$$ SELECT set_config('request.jwt.claims', CASE WHEN p IS NULL THEN '' ELSE jsonb_build_object('sub', p, 'aal', 'aal1')::text END, true); $$;

BEGIN;
DO $$
DECLARE
  v_admin UUID := (SELECT id FROM owner_profiles WHERE role = 'admin' LIMIT 1);
  s1 UUID := (SELECT id FROM owner_profiles WHERE email = 's1@x.eg');
  v_new UUID := gen_random_uuid();
  a UUID := gen_random_uuid(); b UUID := gen_random_uuid(); c UUID := gen_random_uuid(); d UUID := gen_random_uuid();
  a1 UUID := gen_random_uuid(); a2 UUID := gen_random_uuid(); b1 UUID := gen_random_uuid(); c1 UUID := gen_random_uuid(); d1 UUID := gen_random_uuid();
  r JSONB; l JSONB; f TEXT;
BEGIN
  DELETE FROM landing_visits; DELETE FROM landing_links;

  -- Who may do what
  PERFORM pg_temp.me(s1);
  FOREACH f IN ARRAY ARRAY['admin_get_visitors_now()', 'admin_get_visitors(1)', 'admin_get_links()', 'admin_add_link(''x'')', format('admin_remove_link(%L)', a)] LOOP
    BEGIN EXECUTE 'SELECT ' || f; RAISE EXCEPTION 'open: %', f;
    EXCEPTION WHEN OTHERS THEN ASSERT SQLERRM = 'FORBIDDEN', f || ': ' || SQLERRM; END;
  END LOOP;
  ASSERT NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(admin_|owner_)' AND has_function_privilege('anon', p.oid, 'EXECUTE'));
  ASSERT NOT has_table_privilege('anon', 'landing_visits', 'SELECT') AND NOT has_table_privilege('authenticated', 'landing_links', 'SELECT');
  ASSERT has_function_privilege('anon', 'public_start_ping(uuid,uuid,text,text,int,int,text[],boolean)', 'EXECUTE');

  PERFORM pg_temp.me(v_admin);
  ASSERT admin_add_link('  ')->>'code' = 'NAME_REQUIRED';
  l := admin_add_link(' Barbers ad '); ASSERT (l->>'ok')::BOOLEAN AND length(l->>'code') = 5;
  PERFORM pg_temp.me(NULL);

  -- a comes by the post, reads to the price, leaves; comes back alone later and writes
  PERFORM public_start_ping(a1, a, 'facebook', UPPER(l->>'code'), 0, 0);
  PERFORM public_start_ping(a1, a, 'facebook', l->>'code', 4, 4);
  PERFORM public_start_ping(a1, a, 'facebook', l->>'code', 2, 2, '{}', TRUE);
  ASSERT (SELECT reached = 4 AND at_section = 2 AND left_at IS NOT NULL AND link_id = (l->>'id')::UUID FROM landing_visits WHERE id = a1);
  PERFORM public_start_ping(a2, a, 'direct', NULL, 0, 0, ARRAY['whatsapp-top']);
  -- b leaves at the top, c is still reading, d came yesterday
  PERFORM public_start_ping(b1, b, 'made-up', 'nolink', 0, 0, ARRAY['demo-stamp', 'DROP TABLE', 'demo-stamp'], TRUE);
  PERFORM public_start_ping(c1, c, 'tiktok', NULL, 99, -4, ARRAY['faq-1']);
  PERFORM public_start_ping(c1, c, 'tiktok', NULL, 1, 1, ARRAY['lang']);
  PERFORM public_start_ping(d1, d, 'google', NULL, 1, 1, '{}', TRUE);
  UPDATE landing_visits SET started_at = NOW() - INTERVAL '24 hours 1 second' WHERE id = d1;
  -- a's first visit is the older one (in one transaction both would carry the same time)
  UPDATE landing_visits SET started_at = NOW() - INTERVAL '1 second' WHERE id = a1;
  -- Another browser can't write in someone's visit
  PERFORM public_start_ping(c1, b, 'google', NULL, 7, 7, ARRAY['signup']);
  ASSERT (SELECT clicks = ARRAY['faq-1', 'lang'] AND reached = 7 AND at_section = 1 AND source = 'tiktok' FROM landing_visits WHERE id = c1);
  ASSERT (SELECT source = 'other' AND link_id IS NULL AND clicks = ARRAY['demo-stamp'] FROM landing_visits WHERE id = b1);

  -- Signing up belongs to the visit: only for an account that is really new, and once
  PERFORM pg_temp.me(s1); UPDATE owner_profiles SET created_at = NOW() - INTERVAL '3 days' WHERE id = s1;
  PERFORM owner_came_from(c1); ASSERT (SELECT owner_id IS NULL FROM landing_visits WHERE id = c1);
  INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at) VALUES (v_new, 'fresh@x.eg', '{"shop_name":"Fresh","category":"cafe"}', NOW());
  PERFORM pg_temp.me(v_new);
  PERFORM owner_came_from(a2); PERFORM owner_came_from(c1);
  ASSERT (SELECT owner_id = v_new FROM landing_visits WHERE id = a2) AND (SELECT owner_id IS NULL FROM landing_visits WHERE id = c1);

  -- The admin's page: people, not visits
  PERFORM pg_temp.me(v_admin);
  r := admin_get_visitors_now();
  ASSERT (r->>'today')::INT = 3 AND jsonb_array_length(r->'now') = 2, r::text;
  UPDATE landing_visits SET last_seen_at = NOW() - INTERVAL '1 minute' WHERE id = c1;
  ASSERT jsonb_array_length(admin_get_visitors_now()->'now') = 1;
  r := admin_get_visitors(1);
  ASSERT r->'steps' = '{"entered": 3, "scrolled": 2, "price": 2, "whatsapp": 1, "signup": 1}'::jsonb, r::text;
  ASSERT r->'stopped' = '[{"section": 0, "people": 1}, {"section": 7, "people": 1}]'::jsonb, r::text;
  ASSERT r->'sources' @> '[{"source": "facebook", "people": 1, "whatsapp": 1}]'::jsonb AND jsonb_array_length(r->'sources') = 3, r::text;
  ASSERT r->'clicks' @> '[{"key": "whatsapp-top", "people": 1}, {"key": "lang", "people": 1}]'::jsonb;
  ASSERT (r->>'before')::INT = 1 AND jsonb_array_length(r->'days') = 1;
  r := admin_get_visitors(7);
  ASSERT (r->'steps'->>'entered')::INT = 4 AND jsonb_array_length(r->'days') = 7 AND (r->'days'->5->>'people')::INT = 1 AND (r->'days'->6->>'people')::INT = 3, r::text;

  -- The post gets the person who wrote and signed up on a later visit
  r := admin_get_links();
  ASSERT r->0 @> '{"name": "Barbers ad", "people": 1, "whatsapp": 1, "signups": 1}'::jsonb, r::text;
  PERFORM admin_remove_link((l->>'id')::UUID); ASSERT admin_get_links() = '[]'::jsonb;
  PERFORM admin_remove_link((l->>'id')::UUID, FALSE); ASSERT jsonb_array_length(admin_get_links()) = 1;
  ASSERT admin_remove_link(gen_random_uuid())->>'code' = 'LINK_NOT_FOUND';

  -- A flood stops being written down; visits already open go on
  INSERT INTO landing_visits (id, visitor, source) SELECT gen_random_uuid(), gen_random_uuid(), 'direct' FROM generate_series(1, 3000);
  ASSERT public_start_ping(gen_random_uuid(), gen_random_uuid())->>'code' = 'TOO_MANY';
  ASSERT (public_start_ping(c1, c, 'tiktok', NULL, 7, 7)->>'ok')::BOOLEAN;
  RAISE NOTICE 'landing visitors: all good';
END $$;
ROLLBACK;
