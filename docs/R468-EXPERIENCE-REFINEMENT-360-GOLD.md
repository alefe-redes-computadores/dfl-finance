# DFL Finance — R468 Experience Refinement 360 GOLD (candidata em laboratório)

**Base:** main @ `e38611e35dac5ff2c5dfb35a58869b3ebcfd4b36` (R467)  
**Branch:** `finance/experience-refinement-360-gold-20261130`  
**Mandato:** DESIGN FREEZE; HOLD merge, publicação, operações Supabase e integração com Entregas/Site.

## Evidência visual de referência

O proprietário forneceu vídeo de 67,24 s, 1080 × 2340 (gravado no Android). O material indica: DFL Comando inicialmente com sugestões e, ao focar o campo vazio, área sem sugestões; Nova Despesa abre teclado numérico imediatamente; página Mais possui vazio inferior após a assinatura; aparência da Home, Transações e Análises aprovada. **Não incluir imagens contendo dados financeiros ou nomes reais no repositório.** Capturas pós-cirurgia em Chromium/Android ainda pendentes de ambiente de homologação.

## Matriz de requisitos e estado da implementação

| ID | Intervenção delimitada | Evidência estática | Certificação |
|---|---|---|---|
| M01 | Remover min-height e padding inferiores duplicados em Mais | `more/page.tsx`; AppLayout já fornece safe-area e bottom-nav | Chromium/Android pendente |
| M02 | Revisão mensal ≠ revisão de lançamentos; upload avulso ≠ importar lançamento; importar acessível por Comprovantes | `more/page.tsx`, `receipts/page.tsx` | Navegação física pendente |
| M03 | Busca e Comando em Inteligência, opções do sistema na área de sistema; manter perfil e atalhos | `more/page.tsx` | Visual pendente |
| M04 | Acordeões e rolagem preservados por sessão e proprietário, sem dados financeiros | `more/page.tsx` | Reabertura/retorno pendente |
| C01 | Sugestões e exemplos visíveis quando o input vazio recebe foco | `search/page.tsx`, contratos R423/R424 atualizados | Teclado Android pendente |
| C02 | Placeholder curto | `search/page.tsx` | 360/390/412 pendente |
| C03 | Fases loading/ready/error existentes preservadas; não inventar dados | `search/page.tsx` | Jornadas completas pendentes |
| C04 | Intérprete, pesquisa, voz, filtros e rascunho seguro não alterados | Código do motor não editado | Regressão automatizada pendente |
| F01 | Remover `autoFocus` do campo monetário inicial | `transactions/new/page.tsx` | Teclado físico pendente |
| F02 | Título/seleção seguem `type` em tempo de render; inconsistência visual não reproduzida fora do vídeo | `transactions/new/page.tsx` | Investigação visual pendente |
| F03 | CTA sticky/scroll preservados | Formulário não refatorado | Fonte 125% e teclado pendentes |
| F04 | Motor de transações, valores, datas e persistência intocados | Diff restrito à UI | Testes financeiros pendentes |
| S01/S02 | Estado automático curto não mostra banner; prolongado/pending/offline permanece; insights locais só aparecem quando acionáveis | `NetworkStatus.tsx`, `ContextualInsightCard.tsx` | Simulação visual pendente |
| S03 | Sem alterar sincronização, filas ou RLS | Diff sem `supabase/`, `src/lib/db` | Regressão automatizada pendente |
| HOME/ANÁLISES | Não redesenhadas | Nenhuma alteração estrutural | Comparação visual pendente |
| NATIVO | Atualizador e Central de Notificações conservados | Nenhum arquivo dos motores alterado | APK Android físico pendente |
| CROSS-APP | Inventário para adaptação futura, sem cópia automática | `docs/DFL-FINANCE-CROSS-APP-GOLD.md` | Documento técnico |
| SUPABASE | HOLD absoluto de operações produtivas e migrações | Não há alteração server-side | Preservado |

## Metodologia e segurança

- Ajustes exclusivamente de visualização/navegação em UI e testes legados que exigiam o comportamento anterior de ocultar sugestões.
- **Não enfraquecer contratos:** os testes R423/R424 agora verificam explicitamente a permanência das sugestões quando focadas, além das garantias de isolamento financeiro existentes.
- `scripts/check-r468-experience-gold.mjs` confirma a presença/ausência das invariantes de experiência.
- O CI específico da PR usa dados não produtivos; não injeta segredos de usuário ou acesso à Supabase real.
- Rollback seletivo: reverter commits da branch referente à R468, ou descartar a branch. `main` permanece intacta.
- Nenhum merge/push para `main` autorizado.

## Limitações reais

Em 30/11/2026 o Vercel Sandbox recusou abrir o laboratório com **HTTP 402: cota Hobby excedida**, renovação informada 01/12/2026 00:00 UTC. Não há certificação Chromium, 360/390/412, fonte 125%, screenshots pós-alteração ou homologação física Android nesta evidência. **Nenhum resultado de CI deve ser presumido antes de a Action executar.**

## Checklist para homologação restante

1. Mais recolhida/expandida; conferir espaço inferior, retorno a subpágina, posição e seleção de contexto.
2. DFL Comando com input vazio e foco/teclado aberto: sugestões permanecem; digitação, filtros, voz e resultados/erro.
3. Nova Despesa e Nova Receita com teclado inicialmente fechado; título, valor, validação, contexto, e CTA acessível com teclado aberto.
4. Sincronização curta, longa, com pendências/offline/erro real; nenhuma falha pode ser silenciada.
5. Home/Transações/Análises sem alterações visuais indevidas.
6. Ativar e testar alertas/atualização somente em APK assinado de laboratório, sem tocar produção.
7. Rodar typecheck, lint, testes e build em ambiente de CI; conferir logs e capturas antes do merge.

**Status:** engenharia de código em branch isolada; a palavra GOLD só poderá ser usada para a candidata *certificada* após gates e homologação.