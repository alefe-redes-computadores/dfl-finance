-- =============================================================================
-- DFL FINANCE HML — MINIMAL REVERSIBLE DELTA FOR V84 ATOMIC BATCH RPC (G01/FIN-01)
-- Target EXCLUSIVELY: lsjlbssmasghzrbfnlkl (dfl-finance-hml)
-- DO NOT run on production (bwggczkzsqcdeayyysmx), vault-app, or vault-edge-lab.
-- DO NOT run blindly without Guardian/owner authorization.
--
-- Purpose:
--   Installs ONLY the atomic sync RPC & contract dependencies missing in HML
--   so `src/lib/atomicFinancialSync.ts:121` (`dfl_commit_financial_batch`)
--   commits atomically with version checking, idempotency, ownership validation,
--   cash-trail checks, and honest ACK.
--
-- Intentionally EXCLUDED (preserves HML isolation / no-push / no-bot):
--   - `finance_push_deliveries` / `dfl_claim_push_delivery` (no push in HML)
--   - `bot_record_transfer` (remains disabled/revoked in HML)
--   - `dfl_profiles_role_guard` (HML already enforces `trg_hml_prevent_profile_escalation`)
--   - `enforce_atomic` left `false` initially for two-stage safe rollout.
--
-- NOTE: The 3 commercial RPCs referenced by `src/app/(app)/commercial/ledger/page.tsx`
--   (`dfl_commercial_import_batch`, `dfl_commercial_allocate_idempotent`,
--    `dfl_commercial_reverse_allocation`) do NOT have SQL definitions in this repo's
--   `supabase/migrations/`. They require read-only metadata export from the reference
--   DB and must NOT be fabricated.
-- =============================================================================

BEGIN;

-- 1. Guard: refuse to run outside managed HML project lsjlbssmasghzrbfnlkl
DO $$
DECLARE
  v_ref text;
  v_env text;
BEGIN
  SELECT supabase_project_ref, env_name INTO v_ref, v_env
  FROM public.hml_environment_guard
  WHERE singleton = true;
  IF v_ref IS DISTINCT FROM 'lsjlbssmasghzrbfnlkl' OR v_env IS DISTINCT FROM 'HML' THEN
    RAISE EXCEPTION 'HML_GUARD_ABORT: unexpected environment (ref=%, env=%)', v_ref, v_env;
  END IF;
END $$;

-- 2. Ensure finance_sync_batches RLS + grants + active HML gate (table already exists)
ALTER TABLE public.finance_sync_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_sync_batches FROM public, anon, authenticated;
GRANT SELECT, INSERT ON public.finance_sync_batches TO authenticated;
GRANT ALL ON public.finance_sync_batches TO service_role;

DROP POLICY IF EXISTS hml_active_gate ON public.finance_sync_batches;
CREATE POLICY hml_active_gate ON public.finance_sync_batches
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_hml_user_active())
  WITH CHECK (public.is_hml_user_active());

DROP POLICY IF EXISTS finance_sync_batches_select ON public.finance_sync_batches;
CREATE POLICY finance_sync_batches_select ON public.finance_sync_batches
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS finance_sync_batches_insert ON public.finance_sync_batches;
CREATE POLICY finance_sync_batches_insert ON public.finance_sync_batches
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

