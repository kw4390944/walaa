-- Made-up shops for the TRIAL copy only (a second Supabase project). Never for the live one:
-- it stops at once if the database already has a shop.
--
-- Before running, replace CHOOSE_A_PASSWORD below (8 characters or more). Don't commit it.
-- Run after every file in supabase/migrations, in the SQL editor.
--
-- Logins it makes, all with that password:
--   admin@trial.example      the admin
--   barber@trial.example     a shop with customers
--   cafe@trial.example       a shop whose subscription ends in 3 days
--   expired@trial.example    a shop whose subscription ended
--   cashier@trial.example    a staff member of the first shop
BEGIN;

DO $$
DECLARE
  v_password TEXT := 'CHOOSE_A_PASSWORD';
  v_barber UUID; v_cafe UUID; v_expired UUID; v_staff UUID; v_card UUID;
  r JSONB;
  i INT;
  k INT;
BEGIN
  IF EXISTS (SELECT 1 FROM public.businesses) THEN
    RAISE EXCEPTION 'This database already has shops. The trial data is only for a new, empty trial project.';
  END IF;
  IF v_password = 'CHOOSE_' || 'A_PASSWORD' OR length(v_password) < 8 THEN
    RAISE EXCEPTION 'Put a password of 8 characters or more in place of the placeholder first.';
  END IF;

  CREATE FUNCTION pg_temp.account(p_email TEXT, p_password TEXT, p_meta JSONB, p_app JSONB DEFAULT '{}') RETURNS UUID
  LANGUAGE plpgsql AS $f$
  DECLARE v_id UUID := gen_random_uuid();
  BEGIN
    INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new)
    VALUES ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email,
      extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb || p_app, p_meta, now(), now(), '', '', '', '');
    INSERT INTO auth.identities (user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at)
    VALUES (v_id, 'email', v_id::text, jsonb_build_object('sub', v_id::text, 'email', p_email), now(), now(), now());
    RETURN v_id;
  END $f$;

  PERFORM pg_temp.account('admin@trial.example', v_password, '{"shop_name":"Admin","full_name":"Admin"}');
  UPDATE public.owner_profiles SET role = 'admin' WHERE email = 'admin@trial.example';
  v_barber := pg_temp.account('barber@trial.example', v_password, '{"shop_name":"صالون التجربة","full_name":"صاحب تجريبي","category":"barbershop","phone_wa":"01000000001"}');
  v_cafe := pg_temp.account('cafe@trial.example', v_password, '{"shop_name":"كافيه التجربة","full_name":"صاحبة تجريبية","category":"cafe","phone_wa":"01000000002"}');
  v_expired := pg_temp.account('expired@trial.example', v_password, '{"shop_name":"مغسلة التجربة","full_name":"صاحب تجريبي","category":"car_wash","phone_wa":"01000000003"}');
  UPDATE public.owner_profiles SET plan_id = 'pro';
  UPDATE public.owner_profiles SET access_expires_at = now() + interval '90 days' WHERE id = v_barber;
  UPDATE public.owner_profiles SET access_expires_at = now() + interval '3 days' WHERE id = v_cafe;
  UPDATE public.owner_profiles SET access_expires_at = now() - interval '9 days' WHERE id = v_expired;

  v_staff := pg_temp.account('cashier@trial.example', v_password, '{"full_name":"كاشير تجريبي"}', '{"walaa_role":"staff"}');
  PERFORM public.service_add_staff(v_barber, v_staff, 'cashier', 'كاشير تجريبي', 'cashier', NULL);

  -- Customers with made-up numbers, some of them with stamps
  PERFORM set_config('request.uid', v_barber::text, true),
          set_config('request.jwt.claims', jsonb_build_object('sub', v_barber, 'role', 'authenticated')::text, true);
  FOR i IN 1..12 LOOP
    r := to_jsonb(public.owner_add_customer('+20100000' || lpad((100 + i)::text, 4, '0'), 'زبون تجريبي ' || i, true));
    v_card := COALESCE(r ->> 'card_id', r #>> '{card,id}', r ->> 'id', r ->> 'cardId')::UUID;
    FOR k IN 1..(i % 5) LOOP
      PERFORM public.owner_issue_stamp(v_card, true, 'phone', NULL);
    END LOOP;
  END LOOP;
END $$;

COMMIT;
