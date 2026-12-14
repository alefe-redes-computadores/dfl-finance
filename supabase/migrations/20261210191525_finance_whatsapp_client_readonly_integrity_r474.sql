-- FIN-R474: narrow privileges of the existing WhatsApp enrollment and audit.
-- No row mutation, no policy replacement, no effect on service_role or other applications.
-- The deployed webhook uses service_role; no frontend writes either table.
begin;
set local lock_timeout = '3s';
revoke insert, update, delete, truncate, references, trigger on table public.user_phones, public.whatsapp_messages from anon, authenticated;
-- Preserve existing SELECT and RLS. Rollback of the grant change, if specifically needed,
-- is the exact former grant list; do not regrant it merely to silence a test.
do $$
declare rel regclass; privilege text; client_role text;
begin
  foreach rel in array array['public.user_phones'::regclass,'public.whatsapp_messages'::regclass] loop
    foreach client_role in array array['anon','authenticated'] loop
      foreach privilege in array array['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
        if has_table_privilege(client_role,rel,privilege) then raise exception 'Client write grant still present'; end if;
      end loop;
    end loop;
    if not has_table_privilege('authenticated',rel,'SELECT') or
       not has_table_privilege('service_role',rel,'SELECT,INSERT,UPDATE,DELETE') then
      raise exception 'Existing read or service authority not preserved';
    end if;
  end loop;
end $$;
commit;
