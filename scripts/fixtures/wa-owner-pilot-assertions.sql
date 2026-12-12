do $$ begin
 if has_function_privilege('anon','public.wa_pilot_begin(uuid,uuid,text)','EXECUTE') or has_function_privilege('authenticated','public.wa_pilot_consume(uuid,text,text)','EXECUTE') or has_function_privilege('authenticated','public.wa_pilot_revoke(uuid,uuid)','EXECUTE') then raise exception 'client function grant'; end if;
 if has_table_privilege('authenticated','public.wa_access_challenges','SELECT') or has_table_privilege('authenticated','public.user_phones','INSERT') or has_table_privilege('authenticated','public.user_phones','UPDATE') then raise exception 'client bypass'; end if;
 if (select count(*) from public.user_phones where wa_access_state='legacy') <> 2 then raise exception 'legacy enrollment lost'; end if;
end $$;
set role service_role;
do $$
declare a uuid:='10000000-0000-4000-8000-000000000001'; b uuid:='10000000-0000-4000-8000-000000000002';
la uuid:='20000000-0000-4000-8000-000000000001'; lb uuid:='20000000-0000-4000-8000-000000000002';
h text:=repeat('a',64); h2 text:=repeat('b',64);
begin
 if public.wa_pilot_begin(b,la,h) is distinct from false then raise exception 'cross owner begin'; end if;
 if public.wa_pilot_begin(a,la,h) is distinct from true then raise exception 'begin failed'; end if;
 if public.wa_pilot_begin(a,la,h2) is distinct from false then raise exception 'cooldown failed'; end if;
 if public.wa_pilot_consume(b,'5511000000002',h) is distinct from false then raise exception 'wrong sender'; end if;
 if public.wa_pilot_consume(b,'5511000000001',h) is distinct from false then raise exception 'wrong pilot owner'; end if;
 if public.wa_pilot_consume(a,'5511000000001',h2) is distinct from false then raise exception 'wrong proof'; end if;
 if public.wa_pilot_consume(a,'5511000000001',h) is distinct from true then raise exception 'proof failed'; end if;
 if public.wa_pilot_consume(a,'5511000000001',h) is distinct from false then raise exception 'replay'; end if;
 if (select wa_access_state from public.user_phones where id=la) <> 'verified' then raise exception 'state not persisted'; end if;
 if public.wa_pilot_revoke(b,la) is distinct from false then raise exception 'cross owner revoke'; end if;
 if public.wa_pilot_revoke(a,la) is distinct from true then raise exception 'revoke failed'; end if;
 if public.wa_pilot_begin(a,la,h2) is distinct from false then raise exception 'revoked reopened'; end if;
 if public.wa_pilot_begin(b,lb,h2) is distinct from true then raise exception 'second owner begin'; end if;
 update public.wa_access_challenges set created_at=now()-interval '20 minutes',expires_at=now()-interval '10 minutes' where link_id=lb;
 if public.wa_pilot_consume(b,'5511000000002',h2) is distinct from false then raise exception 'expired proof'; end if;
 if (select wa_access_state from public.user_phones where id=lb) <> 'legacy' or (select wa_access_state from public.user_phones where id=la) <> 'revoked' then raise exception 'invalid states'; end if;
 if public.wa_pilot_revoke(b,lb) is distinct from true then raise exception 'legacy owner revoke failed'; end if;
 if public.wa_pilot_begin(b,lb,h2) is distinct from false then raise exception 'revoked legacy reopened'; end if;
 if (select count(*) from public.user_phones) <> 2 then raise exception 'unexpected enrollment'; end if;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
do $$ begin if (select count(*) from public.user_phones) <> 1 then raise exception 'owner RLS'; end if; end $$;
reset role;
select 'FIN-W02 isolated SQL policy checks PASS' as result;

-- Independent self-delivery contracts; synthetic database only.
update public.user_phones set wa_access_state='legacy',wa_verified_at=null,wa_revoked_at=null;
delete from public.wa_access_challenges;
do $$ begin
 if has_function_privilege('anon','public.wa_pilot_begin_self(uuid,uuid,text,text)','EXECUTE') or has_function_privilege('authenticated','public.wa_pilot_ack_self(uuid,uuid,text)','EXECUTE') or has_function_privilege('authenticated','public.wa_pilot_consume_self(uuid,uuid,text,text)','EXECUTE') then raise exception 'self proof client privilege'; end if;