-- 3. Pure helpers from V84 (cash contract separated from economic metrics)
CREATE OR REPLACE FUNCTION public.dfl_transaction_cash_effect(r jsonb)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE amount numeric := round((r->>'amount')::numeric, 2);
BEGIN
  IF r IS NULL OR r->>'status' IS DISTINCT FROM 'done' OR r->>'account_id' IS NULL THEN RETURN 0; END IF;
  IF r->>'type' = 'transfer' THEN
    IF r->>'transfer_direction' = 'out' THEN RETURN -amount; END IF;
    IF r->>'transfer_direction' = 'in' THEN RETURN amount; END IF;
    RETURN NULL;
  END IF;
  IF r->>'type' = 'loan_payment' THEN RETURN (r->>'cash_delta')::numeric; END IF;
  IF r->>'type' = 'financing_installment' THEN RETURN -amount; END IF;
  IF r->>'type' = 'income' AND coalesce((r->>'affects_balance')::boolean, true) THEN RETURN amount; END IF;
  IF r->>'type' IN ('expense', 'sangria') AND coalesce((r->>'affects_balance')::boolean, true) THEN RETURN -amount; END IF;
  IF r->>'type' = 'expense' AND r->>'invoice_id' IS NOT NULL THEN RETURN -amount; END IF;
  RETURN coalesce((r->>'cash_delta')::numeric, 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.dfl_account_metadata(r jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT jsonb_object_agg(k, r->k)
  FROM unnest(array['name','bank_slug','context','color','allow_negative','order','type','is_archived','bank','icon']) k;
$$;

CREATE OR REPLACE FUNCTION public.dfl_transaction_cash_identity(r jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT jsonb_object_agg(k, r->k)
  FROM unnest(array['type','status','amount','account_id','affects_balance','invoice_id','loan_id','financing_id','cash_delta','transfer_direction']) k;
$$;

REVOKE ALL ON FUNCTION public.dfl_transaction_cash_effect(jsonb),
                       public.dfl_account_metadata(jsonb),
                       public.dfl_transaction_cash_identity(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.dfl_transaction_cash_effect(jsonb),
                          public.dfl_account_metadata(jsonb),
                          public.dfl_transaction_cash_identity(jsonb) TO authenticated, service_role;

-- 4. Atomic batch commit RPC (exact V84 contract, security invoker, search_path='')
CREATE OR REPLACE FUNCTION public.dfl_commit_financial_batch(p_batch_id uuid, p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  owner_id uuid := auth.uid();
  receipt public.finance_sync_batches%rowtype;
  item jsonb;
  row_data jsonb;
  payload jsonb;
  table_name text;
  row_id text;
  id_type text;
  operation text;
  expected_version timestamptz;
  columns_sql text;
  values_sql text;
  assignments_sql text;
  key text;
  ref_table text;
  ref_id text;
  exists_owned boolean;
  versions jsonb := '{}'::jsonb;
  accounts_result jsonb := '{}'::jsonb;
  account_snapshots jsonb := '{}'::jsonb;
  ledger_deltas jsonb := '{}'::jsonb;
  old_effect numeric;
  new_effect numeric;
  account_delta numeric;
  base_balance numeric;
  output jsonb;
  duplicate_count integer;
  affected integer;
  touched_transfer_groups uuid[] := array[]::uuid[];
  allowed constant text[] := array['categories','accounts','contacts','credit_cards','debts','loans','financings',
    'subscriptions','tags','budgets','goals','chat_sessions','credit_invoices','transactions','notifications','chat_history'];
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'DFL_AUTH_REQUIRED'; END IF;
  IF NOT public.is_hml_user_active() THEN RAISE EXCEPTION 'HML_ACCESS_REVOKED'; END IF;
  IF p_batch_id IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0
    OR jsonb_array_length(p_items) > 5000 OR octet_length(p_items::text) > 8388608 THEN
    RAISE EXCEPTION 'DFL_INVALID_BATCH';
  END IF;
  PERFORM set_config('dfl.financial_batch', 'on', true);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text, 0));
  SELECT * INTO receipt FROM public.finance_sync_batches WHERE user_id = owner_id AND batch_id = p_batch_id;
  IF FOUND THEN
    IF receipt.request_hash <> md5(p_items::text) THEN RAISE EXCEPTION 'DFL_IDEMPOTENCY_REUSED'; END IF;
    RETURN receipt.result;
  END IF;
  SELECT count(*) - count(distinct (value->>'table', value->>'record_id')) INTO duplicate_count
    FROM jsonb_array_elements(p_items);
  IF duplicate_count <> 0 THEN RAISE EXCEPTION 'DFL_DUPLICATE_BATCH_RECORD'; END IF;

  -- Lock and validate every version BEFORE modifying any row
  FOR item IN SELECT value FROM jsonb_array_elements(p_items) ORDER BY value->>'table', value->>'record_id' LOOP
    table_name := item->>'table'; row_id := item->>'record_id'; operation := item->>'operation';
    IF NOT (table_name = any(allowed)) OR operation NOT IN ('create','update','delete')
      OR row_id IS NULL OR NOT (item ? 'expected_updated_at') THEN RAISE EXCEPTION 'DFL_INVALID_BATCH_ITEM'; END IF;
    SELECT format_type(a.atttypid, a.atttypmod) INTO id_type FROM pg_catalog.pg_attribute a
      WHERE a.attrelid = format('public.%I', table_name)::regclass AND a.attname = 'id';
    EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE id = $1::%s AND user_id = $2 FOR UPDATE', table_name, id_type)
      INTO row_data USING row_id, owner_id;
    IF table_name = 'transactions' THEN
      IF row_data->>'transfer_group_id' IS NOT NULL THEN
        touched_transfer_groups := array_append(touched_transfer_groups, (row_data->>'transfer_group_id')::uuid);
      END IF;
      IF item->'data'->>'transfer_group_id' IS NOT NULL THEN
        touched_transfer_groups := array_append(touched_transfer_groups, (item->'data'->>'transfer_group_id')::uuid);
      END IF;
    END IF;
    expected_version := (item->>'expected_updated_at')::timestamptz;
    IF row_data IS NULL THEN
      IF expected_version IS NOT NULL OR operation = 'update' THEN
        RAISE EXCEPTION 'DFL_SYNC_CONFLICT:%/% (missing)', table_name, row_id;
      END IF;
    ELSE
      IF expected_version IS NULL THEN RAISE EXCEPTION 'DFL_SYNC_CONFLICT:%/% (version)', table_name, row_id; END IF;
      IF (row_data->>'updated_at')::timestamptz IS DISTINCT FROM expected_version THEN
        IF table_name <> 'accounts' OR operation <> 'update' OR NOT (item ? 'base_balance')
          OR public.dfl_account_metadata(row_data) IS DISTINCT FROM item->'base_metadata'
          OR public.dfl_account_metadata(item->'data') IS DISTINCT FROM item->'base_metadata' THEN
          RAISE EXCEPTION 'DFL_SYNC_CONFLICT:%/% (version)', table_name, row_id;
        END IF;
      END IF;
    END IF;
    IF table_name = 'accounts' THEN account_snapshots := account_snapshots || jsonb_build_object(row_id, row_data); END IF;
    IF table_name = 'transactions' THEN
      old_effect := public.dfl_transaction_cash_effect(row_data);
      new_effect := CASE WHEN operation = 'delete' THEN 0 ELSE public.dfl_transaction_cash_effect(item->'data') END;
      IF old_effect IS NULL OR new_effect IS NULL THEN
        IF operation <> 'delete' AND public.dfl_transaction_cash_identity(row_data) = public.dfl_transaction_cash_identity(item->'data') THEN
          old_effect := 0; new_effect := 0;
        ELSE RAISE EXCEPTION 'DFL_LEGACY_REVIEW:unknown cash effect'; END IF;
      END IF;
      IF row_data->>'account_id' IS NOT NULL THEN
        key := row_data->>'account_id';
        ledger_deltas := ledger_deltas || jsonb_build_object(key, coalesce((ledger_deltas->>key)::numeric, 0) - old_effect);
      END IF;
      IF operation <> 'delete' AND item->'data'->>'account_id' IS NOT NULL THEN
        key := item->'data'->>'account_id';
        ledger_deltas := ledger_deltas || jsonb_build_object(key, coalesce((ledger_deltas->>key)::numeric, 0) + new_effect);
      END IF;
    END IF;
    IF operation <> 'delete' THEN
      payload := item->'data';
      IF jsonb_typeof(payload) <> 'object' OR payload->>'id' IS DISTINCT FROM row_id
        OR payload->>'user_id' IS DISTINCT FROM owner_id::text THEN RAISE EXCEPTION 'DFL_INVALID_OWNER'; END IF;
      FOR key IN SELECT jsonb_object_keys(payload) LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid = format('public.%I', table_name)::regclass
          AND attname = key AND attnum > 0 AND NOT attisdropped) THEN RAISE EXCEPTION 'DFL_UNKNOWN_COLUMN:%/%', table_name, key; END IF;
      END LOOP;
    END IF;
  END LOOP;

  FOR item IN SELECT value FROM jsonb_array_elements(p_items) WHERE value->>'table' = 'accounts' AND value->>'operation' = 'update' LOOP
    row_id := item->>'record_id';
    IF item->>'base_balance' IS NULL THEN RAISE EXCEPTION 'DFL_LEGACY_REVIEW:missing balance base'; END IF;
    base_balance := (item->>'base_balance')::numeric;
    account_delta := round((item->'data'->>'balance')::numeric - base_balance, 2);
    IF account_delta IS DISTINCT FROM round(coalesce((ledger_deltas->>row_id)::numeric, 0), 2) THEN
      RAISE EXCEPTION 'DFL_CASH_TRAIL_MISMATCH:%', row_id;
    END IF;
  END LOOP;
  FOR key IN SELECT jsonb_object_keys(ledger_deltas) LOOP
    IF (ledger_deltas->>key)::numeric <> 0 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_items)
      WHERE value->>'table' = 'accounts' AND value->>'record_id' = key AND value->>'operation' IN ('create','update')) THEN
      RAISE EXCEPTION 'DFL_ACCOUNT_EFFECT_MISSING:%', key;
    END IF;
  END LOOP;

  SET CONSTRAINTS public.transactions_linked_transaction_id_fkey DEFERRED;

  FOR item IN SELECT value FROM jsonb_array_elements(p_items) WHERE value->>'operation' <> 'delete'
    ORDER BY array_position(allowed, value->>'table'), value->>'record_id' LOOP
    table_name := item->>'table'; row_id := item->>'record_id';
    payload := (item->'data') || jsonb_build_object('updated_at', clock_timestamp());
    IF table_name = 'accounts' AND item->>'operation' = 'update' THEN
      base_balance := (item->>'base_balance')::numeric;
      account_delta := round((payload->>'balance')::numeric - base_balance, 2);
      payload := payload || jsonb_build_object('balance', round((account_snapshots->row_id->>'balance')::numeric + account_delta, 2));
    END IF;
    IF table_name = 'loans' AND NOT (payload ? 'total_amount') AND payload ? 'amount' THEN
      payload := payload || jsonb_build_object('total_amount', payload->'amount');
    END IF;
    IF table_name = 'financings' AND NOT (payload ? 'outstanding_balance') AND payload ? 'remaining_amount' THEN
      payload := payload || jsonb_build_object('outstanding_balance', payload->'remaining_amount');
    END IF;
    SELECT string_agg(format('%I', k), ',' ORDER BY k), string_agg(format('r.%I', k), ',' ORDER BY k),
      string_agg(format('%1$I=excluded.%1$I', k), ',' ORDER BY k) FILTER (WHERE k NOT IN ('id','user_id'))
      INTO columns_sql, values_sql, assignments_sql FROM jsonb_object_keys(payload) k;
    EXECUTE format('INSERT INTO public.%1$I (%2$s) SELECT %3$s FROM jsonb_populate_record(null::public.%1$I, $1) r '
      || 'ON CONFLICT(id) DO UPDATE SET %4$s WHERE %1$I.user_id = $2', table_name, columns_sql, values_sql, assignments_sql)
      USING payload, owner_id;
    GET DIAGNOSTICS affected = row_count;
    IF affected <> 1 THEN RAISE EXCEPTION 'DFL_WRITE_NOT_CONFIRMED'; END IF;
  END LOOP;

  FOR item IN SELECT value FROM jsonb_array_elements(p_items) WHERE value->>'operation' = 'delete'
    ORDER BY array_position(allowed, value->>'table') DESC, value->>'record_id' LOOP
    table_name := item->>'table'; row_id := item->>'record_id';
    SELECT format_type(a.atttypid, a.atttypmod) INTO id_type FROM pg_catalog.pg_attribute a
      WHERE a.attrelid = format('public.%I', table_name)::regclass AND a.attname = 'id';
    EXECUTE format('DELETE FROM public.%I WHERE id = $1::%s AND user_id = $2', table_name, id_type) USING row_id, owner_id;
  END LOOP;

  -- Ownership verification for all referenced foreign IDs
  FOR item IN SELECT value FROM jsonb_array_elements(p_items) WHERE value->>'operation' <> 'delete' LOOP
    table_name := item->>'table'; row_id := item->>'record_id'; payload := item->'data';
    FOR key, ref_table IN SELECT * FROM (VALUES ('account_id','accounts'),('to_account_id','accounts'),
      ('payment_account_id','accounts'),('category_id','categories'),('credit_card_id','credit_cards'),
      ('invoice_id','credit_invoices'),('contact_id','contacts'),('debt_id','debts'),('loan_id','loans'),
      ('financing_id','financings'),('goal_id','goals'),('linked_transaction_id','transactions'),
      ('parent_id','categories'),('tag_id','tags'),('session_id','chat_sessions')) refs LOOP
      ref_id := payload->>key;
      IF ref_id IS NOT NULL AND ref_id <> '' THEN
        EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE id = $1::uuid AND user_id = $2)', ref_table)
          INTO exists_owned USING ref_id, owner_id;
        IF NOT exists_owned THEN RAISE EXCEPTION 'DFL_REFERENCE_NOT_OWNED:%/%', table_name, key; END IF;
      END IF;
    END LOOP;
    IF jsonb_typeof(payload->'tag_ids') = 'array' THEN
      FOR ref_id IN SELECT jsonb_array_elements_text(payload->'tag_ids') LOOP
        IF NOT EXISTS (SELECT 1 FROM public.tags WHERE id = ref_id::uuid AND user_id = owner_id) THEN
          RAISE EXCEPTION 'DFL_REFERENCE_NOT_OWNED:tag_ids'; END IF;
      END LOOP;
    END IF;
  END LOOP;

  -- Transfer pair integrity
  IF EXISTS (SELECT 1 FROM public.transactions t WHERE t.user_id = owner_id AND t.transfer_group_id IN
    (SELECT unnest(touched_transfer_groups))
    GROUP BY t.transfer_group_id HAVING count(*) <> 2 OR min(t.amount) <> max(t.amount) OR min(t.amount) <= 0
      OR count(*) FILTER (WHERE t.type = 'transfer' AND t.status = 'done') <> 2
      OR count(distinct t.account_id) <> 2
      OR count(t.transfer_direction) NOT IN (0, 2)
      OR (count(t.transfer_direction) = 2 AND (count(*) FILTER (WHERE t.transfer_direction = 'out') <> 1
        OR count(*) FILTER (WHERE t.transfer_direction = 'in') <> 1))) THEN
    RAISE EXCEPTION 'DFL_TRANSFER_GROUP_INCOMPLETE';
  END IF;
  IF EXISTS (SELECT 1 FROM public.transactions t WHERE t.user_id = owner_id
    AND t.transfer_group_id IN (SELECT unnest(touched_transfer_groups)) AND NOT EXISTS (
      SELECT 1 FROM public.transactions counterpart WHERE counterpart.user_id = owner_id
        AND counterpart.transfer_group_id = t.transfer_group_id AND counterpart.id <> t.id
        AND counterpart.account_id = t.to_account_id AND counterpart.to_account_id = t.account_id)) THEN
    RAISE EXCEPTION 'DFL_TRANSFER_GROUP_INCOMPLETE:nonreciprocal';
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    table_name := item->>'table'; row_id := item->>'record_id';
    SELECT format_type(a.atttypid, a.atttypmod) INTO id_type FROM pg_catalog.pg_attribute a
      WHERE a.attrelid = format('public.%I', table_name)::regclass AND a.attname = 'id';
    EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE id = $1::%s AND user_id = $2', table_name, id_type)
      INTO row_data USING row_id, owner_id;
    IF table_name = 'accounts' THEN accounts_result := accounts_result || jsonb_build_object(row_id, row_data); END IF;
    versions := versions || jsonb_build_object(table_name || '/' || row_id, row_data->'updated_at');
  END LOOP;

  output := jsonb_build_object('status', 'committed', 'batch_id', p_batch_id, 'versions', versions, 'accounts', accounts_result);
  INSERT INTO public.finance_sync_batches(user_id, batch_id, request_hash, result)
    VALUES (owner_id, p_batch_id, md5(p_items::text), output);
  RETURN output;
