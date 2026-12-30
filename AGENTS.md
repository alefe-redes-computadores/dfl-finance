# AGENTS.md — fonte canônica das determinações ONE (DFL Finance)

Este arquivo é a fonte única. `CLAUDE.md` apenas o referencia. Responder ao dono (Álefe, não técnico) em português simples, sem jargão.

## ONE Engineering Constitution + Global Visual Excellence Standard
- Fazer funcionar é o mínimo. Excelência visual, inteligência contextual, autonomia proativa, consistência e eficiência são requisitos obrigatórios de conclusão.
- Régua de satisfação alta: melhoria relativa ou "passa nos testes" não basta. Avaliar como produto profissional contemporâneo, bonito, intuitivo, proporcional e coerente.
- Não preservar estrutura inadequada só porque funciona. Não depender do dono para apontar cada defeito; melhorar por iniciativa, preservando funcionalidades, contratos e proteções.
- Eficiência: acertar na 1ª implementação; sem auditorias intermináveis nem trabalho repetido.
- Evidência honesta (ZERO FALSE GREEN): nunca declarar pronto/publicado sem verificar; dizer o que não foi feito.
- Respeitar HOLDs: só retomar uma frente com autorização expressa do dono.

## Proteções permanentes
- Este é o sistema FINANCEIRO: nunca misturar credenciais, sessões ou filas com o bot comercial do Site/Entregas. Não reformular o bot financeiro sem ordem.
- Dados financeiros e de clientes são privados: não copiar, não expor, não enviar mensagens reais de teste.
- Não enfraquecer testes; desenvolver na branch designada da sessão; PR, merge e deploy só quando o dono pedir.

## Padrão permanente DFL Finance GOLD 360 (Caderno Mestre — 24/12/2026)
- **Identidade e superfícies (FIN-C123 / C124):** tema escuro **grafite** (`#0E151B` / `#131C24` / `#1A252F`) e claro **marfim** (`#F7F6F2` / `#FFFFFF` / `#EFECE5`). A cor pertence ao significado (`src/lib/designTokens.ts`): esmeralda (`#50C9A0` / `#0F766E`) para Certim, receitas e confirmação; coral/vermelho para despesas e erros; âmbar (`#E9B65F` / `#B45309`) para Empresa; azul (`#79B4F8` / `#1D4ED8`) para Pessoal. Preservar ativos oficiais R06 em `assets/branding`.
- **Tipografia (FIN-C125):** pesos **500, 600 e 700** como referência transversal; não reintroduzir `font-black` ou `font-extrabold` indiscriminadamente em telas e componentes.
- **Contexto equilibrado (FIN-C30-R2):** `ContextToggle` mantém largura e altura iguais (`grid-cols-2`), ícones Lucide (`Store`/`User`) e cores semânticas âmbar/azul, respeitando `appMode === 'personal_only'`.
- **Certim transversal:** toda superfície de comando, busca, ajuda e voz usa identidade **Certim** (esmeralda), preservando motores locais, isolamento WhatsApp e Gemini opcional sem inventar dados.
- **Interação e integridade (FIN-C146 / C148 / C149):** `MoneyInput` e `SelectField` expõem contrato acessível (`required`, `invalid`, `error`, `aria-describedby`, `shake` 220 ms com `prefers-reduced-motion`). `src/lib/validation.ts` falha fechado em erros de leitura para impedir exclusões inseguras.
- **Gráficos `ProjectionChart`:** `src/components/ProjectionChart.tsx` (diário na Home) e `src/components/dashboard/ProjectionChart.tsx` (cenários 12 meses em Análises) são intencionalmente distintos — não mesclar sem compatibilizar contratos.
- **Testes legados:** quando uma evolução aprovada tornar uma expectativa antiga obsoleta, atualizar o teste com justificativa explícita — nunca silenciar falhas.

