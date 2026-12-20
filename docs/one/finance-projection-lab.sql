-- ONE DFL PostgreSQL laboratory schema, NOT a Supabase migration.
-- Apply only in an isolated database. No production roles, tables or ledger.
create schema one_projection_lab;
revoke all on schema one_projection_lab from public;

create function one_projection_lab.valid_fact(f jsonb) returns boolean
language plpgsql immutable security invoker set search_path=pg_catalog set datestyle='ISO, YMD' as $$
declare
 k text;
 v text;
 n numeric;
begin
 if f is null or jsonb_typeof(f) <> 'object' or octet_length(f::text)>4096 then return false; end if;
 if not (f ?& array['tenant','event_id','aggregate_id','schema_version','context','source','kind','currency','amount_cents','revision','occurred_at','business_date']) then return false; end if;
 for k in select jsonb_object_keys(f) loop
  if k not in ('tenant','event_id','aggregate_id','schema_version','context','source','kind','currency','amount_cents','revision','occurred_at','business_date','sale_ref','source_ref') then return false; end if;
 end loop;
 foreach k in array array['tenant','event_id','aggregate_id','sale_ref','source_ref'] loop
  if f ? k and (jsonb_typeof(f->k)<>'string' or (f->>k)!~'^[A-Za-z0-9:_-]{1,100}$') then return false; end if;
 end loop;
 if f->'schema_version'<>'1'::jsonb or f->'context'<>'"dfl"'::jsonb or f->'currency'<>'"BRL"'::jsonb then return false; end if;
 if jsonb_typeof(f->'source')<>'string' or f->>'source' not in ('dfl_site','dfl_entregas') then return false; end if;
 if jsonb_typeof(f->'kind')<>'string' or f->>'kind' not in ('sale','payment','settlement','reversal','freight') then return false; end if;
 if f->>'kind'='sale' and f->>'source'='dfl_entregas' then return false; end if;
 if f->>'kind' in ('sale','payment','settlement') and not (f?'sale_ref') then return false; end if;
 if f->>'kind'='reversal' and not (f?'source_ref') then return false; end if;
 foreach k in array array['amount_cents','revision'] loop
  if jsonb_typeof(f->k)<>'number' then return false; end if;
  n:=(f->>k)::numeric;
  if n<>trunc(n) or n>9007199254740991 or n<(case when k='revision' then 1 else 0 end) then return false; end if;
 end loop;
 if jsonb_typeof(f->'business_date')<>'string' or (f->>'business_date')!~'^\d{4}-\d{2}-\d{2}$' then return false; end if;
 v:=(f->>'business_date')::date::text;
 if v<>f->>'business_date' then return false; end if;
 if jsonb_typeof(f->'occurred_at')<>'string' or (f->>'occurred_at')!~'^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,3})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$' then return false; end if;
 perform (f->>'occurred_at')::timestamptz;
 return true;
exception when data_exception then return false;
end;
$$;

-- Original immutable receipt and quarantined conflicting bodies. No balances.
create table one_projection_lab.receipts (
 tenant text not null, source text not null, event_id text not null,
 aggregate_id text not null, revision bigint not null, fact jsonb not null,
 received_at timestamptz not null default clock_timestamp(),
 primary key(tenant,source,event_id),
 check (one_projection_lab.valid_fact(fact)),
 check (tenant=fact->>'tenant' and source=fact->>'source' and event_id=fact->>'event_id'
   and aggregate_id=fact->>'aggregate_id' and revision=(fact->>'revision')::bigint)
);
create index projection_aggregate on one_projection_lab.receipts(tenant,source,aggregate_id,revision);
create table one_projection_lab.conflicts (
 tenant text not null, source text not null, event_id text not null,
 fact jsonb not null, observed_at timestamptz not null default clock_timestamp(),
 foreign key(tenant,source,event_id) references one_projection_lab.receipts(tenant,source,event_id),
 unique(tenant,source,event_id,fact),
 check (one_projection_lab.valid_fact(fact)),
 check (tenant=fact->>'tenant' and source=fact->>'source' and event_id=fact->>'event_id')
);
alter table one_projection_lab.receipts enable row level security;
alter table one_projection_lab.conflicts enable row level security;
revoke all on all tables in schema one_projection_lab from public;
-- The authorized transport caller must scope and verify before this function.
-- Same event+same fact is a durable replay. Different fact never overwrites.
-- No SECURITY DEFINER; dedicated writer permissions must be designed separately.
create function one_projection_lab.accept_fact(f jsonb) returns jsonb
language plpgsql volatile security invoker set search_path=pg_catalog as $$
declare
 existing one_projection_lab.receipts%rowtype;
begin
 if not one_projection_lab.valid_fact(f) then return jsonb_build_object('status','invalid'); end if;
 insert into one_projection_lab.receipts(tenant,source,event_id,aggregate_id,revision,fact)
 values(f->>'tenant',f->>'source',f->>'event_id',f->>'aggregate_id',(f->>'revision')::bigint,f)
 on conflict (tenant,source,event_id) do nothing
 returning * into existing;
 if found then return jsonb_build_object('status','accepted','event_id',existing.event_id,'received_at',existing.received_at); end if;
 select * into strict existing from one_projection_lab.receipts r
 where r.tenant=f->>'tenant' and r.source=f->>'source' and r.event_id=f->>'event_id';
 if existing.fact=f then return jsonb_build_object('status','replay','event_id',existing.event_id,'received_at',existing.received_at); end if;
 insert into one_projection_lab.conflicts(tenant,source,event_id,fact)
 values(existing.tenant,existing.source,existing.event_id,f) on conflict do nothing;
 return jsonb_build_object('status','conflict','event_id',existing.event_id,'received_at',existing.received_at);
end;
$$;
revoke all on all functions in schema one_projection_lab from public;
