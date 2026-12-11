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
