-- Delta 11 (HML-only reconciliation): schema column parity for all 16 ATOMIC_SYNC_TABLES
-- Root cause proven from live Postgres logs on 2026-12-25 (FIN-01 P0):
--   ERROR P0001: DFL_UNKNOWN_COLUMN:categories/is_archived
-- Also reconciles the remaining 3 tables where src/lib/db.ts declares columns absent on HML
-- (goals: saved_amount/category_id/description; credit_cards: brand; notifications: is_read).
-- Strictly ADDITIVE (ADD COLUMN IF NOT EXISTS). Zero deletes, zero row mutations, zero queue loss.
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

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

ALTER TABLE public.goals
  ADD COLUMN IF NOT EXISTS saved_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS description text;

ALTER TABLE public.credit_cards
  ADD COLUMN IF NOT EXISTS brand text;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS is_read boolean NOT NULL DEFAULT false;

-- Notify PostgREST to refresh schema cache immediately
NOTIFY pgrst, 'reload schema';

COMMIT;
