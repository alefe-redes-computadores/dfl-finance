# Classificação de Migrações e Deltas SQL (DFL Finance — 25/12/2026)

Este registro separa explicitamente o que pertence **exclusivamente ao ambiente HML** (`lsjlbssmasghzrbfnlkl`) daquilo que exige auditoria de equivalência antes de qualquer aplicação em produção (`bwggczkzsqcdeayyysmx`). **Não presumir que uma deficiência do HML existe em produção.**

## 1. Correções exclusivas do ambiente HML (já aplicadas em `lsjlbssmasghzrbfnlkl`)
- `hml_environment_guard`, `hml_access_control`, `is_hml_user_active()`, `hml_diagnostic_summary()`, `hml_user_status()`, `hml_reset_synthetic_data()`, `hml_prevent_profile_escalation()`.
- `10_hml_fix_seed_context_dfl_personal.sql`: converteu `empresa`/`pessoal` → `dfl`/`personal` **apenas** nos 2 UUIDs de homologação (`5a9acbe1-6699-439b-9465-82184f95ae5f` e `22222222-2222-4222-8222-222222222202`). **Nunca aplicar em produção.**

## 2. Reconciliação de contratos históricos (aplicada no HML; auditar equivalência antes de produção)
- `09_hml_v84_atomic_batch_delta.sql` (espelho seguro de `supabase/migrations/20261009195028_v84_financial_integrity.sql`, sem push/bot e com `enforce_atomic = false`):
  - `public.dfl_commit_financial_batch(uuid, jsonb)` + `dfl_transaction_cash_effect`, `dfl_account_metadata`, `dfl_transaction_cash_identity`
  - RLS e policies em `public.finance_sync_batches`
  - Trigger `dfl_server_sync_version` (`dfl_stamp_sync_version()`) nas 16 tabelas atômicas.
- `11_hml_schema_column_parity_delta.sql` (causa raiz `FIN-01 P0` comprovada em logs Postgres do HML: `DFL_UNKNOWN_COLUMN:categories/is_archived`; aditiva e idempotente, aplicada em `lsjlbssmasghzrbfnlkl` com prova `ROLLBACK` 4/4 tabelas + replay idêntico):
  - `public.categories`: adiciona `is_archived boolean NOT NULL DEFAULT false`
  - `public.goals`: adiciona `saved_amount numeric NOT NULL DEFAULT 0`, `category_id uuid`, `description text`
  - `public.credit_cards`: adiciona `brand text`
  - `public.notifications`: adiciona `is_read boolean NOT NULL DEFAULT false`
- `12_hml_fix_subscriptions_due_day_null.sql` (causa raiz da segunda regressão `FIN-01 P0` na fila de 9 do Muse: `ERROR 23502: null value in column "due_day" of relation "subscriptions"`; aplicada em `lsjlbssmasghzrbfnlkl` com prova `ROLLBACK`: `due_day=15` derivado de `next_due_date`, `due_day=1` fallback, replay idêntico):
  - Sanitiza `subscriptions.due_day` nulo dentro de `public.dfl_commit_financial_batch`, permitindo drenagem atômica da fila já enfileirada sem limpeza.
- **Pendente de exportação somente leitura do banco de referência (fora do repositório):**
  - `public.dfl_commercial_import_batch`
  - `public.dfl_commercial_allocate_idempotent`
  - `public.dfl_commercial_reverse_allocation`
  - `public.dfl_commercial_allocate`

## 3. Novas migrações funcionais destinadas à produção
- **Nenhuma** nesta rodada. Todas as evoluções deste lote (`FIN-01` diagnóstico, `FIN-22`, `FIN-25`, `FIN-27`, `defaultAccount` e demais correções web) preservam o schema existente; auditar equivalência das colunas do Delta 11 em produção somente após reconexão autorizada.
