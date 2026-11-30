# DFL Finance — Design Reference 360 (uso cruzado futuro)

**Propósito:** extrair princípios, não copiar automaticamente código. Fonte: R467 main e R468 Gold isolada. Finance mantém autoridade exclusiva sobre o domínio financeiro.

| Padrão | Componentes/fontes | Responsabilidade | Condições para eventual reaproveitamento |
|---|---|---|---|
| Página Mais | `src/app/(app)/more/page.tsx`; `src/components/ContextToggle.tsx` | Perfil, PF/PJ, atalhos contextuais e acordeões | Copiar a lógica de hierarquia/continuidade, não contas ou papéis financeiros; preservar identidade do app destino |
| Comando contextual | `src/app/(app)/search/page.tsx`; `src/components/FinancialCommandHub.tsx`; `src/lib/financialCommandHub.ts` | Sugestões, voz, filtros e navegação por intenção | Recriar provedores de dados/ações em domínio próprio; não reutilizar o parser financeiro para entregas |
| Inteligência | `src/components/home/HomeDecisionPulse.tsx`; `src/lib/homeDecisionSnapshot.ts`; `src/lib/financial-intelligence.ts` | Prioridade, confiabilidade e observações explicáveis | Preservar estados desconhecidos, evidências e deduplicação; nunca tratar ausência de dados como risco |
| Comprovantes | `src/app/(app)/receipts/page.tsx`; `src/app/(app)/import/page.tsx` | Biblioteca versus importação assistida para revisão | UIs compartilham entrada canônica, mas motores e segurança são Finance-only |
| Avisos | `src/app/(app)/notifications/page.tsx`; `src/components/NativeNotificationManager.tsx`; `src/lib/nativeNotifications.ts` | Preferências, notificações Android e navegação | Adaptar categorias/consentimento por app; jamais confundir push/local/WhatsApp |
| Atualizações | `src/app/(app)/updates/page.tsx`; `src/lib/nativeApkUpdater.ts`; `src/lib/mobileUpdatePolicy.ts`; `src/lib/apkUpdateNotifications.ts` | APK instalado, versão certificada, download/cancelamento e permissão | Requer assinatura, package ID, workflow e canal de releases próprios; não copiar certificados |
| Sincronização discreta | `src/components/NetworkStatus.tsx`; `src/lib/networkNoticePolicy.ts`; `src/lib/syncBadgePresentation.ts` | Diferenciar ciclo saudável, pendências, offline, falhas e estados não verificados | Transportar contrato de estados, não a engine financeira; nunca sinalizar sucesso não comprovado |

## Proibições operacionais

- Sem alterações em `dfl_*`, Edge Functions alheias, RLS global ou VPS.
- Sem integração Finance↔Site↔Entregas nesta missão.
- Sem compartilhar transações, usuários ou valores reais em screenshots de referência.
- Sem declarar componentes prontos no destino sem gates funcionais e homologação física.

## Critério de qualidade

A referência principal é **Organization by Design + Contextual Disclosure + Silent by Design + Design Preservation**, preservando navegabilidade de 360/390/412 px, fontes ampliadas e foco acessível.