end $$;
set role service_role;
do $$
declare a uuid:='10000000-0000-4000-8000-000000000001'; b uuid:='10000000-0000-4000-8000-000000000002';
la uuid:='20000000-0000-4000-8000-000000000001'; lb uuid:='20000000-0000-4000-8000-000000000002';
h text:=repeat('c',64); wrong text:=repeat('d',64); pn text:='5511000000001';
begin
 if public.wa_pilot_begin_self(b,la,pn,h) is distinct from false then raise exception 'self cross owner begin'; end if;
 if public.wa_pilot_begin_self(a,la,'5511000000002',h) is distinct from false then raise exception 'wrong self number'; end if;
 if public.wa_pilot_begin_self(a,la,pn,h) is distinct from true then raise exception 'self begin'; end if;
 if public.wa_pilot_begin(a,la,wrong) is distinct from false then raise exception 'cross method cooldown'; end if;
 if public.wa_pilot_consume(a,pn,h) is distinct from false then raise exception 'webhook consumed self proof'; end if;
 if public.wa_pilot_consume_self(a,la,pn,h) is distinct from false then raise exception 'provider acceptance missing'; end if;
 if public.wa_pilot_ack_self(b,la,h) is distinct from false then raise exception 'cross owner ack'; end if;
 if public.wa_pilot_ack_self(a,la,wrong) is distinct from false then raise exception 'wrong hash ack'; end if;
 if public.wa_pilot_ack_self(a,la,h) is distinct from true then raise exception 'self ack failed'; end if;
 if public.wa_pilot_consume_self(a,la,pn,wrong) is distinct from false then raise exception 'wrong self secret'; end if;
 if public.wa_pilot_consume_self(b,la,pn,h) is distinct from false then raise exception 'cross owner self proof'; end if;
 if public.wa_pilot_consume_self(a,la,pn,h) is distinct from true then raise exception 'self proof failed'; end if;
 if public.wa_pilot_consume_self(a,la,pn,h) is distinct from false then raise exception 'self replay'; end if;
 if public.wa_pilot_begin_self(b,lb,'5511000000002',h) is distinct from true then raise exception 'second fixture begin'; end if;
 if public.wa_pilot_ack_self(b,lb,h) is distinct from true then raise exception 'second fixture ack'; end if;
 update public.wa_access_challenges set created_at=now()-interval '20 minutes',expires_at=now()-interval '10 minutes' where link_id=lb;
 if public.wa_pilot_consume_self(b,lb,'5511000000002',h) is distinct from false then raise exception 'expired self proof'; end if;
 if public.wa_pilot_revoke(b,lb) is distinct from true then raise exception 'self revoke'; end if;
 if public.wa_pilot_begin_self(b,lb,'5511000000002',h) is distinct from false then raise exception 'revoked self reopened'; end if;
end $$;
reset role;
select 'FIN-W02 independent self proof SQL PASS' as result;

-- FIN-W03: verified authority and optimistic version fence (disposable lab).
do $$ begin
 if has_function_privilege('anon','public.wa_pilot_set_capabilities(uuid,uuid,integer,integer)','EXECUTE') or has_function_privilege('authenticated','public.wa_pilot_set_capabilities(uuid,uuid,integer,integer)','EXECUTE') then raise exception 'capability client privilege'; end if;
 if (select count(*) from public.user_phones where wa_capability_mask=31 and wa_capability_revision=0)<>2 then raise exception 'legacy capabilities not preserved'; end if;
end $$;
set role service_role;
do $$
declare a uuid:='10000000-0000-4000-8000-000000000001';b uuid:='10000000-0000-4000-8000-000000000002';
la uuid:='20000000-0000-4000-8000-000000000001';lb uuid:='20000000-0000-4000-8000-000000000002';
res jsonb;m integer;
begin
 if public.wa_pilot_set_capabilities(b,la,0,1) is not null then raise exception 'cross owner permissions'; end if;
 if public.wa_pilot_set_capabilities(b,lb,0,1) is not null then raise exception 'revoked permissions'; end if;
 foreach m in array array[-1,32,2,4,8,5,9,6,10,12,14] loop
  if public.wa_pilot_set_capabilities(a,la,0,m) is not null then raise exception 'invalid hierarchy %',m; end if;
 end loop;
 res:=public.wa_pilot_set_capabilities(a,la,0,3);
 if res is distinct from '{"mask":3,"revision":1}'::jsonb then raise exception 'capability write mismatch %',res; end if;
 if public.wa_pilot_set_capabilities(a,la,0,31) is not null then raise exception 'stale permission write'; end if;
 res:=public.wa_pilot_set_capabilities(a,la,1,3);
 if res is distinct from '{"mask":3,"revision":1}'::jsonb then raise exception 'same mask not idempotent'; end if;
 res:=public.wa_pilot_set_capabilities(a,la,1,16);
 if res is distinct from '{"mask":16,"revision":2}'::jsonb then raise exception 'dependent disable mismatch'; end if;
 if not exists(select 1 from public.user_phones where id=la and wa_access_state='verified' and wa_capability_mask=16 and wa_capability_revision=2 and wa_capability_changed_at is not null) then raise exception 'permission persistence'; end if;
 if public.wa_pilot_revoke(a,la) is distinct from true then raise exception 'revoke after permissions'; end if;
 if public.wa_pilot_set_capabilities(a,la,2,31) is not null then raise exception 'revoked permission reactivation'; end if;
