# ONE — DFL Finance | Evolução Cumulativa GOLD 360 (24/12/2026)

- **Base (`main`):** `72544059871196b1abab75d52da5eb1fb267e18b`
- **Branch:** `finance/gold-360-evolution-20261224`
- **PR em rascunho:** https://github.com/alefe-redes-computadores/dfl-finance/pull/11
- **Referência:** `DFL FINANCE — CADERNO MESTRE GOLD` (6 PDFs, 182 páginas, 177 capturas originais)
- **Governança:** merge e publicação em produção permanecem em **HOLD** até homologação independente.

## Matriz Cumulativa do Caderno Mestre GOLD (12 grupos editoriais)

| Grupo / Faixa | Tema / IDs principais | Estado real | Implementação / Evidência | Pendência residual |
|---|---|---|---|---|
| **G01 (001–006)** | Contexto, fundação e componentes compartilhados | Implementado parcialmente | `src/lib/designTokens.ts`, `src/components/PageHeader.tsx`, `src/components/CertimContextualCard.tsx`, `AGENTS.md` | Migrar gradualmente páginas secundárias legadas para `PageHeader` único |
| **G02 (007–031)** | Identidade, cores semânticas, contexto C30-R2, Certim | Implementado integralmente (fundação) / Aguardando validação visual | `ContextToggle.tsx` (`grid-cols-2`, âmbar/azul, Lucide `Store`/`User`), `globals.css`, `ThemeContext.tsx`, `designTokens.ts` | Validação visual em APK Android real |
| **G03 (032–056)** | Movimentações, teclado monetário, seletores, relações | Implementado parcialmente | `MoneyInput.tsx` e `SelectField.tsx` com contrato acessível (`id`, `required`, `invalid`, `error`, `aria-describedby`, `shake`), pesos C125 | Revisão visual tela-a-tela de todos os fluxos de edição/parcelamento |
| **G04 (057–070)** | Home, contas e cartões (`FIN-C48–57`) | Implementado parcialmente | `ContextualCommandBar.tsx` e `ContextualInsightCard.tsx` com identidade Certim esmeralda; `ProjectionChart.tsx` diário preservado e documentado | Adotar `PageHeader` nas telas internas de contas/cartões e validar Home renderizada |
| **G05 (071–086)** | Planejamento e análise | Implementado parcialmente | `dashboard/ProjectionChart.tsx` (12 meses) preservado e documentado; pesos C125 normalizados | Revisão visual detalhada de metas, orçamentos e saúde financeira |
| **G06 (087–102)** | Gestão comercial e MEI | Aguardando validação | Pesos C125 normalizados; motores comerciais e MEI preservados intactos | Homologação visual e conferência de estados com dados reais |
| **G07 (103–114)** | Entidades, contatos, conciliação e documentos | Implementado parcialmente | Pesos C125 normalizados; motores de conciliação e comprovantes preservados | Padronizar cabeçalhos internos com `PageHeader` |
| **G08 (115–133)** | Mais, configurações, segurança, backup | Implementado parcialmente | `BottomNav.tsx` (`Início` / `Extrato` / `+` / `Análises` / `Mais`), `.app-nav-shell` grafite/marfim + esmeralda; restauração automática continua bloqueada | Conferência visual de todas as subpáginas de configurações |
| **G09 (134–142)** | Certim unificado (`FIN-C109–115`) | Implementado integralmente (identidade + skin adaptativa) | `CertimContextualCard.tsx` (4 formas: `compact`, `contextual`, `priority`, `silent`), `ContextualCommandBar.tsx`, `FinancialCommandHub.tsx`, `FinanceVoiceOrb.tsx`, `ContextualInsightCard.tsx`, `FinancialCommandHelp.tsx`, `FinancialQuestion360Answer.tsx`, `FinancialReadOnlyAnswer.tsx`, `FinancialScopedAnswer.tsx` | Expandir adoção do `CertimContextualCard` para estados vazios/falhas de subpáginas |
| **G10 (143–157)** | Padrão canônico (`FIN-C118–131`) | Implementado parcialmente | `designTokens.ts` (C123/C124), tipografia 500/600/700 em 64 arquivos (C125), `PageHeader.tsx` (C119), `BottomNav.tsx` (C120), `MoneyInput`/`SelectField` | Inspeção visual 320/390/430 px e desktop em claro/escuro |
| **G11 (158–171)** | Cobertura residual (`FIN-C132–145`) | Aguardando validação | Pesos C125 normalizados; rotas existentes preservadas | Laboratório visual individual de radar, simulações, login e offline |
| **G12 (172–177)** | Interação premium (`FIN-C146–150`) | Implementado integralmente (contratos) / Aguardando validação física | `validation.ts` fail-closed (`FIN-C149`), `MoneyInput`/`SelectField` acessíveis (`FIN-C146`), `.dfl-field-shake` 220 ms com `prefers-reduced-motion` (`FIN-C148`) | Teste tátil (haptics) e teclado físico no Android real |

