-- Synthetic database only; never run on hosted Finance.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create table public.user_phones(id uuid primary key, user_id uuid not null references auth.users(id), phone text not null unique, phone_id text, name text);
alter table public.user_phones enable row level security;
grant usage on schema public to anon, authenticated, service_role;
grant all on public.user_phones to anon, authenticated, service_role;
create policy "owner read fixture" on public.user_phones for select to authenticated using (user_id = nullif(current_setting('request.jwt.claim.sub',true),'')::uuid);
insert into auth.users values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
insert into public.user_phones(id,user_id,phone) values
('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','5511000000001'),
('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','5511000000002');

-- Existing conversational state is a separate authority; never inherit an orphan session.
create table public.bot_sessions(phone text primary key,step text,temp_data jsonb);
grant select on public.bot_sessions to service_role;