## Execução autônoma contínua & Implementation First (24/12/2026)
- **Implementation First:** priorizar transformação real do produto (UI PRIME, adoção transversal de componentes, inteligência contextual Certim, integridade financeira e performance). Documentação e testes são instrumentos de qualidade, nunca substitutos de implementação; evitar relatórios longos ou auditorias repetitivas.
- **Execução contínua (sem micro-paradas):** operar no ciclo `IDENTIFICAR → IMPLEMENTAR → VALIDAR → PERSISTIR → PRÓXIMA LACUNA → CONTINUAR`. Não encerrar após um lote pequeno, componente isolado ou commit verde; continuar até concluir todas as frentes tecnicamente viáveis ou encontrar bloqueador/decisão soberana real.
- **Bloqueadores parciais não param a missão:** ausência de sessão Supabase autenticada ou APK físico não impede evoluir código, componentes, telas e build. Isolar o bloqueador, registrar em uma linha e seguir nas demais frentes.
- **Orçamento de recursos:** manter documentação concisa e incremental (preferir atualizar `AGENTS.md` e o doc vivo existente). Manter apenas testes que protejam segurança, integridade financeira, contratos e regressões reais.
- **Governança HML × Produção (25/12/2026):** manter conexão exclusivamente no Supabase HML (`lsjlbssmasghzrbfnlkl`) durante toda engenharia e certificação. Nunca presumir que deficiência do HML existe em produção. Distinguir explicitamente correções exclusivas de HML, reconciliações históricas e novas migrações produtivas em `supabase/hml/MIGRATION_CLASSIFICATION.md`. Merge, produção e alterações produtivas permanecem em HOLD até autorização soberana específica.
- **Execução contínua permanente (25/12/2026):** relatórios de progresso não encerram a execução; avançar autonomamente até concluir todo o escopo executável ou encontrar impedimento externo/decisão indispensável do proprietário, preservando a fila histórica do Muse e sem microdeploys ou APK intermediário.
- **Reconciliação de CI e encerramento (26/12/2026):** testes locais aprovados não substituem os workflows remotos (Chromium Visual Lab, WhatsApp Pilot Isolated Lab e Finance Experience GOLD). Investigar e corrigir causas reais sem enfraquecer testes ou proteções. Só interromper quando todo o escopo autorizado estiver concluído e certificado, houver necessidade real de autorização soberana, impedimento externo incontornável ou risco concreto aos dados/segurança.
- **GOLD-F01 a GOLD-F04 / GF01–GF09 (26/12/2026):**
  - `GOLD-F01` (Cartões): autoridade compartilhada `getCardLimitSnapshot` (limite total, comprometido, disponível, exposição futura e `%` em centavos inteiros) reconciliando `credit_invoices` + `transactions` por ciclo sem falso 0% nem dupla contagem.
  - `GOLD-F02` (Certim): consultas determinísticas locais (categoria, projeção, continuidade, correção de intenção e troca de contexto) nunca empurram perguntas resolvíveis para o Gemini nem retornam "Nenhum resultado local" indevido.
  - `GOLD-F03` (Exclusão protegida): movimentações com `goal_id` são bloqueadas **no modal de UI e na persistência**, nomeando a meta real e oferecendo navegação direta `Gerenciar meta` (sem botão `Excluir`).
  - `GOLD-F04` (Reservas virtuais): contribuições/retiradas de metas não contaminam caixa, orçamento, receitas, despesas realizadas ou agregações do Certim e devem ser rotuladas como reserva virtual.
  - Isolamento/Diagnóstico/i18n: notificações filtradas por `effectiveContext` e pertencimento do cartão; `safeFormatDate` sempre em `pt-BR`; recibos de lotes confirmados (`finance_sync_batches`) expostos em somente leitura em `/data-safety`.
- **GOLD-F08 a GOLD-F10 (fechamento estrutural pós-`b8e015a`, 26/12/2026):**
  - `GOLD-F08` (Sincronização): auto-sync de abertura na Home throttled por sessão quando `pendingCount === 0` (sem sync redundante a cada navegação); `/data-safety` exibe card duplo (`Lotes confirmados` × `Aguardando confirmação`), lista segura dos pendentes com erro real e botão `Tentar sincronizar novamente` sem descartar operações.
  - `GOLD-F09` (Cartões): autoridade `isCardExpenseSettled` — compra no cartão com `status='pending'` nunca gera falso `R$ 0,00` mesmo se `affects_balance=true` (somente fatura `paid` ou `affects_balance=true && status='done'` é considerada liquidada); faturas exibem reconciliação (`Itens listados` + `Saldo anterior / itens não detalhados` = `Total reconciliado`), rótulo `Em formação` para ciclos futuros e botão `Pagar fatura` oculto em ciclos pagos/futuros.
  - `GOLD-F10` (Certim local-first): `/assistant/chat` resolve perguntas determinísticas (agregação por categoria com `breakdown`, projeção com metodologia linear explícita, receitas, despesas e fluxo) localmente **antes** de acionar Gemini; status honesto `Certim local`; memória de `/search` reiniciada na troca `dfl ↔ personal`; reservas de meta (`goal_id`) abrem tela dedicada `Reserva de meta` (nunca editor de receita) e exibem badge `Reserva` em recentes da Home e no Extrato.
