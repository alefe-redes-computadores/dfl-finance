import {
  detectLocalFinancialIntentGuard,
  resolveCertimSemanticTurn,
  replayCertimContinuation,
} from '@/lib/financialReadOnlyQuestions'
import { getCardCycleFinancialSnapshot } from '@/lib/cardOperations'

const REF = new Date(2026, 11, 30, 12, 0, 0) // 30/12/2026

const categories = [
  { id: 'cat-op', name: 'Operacional', context: 'dfl' as const },
  { id: 'cat-mkt', name: 'Marketing', context: 'dfl' as const },
  { id: 'cat-log', name: 'Logística', context: 'dfl' as const },
  { id: 'cat-pf', name: 'Lazer', context: 'personal' as const },
]

const accounts = [
  { id: 'a-pj', name: 'Conta PJ', context: 'dfl' as const, balance: 30000, is_archived: false },
  { id: 'a-pf', name: 'Conta PF', context: 'personal' as const, balance: 5000, is_archived: false },
]

describe('R33 — Extraordinary Causal Closure & Semantic Authority (G01–G07)', () => {
  test('G03: compositional monetary predicates support passaram/ultrapassaram and simultaneous bounds without dropping criteria', () => {
    const transactions = [
      { id: 't-100', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-02', amount: 100, category_id: 'cat-op', account_id: 'a-pj', description: 'Baixo' },
      { id: 't-250', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-03', amount: 250, category_id: 'cat-op', account_id: 'a-pj', description: 'Fronteira 250' },
      { id: 't-350', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-04', amount: 350, category_id: 'cat-mkt', account_id: 'a-pj', description: 'Meio 350' },
      { id: 't-500', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-05', amount: 500, category_id: 'cat-mkt', account_id: 'a-pj', description: 'Fronteira 500' },
      { id: 't-800', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-06', amount: 800, category_id: 'cat-log', account_id: 'a-pj', description: 'Alto 800' },
    ]
    const params = { context: 'dfl' as const, transactions, categories, accounts, reference: REF }

    // "passaram de R$ 250" -> strict > 250: 350, 500, 800
    const passed = resolveCertimSemanticTurn('despesas que passaram de R$ 250 em dezembro de 2026', [], params)
    expect((passed.localFallback?.sourceItems || []).map(i => i.id).sort()).toEqual(['t-350', 't-500', 't-800'])

    // "ultrapassaram R$ 250" -> strict > 250: 350, 500, 800
    const exceeded = resolveCertimSemanticTurn('despesas que ultrapassaram R$ 250 em dezembro de 2026', [], params)
    expect((exceeded.localFallback?.sourceItems || []).map(i => i.id).sort()).toEqual(['t-350', 't-500', 't-800'])

    // Simultaneous bounds: "acima de R$ 250 e abaixo de R$ 500" -> ONLY t-350 (MUST NOT drop second condition!)
    const both = resolveCertimSemanticTurn('despesas acima de R$ 250 e abaixo de R$ 500 em dezembro de 2026', [], params)
    expect((both.localFallback?.sourceItems || []).map(i => i.id)).toEqual(['t-350'])
    const bothText = (both.localFallback?.lines || []).join('\n')
    expect(bothText).toContain('350,00')
    expect(bothText).toContain('maior que R$ 250,00')
    expect(bothText).toContain('menor que R$ 500,00')
  })

  test('G04: "contendo" and "que menciona" operators are stripped cleanly; adversarial verbs/articles in descriptions never trigger false filters', () => {
    const transactions = [
      { id: 'tx-a', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-05', amount: 180.50, category_id: 'cat-op', account_id: 'a-pj', description: 'Alpha Consultoria' },
      { id: 'tx-b', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-06', amount: 420.00, category_id: 'cat-mkt', account_id: 'a-pj', description: 'Servico trazendo verbo comum' },
      { id: 'tx-c', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-07', amount: 90.00, category_id: 'cat-op', account_id: 'a-pj', description: 'Batch99 peca especial' },
    ]
    const params = { context: 'dfl' as const, transactions, categories, accounts, reference: REF }

    // "descrição contendo Alpha" -> must match tx-a, literal value MUST be "alpha" (not "contendo alpha")
    const r1 = resolveCertimSemanticTurn('despesas com descrição contendo Alpha em dezembro de 2026', [], params)
    expect((r1.localFallback?.sourceItems || []).map(i => i.id)).toEqual(['tx-a'])
    expect((r1.localFallback?.lines || []).join('\n')).toContain('“alpha”')
    expect((r1.localFallback?.lines || []).join('\n')).not.toContain('contendo alpha')

    // "descrição que menciona Alpha" -> must match tx-a, literal value MUST be "alpha"
    const r2 = resolveCertimSemanticTurn('despesas com descrição que menciona Alpha em dezembro de 2026', [], params)
    expect((r2.localFallback?.sourceItems || []).map(i => i.id)).toEqual(['tx-a'])
    expect((r2.localFallback?.lines || []).join('\n')).toContain('“alpha”')

    // Alphanumeric marker token still works (Batch99)
    const r3 = resolveCertimSemanticTurn('despesas marcada Batch99 em dezembro de 2026', [], params)
    expect((r3.localFallback?.sourceItems || []).map(i => i.id)).toEqual(['tx-c'])

    // Ordinary adversarial verb "comum" / "verbo" appearing in a tx description must NOT become a filter
    const r4 = resolveCertimSemanticTurn('despesas no geral com calma em dezembro de 2026', [], params)
    expect((r4.localFallback?.lines || []).join('\n')).not.toContain('Descrição contém: “calma”')
  })

  test('G05: canonical metric detection recognizes "o que entrou neste mês" and "valores pagos" in BOTH guard and compiler', () => {
    const transactions = [
      { id: 'in-1', context: 'dfl', type: 'income', status: 'done', affects_balance: true, date: '2026-12-10', amount: 2400.75, category_id: 'cat-op', account_id: 'a-pj', description: 'Recebimento' },
      { id: 'ex-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-11', amount: 600.25, category_id: 'cat-op', account_id: 'a-pj', description: 'Pagamento' },
    ]
    const params = { context: 'dfl' as const, transactions, categories, accounts, reference: REF }

    const guardIn = detectLocalFinancialIntentGuard('o que entrou neste mês?', categories)
    expect(guardIn.wantsIncome).toBe(true)
    expect(guardIn.topics).toContain('receitas')

    const resIn = resolveCertimSemanticTurn('o que entrou neste mês?', [], params)
    expect((resIn.localFallback?.lines || []).join('\n')).toContain('2.400,75')

    const guardOut = detectLocalFinancialIntentGuard('quais valores pagos neste mês?', categories)
    expect(guardOut.wantsExpense).toBe(true)
    expect(guardOut.topics).toContain('despesas')

    const resOut = resolveCertimSemanticTurn('quais valores pagos neste mês?', [], params)
    expect((resOut.localFallback?.lines || []).join('\n')).toContain('600,25')
  })

  test('G06: podio defaults to 3 positions, continuity preserves ranking scope, and independent new query never inherits prior filters', () => {
    const transactions = [
      { id: 'c1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-10', amount: 1000, category_id: 'cat-op', account_id: 'a-pj', description: 'Op' },
      { id: 'c2', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-11', amount: 700, category_id: 'cat-mkt', account_id: 'a-pj', description: 'Mkt' },
      { id: 'c3', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-12', amount: 400, category_id: 'cat-log', account_id: 'a-pj', description: 'Log' },
    ]
    const params = { context: 'dfl' as const, transactions, categories, accounts, reference: REF }

    const podio = resolveCertimSemanticTurn('pódio das despesas por categoria em dezembro de 2026', [], params)
    const podioText = (podio.localFallback?.lines || []).join('\n')
    expect(podioText).toContain('exibindo 3 de 3 elegível(is)')
    expect(podioText).toContain('1º Operacional')
    expect(podioText).toContain('2º Marketing')
    expect(podioText).toContain('3º Logística')

    // Independent new query MUST NOT inherit prior exclusions
    const fresh = replayCertimContinuation('quanto gastei em dezembro de 2026', ['quanto gastei em dezembro de 2026 exceto Marketing'], REF, categories)
    expect(fresh).toBe('quanto gastei em dezembro de 2026')
  })

  test('G07: A -> B -> A parity, Empresa <-> Pessoal isolation, and F02/F03/F07 preservation', () => {
    const transactions = [
      { id: 'jan-pj', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-01-10', amount: 100, category_id: 'cat-op', account_id: 'a-pj', description: 'Jan' },
      { id: 'feb-pj', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-02-10', amount: 999, category_id: 'cat-op', account_id: 'a-pj', description: 'Fev' },
      { id: 'mar-pj', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-03-10', amount: 200, category_id: 'cat-op', account_id: 'a-pj', description: 'Mar' },
      { id: 'pf-1', context: 'personal', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-10', amount: 777.77, category_id: 'cat-pf', account_id: 'a-pf', description: 'Lazer PF' },
      { id: 'dec-pj', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-10', amount: 333.33, category_id: 'cat-op', account_id: 'a-pj', description: 'Op PJ' },
    ]
    const pjParams = { context: 'dfl' as const, transactions, categories, accounts, reference: REF }
    const pfParams = { context: 'personal' as const, transactions, categories, accounts, reference: REF }

    // A -> B -> A sequence produces identical deterministic A results without contamination from B
    const qA = 'quanto gastei em dezembro de 2026'
    const qB = 'some as despesas de janeiro e março de 2026'
    const a1 = resolveCertimSemanticTurn(qA, [], pjParams)
    const b1 = resolveCertimSemanticTurn(qB, [qA], pjParams)
    const a2 = resolveCertimSemanticTurn(qA, [qA, qB], pjParams)
    expect((a1.localFallback?.lines || []).join('\n')).toContain('333,33')
    expect((b1.localFallback?.lines || []).join('\n')).toContain('300,00')
    expect((b1.localFallback?.lines || []).join('\n')).not.toContain('999,00') // F03 preserved
    expect((a2.localFallback?.lines || []).join('\n')).toContain('333,33')

    // Context switch Empresa <-> Pessoal never leaks values
    const pf = resolveCertimSemanticTurn(qA, [], pfParams)
    expect((pf.localFallback?.lines || []).join('\n')).toContain('777,77')
    expect((pf.localFallback?.lines || []).join('\n')).not.toContain('333,33')

    // F07 preserved: persisted due_date wins over calculated due_day
    const card = { id: 'card-1', name: 'Cartão PJ', context: 'dfl', limit_amount: 10000, closing_day: 10, due_day: 17 }
    const invoices = [{ id: 'inv-1', context: 'dfl', credit_card_id: 'card-1', closing_date: '2027-01-10', due_date: '2027-01-25', total_amount: 640, paid_amount: 0, status: 'open' }]
    expect(getCardCycleFinancialSnapshot(card, [], invoices, new Date(2027, 0, 15, 12), REF).billingCycle.dueDate).toBe('2027-01-25')
  })
})
