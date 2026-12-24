# ONE — DFL Finance | Evolução GOLD 360 (24/12/2026)

- **Base (`main`):** `72544059871196b1abab75d52da5eb1fb267e18b`
- **Branch:** `finance/gold-360-evolution-20261224`
- **Referência:** `DFL FINANCE — CADERNO MESTRE GOLD` (6 PDFs, 182 páginas, 177 capturas originais) + `ONE-FINANCE-MANDATO-GOLD-i4159p.md`
- **Governança:** sem merge, sem deploy em produção, sem alterações destrutivas no Supabase.

## Entregas aplicadas neste lote

1. **Fundação cromática e semântica canônica (`FIN-C123` / `FIN-C124`):**
   - Criado `src/lib/designTokens.ts` com superfícies grafite/marfim, 19 papéis semânticos claro/escuro, escala tipográfica `500/600/700` e tempos de interação `80–260 ms`.
   - Atualizados `src/app/globals.css`, `src/contexts/ThemeContext.tsx` e `src/app/layout.tsx` (incluindo script pré-hidratação de `theme-color`).
2. **Tipografia transversal (`FIN-C125`):**
   - Removido peso `800` não utilizado do preload da fonte `Poppins` em `src/app/layout.tsx`.
   - Normalizadas ocorrências de `font-black` → `font-bold` (700) e `font-extrabold` → `font-semibold` (600) em 64 arquivos de `src/app` e `src/components`, além de `.app-premium-title` em `globals.css`.
3. **Seletor de contexto equilibrado (`FIN-C30-R2`):**
   - `src/components/ContextToggle.tsx` evoluído para `grid grid-cols-2` com largura/altura iguais, ícones Lucide (`Store`/`User`) e destaque semântico âmbar (`Empresa`) e azul (`Pessoal`).
4. **Identidade unificada Certim (pele inteligente transversal):**
   - Atualizadas superfícies de comando/ajuda/voz para identidade visual **Certim** (esmeralda `#50C9A0` / `#0F766E`): `ContextualCommandBar.tsx`, `FinancialCommandHub.tsx`, `FinanceVoiceOrb.tsx`, `FinancialCommandHelp.tsx`, `FinancialQuestion360Answer.tsx`, `FinancialReadOnlyAnswer.tsx`, `FinancialScopedAnswer.tsx`, `src/lib/contextualCommand.ts`, `src/app/(app)/home/page.tsx` e `src/app/(app)/search/page.tsx`.
   - Motores locais, fluxo opcional Gemini, voz e isolamento WhatsApp preservados intactos.
5. **Integridade fail-closed (`FIN-C149`):**
   - `src/lib/validation.ts` corrigido: `recordExists()` propaga erro de leitura em vez de retornar `false`; adicionada `checkRecordExistsSafe()` retornando `null` em erro; `hasDependencies()` **falha fechado** (`true`) em qualquer falha de leitura para impedir exclusões inseguras.
6. **Contrato acessível de validação em campos premium (`FIN-C146` / `FIN-C148`):**
   - `MoneyInput.tsx` e `SelectField.tsx` estendidos com `id`, `required`, `invalid`, `error`, `describedBy` e `shake` (`aria-required`, `aria-invalid`, `aria-describedby`, `role="alert"`).
   - Adicionada animação localizada `.dfl-field-shake` (220 ms) respeitando `prefers-reduced-motion` e `data-finance-motion="reduced"` em `globals.css`.
7. **Esclarecimento `ProjectionChart`:**
   - Confirmado que `src/components/ProjectionChart.tsx` (projeção diária na Home) e `src/components/dashboard/ProjectionChart.tsx` (cenários de 12 meses em Análises) são contratos distintos com mesmo nome. Documentados nos cabeçalhos; sem mesclagem destrutiva.
8. **Novos testes automatizados:**
   - `src/__tests__/validationFailClosed.test.ts`
   - `src/__tests__/designTokensGold.test.ts`
   - `src/__tests__/premiumFieldAccessibility.test.tsx`

## Dependências externas / Supabase / Próximos passos para homologação

- **Supabase / migrações:** nenhuma migração SQL foi necessária neste lote (mudanças restritas à fundação visual, tokens, Certim UI, acessibilidade e validação local).
- **Testes físicos pendentes (fora deste ambiente Linux headless):** validação visual e tátil (haptics, teclado mobile, safe-area e fonte ampliada) em APK Android real + inspeção final do proprietário antes de merge/publicação.
- **Ativos oficiais R06:** preservados intactos (`assets/branding` não foi alterado).
