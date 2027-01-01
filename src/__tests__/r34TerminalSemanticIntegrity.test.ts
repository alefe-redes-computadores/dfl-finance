import { resolveCertimSemanticTurn } from '@/lib/financialReadOnlyQuestions'

const REF = new Date(2026, 11, 30, 12, 0, 0) // 30/12/2026

function buildFixture() {
  const categories = [
    { id: 'cat-alim', name: 'Alimentação', type: 'expense' as const, context: 'dfl' as const },
    { id: 'cat-infra', name: 'Infraestrutura', type: 'expense' as const, context: 'dfl' as const },
    { id: 'cat-vazia', name: 'Marketing', type: 'expense' as const, context: 'dfl' as const },
    { id: 'cat-vendas', name: 'Vendas', type: 'income' as const, context: 'dfl' as const },
    { id: 'cat-serv', name: 'Serviços', type: 'income' as const, context: 'dfl' as const },
    { id: 'cat-dup-1', name: 'Material Loja', type: 'expense' as const, context: 'dfl' as const },
    { id: 'cat-dup-2', name: 'Material Escritório', type: 'expense' as const, context: 'dfl' as const },
    { id: 'cat-pf', name: 'Alimentação', type: 'expense' as const, context: 'personal' as const },
  ]
  const accounts = [
    { id: 'a-pj', name: 'Conta PJ', context: 'dfl' as const, balance: 20000, is_archived: false },
    { id: 'a-pf', name: 'Conta PF', context: 'personal' as const, balance: 5000, is_archived: false },
  ]
  const transactions = [
    // December 2026 PJ realized expenses:
    // Alimentação: 100 + 200 = 300 (avg 150)
    // Infraestrutura: 600 (avg 600)
    // Sem categoria: 400 (avg 400)
    // Geral: 1300 / 4 = 325
    // Alimentação + Infraestrutura: 900 / 3 = 300
    { id: 'e-alim-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-03', amount: 100, category_id: 'cat-alim', account_id: 'a-pj', description: 'Almoço equipe' },
    { id: 'e-alim-2', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-08', amount: 200, category_id: 'cat-alim', account_id: 'a-pj', description: 'Jantar cliente' },
    { id: 'e-infra-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-10', amount: 600, category_id: 'cat-infra', account_id: 'a-pj', description: 'Servidor nuvem' },
    { id: 'e-uncat-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-12', amount: 400, category_id: null, account_id: 'a-pj', description: 'Compra avulsa' },
    // Pending PJ expense (must NOT pollute realized average)
    { id: 'e-alim-pend', context: 'dfl', type: 'expense', status: 'pending', affects_balance: false, date: '2026-12-20', amount: 900, category_id: 'cat-alim', account_id: 'a-pj', description: 'Buffet futuro' },
    // November 2026 PJ realized expenses (for temporal continuity)
    { id: 'e-alim-nov', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-11-15', amount: 500, category_id: 'cat-alim', account_id: 'a-pj', description: 'Café novembro' },
    { id: 'e-infra-nov', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-11-18', amount: 1100, category_id: 'cat-infra', account_id: 'a-pj', description: 'Link novembro' },
    // December 2026 PJ realized incomes (independent denominator)
    { id: 'i-vendas-1', context: 'dfl', type: 'income', status: 'done', affects_balance: true, date: '2026-12-05', amount: 1000, category_id: 'cat-vendas', account_id: 'a-pj', description: 'Venda balcão' },
    { id: 'i-vendas-2', context: 'dfl', type: 'income', status: 'done', affects_balance: true, date: '2026-12-14', amount: 2000, category_id: 'cat-vendas', account_id: 'a-pj', description: 'Venda online' },
    { id: 'i-serv-1', context: 'dfl', type: 'income', status: 'done', affects_balance: true, date: '2026-12-18', amount: 900, category_id: 'cat-serv', account_id: 'a-pj', description: 'Consultoria' },
    // Personal context record (must NOT leak into PJ)
    { id: 'e-pf-1', context: 'personal', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-09', amount: 9999, category_id: 'cat-pf', account_id: 'a-pf', description: 'Mercado casa' },
  ]
  return {
    context: 'dfl' as const,
    categories,
    accounts,
    transactions,
    reference: REF,
  }
}

const fullText = (res: ReturnType<typeof resolveCertimSemanticTurn>) =>
  [res.localFallback?.title, ...(res.localFallback?.lines || [])].filter(Boolean).join('\n')

const sourceIds = (res: ReturnType<typeof resolveCertimSemanticTurn>) =>
  (res.localFallback?.sourceItems || []).map((i) => String(i.id)).sort()

describe('R34 — Absolute Terminal Semantic Integrity (média / ticket médio)', () => {
  const params = buildFixture()

  test('general, single category, multi category, and uncategorized averages match exact numerators/denominators/IDs', () => {
    // Geral: 1300 / 4 = R$ 325,00
    const general = resolveCertimSemanticTurn('qual a média das despesas em dezembro de 2026?', [], params)
    expect(fullText(general)).toContain('325,00')
    expect(fullText(general)).toContain('1.300,00')
    expect(sourceIds(general)).toEqual(['e-alim-1', 'e-alim-2', 'e-infra-1', 'e-uncat-1'])

    // Alimentação: 300 / 2 = R$ 150,00 (must NOT be R$ 325,00)
    const alim = resolveCertimSemanticTurn('qual a média das despesas na categoria Alimentação em dezembro de 2026?', [], params)
    expect(alim.localFallback?.title).toContain('Alimentação')
    expect(fullText(alim)).toContain('150,00')
    expect(fullText(alim)).toContain('300,00')
    expect(fullText(alim)).not.toContain('325,00')
    expect(sourceIds(alim)).toEqual(['e-alim-1', 'e-alim-2'])

    // Infraestrutura: 600 / 1 = R$ 600,00
    const infra = resolveCertimSemanticTurn('ticket médio de despesas em Infraestrutura em 12/2026', [], params)
    expect(infra.localFallback?.title).toContain('Infraestrutura')
    expect(fullText(infra)).toContain('600,00')
    expect(sourceIds(infra)).toEqual(['e-infra-1'])

    // Alimentação + Infraestrutura: 900 / 3 = R$ 300,00
    const both = resolveCertimSemanticTurn('qual a média das despesas nas categorias Alimentação e Infraestrutura em dezembro de 2026?', [], params)
    expect(both.localFallback?.title).toContain('Alimentação')
    expect(both.localFallback?.title).toContain('Infraestrutura')
    expect(fullText(both)).toContain('300,00')
    expect(fullText(both)).toContain('900,00')
    expect(fullText(both)).not.toContain('325,00')
    expect(sourceIds(both)).toEqual(['e-alim-1', 'e-alim-2', 'e-infra-1'])

    // Sem categoria: 400 / 1 = R$ 400,00 (must NOT return sum handler or general average)
    const uncat = resolveCertimSemanticTurn('qual a média das despesas sem categoria em dezembro de 2026?', [], params)
    expect(uncat.localFallback?.title).toContain('Média de despesas')
    expect(uncat.localFallback?.title).toContain('Sem categoria')
    expect(fullText(uncat)).toContain('400,00')
    expect(fullText(uncat)).not.toContain('325,00')
    expect(sourceIds(uncat)).toEqual(['e-uncat-1'])
  })

  test('nonexistent, mixed valid+nonexistent, empty valid, ambiguous, and incompatible categories NEVER return general average or false zero', () => {
    // Nonexistent category -> clarify, NO general average
    const missing = resolveCertimSemanticTurn('qual a média das despesas na categoria Inexistente em dezembro de 2026?', [], params)
    expect(missing.localFallback?.title).toBe('Consulta precisa de critérios')
    expect(fullText(missing)).not.toContain('325,00')
    expect(sourceIds(missing)).toEqual([])

    // Valid + nonexistent -> clarify, NEVER silently drop nonexistent
    const mixed = resolveCertimSemanticTurn('qual a média das despesas nas categorias Alimentação e Fantasma em dezembro de 2026?', [], params)
    expect(mixed.localFallback?.title).toBe('Consulta precisa de critérios')
    expect(fullText(mixed)).not.toContain('150,00')
    expect(fullText(mixed)).not.toContain('325,00')

    // Valid empty category -> explicit empty message, NO false R$ 0,00
    const empty = resolveCertimSemanticTurn('qual a média das despesas na categoria Marketing em dezembro de 2026?', [], params)
    expect(empty.localFallback?.title).toContain('Marketing')
    expect(fullText(empty)).toContain('não há base para calcular a média')
    expect(fullText(empty)).not.toContain('R$ 0,00')
    expect(fullText(empty)).not.toContain('325,00')

    // Incompatible category (income category requested with expense average)
    const incompat = resolveCertimSemanticTurn('qual a média das despesas na categoria Vendas em dezembro de 2026?', [], params)
    expect(incompat.localFallback?.title).toBe('Consulta precisa de critérios')
    expect(fullText(incompat)).not.toContain('325,00')

    // Ambiguous category
    const ambig = resolveCertimSemanticTurn('qual a média das despesas na categoria Material em dezembro de 2026?', [], params)
    expect(ambig.localFallback?.title).toBe('Consulta precisa de critérios')
    expect(fullText(ambig)).not.toContain('325,00')
  })

  test('metric-less category average uses unambiguous category type and incomes use independent denominator', () => {
    // Vendas (income): (1000 + 2000) / 2 = R$ 1.500,00
    const incByCat = resolveCertimSemanticTurn('qual o ticket médio da categoria Vendas em dezembro de 2026?', [], params)
    expect(incByCat.localFallback?.title).toContain('Média de receitas')
    expect(incByCat.localFallback?.title).toContain('Vendas')
    expect(fullText(incByCat)).toContain('1.500,00')
    expect(fullText(incByCat)).toContain('3.000,00')
    expect(sourceIds(incByCat)).toEqual(['i-vendas-1', 'i-vendas-2'])

    // All incomes: (1000 + 2000 + 900) / 3 = R$ 1.300,00
    const incAll = resolveCertimSemanticTurn('qual o ticket médio das receitas em dezembro de 2026?', [], params)
    expect(fullText(incAll)).toContain('1.300,00')
    expect(sourceIds(incAll)).toEqual(['i-serv-1', 'i-vendas-1', 'i-vendas-2'])
  })

  test('category + temporal continuity preserve average operation, period, and filters', () => {
    const t1 = 'qual a média das despesas em dezembro de 2026?'
    const t2 = resolveCertimSemanticTurn('E na categoria Alimentação?', [t1], params)
    expect(t2.localFallback?.title).toContain('Média de despesas')
    expect(t2.localFallback?.title).toContain('Alimentação')
    expect(fullText(t2)).toContain('150,00')
    expect(sourceIds(t2)).toEqual(['e-alim-1', 'e-alim-2'])

    // Temporal continuity preserving average + category
    const t3 = resolveCertimSemanticTurn('E em novembro de 2026?', [t1, 'E na categoria Alimentação?'], params)
    expect(t3.localFallback?.title).toContain('Média de despesas')
    expect(t3.localFallback?.title).toContain('Alimentação')
    expect(fullText(t3)).toContain('500,00')
    expect(sourceIds(t3)).toEqual(['e-alim-nov'])

    // Direct temporal follow-up from average + category
    const tNov = resolveCertimSemanticTurn('E em novembro de 2026?', ['qual a média das despesas na categoria Alimentação em dezembro de 2026?'], params)
    expect(tNov.localFallback?.title).toContain('Média de despesas')
    expect(tNov.localFallback?.title).toContain('Alimentação')
    expect(fullText(tNov)).toContain('500,00')
    expect(sourceIds(tNov)).toEqual(['e-alim-nov'])

    // Metric follow-up preserving average + period
    const tInc = resolveCertimSemanticTurn('E das receitas?', [t1], params)
    expect(tInc.localFallback?.title).toContain('Média de receitas')
    expect(fullText(tInc)).toContain('1.300,00')
    expect(sourceIds(tInc)).toEqual(['i-serv-1', 'i-vendas-1', 'i-vendas-2'])
  })

  test('exclusion + monetary filter + category combined work accurately', () => {
    // Geral (100, 200, 600, 400) excluding Infraestrutura -> (100 + 200 + 400) / 3 = 233,33
    const excl = resolveCertimSemanticTurn('qual o gasto médio em dezembro de 2026 exceto Infraestrutura?', [], params)
    expect(fullText(excl)).toContain('233,33')
    expect(sourceIds(excl)).toEqual(['e-alim-1', 'e-alim-2', 'e-uncat-1'])

    // Alimentação with amount > 120 -> only e-alim-2 (200)
    const combo = resolveCertimSemanticTurn('qual a média das despesas na categoria Alimentação acima de R$ 120 em dezembro de 2026?', [], params)
    expect(fullText(combo)).toContain('200,00')
    expect(sourceIds(combo)).toEqual(['e-alim-2'])
  })

  test('unseen paraphrases behave consistently', () => {
    const p1 = resolveCertimSemanticTurn('quanto gasto em média com Alimentação em 12/2026?', [], params)
    expect(p1.localFallback?.title).toContain('Alimentação')
    expect(fullText(p1)).toContain('150,00')
    expect(sourceIds(p1)).toEqual(['e-alim-1', 'e-alim-2'])

    const p2 = resolveCertimSemanticTurn('valor médio dos gastos em Infraestrutura em dezembro/2026', [], params)
    expect(p2.localFallback?.title).toContain('Infraestrutura')
    expect(fullText(p2)).toContain('600,00')
    expect(sourceIds(p2)).toEqual(['e-infra-1'])

    const p3 = resolveCertimSemanticTurn('E sem categoria?', ['qual a média das despesas em dezembro de 2026?'], params)
    expect(p3.localFallback?.title).toContain('Média de despesas')
    expect(p3.localFallback?.title).toContain('Sem categoria')
    expect(fullText(p3)).toContain('400,00')
    expect(sourceIds(p3)).toEqual(['e-uncat-1'])

    const p4 = resolveCertimSemanticTurn('despesa média em Alimentação em dezembro de 2026 exceto "Jantar"', [], params)
    expect(p4.localFallback?.title).toContain('Alimentação')
    expect(fullText(p4)).toContain('100,00')
    expect(sourceIds(p4)).toEqual(['e-alim-1'])
  })

  test('R34.1: shared category invariant holds for union, flow, rank, origin, percentage, and compare', () => {
    // Union of 2 periods × 2 categories:
    // Dec: Alim (100+200) + Infra (600) = 900
    // Nov: Alim (500) + Infra (1100) = 1600
    // Total: 2500
    const unionMulti = resolveCertimSemanticTurn('soma das despesas nas categorias Alimentação e Infraestrutura em novembro e dezembro de 2026', [], params)
    expect(fullText(unionMulti)).toContain('2.500,00')
    expect(sourceIds(unionMulti)).toEqual(['e-alim-1', 'e-alim-2', 'e-alim-nov', 'e-infra-1', 'e-infra-nov'])

    // Union with nonexistent category -> clarify (never silently drop)
    const unionMissing = resolveCertimSemanticTurn('soma das despesas nas categorias Alimentação e Fantasma em novembro e dezembro de 2026', [], params)
    expect(unionMissing.localFallback?.title).toBe('Consulta precisa de critérios')

    // Flow with nonexistent category -> clarify (never general flow)
    const flowMissing = resolveCertimSemanticTurn('receitas e despesas na categoria Inexistente em dezembro de 2026', [], params)
    expect(flowMissing.localFallback?.title).toBe('Consulta precisa de critérios')

    // Rank with nonexistent category -> clarify (never general ranking)
    const rankMissing = resolveCertimSemanticTurn('maior despesa na categoria Inexistente em dezembro de 2026', [], params)
    expect(rankMissing.localFallback?.title).toBe('Consulta precisa de critérios')

    // Rank with 2 valid categories -> only those 3 rows (max is Infra 600)
    const rankMulti = resolveCertimSemanticTurn('maior despesa nas categorias Alimentação e Infraestrutura em dezembro de 2026', [], params)
    expect(fullText(rankMulti)).toContain('600,00')
    expect(sourceIds(rankMulti).every(id => !id.includes('uncat'))).toBe(true)

    // Origin with nonexistent category -> clarify
    const originMissing = resolveCertimSemanticTurn('origem das despesas na categoria Inexistente em dezembro de 2026', [], params)
    expect(originMissing.localFallback?.title).toBe('Consulta precisa de critérios')

    // Percentage with nonexistent category -> clarify
    const pctMissing = resolveCertimSemanticTurn('participação da categoria Inexistente nas despesas em dezembro de 2026', [], params)
    expect(pctMissing.localFallback?.title).toBe('Consulta precisa de critérios')

    // R35-03: Percentage with 2 valid categories now computes exact union share (900 / 1300 = 69,23%)
    const pctMulti = resolveCertimSemanticTurn('participação das categorias Alimentação e Infraestrutura nas despesas em dezembro de 2026', [], params)
    expect(pctMulti.localFallback?.title).toContain('Participação percentual')
    expect(fullText(pctMulti)).toContain('900,00')
    expect(fullText(pctMulti)).toContain('1.300,00')
    expect(fullText(pctMulti)).toContain('69,23%')

    // Compare with nonexistent category -> clarify
    const cmpMissing = resolveCertimSemanticTurn('comparar despesas da categoria Alimentação vs Inexistente em dezembro de 2026', [], params)
    expect(cmpMissing.localFallback?.title).toBe('Consulta precisa de critérios')

    // Contradictory criteria: identified category + "sem categoria" -> clarify
    const contradict = resolveCertimSemanticTurn('qual a média das despesas na categoria Alimentação sem categoria em dezembro de 2026?', [], params)
    expect(contradict.localFallback?.title).toBe('Consulta precisa de critérios')

    // Two distinct PJ accounts -> never silently drop the second account
    const twoAccParams = {
      ...params,
      accounts: [
        ...params.accounts,
        { id: 'a-pj-2', name: 'Conta Reserva PJ', context: 'dfl' as const, balance: 8000, is_archived: false },
      ],
    }
    const multiAcc = resolveCertimSemanticTurn('qual a média das despesas na conta Conta PJ e na conta Conta Reserva PJ em dezembro de 2026?', [], twoAccParams)
    expect(multiAcc.localFallback?.title).toContain('Conta PJ')
    expect(multiAcc.localFallback?.title).toContain('Conta Reserva PJ')
    expect(fullText(multiAcc)).toContain('325,00')

    // Explicit switch from average to total MUST NOT force average
    const toTotal = resolveCertimSemanticTurn('e qual o total das despesas?', ['qual a média das despesas em dezembro de 2026?'], params)
    expect(toTotal.localFallback?.title).not.toContain('Média')
    expect(fullText(toTotal)).toContain('1.300,00')
  })

  test('G12 & G13: status + invalid/empty category and compound mixed context symmetry', () => {
    // G12: status (realizado/pendente) combined with nonexistent, ambiguous, and valid empty category
    const doneMissing = resolveCertimSemanticTurn('qual a média das despesas realizadas na categoria Inexistente em dezembro de 2026?', [], params)
    expect(doneMissing.localFallback?.title).toBe('Consulta precisa de critérios')
    expect(fullText(doneMissing)).not.toContain('325,00')

    const pendAmbig = resolveCertimSemanticTurn('qual a média das despesas pendentes na categoria Material em dezembro de 2026?', [], params)
    expect(pendAmbig.localFallback?.title).toBe('Consulta precisa de critérios')

    const pendEmpty = resolveCertimSemanticTurn('qual a média das despesas pendentes na categoria Marketing em dezembro de 2026?', [], params)
    expect(pendEmpty.localFallback?.title).toContain('Marketing')
    expect(fullText(pendEmpty)).toContain('não há base para calcular a média')
    expect(fullText(pendEmpty)).not.toContain('R$ 0,00')

    // Pending existing category (Alimentação has 1 pending: e-alim-pend = 900)
    const pendAlim = resolveCertimSemanticTurn('qual a média das despesas pendentes na categoria Alimentação em dezembro de 2026?', [], params)
    expect(pendAlim.localFallback?.title).toContain('Alimentação')
    expect(fullText(pendAlim)).toContain('900,00')
    expect(sourceIds(pendAlim)).toEqual(['e-alim-pend'])

    // G13: compound mixed context (Empresa + Pessoal) must NOT leak personal record (e-pf-1 = 9999)
    const mixedPj = resolveCertimSemanticTurn('qual a média das despesas da Empresa e quanto gastei no Pessoal em dezembro de 2026?', [], params)
    expect(fullText(mixedPj)).not.toContain('9.999,00')
    expect(sourceIds(mixedPj)).not.toContain('e-pf-1')

    const mixedPf = resolveCertimSemanticTurn('qual a média das despesas no Pessoal e quanto gastei na Empresa em dezembro de 2026?', [], {
      ...params,
      context: 'personal' as const,
    })
    expect(fullText(mixedPf)).not.toContain('325,00')
    expect(fullText(mixedPf)).not.toContain('1.300,00')
    expect(sourceIds(mixedPf)).not.toContain('e-alim-1')
  })

  test('R35: compare averages (diff 450), percentage union (69,23%), incompatible outside average, 2 active accounts union, flow independent filters, G12 simultaneous partition', () => {
    // Fixture with TWO active PJ accounts having distinct transactions
    const twoAccParams = {
      ...params,
      accounts: [
        { id: 'a-pj', name: 'Conta PJ', context: 'dfl' as const, balance: 20000, is_archived: false },
        { id: 'a-pj-2', name: 'Conta Reserva PJ', context: 'dfl' as const, balance: 8000, is_archived: false },
        { id: 'a-pf', name: 'Conta PF', context: 'personal' as const, balance: 5000, is_archived: false },
      ],
      transactions: [
        ...params.transactions.filter(t => t.id !== 'e-infra-1'),
        // Move Infraestrutura (600) to second PJ account for real multi-account tests
        { id: 'e-infra-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-10', amount: 600, category_id: 'cat-infra', account_id: 'a-pj-2', description: 'Servidor nuvem' },
      ],
    }

    // R35-02: Compare averages -> Alimentação (150) vs Infraestrutura (600) => diff = 450,00 (NOT 300,00 total diff!)
    const cmpAvg = resolveCertimSemanticTurn('comparar ticket médio de Alimentação vs Infraestrutura em dezembro de 2026', [], twoAccParams)
    expect(cmpAvg.localFallback?.title).toContain('Comparação de médias')
    expect(fullText(cmpAvg)).toContain('150,00')
    expect(fullText(cmpAvg)).toContain('600,00')
    expect(fullText(cmpAvg)).toContain('450,00')
    expect(fullText(cmpAvg)).not.toContain('Diferença (segundo − primeiro): **R$ 300,00**')

    // R35-03: Percentage union -> (Alimentação 300 + Infraestrutura 600) / 1300 = 900 / 1300 = 69,23%
    const pctUnion = resolveCertimSemanticTurn('qual o percentual das categorias Alimentação e Infraestrutura nas despesas realizadas em dezembro de 2026?', [], twoAccParams)
    expect(pctUnion.localFallback?.title).toContain('Participação percentual')
    expect(fullText(pctUnion)).toContain('900,00')
    expect(fullText(pctUnion)).toContain('1.300,00')
    expect(fullText(pctUnion)).toContain('69,23%')
    expect(sourceIds(pctUnion)).toEqual(['e-alim-1', 'e-alim-2', 'e-infra-1'])

    // R35-01: Incompatible category outside average (e.g. valid expense + income category Vendas in sum/union/rank)
    const incompatSum = resolveCertimSemanticTurn('soma das despesas nas categorias Alimentação e Vendas em dezembro de 2026', [], twoAccParams)
    expect(incompatSum.localFallback?.title).toBe('Consulta precisa de critérios')
    expect(fullText(incompatSum)).toContain('incompatível')

    // R35-06: Two active PJ accounts union -> combines both accounts WITHOUT silent drop
    const unionAccs = resolveCertimSemanticTurn('qual a média das despesas na conta Conta PJ e na conta Conta Reserva PJ em dezembro de 2026?', [], twoAccParams)
    expect(unionAccs.localFallback?.title).toContain('Conta PJ')
    expect(unionAccs.localFallback?.title).toContain('Conta Reserva PJ')
    expect(fullText(unionAccs)).toContain('325,00')
    expect(sourceIds(unionAccs)).toEqual(['e-alim-1', 'e-alim-2', 'e-infra-1', 'e-uncat-1'])

    // R35-06: Valid account + nonexistent account -> clarify (never silently drop nonexistent)
    const accMissing = resolveCertimSemanticTurn('qual a média das despesas na conta Conta PJ e na conta Inexistente em dezembro de 2026?', [], twoAccParams)
    expect(accMissing.localFallback?.title).toBe('Consulta precisa de critérios')
    expect(fullText(accMissing)).toMatch(/inexistente/i)

    // R35-04: Flow with independent category filters (Vendas = income 3000, Alimentação = expense 300)
    const flowIndep = resolveCertimSemanticTurn('receitas e despesas nas categorias Vendas e Alimentação em dezembro de 2026', [], twoAccParams)
    expect(flowIndep.localFallback?.title).toContain('Fluxo do período')
    expect(fullText(flowIndep)).toContain('3.000,00')
    expect(fullText(flowIndep)).toContain('300,00')
    expect(fullText(flowIndep)).toContain('2.700,00')
    expect(sourceIds(flowIndep)).toEqual(['e-alim-1', 'e-alim-2', 'i-vendas-1', 'i-vendas-2'])

    // R35-08 (G12): Simultaneous realized AND pending average partition on Alimentação
    const g12Both = resolveCertimSemanticTurn('qual a média das despesas realizadas e pendentes na categoria Alimentação em dezembro de 2026?', [], twoAccParams)
    expect(g12Both.localFallback?.title).toContain('Alimentação')
    expect(fullText(g12Both)).toContain('Realizado: **R$ 150,00**')
    expect(fullText(g12Both)).toContain('Pendente: **R$ 900,00**')
    expect(sourceIds(g12Both)).toEqual(['e-alim-1', 'e-alim-2', 'e-alim-pend'])
  })

  test('R35 terminal closure: 3+ category percentage (comma list), flow single-type isolation + dual-state, context reset/isolation, and pending parity', () => {
    const extParams = {
      ...params,
      categories: [
        ...params.categories,
        { id: 'cat-transp', name: 'Transporte', type: 'expense' as const, context: 'dfl' as const },
        { id: 'cat-ti', name: 'Tecnologia', type: 'expense' as const, context: 'dfl' as const },
      ],
      transactions: [
        ...params.transactions,
        { id: 'e-transp-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-15', amount: 250, category_id: 'cat-transp', account_id: 'a-pj', description: 'Uber' },
        { id: 'e-ti-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-16', amount: 150, category_id: 'cat-ti', account_id: 'a-pj', description: 'Domínio' },
      ],
    }

    // Total Dec realized expenses = 100 + 200 + 600 + 400 + 250 + 150 = 1700
    // R35-03 (3 categories with commas): Alim (300) + Infra (600) + Transporte (250) = 1150 / 1700 = 67,65%
    const pct3 = resolveCertimSemanticTurn('participação das categorias Alimentação, Infraestrutura e Transporte nas despesas realizadas em dezembro de 2026', [], extParams)
    expect(pct3.localFallback?.title).toContain('Participação percentual')
    expect(fullText(pct3)).toContain('Alimentação + Infraestrutura + Transporte')
    expect(fullText(pct3)).toContain('1.150,00')
    expect(fullText(pct3)).toContain('1.700,00')
    expect(fullText(pct3)).toContain('67,65%')
    expect(sourceIds(pct3)).toEqual(['e-alim-1', 'e-alim-2', 'e-infra-1', 'e-transp-1'])

    // R35-03 (4 categories with commas): + Tecnologia (150) = 1300 / 1700 = 76,47%
    const pct4 = resolveCertimSemanticTurn('participação das categorias Alimentação, Infraestrutura, Transporte e Tecnologia nas despesas realizadas em dezembro de 2026', [], extParams)
    expect(fullText(pct4)).toContain('Alimentação + Infraestrutura + Transporte + Tecnologia')
    expect(fullText(pct4)).toContain('1.300,00')
    expect(fullText(pct4)).toContain('76,47%')
    expect(sourceIds(pct4)).toEqual(['e-alim-1', 'e-alim-2', 'e-infra-1', 'e-ti-1', 'e-transp-1'])

    // R35-04: Flow with ONLY an expense category must NOT leak unrelated incomes (Vendas = 3000)
    const flowExpOnly = resolveCertimSemanticTurn('receitas e despesas na categoria Alimentação em dezembro de 2026', [], extParams)
    expect(flowExpOnly.localFallback?.title).toContain('Fluxo do período')
    expect(fullText(flowExpOnly)).toContain('Entradas (competência reconhecida): **R$ 0,00**')
    expect(fullText(flowExpOnly)).toContain('Saídas (competência reconhecida): **R$ 300,00**')
    expect(sourceIds(flowExpOnly)).not.toContain('i-vendas-1')

    // R35-04 + R35-08: Flow with simultaneous realized & pending includes pending e-alim-pend (900)
    const flowBoth = resolveCertimSemanticTurn('receitas e despesas realizadas e pendentes na categoria Alimentação em dezembro de 2026', [], extParams)
    expect(fullText(flowBoth)).toContain('Realizado: entradas **R$ 0,00** · saídas **R$ 300,00**')
    expect(fullText(flowBoth)).toContain('Pendente: entradas **R$ 0,00** · saídas **R$ 900,00**')
    expect(sourceIds(flowBoth)).toEqual(['e-alim-1', 'e-alim-2', 'e-alim-pend'])

    // R35-07: Reset phrase ("limpar filtros") clears prior exclusion/category context
    const afterReset = resolveCertimSemanticTurn('quanto gastei em dezembro de 2026?', ['qual a média das despesas na categoria Alimentação exceto Infraestrutura em novembro de 2026?', 'limpar filtros'], extParams)
    expect(fullText(afterReset)).not.toContain('Infraestrutura')
    expect(fullText(afterReset)).toContain('1.700,00')

    // R35-07: Standalone question without continuation prefix does NOT leak prior exclusion
    const standalone = resolveCertimSemanticTurn('qual a média das despesas?', ['quanto gastei em dezembro de 2026 exceto Infraestrutura?'], extParams)
    expect(fullText(standalone)).not.toContain('Exclusões aplicadas')
    expect(fullText(standalone)).toContain('1.700,00')

    // R35-08: Certim pending matches exact pending expense row (e-alim-pend = 900,00)
    const pendOnly = resolveCertimSemanticTurn('quanto tenho de despesas pendentes em dezembro de 2026?', [], extParams)
    expect(fullText(pendOnly)).toContain('900,00')
    expect(sourceIds(pendOnly)).toEqual(['e-alim-pend'])
  })

  test('R36: unseen paraphrases for percentage, flow, superlative/anaphora, and dual-state pending', () => {
    const extParams = {
      ...params,
      categories: [
        ...params.categories,
        { id: 'cat-transp', name: 'Transporte', context: 'dfl', type: 'expense' as const },
        { id: 'cat-ti', name: 'Tecnologia', context: 'dfl', type: 'expense' as const },
      ],
      transactions: [
        ...params.transactions,
        { id: 'e-transp-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-15', amount: 250, category_id: 'cat-transp', account_id: 'a-pj', description: 'Uber' },
        { id: 'e-ti-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-16', amount: 150, category_id: 'cat-ti', account_id: 'a-pj', description: 'Domínio' },
      ],
    }

    // R35-03 unseen paraphrases: "representam", "proporção" without explicit "despesas"
    const pctRep = resolveCertimSemanticTurn('quanto representam as categorias Alimentação, Infraestrutura e Transporte nas despesas de dezembro de 2026?', [], extParams)
    expect(pctRep.localFallback?.title).toContain('Participação percentual')
    expect(fullText(pctRep)).toContain('1.150,00')
    expect(fullText(pctRep)).toContain('1.700,00')
    expect(fullText(pctRep)).toContain('67,65%')

    const pctNoMetric = resolveCertimSemanticTurn('qual a proporção de Alimentação, Infraestrutura e Transporte em dezembro de 2026?', [], extParams)
    expect(pctNoMetric.localFallback?.title).toContain('Participação percentual')
    expect(fullText(pctNoMetric)).toContain('67,65%')

    // R35-04 unseen paraphrases: "fluxo de caixa realizado e em aberto" & "balanço separando realizado e pendente"
    const flowCash = resolveCertimSemanticTurn('qual o fluxo de caixa realizado e em aberto em dezembro de 2026?', [], extParams)
    expect(flowCash.localFallback?.title).toContain('Fluxo do período')
    expect(fullText(flowCash)).toContain('Realizado:')
    expect(fullText(flowCash)).toContain('Pendente:')
    expect(fullText(flowCash)).toContain('900,00')

    const balanceDual = resolveCertimSemanticTurn('balanço de dezembro de 2026 separando realizado e pendente', [], extParams)
    expect(balanceDual.localFallback?.title).toContain('Fluxo do período')
    expect(fullText(balanceDual)).toContain('Pendente:')
    expect(fullText(balanceDual)).toContain('900,00')

    // R35-07 unseen paraphrases: superlative phrases after "categoria" must NEVER become nonexistent categories
    for (const q of [
      'qual a categoria de maior gasto em dezembro de 2026?',
      'qual a categoria com o maior valor em dezembro de 2026?',
      'qual a categoria líder em dezembro de 2026?',
    ]) {
      const r = resolveCertimSemanticTurn(q, [], extParams)
      expect(r.localFallback?.title).not.toBe('Consulta precisa de critérios')
      expect(fullText(r)).not.toContain('não encontrada')
      expect(fullText(r)).toContain('Infraestrutura')
    }

    // R35-08: union/rank with "realizado e pendente" MUST include non-card pending e-alim-pend (900,00)
    const unionBoth = resolveCertimSemanticTurn('soma das despesas realizadas e pendentes em novembro e dezembro de 2026', [], extParams)
    expect(fullText(unionBoth)).toContain('900,00')
    expect(sourceIds(unionBoth)).toContain('e-alim-pend')

    const rankBoth = resolveCertimSemanticTurn('maior despesa realizada e pendente em dezembro de 2026', [], extParams)
    expect(fullText(rankBoth)).toContain('900,00')
    expect(sourceIds(rankBoth)).toContain('e-alim-pend')
  })

  test('R36.1: cash basis vs Caixa account (R35-04A), flow pending visibility (R35-04B), and anaphora/filter replacement (R35-07)', () => {
    const caixaParams = {
      ...params,
      accounts: [
        ...(params.accounts || []),
        { id: 'a-caixa', name: 'Caixa', context: 'dfl' },
      ],
      transactions: [
        ...params.transactions,
        { id: 'e-caixa-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-20', amount: 75, category_id: 'cat-alim', account_id: 'a-caixa', description: 'Café no Caixa' },
      ],
    }

    // R35-04A: "fluxo de caixa" and "regime de caixa" MUST NOT silently filter to the account named "Caixa"
    const flowGeneric = resolveCertimSemanticTurn('qual o fluxo de caixa em dezembro de 2026?', [], caixaParams)
    expect(flowGeneric.localFallback?.title).toContain('Fluxo do período')
    expect(sourceIds(flowGeneric)).toContain('e-infra-1')
    expect(sourceIds(flowGeneric)).toContain('e-caixa-1')
    // R35-04B: generic competence flow MUST explicitly expose pending obligation e-alim-pend (900,00)
    expect(fullText(flowGeneric)).toContain('Pendente no período:')
    expect(fullText(flowGeneric)).toContain('900,00')

    // R35-04A + R35-04B: "regime de caixa" applies realized basis across ALL accounts AND notes pending outside cash basis
    const cashRegime = resolveCertimSemanticTurn('qual o fluxo em regime de caixa em dezembro de 2026?', [], caixaParams)
    expect(fullText(cashRegime)).toContain('realizado')
    expect(sourceIds(cashRegime)).toContain('e-infra-1')
    expect(sourceIds(cashRegime)).toContain('e-caixa-1')
    expect(fullText(cashRegime)).toContain('fora do regime de caixa')
    expect(fullText(cashRegime)).toContain('900,00')

    // R35-04A: explicit combination "regime de caixa na conta Caixa" filters ONLY account "Caixa" on realized basis
    const comboCashAccount = resolveCertimSemanticTurn('qual o fluxo em regime de caixa na conta Caixa em dezembro de 2026?', [], caixaParams)
    expect(sourceIds(comboCashAccount)).toEqual(['e-caixa-1'])
    expect(fullText(comboCashAccount)).toContain('75,00')

    // R35-07: anaphora "nessa categoria" resolves directly to prior category Alimentação
    const anaph = resolveCertimSemanticTurn('qual a média nessa categoria?', ['quanto gastei na categoria Alimentação em dezembro de 2026?'], params)
    expect(anaph.localFallback?.title).toContain('Alimentação')
    expect(fullText(anaph)).toContain('150,00')

    // R35-07: explicit exclusion replacement drops old exclusion ("Alimentação") instead of keeping both
    const exclRep = resolveCertimSemanticTurn('na verdade exceto Infraestrutura', ['quanto gastei em dezembro de 2026 exceto Alimentação'], params)
    expect(sourceIds(exclRep)).toContain('e-alim-1')
    expect(sourceIds(exclRep)).not.toContain('e-infra-1')

    // R35-07: explicit category replacement drops old category ("Alimentação") and keeps metric + period
    const catRep = resolveCertimSemanticTurn('na verdade na categoria Infraestrutura', ['quanto gastei na categoria Alimentação em dezembro de 2026'], params)
    expect(catRep.localFallback?.title).toContain('Infraestrutura')
    expect(catRep.localFallback?.title).not.toContain('Alimentação')
    expect(fullText(catRep)).toContain('600,00')

    // R35-07: explicit basis replacement strips old basis cleanly
    const basisRep = resolveCertimSemanticTurn('na verdade só pendentes', ['despesas realizadas e pendentes na categoria Alimentação em dezembro de 2026'], params)
    expect(sourceIds(basisRep)).toEqual(['e-alim-pend'])
    expect(fullText(basisRep)).toContain('900,00')
  })

  test('R36.2: literal cash basis outside flow (R35-04A), anaphoric average preserves realized basis (R35-07A), and substitutions with "mantendo…" (R35-07B)', () => {
    const caixaParams = {
      ...params,
      accounts: [
        ...(params.accounts || []),
        { id: 'a-caixa', name: 'Caixa', context: 'dfl' },
      ],
      transactions: [
        ...params.transactions,
        { id: 'e-caixa-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-20', amount: 75, category_id: 'cat-alim', account_id: 'a-caixa', description: 'Café no Caixa' },
      ],
    }

    // R35-04A: literal "regime de caixa" on NON-flow expense & income queries applies realized basis across ALL accounts
    const expCash = resolveCertimSemanticTurn('despesas em regime de caixa em dezembro de 2026', [], caixaParams)
    expect(fullText(expCash)).toContain('Filtro realizado')
    expect(sourceIds(expCash)).toContain('e-infra-1')
    expect(sourceIds(expCash)).toContain('e-caixa-1')
    expect(sourceIds(expCash)).not.toContain('e-alim-pend')

    const incCash = resolveCertimSemanticTurn('receitas em regime de caixa em dezembro de 2026', [], caixaParams)
    expect(fullText(incCash)).toContain('Filtro realizado')
    expect(sourceIds(incCash)).toContain('i-vendas-1')

    // R35-07A: anaphoric average MUST preserve "realizado" basis (never revert to competence)
    const anaphRealized = resolveCertimSemanticTurn(
      'qual a média nessa categoria?',
      ['quanto gastei na categoria Alimentação realizada em dezembro de 2026?'],
      params
    )
    expect(anaphRealized.localFallback?.title).toContain('Alimentação')
    expect(fullText(anaphRealized)).toContain('(realizado)')
    expect(fullText(anaphRealized)).toContain('150,00')
    expect(sourceIds(anaphRealized)).not.toContain('e-alim-pend')

    // R35-07A + R35-07B: anaphoric average with explicit ", mantendo o regime de caixa?"
    const anaphCash = resolveCertimSemanticTurn(
      'qual a média nessa categoria, mantendo o regime de caixa?',
      ['despesas na categoria Alimentação em regime de caixa em dezembro de 2026'],
      caixaParams
    )
    expect(anaphCash.localFallback?.title).toContain('Alimentação')
    expect(fullText(anaphCash)).not.toContain('não encontrada')
    expect(fullText(anaphCash)).toContain('(realizado)')
    expect(sourceIds(anaphCash)).not.toContain('e-alim-pend')

    // R35-07B: "Na verdade na categoria Infraestrutura, mantendo o período"
    const catKeepPeriod = resolveCertimSemanticTurn(
      'Na verdade na categoria Infraestrutura, mantendo o período',
      ['quanto gastei na categoria Alimentação em dezembro de 2026?'],
      params
    )
    expect(catKeepPeriod.localFallback?.title).toContain('Infraestrutura')
    expect(catKeepPeriod.localFallback?.title).not.toContain('Alimentação')
    expect(fullText(catKeepPeriod)).not.toContain('não encontrada')
    expect(fullText(catKeepPeriod)).toContain('600,00')

    // R35-07B: "Troca para a conta Caixa, mantendo o realizado"
    const accKeepRealized = resolveCertimSemanticTurn(
      'Troca para a conta Caixa, mantendo o realizado',
      ['despesas realizadas na conta PJ em dezembro de 2026'],
      caixaParams
    )
    expect(fullText(accKeepRealized)).not.toContain('Não identifiquei')
    expect(fullText(accKeepRealized)).toContain('Filtro realizado')
    expect(sourceIds(accKeepRealized)).toEqual(['e-caixa-1'])
    expect(fullText(accKeepRealized)).toContain('75,00')

    // R35-07B: "Agora só pendentes, mantendo a categoria"
    const pendKeepCat = resolveCertimSemanticTurn(
      'Agora só pendentes, mantendo a categoria',
      ['despesas realizadas e pendentes na categoria Alimentação em dezembro de 2026'],
      params
    )
    expect(pendKeepCat.localFallback?.title).toContain('Alimentação')
    expect(fullText(pendKeepCat)).toContain('Filtro pendente')
    expect(sourceIds(pendKeepCat)).toEqual(['e-alim-pend'])
    expect(fullText(pendKeepCat)).toContain('900,00')
  })

  test('R36.3: empty-category average integrity (R35-07A) and regime-of-cash boundary isolation (R35-07B)', () => {
    const r363Params = {
      ...params,
      categories: [
        ...params.categories,
        { id: 'cat-vazia', name: 'Viagens', context: 'dfl', type: 'expense' as const },
      ],
      accounts: [
        ...(params.accounts || []),
        { id: 'a-caixa', name: 'Caixa', context: 'dfl' },
      ],
      transactions: [
        ...params.transactions,
        { id: 'e-caixa-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-20', amount: 75, category_id: 'cat-alim', account_id: 'a-caixa', description: 'Café no Caixa' },
      ],
    }

    // 1. Existing empty category -> NEVER generic average, NEVER false R$ 0,00
    const emptyAvg = resolveCertimSemanticTurn('qual a média de despesas na categoria Viagens em dezembro de 2026?', [], r363Params)
    expect(emptyAvg.localFallback?.title).toContain('Viagens')
    expect(fullText(emptyAvg)).toContain('Nenhum lançamento elegível')
    expect(fullText(emptyAvg)).not.toContain('325,00')
    expect(fullText(emptyAvg)).not.toContain('R$ 0,00')

    // 2. Nonexistent category -> explicit clarify
    const missingAvg = resolveCertimSemanticTurn('qual a média de despesas na categoria Fantasma em dezembro de 2026?', [], r363Params)
    expect(missingAvg.localFallback?.title).toBe('Consulta precisa de critérios')
    expect(fullText(missingAvg)).toContain('não encontrada')

    // 3. Unresolved anaphoric average with no prior category -> explicit clarify (never generic base)
    const unresolvedAnaph = resolveCertimSemanticTurn('qual a média de despesas nessa categoria em dezembro de 2026?', [], r363Params)
    expect(unresolvedAnaph.localFallback?.title).toBe('Consulta precisa de critérios')
    expect(fullText(unresolvedAnaph)).not.toContain('325,00')

    // 4. R35-07B: "em regime de caixa" / "pelo regime de caixa" right after category name MUST NOT be absorbed
    const catCash = resolveCertimSemanticTurn('qual a média na categoria Alimentação pelo regime de caixa em dezembro de 2026?', [], r363Params)
    expect(catCash.localFallback?.title).toContain('Alimentação')
    expect(fullText(catCash)).not.toContain('não encontrada')
    expect(fullText(catCash)).toContain('(realizado)')
    expect(fullText(catCash)).toContain('125,00') // (100 + 200 + 75) / 3 = 125,00

    // 5. Anaphora after empty category + regime de caixa preserves empty category & realized basis
    const anaphEmptyCash = resolveCertimSemanticTurn(
      'qual a média nessa categoria?',
      ['despesas na categoria Viagens em regime de caixa em dezembro de 2026'],
      r363Params
    )
    expect(anaphEmptyCash.localFallback?.title).toContain('Viagens')
    expect(fullText(anaphEmptyCash)).toContain('Nenhum lançamento elegível')
    expect(fullText(anaphEmptyCash)).toContain('realizado')
    expect(fullText(anaphEmptyCash)).not.toContain('325,00')

    // 6. Combination: category + regime de caixa + account Caixa + period
    const combo = resolveCertimSemanticTurn(
      'despesas na categoria Alimentação pelo regime de caixa na conta Caixa em dezembro de 2026',
      [],
      r363Params
    )
    expect(fullText(combo)).not.toContain('não encontrada')
    expect(fullText(combo)).toContain('Filtro realizado')
    expect(sourceIds(combo)).toEqual(['e-caixa-1'])
    expect(fullText(combo)).toContain('75,00')
  })
})
