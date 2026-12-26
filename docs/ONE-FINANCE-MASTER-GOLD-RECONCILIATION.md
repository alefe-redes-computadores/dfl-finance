# ONE Finance — Reconciliação Consolidada MASTER GOLD (PR #11)

- **Branch:** `finance/gold-360-evolution-20261224` (Draft PR #11)
- **Supabase HML:** `dfl-finance-hml` (`lsjlbssmasghzrbfnlkl`) — conectado e isolado
- **Vercel HML:** `https://dfl-finance-hml.vercel.app` (ainda servindo `98e58aa` por bloqueio externo HTTP `402` de cota diária gratuita)
- **Governança:** sem merge, sem APK intermediário, sem alteração em produção (`bwggczkzsqcdeayyysmx`) ou `vault-edge-lab`.

## 1. Status Consolidado FIN-01 a FIN-21

| ID | Tema | Status Real | Evidência / Arquivo Principal |
| --- | --- | --- | --- |
| `FIN-01` | Commit atômico V84 no HML (`dfl_commit_financial_batch`) | **Resolvido no HML** | `supabase/hml/09_hml_v84_atomic_batch_delta.sql` — 5/5 testes ao vivo aprovados em `ROLLBACK`. |
| `FIN-02` | Contexto do seed (`empresa`/`pessoal` → `dfl`/`personal`) | **Resolvido no HML** | `supabase/hml/10_hml_fix_seed_context_dfl_personal.sql` — 18 tabelas corrigidas apenas nos 2 UUIDs HML. |
| `FIN-03` | Home não dizer "Tudo em dia" com fila pendente | **Implementado e testado** | `src/lib/homeInboxSummary.ts`, `src/app/(app)/home/page.tsx`. |
| `FIN-04` | Certim: memória conversacional, consultas compostas e saldo local | **Implementado e testado** | `src/lib/certimConversation.ts`, `src/lib/financialQuestion360.ts`, `src/components/FinancialQuestion360Answer.tsx`, `src/app/(app)/search/page.tsx`. |
| `FIN-05` | Confirmação explícita para exclusão de movimentação | **Implementado e testado** | `src/app/(app)/transactions/details/page.tsx`. |
| `FIN-06` | Descoberta de Contatos | **Implementado e testado** | Item `/contacts` adicionado em `src/app/(app)/more/page.tsx`. |
| `FIN-07` | Classificação honesta de erros em comprovantes | **Preservado (`98e58aa`)** | `src/app/(app)/receipts/page.tsx` e testes vigentes. |
| `FIN-08` | `burnRate` quando média histórica é zero | **Implementado e testado** | `src/hooks/useDashboardMetrics.ts` (fallback para `currentFlow.expense`). |
| `FIN-09` | Gemini/IA opcional por padrão (`ai_enabled: false`) | **Implementado e testado** | `src/lib/userSettings.ts`, `src/app/(app)/assistant/chat/page.tsx`, `src/app/(app)/assistant/page.tsx`, `src/lib/financialReadOnlyQuestions.ts`. |
| `FIN-10` | Isolamento HML / `disable_signup: true` / sem push/bot real | **Verificado no HML** | `lsjlbssmasghzrbfnlkl`: `disable_signup: true`, `0` Edge Functions, `0` `push_subscriptions`. |
| `FIN-11` | Rótulo honesto da fila global em Assinaturas | **Implementado e testado** | `src/app/(app)/subscriptions/page.tsx`. |
| `FIN-12` | Compras no cartão contadas uma vez no ritmo financeiro | **Implementado e testado** | `src/lib/financePace.ts` (checa `credit_card_id` antes de excluir `invoice_id`). |
| `FIN-13` | RPCs comerciais históricas (4 funções) | **Aguardando exportação read-only (Guardian)** | `dfl_commercial_import_batch`, `dfl_commercial_allocate_idempotent`, `dfl_commercial_reverse_allocation`, `dfl_commercial_allocate` não existem no histórico Git do repositório. |
| `FIN-14` | Pagamento integral/parcial, conta pagadora, concorrência e idempotência | **Implementado e testado (Dexie real)** | `src/lib/cardOperations.ts`, `src/app/(app)/cards/details/page.tsx`, `src/__tests__/invoicePaymentAtomicityGold.test.ts`. |
| `FIN-15` | Identificação visual HML, B1083 e SHA (`FIN-OBS-01`) | **Implementado e testado** | `src/components/HmlEnvironmentBadge.tsx` (login + `PageHeader`). |
| `FIN-16` | Sincronização pós-login (`FIN-OBS-02`) | **Observado / Mitigado** | Fluxo `dfl_commit_financial_batch` corrigido no HML (`FIN-01`); requer revalidação no deploy HML pelo Muse. |
| `FIN-17` | Projeções em centavos inteiros + parcelas futuras sem dupla contagem | **Implementado e testado** | `src/app/(app)/projections/page.tsx` (inclui correção `'MMM/yy'`). |
| `FIN-18` | Conciliação bancária `Extrato × Lançamentos` com ambiguidades e duplicidades | **Implementado e testado** | `src/lib/bankConciliationMatcher.ts`, `src/components/StatementConciliationPanel.tsx`, `src/app/(app)/conciliation/page.tsx`. |
| `FIN-19` | Ciclo de vida completo das notificações + mesclagem entre abas | **Implementado e testado** | `src/lib/notificationLifecycle.ts`, `src/app/(app)/notifications/page.tsx` (`mergeNotificationLifecycle`, `storage` event, reload por `user?.id`). |
| `FIN-20` | Autoridade transversal da Central de Inteligência e Observatório | **Implementado e testado** | `src/lib/unifiedIntelligenceSignals.ts`, `src/components/UnifiedSignalsBanner.tsx`, `intelligence-center/page.tsx`, `intelligence-center/observations/page.tsx`, `assistant/page.tsx`. |
| `FIN-21` | Identidade R06, tokens grafite/marfim, ícones Lucide e limpeza de SW/emojis | **Implementado e testado** | `layout.tsx`, `global-error.tsx`, `login/page.tsx`, `public/manifest.json`, `scripts/check-v63-1-brand-assets.mjs` (9/9 OK), `PushNotificationManager.tsx`, `ApiKeyGuideModal.tsx`, `accounts/details/page.tsx`, `more/page.tsx`. |

## 2. Cobertura dos 12 Grupos MASTER GOLD (177 referências → rotas reais)

| Grupo | Escopo | Rotas / Componentes Principais | Estado |
| --- | --- | --- | --- |
| 01 | Fundação Visual & Identidade R06 | `designTokens.ts`, `globals.css`, `layout.tsx`, `manifest.json`, `HmlEnvironmentBadge` | Código alinhado; validação visual final pendente em deploy HML e Android físico. |
| 02 | Autenticação & Acesso | `login/page.tsx`, OAuth Google HML, `disable_signup: true` | Operacional no HML. |
| 03 | Home & Visão Executiva | `home/page.tsx`, `ProjectionChart.tsx`, `homeInboxSummary.ts`, `PageHeader` | Implementado; aguardando re-homologação Muse após deploy. |
| 04 | Movimentações & Lançamentos | `transactions/`, `transactions/new/`, `transactions/details/`, `MoneyInput`, `SelectField` | Implementado com confirmação de exclusão e validação acessível. |
| 05 | Contas & Transferências | `accounts/`, `accounts/details/` | Implementado com Lucide e integridade de saldos. |
| 06 | Cartões & Faturas | `cards/`, `cards/details/`, `cardOperations.ts` | Pagamento integral/parcial atômico e idempotente testado em Dexie/`fake-indexeddb`. |
| 07 | Orçamentos, Metas & Planejamento | `budgets/`, `goals/`, `projections/`, `subscriptions/` | Projeções em centavos inteiros e ritmo corrigido (`FIN-12`/`FIN-17`). |
| 08 | Comercial, Contatos & Recebíveis | `commercial/`, `contacts/`, `more/page.tsx` | UI e descoberta de contatos implementadas; 4 RPCs comerciais aguardam exportação read-only. |
| 09 | Conciliação & Comprovantes | `conciliation/`, `StatementConciliationPanel.tsx`, `receipts/` | Conciliação com correspondência ambígua e duplicidades implementada. |
| 10 | Certim (Busca, Conversa & Voz) | `search/`, `assistant/`, `assistant/chat/`, `certimConversation.ts`, `financialQuestion360.ts` | Memória conversacional, consultas compostas e IA opcional (`ai_enabled: false`). |
| 11 | Central de Inteligência & Notificações | `intelligence-center/`, `observations/`, `notifications/`, `unifiedIntelligenceSignals.ts`, `notificationLifecycle.ts` | Sinais unificados e ciclo de vida com mesclagem cross-tab implementados. |
| 12 | Configurações, Sync & Governança HML | `settings/`, `supabase/hml/MIGRATION_CLASSIFICATION.md` | Deltas 09 e 10 aplicados no HML; 0 novas migrações produtivas neste lote. |

## 3. Portões Externos Abertos (ZERO FALSE GREEN)

1. **Publicação Web HML (Vercel `402`):** limite diário gratuito (`api-deployments-free-per-day`) impediu novo deploy em `dfl-finance-hml.vercel.app`. A URL ainda serve `98e58aa` até a janela de reset.
2. **4 RPCs comerciais históricas:** exportação somente leitura do banco de referência coordenada pelo Guardian (não existem no Git).
3. **Re-homologação independente do Muse:** depende da publicação da candidata consolidada no HML após reset da cota Vercel.
4. **Homologação física Android:** teclado nativo, vibração tátil, safe-area, upgrade in-place e performance real permanecem condicionados ao dispositivo físico (nenhum APK intermediário gerado).