## Testes legados e novos testes

- **Testes legados atualizados:** nenhum teste legado precisou ser enfraquecido ou removido.
- **Novos testes adicionados:**
  - `src/__tests__/validationFailClosed.test.ts` (7 casos — fail-closed em erros de leitura)
  - `src/__tests__/designTokensGold.test.ts` (4 casos — superfícies grafite/marfim, 19 papéis semânticos, pesos 500/600/700, tempos 80–260 ms)
  - `src/__tests__/premiumFieldAccessibility.test.tsx` (2 casos — contrato acessível de `MoneyInput` e `SelectField`)
  - `src/__tests__/goldFoundationComponents.test.tsx` (4 casos — `PageHeader` e `CertimContextualCard`)

## Auditoria `catch` silencioso em `src/lib/` (`FIN-C149`)

- `src/lib/validation.ts`: corrigido para **falhar fechado** (`recordExists` propaga erro; `checkRecordExistsSafe` retorna `null`; `hasDependencies` retorna `true` em erro de leitura).
- Demais ocorrências de `catch { return false/[]/null }` em `src/lib/` estão restritas a helpers de `sessionStorage`/`localStorage` (`assistantChatHandoff`, `voiceHandoff`, `contextualSearchHandoff`, `financialCommandHub`, `apkUpdateNotifications`, `nativeNotificationScope`), sem impacto em cálculos financeiros ou exclusão de registros.

## Supabase / Claude / Ativos oficiais

- **Supabase / migrações:** nenhuma migration SQL necessária neste lote.
- **Ativos oficiais R06:** preservados intactos em `assets/branding`.
- **Variáveis de laboratório para build local:** mesmas utilizadas pelos workflows oficiais `.github/workflows/finance-gold-pr.yml` e `.github/workflows/finance-gold-visual.yml` (`NEXT_PUBLIC_SUPABASE_URL=https://supabase.invalid`).

## Lote cumulativo de adoção estrutural + performance (24/12/2026)

- **8 páginas internas migradas para `PageHeader` (`FIN-C119`) + `CertimContextualCard` (`FIN-C110`/`C128`) ligado a dados reais:**
  - `src/app/(app)/accounts/page.tsx` (alerta prioritário de saldo consolidado negativo + compacto de pendências de sincronização)
  - `src/app/(app)/cards/page.tsx` (alerta prioritário de cartão acima de 80% do limite)
  - `src/app/(app)/budgets/page.tsx` (alerta contextual/prioritário de orçamento >= 80% / >= 100%)
  - `src/app/(app)/goals/page.tsx` (alerta prioritário de meta vencida e não concluída)
  - `src/app/(app)/commercial/page.tsx` (alerta prioritário de erro de leitura com proteção de edição + aviso contextual quando sem lojas)
  - `src/app/(app)/contacts/page.tsx` (alerta contextual de valores a receber vinculados a contatos)
  - `src/app/(app)/conciliation/page.tsx` (alerta contextual de lançamentos aguardando revisão manual)
  - `src/app/(app)/settings/page.tsx` (`PageHeader` canônico + superfície grafite/marfim)
