-- Delta 12 (HML contract reconciliation): prevent FIN-01 P0 23502 on subscriptions.due_day
-- Root cause proven from live Postgres logs on 2026-12-26 (6/6 failures in Muse queue of 9):
--   ERROR 23502: null value in column "due_day" of relation "subscriptions" violates not-null constraint
-- Inside jsonb_populate_record, explicit JSON null overrides column DEFAULT 1.
-- Derives due_day from next_due_date (1..31) or defaults to 1 so already-queued batches recover
-- atomically without clearing or losing a single operation.
-- Target EXCLUSIVELY: lsjlbssmasghzrbfnlkl (dfl-finance-hml).

BEGIN;

DO $$
DECLARE
  v_ref text;
  v_non_prod boolean;
BEGIN
  SELECT supabase_project_ref, is_non_prod
    INTO v_ref, v_non_prod
  FROM public.hml_environment_guard
  WHERE singleton = true;

  IF v_ref IS DISTINCT FROM 'lsjlbssmasghzrbfnlkl' OR v_non_prod IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'HML_GUARD_BLOCKED: Ref esperado lsjlbssmasghzrbfnlkl, encontrado %', coalesce(v_ref, 'NULL');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.dfl_commit_financial_batch(p_batch_id uuid, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    IF table_name = 'subscriptions' AND (NOT (payload ? 'due_day') OR payload->>'due_day' IS NULL OR payload->>'due_day' = '') THEN
      payload := payload || jsonb_build_object(
        'due_day',
        CASE
          WHEN (payload->>'next_due_date') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN GREATEST(1, LEAST(31, substring(payload->>'next_due_date' FROM 9 FOR 2)::integer))
          ELSE 1
        END
      );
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
$function$
;

NOTIFY pgrst, 'reload schema';

COMMIT;
