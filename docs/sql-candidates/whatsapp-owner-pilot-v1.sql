-- CANDIDATE ONLY. DO NOT APPLY before isolated database certification and deploy plan.
-- Existing owner enrollment is preserved; this pilot cannot create new user_phones rows.
begin;
alter table public.user_phones
  add column wa_access_state text not null default 'legacy'
    check (wa_access_state in ('legacy','verified','revoked')),
  add column wa_verified_at timestamptz,
  add column wa_revoked_at timestamptz,
  add column wa_capability_mask integer not null default 31 check (wa_capability_mask between 0 and 31 and ((wa_capability_mask & 14)=0 or (wa_capability_mask & 1)=1) and ((wa_capability_mask & 12)=0 or (wa_capability_mask & 2)=2)),
  add column wa_capability_revision integer not null default 0 check (wa_capability_revision>=0),
  add column wa_capability_changed_at timestamptz,
  add column wa_roundtrip_at timestamptz;
create table public.wa_access_challenges (
  link_id uuid primary key references public.user_phones(id) on delete cascade,
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  proof_method text not null default 'direct' check (proof_method in ('direct','self_delivery','roundtrip')),
  provider_accepted_at timestamptz,
  target_phone text,
  check (proof_method = 'direct' or (target_phone is not null and target_phone ~ '^[1-9][0-9]{9,14}$')),
  check (expires_at > created_at)
);
alter table public.wa_access_challenges enable row level security;
revoke all on public.wa_access_challenges from public, anon, authenticated;
grant select, insert, update, delete on public.wa_access_challenges to service_role;
-- Client enrollment authority remains SELECT-only under existing owner RLS.
revoke insert, update, delete, truncate, references, trigger on public.user_phones from anon, authenticated;