- **GOLD-F11 (Autoridade resiliente de sincronização pós-`4615ef4`, 26/12/2026):**
  - Toda operação `delete` em `addToSyncQueue` (incluindo `handleClearChat` em `chat_history`) DEVE preservar o registro completo (`user_id`, `_sync_base`, `deleted_at`).
  - Operações conversacionais (`chat_history`, `chat_sessions`) inválidas/legadas são isoladas como `DFL_REVIEW_REQUIRED` (preservadas na fila, sem descarte nem ACK fabricado) e **nunca** bloqueiam a confirmação remota nem o backoff de operações financeiras independentes.
  - `/data-safety` distingue explicitamente `Precisa de revisão` × `Aguardando` sem produzir falso verde geral quando houver pendências.
  - `GF02` (categorias dinâmicas): `financialReadOnlyQuestions.ts` resolve categorias existentes por nome normalizado/tolerante com preposições flexíveis (`com`, `em`, `na categoria`, `de`, `da`, `do`) e `GF03` nomeia a meta e contagem/soma vinculada no modal de exclusão da própria meta.

- **R15 sucessão terminal:** comprovantes de baixa reconstruídos exclusivamente de registro financeiro salvo, escopado ao dono e contexto; sem simular prova bancária nem emitir a partir de edição não salva. Certim distingue competência de caixa, não soma novamente o fluxo mensal ao saldo atual, resolve cláusulas separáveis e continua consultas com período explícito. Atalhos e voz em área própria no fluxo da tela, sem cobrir lançamentos.
- **R22 autoridade semântica e temporal canônica:** `classifyTemporalStatus` / `formatCivilDateBR` em `src/lib/financialMetrics.ts` unificam `paid`, `overdue`, `due_today`, `forming`, `future`, `pending` e `no_date` entre `getFinancialTransactionState`, `resolveKnownCommitments`, `collectUnifiedSignals` e Certim (nunca marcar obrigação futura como vencida nem `"vence hoje"` como vencida). `MONTH_PERIOD_PATTERN` protege datas ISO (`(?![-/])`) e `scanCertimPeriods` propaga ano explícito da direita para a esquerda em meses adjacentes (e vira ano em consultas futuras explícitas). Exclusões em `financialReadOnlyQuestions.ts` aceitam `exceto descrição`, `sem considerar`, `nem`, prefixos genéricos (`despesa`/`lançamento`) e múltiplas categorias de mesmo nome exato; `inferPositiveMarkerDescription` pontua por seletividade sem hardcode; `menor/maior categoria` entra no `rank` canônico; `clearsExclusions` restaura a consulta sem exclusões e o chat compartilha um único `queryRef` por turno.
- **Identidade ONE R06 Finance:** o master vigente é o pacote oficial do proprietário em `brand/r06/finance/` (assinatura `#20C77A`); substitui o derivado `assets/branding/finance-r06.svg`.

- **Android HML (27/12/2026, autorização expressa):** variante paralela `com.dflfinance.app.hml`, nunca substitui a B1084 produtiva. O pacote oficial `com.dflfinance.app` e sua assinatura, sessão e dados permanecem intocados; HML usa apenas o Supabase/Vercel de homologação, callback exclusivo e nenhuma atualização produtiva. Não gerar APK antes da certificação e publicação HML consolidada.

## Identidade visual ONE R06 (23/12/2026)
Masters são autoridade visual obrigatória; regras em `docs/ONE-IDENTIDADE-R06.md`. Nunca alterar `appId`, assinatura, sessão ou dados por causa de identidade.
