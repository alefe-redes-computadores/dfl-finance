-- =============================================================================
-- DFL FINANCE HML — FIX SEED CONTEXT VALUES (G02/FIN-02)
-- Target EXCLUSIVELY: lsjlbssmasghzrbfnlkl (dfl-finance-hml)
-- DO NOT run without explicit owner/Guardian authorization.
--
-- Root cause proved live (read-only audit 25/12/2026):
--   HML seed rows were inserted with context = 'empresa' / 'pessoal',
--   while the app filters strictly on context = 'dfl' / 'personal'.
--   Result: Home, Accounts, Cards, and Transactions showed R$ 0,00 for Muse
--   even though the seed rows (4 accounts, 12 tx, 2 cards, 3 invoices) exist!
--
-- Scope: ONLY Muse's real UUID (5a9acbe1-6699-439b-9465-82184f95ae5f) and
--        synthetic isolation User B (22222222-2222-4222-8222-222222222202).
-- =============================================================================

BEGIN;

DO $$
DECLARE v_ref text; v_env text;
BEGIN
  SELECT supabase_project_ref, env_name INTO v_ref, v_env FROM public.hml_environment_guard WHERE singleton = true;
  IF v_ref IS DISTINCT FROM 'lsjlbssmasghzrbfnlkl' OR v_env IS DISTINCT FROM 'HML' THEN
    RAISE EXCEPTION 'HML_GUARD_ABORT: unexpected environment (ref=%, env=%)', v_ref, v_env;
  END IF;
END $$;

UPDATE public.accounts SET context = CASE context WHEN 'empresa' THEN 'dfl' WHEN 'pessoal' THEN 'personal' ELSE context END
 WHERE user_id IN ('5a9acbe1-6699-439b-9465-82184f95ae5f','22222222-2222-4222-8222-222222222202')
   AND context IN ('empresa','pessoal');

UPDATE public.transactions SET context = CASE context WHEN 'empresa' THEN 'dfl' WHEN 'pessoal' THEN 'personal' ELSE context END
 WHERE user_id IN ('5a9acbe1-6699-439b-9465-82184f95ae5f','22222222-2222-4222-8222-222222222202')
   AND context IN ('empresa','pessoal');

UPDATE public.credit_cards SET context = CASE context WHEN 'empresa' THEN 'dfl' WHEN 'pessoal' THEN 'personal' ELSE context END
 WHERE user_id IN ('5a9acbe1-6699-439b-9465-82184f95ae5f','22222222-2222-4222-8222-222222222202')
   AND context IN ('empresa','pessoal');

UPDATE public.credit_invoices SET context = CASE context WHEN 'empresa' THEN 'dfl' WHEN 'pessoal' THEN 'personal' ELSE context END
 WHERE user_id IN ('5a9acbe1-6699-439b-9465-82184f95ae5f','22222222-2222-4222-8222-222222222202')
   AND context IN ('empresa','pessoal');

-- Rollback reference: map 'dfl'->'empresa', 'personal'->'pessoal' for same two UUIDs.

COMMIT;
