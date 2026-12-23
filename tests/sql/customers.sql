-- Checks for the customer pages: hiding, bringing back, name and number, undoing, what was sent (0016, 0016c).
--   psql -v ON_ERROR_STOP=1 -d <local db> -f tests/sql/customers.sql
-- Makes its own made-up shops inside a transaction that is rolled back.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
BEGIN;
INSERT INTO auth.users (email, raw_user_meta_data) VALUES
  ('cust-a@x.eg', '{"shop_name":"Cust A","full_name":"A","category":"cafe"}'),
  ('cust-b@x.eg', '{"shop_name":"Cust B","full_name":"B","category":"cafe"}');
UPDATE public.owner_profiles SET access_expires_at = NOW() + INTERVAL '30 days' WHERE email LIKE 'cust-_@x.eg';
CREATE FUNCTION pg_temp.act(p_email TEXT) RETURNS VOID LANGUAGE sql AS
$$ SELECT set_config('request.uid', (SELECT id::text FROM auth.users WHERE email = p_email), true) $$;
CREATE FUNCTION pg_temp.must(p_ok BOOLEAN, p_what TEXT) RETURNS VOID LANGUAGE plpgsql AS
$$ BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'failed: %', p_what; END IF; END $$;

DO $$
DECLARE a UUID; b UUID; shared UUID; j JSONB; tx UUID; biz UUID; mem UUID; visits INT; p TEXT := '+2010000099';
BEGIN
  PERFORM pg_temp.act('cust-b@x.eg');
  PERFORM public.owner_add_customer(p || '03', 'Known in B', true);
  PERFORM pg_temp.act('cust-a@x.eg');
  SELECT business_id INTO biz FROM public.owner_profiles WHERE email = 'cust-a@x.eg';
  a := (public.owner_add_customer(p || '01', 'Mona', true)->>'card_id')::UUID;
  b := (public.owner_add_customer(p || '02', 'Hany', true)->>'card_id')::UUID;
  shared := (public.owner_add_customer(p || '03', 'Shared', true)->>'card_id')::UUID;

  -- Hiding: gone from every list, visits stay
  UPDATE public.business_memberships SET last_visit_at = NOW() - INTERVAL '300 days', created_at = NOW() - INTERVAL '301 days' WHERE business_id = biz;
  PERFORM pg_temp.must(jsonb_array_length(public.owner_get_workspace()->'due') = 3, 'three to remind');
  visits := (public.owner_get_workspace()->'totals'->>'visits')::INT;
  PERFORM public.owner_delete_card(a);
  j := public.owner_get_workspace();
  PERFORM pg_temp.must(jsonb_array_length(j->'cards') = 2 AND jsonb_array_length(j->'due') = 2, 'hidden left the workspace');
  PERFORM pg_temp.must((j->'totals'->>'clients')::INT = 2 AND (j->'totals'->>'visits')::INT = visits, 'visits stay, count drops');
  j := public.owner_list_customers();
  PERFORM pg_temp.must((j->>'total')::INT = 2 AND (j->'counts'->>'hidden')::INT = 1, 'hidden left the list');
  PERFORM pg_temp.must((public.owner_list_customers('', 'hidden')->>'total')::INT = 1, 'hidden list');
  PERFORM pg_temp.must((public.owner_get_customer(a)->'card'->>'hidden')::BOOLEAN, 'page of a hidden one opens');
  PERFORM public.owner_restore_card(a);
  PERFORM pg_temp.must((public.owner_list_customers()->>'total')::INT = 3, 'back in the list');

  -- Name and number
  PERFORM pg_temp.must(public.owner_update_customer(a, NULL, p || '02')->>'code' = 'PHONE_TAKEN', 'taken number');
  PERFORM pg_temp.must(public.owner_update_customer(a, NULL, p || '02')->>'name' = 'Hany', 'says who has it');
  PERFORM pg_temp.must(public.owner_update_customer(a, 'Mona S', '123')->>'code' = 'INVALID_PHONE', 'bad number');
  PERFORM public.owner_update_customer(a, 'Mona S', p || '04');
  j := public.owner_get_customer(a)->'card';
  PERFORM pg_temp.must(j->>'customerName' = 'Mona S' AND j->>'phoneE164' = p || '04', 'new name and number');
  PERFORM public.owner_update_customer(a, NULL, NULL, '  likes tea ');
  j := public.owner_get_customer(a)->'card';
  PERFORM pg_temp.must(j->>'note' = 'likes tea' AND j->>'customerName' = 'Mona S', 'note alone');

  -- Changing the number keeps alerts, and leaves the other shop alone
  SELECT membership_id INTO mem FROM public.loyalty_cards WHERE id = shared;
  INSERT INTO public.push_subscriptions (customer_id, membership_id, endpoint, p256dh, auth)
  SELECT customer_id, id, 'https://push.example/1', 'k', 'k' FROM public.business_memberships WHERE id = mem;
  PERFORM public.owner_update_customer(shared, NULL, p || '05');
  j := public.owner_get_customer(shared)->'card';
  PERFORM pg_temp.must((j->>'hasPush')::BOOLEAN AND j->>'phoneE164' = p || '05', 'alerts moved along');
  -- ...then onto a number another shop already knows: the old person row goes, the alerts must not
  PERFORM public.owner_update_customer(shared, NULL, p || '03');
  PERFORM pg_temp.must((public.owner_get_customer(shared)->'card'->>'hasPush')::BOOLEAN, 'alerts survive the old number');
  PERFORM pg_temp.act('cust-b@x.eg');
  j := public.owner_list_customers();
  PERFORM pg_temp.must(j->'cards'->0->>'customerName' = 'Known in B' AND NOT (j->'cards'->0->>'hasPush')::BOOLEAN, 'other shop untouched');
  PERFORM pg_temp.must(public.owner_get_customer(a)->>'code' = 'NOT_FOUND', 'not your customer');
  PERFORM pg_temp.must(public.owner_update_customer(a, 'X')->>'code' = 'NOT_FOUND', 'cannot rename another shop''s customer');

  -- Undo, and who did it
  PERFORM pg_temp.act('cust-a@x.eg');
  SELECT id INTO tx FROM public.stamp_transactions WHERE card_id = b;
  PERFORM pg_temp.must((public.owner_undo_transaction(tx)->>'ok')::BOOLEAN, 'undo');
  j := public.owner_get_customer(b);
  PERFORM pg_temp.must((j->'card'->>'currentStamps')::INT = 0 AND j->'history'->0->>'reversedAt' IS NOT NULL
                       AND j->'history'->0->>'reversedByName' IS NOT NULL, 'undo is written down');

  -- One stamp left is not a come-back reminder
  PERFORM public.owner_mark_whatsapp_reminded(a, 'almost');
  PERFORM pg_temp.must((SELECT kind = 'almost_there' AND body LIKE 'فاضلك ختم واحد وتاخد %' FROM public.notification_logs
                        WHERE membership_id = (SELECT membership_id FROM public.loyalty_cards WHERE id = a)), 'its own message');
  PERFORM pg_temp.must((SELECT last_reminder_sent_at IS NULL FROM public.business_memberships
                        WHERE id = (SELECT membership_id FROM public.loyalty_cards WHERE id = a)), 'still due');
END $$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['owner_get_workspace(timestamptz)', 'owner_list_customers(text,text,int,int)', 'owner_get_customer(uuid)',
    'owner_update_customer(uuid,text,text,text)', 'owner_delete_card(uuid)', 'owner_restore_card(uuid)', 'owner_mark_whatsapp_reminded(uuid,text)'] LOOP
    IF has_function_privilege('anon', 'public.' || f, 'execute') OR NOT has_function_privilege('authenticated', 'public.' || f, 'execute') THEN
      RAISE EXCEPTION 'wrong grants on %', f;
    END IF;
  END LOOP;
  IF has_function_privilege('authenticated', 'public.walaa_card_json(public.loyalty_cards,public.business_memberships,public.customers)', 'execute') THEN
    RAISE EXCEPTION 'card helper is open';
  END IF;
END $$;
ROLLBACK;
\o
\echo customers.sql passed