- **Correção real de compatibilidade Tailwind v3:** removidas opacidades inválidas `/92` e `/94` nas páginas migradas (`budgets`, `goals`, `contacts`, `conciliation`).
- **Otimização real de performance em `/transactions/new`:** lazy-loading (`next/dynamic` com `ssr: false`) de `ReceiptModal`, `CameraCapture`, `QRCodeScanner`, `IconPicker`, `TransferModal`, `ModalFinancing` e `ModalEmprestimo`:
  - **Bundle da rota (`/transactions/new`):** `126 kB` → **`26.4 kB`** (**-99.6 kB / -79%**)
  - **First Load JS (`/transactions/new`):** `591 kB` → **`463 kB`** (**-128 kB / -21,7%**)
  - **Shared JS:** `103 kB`
  - **Compilação:** `96 s` → `52 s`
- **Gates verificados:** `typecheck` (0 erros), `lint` (0 erros/0 avisos), `jest` (**85/85 suítes, 448/448 testes**), `npm run build` (**exit 0** com variáveis de laboratório oficiais do CI).
- **Waves 1–3 (`PageHeader` + remoção de rótulos técnicos `V172`–`V179` / `ONE FINANCE BRAIN`):** migradas mais **17 páginas** (`agenda`, `cash-pressure`, `financial-health`, `financial-trends`, `monthly-review`, `planning`, `intelligence-center`, `intelligence-center/observations`, `commitment-center`, `spending-pulse`, `review`, `updates`, `commercial/mei`, `commercial/ledger`, `commercial/operation`, `commercial/overview`, `commercial/simulation`).
- **Wave 4 (`PageHeader` + correção de sticky headers transparentes Tailwind v3):** migradas mais **6 páginas** (`data-safety`, `notification-center`, `debts`, `loans`, `tags`, `reports`) e corrigidos **15 arquivos** com opacidades inválidas `/92` e `/94` (`accounts/details`, `accounts/new`, `assistant/settings`, `budgets/details`, `cards/details`, `contacts/details`, `contacts/new`, `financings/details`, `financings`, `goals/new`, `import-csv`, `import-invoice`, `notifications`, `receipts`, `subscriptions`), restaurando superfícies sólidas grafite/marfim (`#F7F6F2/95` / `#0E151B/95`).
- **Wave 5 (`PageHeader` + Certim):** migradas mais **5 páginas operacionais principais** (`assistant`, `import-csv`, `subscriptions`, `financings`, `receipts`) — **total unificado: 36 páginas internas**.
- **Wave 6 (`#F7F6F2` + formulários `PageHeader`):** unificadas **26 telas** para o fundo marfim canônico `#F7F6F2` (`FIN-C123`), corrigidas opacidades `/88` e migrados mais **4 formulários** (`subscriptions/new`, `goals/new`, `debts/new`, `transactions/card-expense`) — **total unificado: 40 páginas internas**.
- **Waves 7–8a (`PageHeader` + correção `/92` final):** migradas mais **17 páginas** (`admin/sync`, `assistant/settings`, `categories`, `import`, `import-invoice`, `notifications`, `projections`, `accounts/new`, `budgets/new`, `contacts/new`, `financings/new`, `loans/new`, `accounts/details`, `budgets/details`, `cards/details`, `contacts/details`, `subscriptions/details`) e removida a última opacidade inválida Tailwind v3 `/92` em `accounts/new` — **total unificado: 57 páginas internas**. `typecheck`, `lint`, `jest` (85/85 suítes, 448/448 testes) e `build` (81 rotas, compilação em 41 s) aprovados com variáveis de laboratório do CI.
- **Wave 8b (`PageHeader` final nas telas secundárias/detalhes/assistente):** migradas as últimas **6 páginas** (`debts/details`, `financings/details`, `goals/details` — removendo eyebrow em inglês `"Goal details"`, `loans/details`, `assistant/chat` com identidade **Certim** e `assistant/report`) — **total unificado: 63 páginas internas**. Restam apenas 8 telas intencionalmente próprias (`home`, `more`, `transactions`, `analysis`, `search`, `cards/new`, `transactions/new`, `transactions/details`).
- **Wave 9 (Certim contextual com dados reais em 8 páginas operacionais):** integrado `CertimContextualCard` (`priority` / `contextual` / `compact` / `silent`, sem inventar dados) em `debts`, `loans`, `subscriptions`, `financings`, `agenda`, `reports`, `planning` e `spending-pulse`. `typecheck`, `lint`, `jest` (**85/85 suítes, 448/448 testes**) e `build` (**81 rotas, compilação em 33,2 s**) aprovados com variáveis de laboratório do CI.
- **Waves 10–11 (performance + unificação de superfícies raiz grafite/marfim):** lazy-loading (`next/dynamic`, `ssr: false`) de 5 gráficos/módulos em `/analysis` (rota `23,8 kB` → **`15,3 kB`**, First Load `580 kB` → **`573 kB`**) e 5 modais/scanners em `/transactions/details` (rota `31,2 kB` → **`29,8 kB`**, First Load `470 kB` → **`459 kB`**); unificação das superfícies raiz para `#0E151B` / `#F7F6F2` em **40 arquivos** (eliminando `bg-[#f6f7f8]` e `dark:bg-slate-900/950` de containers de página, incluindo `home`, `analysis`, `more`, `transactions`, `contacts` e modais). `typecheck`, `lint`, `jest` (**85/85 suítes, 448/448 testes**) e `build` (**81 rotas, 40 s**) aprovados.
- **Wave 12 (performance em `/cards`):** extraído `PersonalizeOrderModal` (com `@hello-pangea/dnd`) para `src/components/cards/PersonalizeOrderModal.tsx` com carregamento sob demanda (`next/dynamic`, `ssr: false`), já em grafite/marfim, rótulo `"Salvar ordem"` e correção da reordenação sobre a lista ordenada — rota **`43,2 kB` → `14,1 kB` (-29,1 kB / -67,4%)**, First Load JS **`276 kB` → `247 kB` (-29 kB)**. `typecheck`, `lint`, `jest` (**85/85 suítes, 448/448 testes**) e `build` (**81 rotas, 34,0 s**) aprovados.
- **Wave 13 (F02 Certim + F03 interação acessível em formulários):** `CertimContextualCard` passou a quebrar linha sem `truncate` no modo `compact`, exibir `evidence` e selo `Estimativa`, ampliar toque (`min-h-9`) e expor `role="alert"` (prioritário) / `role="status"` (+2 testes unitários); contrato `FIN-C146`/`FIN-C148` (`required`, `invalid`, `error`, `aria-describedby`, `shake`) conectado aos campos de valor em `subscriptions/new`, `debts/new`, `loans/new` e `budgets/new`. `typecheck`, `lint`, `jest` (**85/85 suítes, 450/450 testes**) e `build` (**81 rotas, 34,9 s**) aprovados.
- **Wave 14 (correção real da emenda de fundo no shell `.app-page` + contratos CI/laboratório visual):** `globals.css` e `src/app/layout.tsx` alinhados para `#F7F6F2` / `#0E151B` (`--dfl-premium-route-surface`), eliminando a divergência `shell=rgb(15,23,42)` vs `route=rgb(14,21,27)` capturada pelo laboratório Chromium em `/home`, `/transactions`, `/more`, `/receipts`, `/notifications`, `/settings` e `/transactions/new`. Contratos legados atualizados com justificativa semântica: `check-r468` (`#f8f9fa` → `#F7F6F2`), `check-r470` (`#020617`/`slate-900` → `#0E151B`/`#F7F6F2`), `check-r428`/`check-r429` (`DFL Comando` → `Certim`) e `r468-visual-lab.mjs` (seletores `Certim` e `#0E151B`). **Laboratório Chromium (`51665668191`): PASSOU 100% GREEN.**
- **Wave 15 (paridade V163 / contratos legados Certim e PageHeader):** atualizados 6 scripts que ainda exigiam rótulos/classes antigas substituídas pela evolução aprovada (`check-r410`: `goals` via `PageHeader`; `check-r411`/`check-r412`: `Certim financeiro`; `check-r419`/`check-r421`: `Dispensar orientação`; `check-r431`: `Ajuda do Certim`). **PR isolation (`51668044985`): PASSOU 100% GREEN.**
- **Wave 16 (inspeção das 93 capturas reais Chromium `51665668191` + 4 correções visuais):** corrigido `ContextToggle` truncado (`Em...`/`Pes...`) em `/transactions/new` (movido para linha própria em largura total); unificados os eyebrows do Certim em `src/lib/contextualCommand.ts` (`Certim · Extrato`, `Certim · Análises`, `Certim · Cartões`); adicionado fallback com inicial quando o avatar falha em `/more`; ajustado subtítulo de `/commercial` para `"Organizações, lojas e taxas"`. `typecheck`, `lint`, `jest` (**85/85 suítes, 450/450 testes**) e contratos `r429`/`r468`/`r470` aprovados.
- **Pendência residual honesta:** cobertura visual complementar de **320 px, 430 px, desktop, tema claro (`#F7F6F2`) e contexto Pessoal** concluída no run `51686807947` (**`875/875 PASS`, `0` falhas, 122 capturas**).
- **Wave 17 (Guardian R12 — AV01/AV05/AV09 + pipeline Android):**
  - **AV01 (`src/app/(app)/transactions/new/page.tsx`):** header aberto sem caixa externa tripla, hero unificado **Tipo + Valor** (`#131C24` / `#F7F6F2` com divisória sutil) e campos principais tonais sem bordas pesadas aninhadas — preservando 100% dos seletores relacionais, OCR, validações, parcelamentos, recorrências e proteções.
  - **AV05 (`src/app/(app)/commercial/page.tsx`):** adicionada faixa de **Resumo da estrutura comercial** com dados reais (`Organizações`, `Lojas ativas`, `Plataformas`; exibe `—` em carregamento/erro) acima da grade responsiva (`grid-cols-2 sm:grid-cols-3`) em grafite/marfim.
  - **AV09 (diagnósticos de dev):** `candidate-server.log` do run `51686807947` sem erros de runtime; o ícone `N` nas capturas é exclusivamente o indicador de modo `dev` do Next.js usado pelo `r468-visual-lab.mjs`.
  - **Pipeline Android recuperado:** `.github/workflows/android-build.yml` está íntegro (gera `android/` via Capacitor, preserva `com.dflfinance.app`, assinatura estável `DFL_FINANCE_STABLE_SIGNING_V1` via secret `DFL_FINANCE_DEBUG_KEYSTORE_BASE64`, gate `V163–R467` e verificação criptográfica `apksigner` / `ApkVerifier`). Disparo por `workflow_dispatch` mantido em **HOLD** até autorização.
  - **Pendências externas reais:** build e teste em aparelho Android físico (teclado IME, vibração tátil e *safe-area*), janela de cota diária do Vercel (rate limit de Hobby plan) e homologação independente pelo Guardian. Merge e produção permanecem em **HOLD**.
