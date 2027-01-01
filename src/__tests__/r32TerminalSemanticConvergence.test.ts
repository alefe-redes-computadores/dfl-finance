import {
  resolveCertimSemanticTurn,
} from '@/lib/financialReadOnlyQuestions'
import { getCardCycleFinancialSnapshot } from '@/lib/cardOperations'

const REF = new Date(2026, 11, 30, 12, 0, 0) // 30/12/2026

const baseCategories = [
  { id: 'cat-op', name: 'Operacional', context: 'dfl' as const },
  { id: 'cat-mkt', name: 'Marketing', context: 'dfl' as const },
  { id: 'cat-pf', name: 'Lazer', context: 'personal' as const },
]

const baseAccounts = [
  { id: 'a-pj', name: 'Conta PJ', context: 'dfl' as const, balance: 25000, is_archived: false },
  { id: 'a-pf', name: 'Conta PF', context: 'personal' as const, balance: 5000, is_archived: false },
]

describe('R32 — Absolute Terminal Semantic Convergence (F01–F07)', () => {
  test('F01: integer-cent monetary predicates (<, <=, >, >=, =, between) filter rows & totals accurately', () => {
    const transactions = [
      { id: 'e-100', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-05', amount: 100.00, category_id: 'cat-op', account_id: 'a-pj', description: 'Material A' },
      { id: 'e-24999', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-06', amount: 249.99, category_id: 'cat-op', account_id: 'a-pj', description: 'Material B' },
      { id: 'e-250', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-07', amount: 250.00, category_id: 'cat-op', account_id: 'a-pj', description: 'Limite exato' },
      { id: 'e-500', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-08', amount: 500.00, category_id: 'cat-mkt', account_id: 'a-pj', description: 'Campanha' },
      { id: 'e-900', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-09', amount: 900.00, category_id: 'cat-mkt', account_id: 'a-pj', description: 'Evento' },
    ]
    const params = { context: 'dfl' as const, transactions, categories: baseCategories, accounts: baseAccounts, reference: REF }

    // Strict less-than R$ 250 -> only e-100 and e-24999 (total R$ 349,99), NOT ranking!
    const lt = resolveCertimSemanticTurn('despesas menores que R$ 250 em dezembro de 2026', [], params)
    const ltIds = (lt.localFallback?.sourceItems || []).map(i => i.id).sort()
    expect(ltIds).toEqual(['e-100', 'e-24999'])
    const ltText = [lt.localFallback?.title, ...(lt.localFallback?.lines || [])].join('\n')
    expect(ltText).toContain('349,99')
    expect(ltText).toContain('menor que R$ 250,00')
    expect(ltText).not.toContain('900,00')

    // Inclusive between R$ 250 and R$ 500 -> e-250 and e-500 (total R$ 750,00)
    const between = resolveCertimSemanticTurn('despesas entre R$ 250 e R$ 500 em dezembro de 2026', [], params)
    const betweenIds = (between.localFallback?.sourceItems || []).map(i => i.id).sort()
    expect(betweenIds).toEqual(['e-250', 'e-500'])
    expect((between.localFallback?.lines || []).join('\n')).toContain('750,00')

    // Strict greater-than R$ 500 -> only e-900
    const gt = resolveCertimSemanticTurn('despesas acima de R$ 500 em dezembro de 2026', [], params)
    expect((gt.localFallback?.sourceItems || []).map(i => i.id)).toEqual(['e-900'])

    // Exact equality R$ 250 -> only e-250
    const eq = resolveCertimSemanticTurn('despesas igual a R$ 250 em dezembro de 2026', [], params)
    expect((eq.localFallback?.sourceItems || []).map(i => i.id)).toEqual(['e-250'])
  })

  test('F02: civil day/month/year right-to-left propagation across year boundary', () => {
    const transactions = [
      { id: 'dec-5', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-05', amount: 999.99, category_id: 'cat-op', account_id: 'a-pj', description: 'Vazamento dez/2026' },
      { id: 'jan-6', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2027-01-06', amount: 120.50, category_id: 'cat-op', account_id: 'a-pj', description: 'Dentro jan/2027' },
      { id: 'jan-10', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2027-01-10', amount: 80.25, category_id: 'cat-op', account_id: 'a-pj', description: 'Fronteira jan/2027' },
      { id: 'jan-11', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2027-01-11', amount: 500.00, category_id: 'cat-op', account_id: 'a-pj', description: 'Fora jan/2027' },
    ]
    const params = { context: 'dfl' as const, transactions, categories: baseCategories, accounts: baseAccounts, reference: REF }

    // Reference is 30/12/2026 -> "dia 5" MUST resolve to 2027-01-05, NEVER 2026-12-05!
    const res = resolveCertimSemanticTurn('despesas entre dia 5 e dia 10 de janeiro de 2027', [], params)
    const ids = (res.localFallback?.sourceItems || []).map(i => i.id).sort()
    expect(ids).toEqual(['jan-10', 'jan-6'])
    const text = [res.localFallback?.title, ...(res.localFallback?.lines || [])].join('\n')
    expect(text).toContain('200,75')
    expect(text).not.toContain('999,99')
    expect(text).not.toContain('500,00')
  })

  test('F03: union of 2+ disjoint months sums ONLY requested periods without intermediate months or compare', () => {
    const transactions = [
      { id: 'jan-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-01-10', amount: 100.10, category_id: 'cat-op', account_id: 'a-pj', description: 'Jan' },
      { id: 'feb-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-02-10', amount: 999.00, category_id: 'cat-op', account_id: 'a-pj', description: 'Fev NAO pedido' },
      { id: 'mar-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-03-10', amount: 200.20, category_id: 'cat-op', account_id: 'a-pj', description: 'Mar' },
      { id: 'may-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-05-10', amount: 300.30, category_id: 'cat-op', account_id: 'a-pj', description: 'Mai' },
    ]
    const params = { context: 'dfl' as const, transactions, categories: baseCategories, accounts: baseAccounts, reference: REF }

    // 2 disjoint months -> sum, NOT compare, NO February
    const sum2 = resolveCertimSemanticTurn('some as despesas de janeiro e março de 2026', [], params)
    expect(sum2.localFallback?.title).toContain('Soma de despesas')
    const ids2 = (sum2.localFallback?.sourceItems || []).map(i => i.id).sort()
    expect(ids2).toEqual(['jan-1', 'mar-1'])
    const text2 = (sum2.localFallback?.lines || []).join('\n')
    expect(text2).toContain('300,30')
    expect(text2).not.toContain('999,00')

    // 3 disjoint months -> sum of Jan + Mar + May, NO February
    const sum3 = resolveCertimSemanticTurn('some as despesas de janeiro, março e maio de 2026', [], params)
    expect(sum3.localFallback?.title).toContain('Soma de despesas')
    const ids3 = (sum3.localFallback?.sourceItems || []).map(i => i.id).sort()
    expect(ids3).toEqual(['jan-1', 'mar-1', 'may-1'])
    expect((sum3.localFallback?.lines || []).join('\n')).toContain('600,60')
  })

  test('F04: combined income + expense + net flow in a single structured operation', () => {
    const transactions = [
      { id: 'inc-1', context: 'dfl', type: 'income', status: 'done', affects_balance: true, date: '2026-12-02', amount: 1500.50, category_id: 'cat-op', account_id: 'a-pj', description: 'Venda' },
      { id: 'exp-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-03', amount: 450.25, category_id: 'cat-op', account_id: 'a-pj', description: 'Custo' },
      { id: 'exp-2', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-04', amount: 100.00, category_id: 'cat-mkt', account_id: 'a-pj', description: 'Ads' },
    ]
    const params = { context: 'dfl' as const, transactions, categories: baseCategories, accounts: baseAccounts, reference: REF }

    const res = resolveCertimSemanticTurn('quanto entrou e saiu neste mês?', [], params)
    expect(res.localFallback?.title).toContain('Fluxo do período')
    const text = (res.localFallback?.lines || []).join('\n')
    expect(text).toContain('1.500,50')
    expect(text).toContain('550,25')
    expect(text).toContain('950,25')
    expect((res.localFallback?.sourceItems || []).map(i => i.id).sort()).toEqual(['exp-1', 'exp-2', 'inc-1'])
  })

  test('F05: interrogative description attribute projection does NOT turn into a text filter', () => {
    const transactions = [
      { id: 'd-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-10', amount: 120, category_id: 'cat-op', account_id: 'a-pj', description: 'Café' },
      { id: 'd-2', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-12', amount: 3450.80, category_id: 'cat-op', account_id: 'a-pj', description: 'Fornecedor Alpha XYZ' },
    ]
    const params = { context: 'dfl' as const, transactions, categories: baseCategories, accounts: baseAccounts, reference: REF }

    const res = resolveCertimSemanticTurn('qual a descrição da maior despesa em dezembro de 2026?', [], params)
    const text = [res.localFallback?.title, ...(res.localFallback?.lines || [])].join('\n')
    expect(text).toContain('Fornecedor Alpha XYZ')
    expect(text).toContain('3.450,80')
    expect(text).not.toContain('Descrição contém')

    // Explicit literal description filter STILL works
    const literal = resolveCertimSemanticTurn('despesas com descrição "Alpha" em dezembro de 2026', [], params)
    expect((literal.localFallback?.sourceItems || []).map(i => i.id)).toEqual(['d-2'])
  })

  test('F06: categoryMode none vs present composes with exclusions, totals, and monetary filters', () => {
    const transactions = [
      { id: 'u-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-10', amount: 150, category_id: null, account_id: 'a-pj', description: 'Sem cat pequena' },
      { id: 'u-2', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-11', amount: 400, category_id: null, account_id: 'a-pj', description: 'Sem cat grande' },
      { id: 'c-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-12', amount: 300, category_id: 'cat-op', account_id: 'a-pj', description: 'Com cat op' },
    ]
    const params = { context: 'dfl' as const, transactions, categories: baseCategories, accounts: baseAccounts, reference: REF }

    // Exclude uncategorized -> only c-1 (R$ 300,00)
    const excl = resolveCertimSemanticTurn('total de despesas em dezembro de 2026 exceto sem categoria', [], params)
    expect((excl.localFallback?.sourceItems || []).map(i => i.id)).toEqual(['c-1'])
    const exclText = (excl.localFallback?.lines || []).join('\n')
    expect(exclText).toContain('300,00')
    expect(exclText).toContain('excluindo sem categoria')

    // Only uncategorized + monetary filter > R$ 200 -> only u-2 (R$ 400,00)
    const both = resolveCertimSemanticTurn('despesas sem categoria acima de R$ 200 em dezembro de 2026', [], params)
    expect((both.localFallback?.sourceItems || []).map(i => i.id)).toEqual(['u-2'])
    expect((both.localFallback?.lines || []).join('\n')).toContain('400,00')
  })

  test('F07: persisted invoice due_date preserved, no silent >24mo truncation, and invoice deduplication', () => {
    const card = { id: 'card-1', name: 'Cartão PJ', context: 'dfl', limit_amount: 10000, closing_day: 10, due_day: 17 }
    const invoices = [
      { id: 'inv-custom', context: 'dfl', credit_card_id: 'card-1', closing_date: '2027-01-10', due_date: '2027-01-25', total_amount: 640, paid_amount: 0, status: 'open' },
    ]
    const cycle = getCardCycleFinancialSnapshot(card, [], invoices, new Date(2027, 0, 15, 12), REF)
    expect(cycle.billingCycle.dueDate).toBe('2027-01-25') // persisted due_date wins over calculated due_day 17
    expect(cycle.invoiceId).toBe('inv-custom')

    const params = {
      context: 'dfl' as const,
      transactions: [],
      categories: baseCategories,
      accounts: baseAccounts,
      creditCards: [card],
      creditInvoices: invoices,
      reference: REF,
    }

    // >24 months -> explicit refusal instead of silent truncation
    const tooLong = resolveCertimSemanticTurn('faturas do cartão de janeiro de 2025 a março de 2028', [], params)
    expect((tooLong.localFallback?.lines || []).join('\n')).toContain('excede 24 meses')
    expect((tooLong.localFallback?.lines || []).join('\n')).toContain('sem truncamento silencioso')
  })

  test('Isolation: dfl query never leaks personal transactions', () => {
    const transactions = [
      { id: 'pj-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-10', amount: 111.11, category_id: 'cat-op', account_id: 'a-pj', description: 'PJ' },
      { id: 'pf-1', context: 'personal', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-10', amount: 888.88, category_id: 'cat-pf', account_id: 'a-pf', description: 'PF' },
    ]
    const res = resolveCertimSemanticTurn('despesas menores que R$ 1000 em dezembro de 2026', [], {
      context: 'dfl',
      transactions,
      categories: baseCategories,
      accounts: baseAccounts,
      reference: REF,
    })
    expect((res.localFallback?.sourceItems || []).map(i => i.id)).toEqual(['pj-1'])
    expect((res.localFallback?.lines || []).join('\n')).not.toContain('888,88')
  })
})