end $$;
reset role;
select 'FIN-W03 persisted capability CAS PASS' as result;

-- FIN-W01 independent probe, synthetic fixtures only.
update public.user_phones set wa_access_state='verified',wa_revoked_at=null,wa_roundtrip_at=null where id='20000000-0000-4000-8000-000000000001';
delete from public.wa_access_challenges;
do $wa_assert$ begin
 if has_function_privilege('anon','public.wa_pilot_begin_roundtrip(uuid,uuid,text,text)','EXECUTE') or has_function_privilege('authenticated','public.wa_pilot_ack_roundtrip(uuid,uuid,text)','EXECUTE') or has_function_privilege('authenticated','public.wa_pilot_consume_roundtrip(uuid,text,text)','EXECUTE') then raise exception 'roundtrip client privilege'; end if;
end $wa_assert$;
set role service_role;
do $wa_assert$
declare a uuid:='10000000-0000-4000-8000-000000000001';b uuid:='10000000-0000-4000-8000-000000000002';
la uuid:='20000000-0000-4000-8000-000000000001';pn text:='5511000000001';h text:=repeat('e',64);wrong text:=repeat('f',64);
begin
 if public.wa_pilot_begin_roundtrip(b,la,pn,h) is distinct from false then raise exception 'cross owner probe'; end if;
 if public.wa_pilot_begin_roundtrip(a,la,'5511000000002',h) is distinct from false then raise exception 'wrong number'; end if;
 if public.wa_pilot_begin_roundtrip(a,la,pn,h) is distinct from true then raise exception 'probe issue'; end if;
 if public.wa_pilot_begin_roundtrip(a,la,pn,wrong) is distinct from false then raise exception 'probe cooldown'; end if;
 if public.wa_pilot_consume_roundtrip(a,pn,h) is distinct from false then raise exception 'unaccepted probe'; end if;
 if public.wa_pilot_ack_roundtrip(a,la,h) is distinct from true then raise exception 'provider accepted'; end if;
 if (select wa_roundtrip_at from public.user_phones where id=la) is not null then raise exception 'false delivery'; end if;
 if public.wa_pilot_consume_roundtrip(b,pn,h) is distinct from false then raise exception 'wrong owner reply'; end if;
 if public.wa_pilot_consume_roundtrip(a,pn,wrong) is distinct from false then raise exception 'wrong probe code'; end if;
 if public.wa_pilot_consume_roundtrip(a,pn,h) is distinct from true then raise exception 'roundtrip failed'; end if;
 if (select wa_roundtrip_at from public.user_phones where id=la) is null then raise exception 'missing communication proof'; end if;
 if public.wa_pilot_consume_roundtrip(a,pn,h) is distinct from false then raise exception 'probe replay'; end if;
 update public.wa_access_challenges set created_at=now()-interval '20 minutes',expires_at=now()-interval '10 minutes' where link_id=la;
 if public.wa_pilot_begin_roundtrip(a,la,pn,wrong) is distinct from true then raise exception 'new probe'; end if;
 if public.wa_pilot_ack_roundtrip(a,la,wrong) is distinct from true then raise exception 'new provider accepted'; end if;
 if public.wa_pilot_revoke(a,la) is distinct from true then raise exception 'probe revoke'; end if;
 if public.wa_pilot_consume_roundtrip(a,pn,wrong) is distinct from false then raise exception 'revoked probe consumed'; end if;
end $wa_assert$;
reset role;
select 'FIN-W01 roundtrip evidence PASS' as result;

-- FIN-W04: synthetic proof, replacement, isolation, session fence, capability ceilings.
update public.user_phones set wa_access_state='verified',wa_revoked_at=null,wa_capability_mask=3 where id='20000000-0000-4000-8000-000000000001';
insert into auth.users values ('10000000-0000-4000-8000-000000000003');
insert into public.bot_sessions values ('5511999990002','TX_CONFIRM','{}');
do $wa_assert$ begin
 if has_table_privilege('authenticated','public.wa_enrollment_requests','SELECT') or has_function_privilege('authenticated','public.wa_enroll_begin(uuid,text,uuid,text)','EXECUTE') or has_function_privilege('anon','public.wa_enroll_consume(text,text,uuid[],uuid,boolean)','EXECUTE') then raise exception 'enrollment client privilege'; end if;