- **Waves 18–20 (fechamento AV01–AV09):**
  - **AV01 (`src/app/(app)/transactions/new/page.tsx`):** concluído o desencaixotamento tonal de todas as linhas relacionais (`Categoria`, `Cartão`, `Conta`, `Fornecedor / Cliente`), remoção de rótulos duplicados e `Data` visível acima do CTA já em `390 px`.
  - **AV02 (`src/app/(app)/home/page.tsx`):** eliminada a duplicação `"Seu financeiro, agora"` na 1ª dobra (topo renomeado para `"Pulso do mês"` / `"Resumo do período"` em esmeralda/semibold).
  - **AV03 (`src/app/(app)/more/page.tsx`):** modais `PreferencesModal` e `ExportModal` alinhados aos tokens grafite/marfim (`#131C24` / `#0E151B/65` / `#F7F6F2`).
  - **AV05 (`scripts/r468-visual-lab.mjs`):** auditoria sintética isolada `auditPopulatedCommercial` confirmada em `51704245581` (`1 Organização · 2 Lojas ativas · 2 Plataformas` em `390 px` e `desktop`, e perfil `MEI 2026-01`).
  - **AV09 (`src/app/(app)/receipts/page.tsx`):** causa raiz do selo vermelho `1 Issue` em `/more` identificada via captura de `console.error` (`Erro ao carregar comprovantes` no `goBack()` de `/receipts`); alterada para `console.warn` mantendo `setError(...)` na tela. Confirmado ausente em `candidate-more-expanded-390.jpg` (`51704245581`, **`881/881 PASS`, 125 capturas**).