create function public.wa_pilot_begin(p_owner uuid, p_link uuid, p_hash text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare link public.user_phones%rowtype;
begin
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return false; end if;
  select * into link from public.user_phones where id=p_link and user_id=p_owner for update;
  if not found or link.wa_access_state <> 'legacy' then return false; end if;
  if regexp_replace(link.phone, '^\+', '') !~ '^[1-9][0-9]{9,14}$' then return false; end if;
  if exists(select 1 from public.wa_access_challenges where link_id=p_link and created_at > now()-interval '60 seconds') then return false; end if;
  insert into public.wa_access_challenges(link_id,token_hash,expires_at)
    values(p_link,p_hash,now()+interval '10 minutes')
    on conflict(link_id) do update set token_hash=excluded.token_hash,created_at=now(),expires_at=excluded.expires_at,consumed_at=null,proof_method='direct',provider_accepted_at=null,target_phone=null;
  return true;
end; $$;

create function public.wa_pilot_consume(p_owner uuid, p_sender text, p_hash text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare link public.user_phones%rowtype;
begin
  if p_owner is null or p_sender is null or p_sender !~ '^[1-9][0-9]{9,14}$' or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return false; end if;
  -- Ambiguous normalized numbers cannot establish authority.
  if (select count(*) from public.user_phones where regexp_replace(phone, '^\+', '')=p_sender) <> 1 then return false; end if;
  select * into link from public.user_phones where user_id=p_owner and regexp_replace(phone, '^\+', '')=p_sender for update;
  if not found or link.wa_access_state <> 'legacy' then return false; end if;
  update public.wa_access_challenges set consumed_at=now()
    where link_id=link.id and token_hash=p_hash and consumed_at is null and expires_at>now() and proof_method='direct';
  if not found then return false; end if;
  update public.user_phones set wa_access_state='verified',wa_verified_at=now() where id=link.id;
  return true;
end; $$;

create function public.wa_pilot_revoke(p_owner uuid, p_link uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.user_phones set wa_access_state='revoked',wa_revoked_at=now()
    where id=p_link and user_id=p_owner and wa_access_state in ('legacy','verified');
  if not found then return false; end if;
  update public.wa_access_challenges set consumed_at=coalesce(consumed_at,now()) where link_id=p_link;
  return true;
end; $$;
revoke all on function public.wa_pilot_begin(uuid,uuid,text), public.wa_pilot_consume(uuid,text,text), public.wa_pilot_revoke(uuid,uuid) from public, anon, authenticated;
grant execute on function public.wa_pilot_begin(uuid,uuid,text), public.wa_pilot_consume(uuid,text,text), public.wa_pilot_revoke(uuid,uuid) to service_role;

-- Independent proof: server sends the secret to the existing enrolled WhatsApp;
-- a provider echo must never be sufficient to consume this challenge.
create function public.wa_pilot_begin_self(p_owner uuid,p_link uuid,p_phone text,p_hash text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare link public.user_phones%rowtype;
begin
 if p_phone is null or p_phone !~ '^[1-9][0-9]{9,14}$' or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return false; end if;
 select * into link from public.user_phones where id=p_link and user_id=p_owner for update;
 if not found or link.wa_access_state<>'legacy' or regexp_replace(link.phone,'^\+','')<>p_phone then return false; end if;
 if (select count(*) from public.user_phones where regexp_replace(phone,'^\+','')=p_phone)<>1 then return false; end if;
 if exists(select 1 from public.wa_access_challenges where link_id=p_link and created_at>now()-interval '60 seconds') then return false; end if;
 insert into public.wa_access_challenges(link_id,token_hash,expires_at,proof_method,target_phone)
 values(p_link,p_hash,now()+interval '10 minutes','self_delivery',p_phone)
 on conflict(link_id) do update set token_hash=excluded.token_hash,created_at=now(),expires_at=excluded.expires_at,consumed_at=null,proof_method='self_delivery',provider_accepted_at=null,target_phone=excluded.target_phone;
 return true;
end; $$;
create function public.wa_pilot_ack_self(p_owner uuid,p_link uuid,p_hash text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare link public.user_phones%rowtype;
begin
 select * into link from public.user_phones where id=p_link and user_id=p_owner for update;
 if not found or link.wa_access_state<>'legacy' then return false; end if;
 update public.wa_access_challenges set provider_accepted_at=now()
 where link_id=p_link and token_hash=p_hash and proof_method='self_delivery' and target_phone=regexp_replace(link.phone,'^\+','') and provider_accepted_at is null and consumed_at is null and expires_at>now();
 return found;
end; $$;
create function public.wa_pilot_consume_self(p_owner uuid,p_link uuid,p_phone text,p_hash text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare link public.user_phones%rowtype;
begin
 if p_phone is null or p_phone !~ '^[1-9][0-9]{9,14}$' or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return false; end if;
 select * into link from public.user_phones where id=p_link and user_id=p_owner for update;
 if not found or link.wa_access_state<>'legacy' or regexp_replace(link.phone,'^\+','')<>p_phone then return false; end if;
 if (select count(*) from public.user_phones where regexp_replace(phone,'^\+','')=p_phone)<>1 then return false; end if;
 update public.wa_access_challenges set consumed_at=now()
 where link_id=p_link and token_hash=p_hash and proof_method='self_delivery' and target_phone=p_phone and provider_accepted_at is not null and consumed_at is null and expires_at>now();
 if not found then return false; end if;
 update public.user_phones set wa_access_state='verified',wa_verified_at=now() where id=link.id;
 return true;
end; $$;
revoke all on function public.wa_pilot_begin_self(uuid,uuid,text,text),public.wa_pilot_ack_self(uuid,uuid,text),public.wa_pilot_consume_self(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.wa_pilot_begin_self(uuid,uuid,text,text),public.wa_pilot_ack_self(uuid,uuid,text),public.wa_pilot_consume_self(uuid,uuid,text,text) to service_role;


-- Optimistic version fence; authenticated clients cannot write the enrollment or invoke this RPC.
-- No financial rows or bot sessions are changed here. Legacy access remains unmodified.
create function public.wa_pilot_set_capabilities(p_owner uuid,p_link uuid,p_expected_revision integer,p_mask integer)
returns jsonb language plpgsql security invoker set search_path='' as $wa_caps$
declare link public.user_phones%rowtype;
begin
 if p_owner is null or p_link is null or p_expected_revision is null or p_expected_revision<0 or p_mask is null or p_mask<0 or p_mask>31 or ((p_mask & 14)<>0 and (p_mask & 1)<>1) or ((p_mask & 12)<>0 and (p_mask & 2)<>2) then return null; end if;
 select * into link from public.user_phones where id=p_link and user_id=p_owner and wa_access_state='verified' for update;
 if not found or link.wa_capability_revision<>p_expected_revision then return null; end if;
 if link.wa_capability_mask<>p_mask then
  update public.user_phones set wa_capability_mask=p_mask,wa_capability_revision=wa_capability_revision+1,wa_capability_changed_at=now()
  where id=p_link returning * into link;
 end if;
 return jsonb_build_object('mask',link.wa_capability_mask,'revision',link.wa_capability_revision);
end; $wa_caps$;
revoke all on function public.wa_pilot_set_capabilities(uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.wa_pilot_set_capabilities(uuid,uuid,integer,integer) to service_role;


-- FIN-W01: a successful provider send is not proof of reception. Only an authenticated
-- webhook reply from the exact verified PN consumes this separate challenge.
create function public.wa_pilot_begin_roundtrip(p_owner uuid,p_link uuid,p_phone text,p_hash text)
returns boolean language plpgsql security invoker set search_path='' as $wa_probe$
declare link public.user_phones%rowtype;
begin
 if p_owner is null or p_link is null or p_phone is null or p_phone !~ '^[1-9][0-9]{9,14}$' or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return false; end if;
 select * into link from public.user_phones where id=p_link and user_id=p_owner for update;
 if not found or link.wa_access_state<>'verified' or regexp_replace(link.phone,'^\+','')<>p_phone then return false; end if;
 if (select count(*) from public.user_phones where regexp_replace(phone,'^\+','')=p_phone)<>1 then return false; end if;
 if exists(select 1 from public.wa_access_challenges where link_id=p_link and created_at>now()-interval '60 seconds') then return false; end if;
 insert into public.wa_access_challenges(link_id,token_hash,expires_at,proof_method,target_phone)
 values(p_link,p_hash,now()+interval '10 minutes','roundtrip',p_phone)
 on conflict(link_id) do update set token_hash=excluded.token_hash,created_at=now(),expires_at=excluded.expires_at,consumed_at=null,proof_method='roundtrip',provider_accepted_at=null,target_phone=excluded.target_phone;
 return true;
end; $wa_probe$;
create function public.wa_pilot_ack_roundtrip(p_owner uuid,p_link uuid,p_hash text)
returns boolean language plpgsql security invoker set search_path='' as $wa_probe$
declare link public.user_phones%rowtype;
begin
 select * into link from public.user_phones where id=p_link and user_id=p_owner for update;
 if not found or link.wa_access_state<>'verified' then return false; end if;
 update public.wa_access_challenges set provider_accepted_at=now()
 where link_id=p_link and token_hash=p_hash and proof_method='roundtrip' and target_phone=regexp_replace(link.phone,'^\+','') and provider_accepted_at is null and consumed_at is null and expires_at>now();
 return found;
end; $wa_probe$;
create function public.wa_pilot_consume_roundtrip(p_owner uuid,p_phone text,p_hash text)
returns boolean language plpgsql security invoker set search_path='' as $wa_probe$
declare link public.user_phones%rowtype;
begin
 if p_owner is null or p_phone is null or p_phone !~ '^[1-9][0-9]{9,14}$' or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return false; end if;
 if (select count(*) from public.user_phones where regexp_replace(phone,'^\+','')=p_phone)<>1 then return false; end if;
 select * into link from public.user_phones where user_id=p_owner and regexp_replace(phone,'^\+','')=p_phone for update;
 if not found or link.wa_access_state<>'verified' then return false; end if;
 update public.wa_access_challenges set consumed_at=now()
 where link_id=link.id and token_hash=p_hash and proof_method='roundtrip' and target_phone=p_phone and provider_accepted_at is not null and consumed_at is null and expires_at>now();
 if not found then return false; end if;
 update public.user_phones set wa_roundtrip_at=now() where id=link.id;
 return true;
end; $wa_probe$;
revoke all on function public.wa_pilot_begin_roundtrip(uuid,uuid,text,text),public.wa_pilot_ack_roundtrip(uuid,uuid,text),public.wa_pilot_consume_roundtrip(uuid,text,text) from public,anon,authenticated;
grant execute on function public.wa_pilot_begin_roundtrip(uuid,uuid,text,text),public.wa_pilot_ack_roundtrip(uuid,uuid,text),public.wa_pilot_consume_roundtrip(uuid,text,text) to service_role;

commit;