end $wa_assert$;
set role service_role;
do $wa_assert$
declare a uuid:='10000000-0000-4000-8000-000000000001';b uuid:='10000000-0000-4000-8000-000000000002';c uuid:='10000000-0000-4000-8000-000000000003';
la uuid:='20000000-0000-4000-8000-000000000001';pn text:='5511999990001';h text:=repeat('a',64);h2 text:=repeat('b',64);new_id uuid;
begin
 if public.wa_enroll_begin(b,pn,la,h) is distinct from false then raise exception 'cross owner replacement'; end if;
 if public.wa_enroll_begin(a,pn,null,h) is distinct from false then raise exception 'active link bypass'; end if;
 if public.wa_enroll_begin(a,'5511999990002',la,h) is distinct from false then raise exception 'old session inherited'; end if;
 if public.wa_enroll_begin(a,'5511000000002',la,h) is distinct from false then raise exception 'reserved number reused'; end if;
 if public.wa_enroll_begin(a,pn,la,h) is distinct from true then raise exception 'replacement issue'; end if;
 if public.wa_enroll_begin(a,pn,la,h2) is distinct from false then raise exception 'cooldown bypass'; end if;
 if not exists(select 1 from public.user_phones where id=la and wa_access_state='verified') then raise exception 'old link revoked before proof'; end if;
 if exists(select 1 from public.user_phones where phone=pn) then raise exception 'pending link entered authority'; end if;
 if public.wa_enroll_consume(pn,h,array[b],a) is distinct from false then raise exception 'ineligible owner'; end if;
 if public.wa_enroll_consume(pn,h2,array[a],a) is distinct from false then raise exception 'wrong proof'; end if;
 if public.wa_enroll_consume(pn,h,array[a],a) is distinct from true then raise exception 'replacement proof'; end if;
 if not exists(select 1 from public.user_phones where id=la and wa_access_state='revoked') then raise exception 'old link not revoked'; end if;
 if not exists(select 1 from public.user_phones where phone=pn and user_id=a and wa_access_state='verified' and wa_capability_mask=3 and wa_capability_ceiling=31 and wa_enrollment_managed) then raise exception 'new owner authority invalid'; end if;
 if public.wa_enroll_consume(pn,h,array[a],a) is distinct from false then raise exception 'enrollment replay'; end if;
 if public.wa_enroll_begin(c,'5511999990003',null,h2) is distinct from true then raise exception 'new account request'; end if;
 if public.wa_enroll_consume('5511999990003',h2,array[a,c],a) is distinct from true then raise exception 'new account proof'; end if;
 select id into new_id from public.user_phones where user_id=c and phone='5511999990003' and wa_access_state='verified' and wa_capability_mask=1 and wa_capability_ceiling=3;
 if new_id is null then raise exception 'new account authority invalid'; end if;
 if public.wa_pilot_set_capabilities(c,new_id,0,7) is not null then raise exception 'ceiling escalation'; end if;
 if public.wa_pilot_set_capabilities(c,new_id,0,3) is distinct from '{"mask":3,"revision":1}'::jsonb then raise exception 'authorized preparation'; end if;
 if public.wa_roundtrip_consume_eligible('5511999990003',h,array[a]) is distinct from false then raise exception 'foreign roundtrip'; end if;
 if public.wa_enroll_set_capabilities(c,new_id,1,7,3) is not null then raise exception 'stage 2 ceiling escalation'; end if;
 if public.wa_enroll_set_capabilities(a,new_id,1,7,31) is not null then raise exception 'foreign ceiling escalation'; end if;
 if public.wa_enroll_set_capabilities(c,new_id,1,7,31) is distinct from '{"mask":7,"revision":2}'::jsonb then raise exception 'authorized assisted permission save'; end if;
 if public.wa_enroll_set_capabilities(c,new_id,2,3,3) is distinct from '{"mask":3,"revision":3}'::jsonb then raise exception 'stage rollback permission save'; end if;
 if public.wa_enroll_begin(b,'5511999990004',null,repeat('c',64)) is distinct from true then raise exception 'cancel fixture'; end if;
 if public.wa_enroll_cancel(b) is distinct from true then raise exception 'cancel failed'; end if;
 if public.wa_enroll_consume('5511999990004',repeat('c',64),array[a,b],a) is distinct from false then raise exception 'cancelled proof accepted'; end if;
end $wa_assert$;
reset role;
select 'FIN-W04 enrollment/replace/ceiling PASS' as result;
