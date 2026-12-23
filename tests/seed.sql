-- Made-up shops, staff and customers for the tests. Every password is password1.
create or replace function mk(e text, meta jsonb, app jsonb default '{}') returns uuid language sql as $$ insert into auth.users(email,encrypted_password,raw_user_meta_data,raw_app_meta_data,email_confirmed_at) values(e,extensions.crypt('password1',extensions.gen_salt('bf',4)),meta,app,now()) returning id $$;
select mk('admin@x.eg','{"shop_name":"Admin","full_name":"Admin"}');
update owner_profiles set role='admin' where email='admin@x.eg';
select mk('s'||g||'@x.eg', jsonb_build_object('shop_name',(array['صالون الأناقة','كافيه الركن','مغسلة النجمة','مطعم البيت','حلاق المعادي','جيم باور'])[g],'full_name',(array['أحمد','سارة','محمود','منى','كريم','هاني'])[g],'category',(array['barbershop','cafe','car_wash','restaurant','barbershop','other'])[g],'phone_wa','0100000000'||g)) from generate_series(1,6) g;
update owner_profiles set plan_id='pro';
update owner_profiles set access_expires_at=now()+interval '25 days' where email in('s1@x.eg','s2@x.eg');
update owner_profiles set access_expires_at=now()+interval '3 days' where email='s3@x.eg';
update owner_profiles set access_expires_at=now()-interval '9 days' where email='s4@x.eg';
do $$ declare o uuid; u uuid; begin select id into o from owner_profiles where email='s1@x.eg'; u:=mk('staff@x.eg','{"full_name":"علي"}','{"walaa_role":"staff"}'); raise notice '%', service_add_staff(o,u,'ali','علي','cashier',null); end $$;

do $$ declare o uuid; r jsonb; i int; k int; c uuid; b uuid; begin select id into o from owner_profiles where email='s1@x.eg'; perform set_config('request.uid',o::text,false);
for i in 1..40 loop r:=to_jsonb(owner_add_customer('+2010'||(10000000+i*7919)::text,(array['محمد علي','أحمد سمير','كريم حسن','مصطفى فؤاد','يوسف عادل','عمر طارق','خالد نبيل','إسلام رضا'])[1+i%8],true)); if i=1 then raise notice '%',r; end if; c:=coalesce(r->>'card_id',r#>>'{card,id}',r->>'id',r->>'cardId')::uuid; for k in 1..(i%6) loop perform owner_issue_stamp(c,true,'phone',null); end loop; end loop; end $$;
update business_memberships set created_at=created_at-interval '30 days'; update loyalty_cards set created_at=created_at-interval '30 days'; update owner_profiles set created_at=now()-interval '40 days'; with x as (select t.id, row_number() over(partition by card_id order by t.created_at desc,t.stamps_after desc) k, abs(hashtext(card_id::text))%9 h from stamp_transactions t) update stamp_transactions t set created_at=now()-((x.k-1)*(3+x.h)+x.h*1.3)*interval '1 day'-interval '20 min' from x where x.id=t.id;