END;
$$;

REVOKE ALL ON FUNCTION public.dfl_commit_financial_batch(uuid, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.dfl_commit_financial_batch(uuid, jsonb) TO authenticated;

-- 5. Server-side version stamping trigger on the 16 atomic sync tables
CREATE OR REPLACE FUNCTION public.dfl_stamp_sync_version()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN NEW.updated_at := clock_timestamp(); RETURN NEW; END;
$$;
REVOKE ALL ON FUNCTION public.dfl_stamp_sync_version() FROM public, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY array['categories','accounts','contacts','credit_cards','debts','loans','financings',
    'subscriptions','tags','budgets','goals','chat_sessions','credit_invoices','transactions','notifications','chat_history'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS dfl_server_sync_version ON public.%I', t);
    EXECUTE format('CREATE TRIGGER dfl_server_sync_version BEFORE INSERT OR UPDATE ON public.%I '
      || 'FOR EACH ROW EXECUTE FUNCTION public.dfl_stamp_sync_version()', t);
  END LOOP;
END $$;

-- 6. Rollback reference (do NOT run unless reverting):
-- DROP TRIGGER IF EXISTS dfl_server_sync_version ON public.<table>; (16 tables)
-- DROP FUNCTION IF EXISTS public.dfl_stamp_sync_version();
-- DROP FUNCTION IF EXISTS public.dfl_commit_financial_batch(uuid, jsonb);
-- DROP FUNCTION IF EXISTS public.dfl_transaction_cash_identity(jsonb);
-- DROP FUNCTION IF EXISTS public.dfl_account_metadata(jsonb);
-- DROP FUNCTION IF EXISTS public.dfl_transaction_cash_effect(jsonb);
-- DROP POLICY IF EXISTS finance_sync_batches_insert ON public.finance_sync_batches;
-- DROP POLICY IF EXISTS finance_sync_batches_select ON public.finance_sync_batches;
-- DROP POLICY IF EXISTS hml_active_gate ON public.finance_sync_batches;

COMMIT;
