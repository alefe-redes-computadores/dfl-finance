import {
  detectExplicitCertimContext,
  resolveCertimSemanticTurn,
} from '@/lib/financialReadOnlyQuestions'

const REF = new Date(2026, 11, 30, 12, 0, 0) // 30/12/2026

const makeExpenses = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `exp-${i + 1}`,
    context: 'dfl' as const,
    type: 'expense' as const,
    status: 'done' as const,
    affects_balance: true,
    date: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`,
    amount: (i + 1) * 100,
    category_id: 'cat-op',
    account_id: 'a-1',
    description: i === 0 ? 'Mercado mensal' : i === 1 ? 'Mensalidade software' : `Despesa operacional ${i + 1}`,
  }))

describe('R31 — Terminal Semantic Generalization', () => {
  test('R31-01: auxiliary words, written-out cardinals, and mais caras/baratas superlatives never produce false R$ 0,00', () => {
    const categories = [{ id: 'cat-op', name: 'Operacional', context: 'dfl' as const }]
    const accounts = [{ id: 'a-1', name: 'Conta PJ', context: 'dfl' as const, balance: 50000, is_archived: false }]
    const transactions = [
      ...makeExpenses(18),
      ...Array.from({ length: 7 }, (_, i) => ({
        id: `inc-${i + 1}`,
        context: 'dfl' as const,
        type: 'income' as const,
        status: 'done' as const,
        affects_balance: true,
        date: '2026-12-10',
        amount: (i + 1) * 500,
        category_id: 'cat-op',
        account_id: 'a-1',
        description: `Receita ${i + 1}`,
      })),
    ]
    const params = { context: 'dfl' as const, transactions, categories, accounts, reference: REF }

    // 1. Written-out "quinze" + "mais caras" + "me" + "já"
    const res15 = resolveCertimSemanticTurn('Me mostre as quinze despesas mais caras já realizadas em dezembro de 2026', [], params)
    const text15 = [res15.localFallback?.title, ...(res15.localFallback?.lines || [])].join('\n')
    expect(text15).not.toContain('Total na base realizado: **R$ 0,00**')
    expect(text15).not.toContain('descrição')
    expect(text15).toContain('exibindo 15 de 18 elegível(is)')
    expect(text15).toContain('do maior para o menor')
    expect(text15).toContain('1º')
    expect(text15).toContain('1.800,00')
    expect(text15).toContain('15º')
    expect(text15).toContain('400,00')
    expect(text15).toContain('17.100,00')

    // 2. Unseen paraphrase: "traga os dez gastos mais altos"
    const res10 = resolveCertimSemanticTurn('Traga os dez gastos mais altos em dezembro de 2026', [], params)
    const text10 = [res10.localFallback?.title, ...(res10.localFallback?.lines || [])].join('\n')
    expect(text10).not.toContain('Total na base realizado: **R$ 0,00**')
    expect(text10).toContain('exibindo 10 de 18 elegível(is)')
    expect(text10).toContain('1.800,00')

    // 3. Unseen paraphrase: "liste as cinco receitas mais baixas"
    const res5 = resolveCertimSemanticTurn('Liste as cinco receitas mais baixas em dezembro de 2026', [], params)
    const text5 = [res5.localFallback?.title, ...(res5.localFallback?.lines || [])].join('\n')
    expect(text5).not.toContain('Total na base realizado: **R$ 0,00**')
    expect(text5).toContain('exibindo 5 de 7 elegível(is)')
    expect(text5).toContain('do menor para o maior')
    expect(text5).toContain('500,00')

    // 4. Superlative "mais baratas" -> ascending
    const resCheap = resolveCertimSemanticTurn('Quais as três despesas mais baratas em dezembro de 2026?', [], params)
    const textCheap = [resCheap.localFallback?.title, ...(resCheap.localFallback?.lines || [])].join('\n')
    expect(textCheap).not.toContain('Total na base realizado: **R$ 0,00**')
    expect(textCheap).toContain('exibindo 3 de 18 elegível(is)')
    expect(textCheap).toContain('do menor para o maior')
    expect(textCheap).toContain('100,00')
  })

  test('R31-02: symmetric mixed-context blocking in both dfl and personal active contexts', () => {
    const accounts = [
      { id: 'a-pj', name: 'Conta PJ', context: 'dfl' as const, balance: 10000, is_archived: false },
      { id: 'a-pf', name: 'Conta PF', context: 'personal' as const, balance: 2000, is_archived: false },
    ]
    const transactions = [
      { id: 't-pj', context: 'dfl' as const, type: 'expense' as const, status: 'done' as const, affects_balance: true, date: '2026-12-10', amount: 1234.56, account_id: 'a-pj', description: 'PJ' },
      { id: 't-pf', context: 'personal' as const, type: 'expense' as const, status: 'done' as const, affects_balance: true, date: '2026-12-10', amount: 654.32, account_id: 'a-pf', description: 'PF' },
    ]

    const mixedQueries = [
      'Compare os gastos da Empresa vs Pessoal em dezembro de 2026',
      'Compare os gastos do Pessoal e da Empresa em dezembro de 2026',
      'Qual a diferença entre pessoa jurídica e pessoa física em dezembro de 2026?',
      'Qual a diferença entre pessoa física e pessoa jurídica em dezembro de 2026?',
      'Tanto PJ quanto PF em dezembro de 2026',
    ]

    for (const q of mixedQueries) {
      expect(detectExplicitCertimContext(q)).toBe('both')
      for (const ctx of ['dfl', 'personal'] as const) {
        const res = resolveCertimSemanticTurn(q, [], {
          context: ctx,
          transactions,
          categories: [],
          accounts,
          reference: REF,
        })
        const text = [res.localFallback?.title, ...(res.localFallback?.lines || [])].join('\n')
        expect(res.localFallback?.title).toBe('Contextos misturados')
        expect(text).not.toContain('1.234,56')
        expect(text).not.toContain('654,32')
      }
    }
  })

  test('R31-03: multi-month card invoice range intervals expand into every calendar month', () => {
    const cards = [
      { id: 'card-pj', name: 'Cartão Corporativo', context: 'dfl', limit_amount: 10000, closing_day: 10, due_day: 17 },
    ]
    const invoices = [
      { id: 'inv-dec', context: 'dfl', credit_card_id: 'card-pj', closing_date: '2026-12-10', due_date: '2026-12-17', total_amount: 300, paid_amount: 0, status: 'open' },
      { id: 'inv-jan', context: 'dfl', credit_card_id: 'card-pj', closing_date: '2027-01-10', due_date: '2027-01-17', total_amount: 640, paid_amount: 0, status: 'open' },
      { id: 'inv-feb', context: 'dfl', credit_card_id: 'card-pj', closing_date: '2027-02-10', due_date: '2027-02-17', total_amount: 420, paid_amount: 0, status: 'open' },
      { id: 'inv-mar', context: 'dfl', credit_card_id: 'card-pj', closing_date: '2027-03-10', due_date: '2027-03-17', total_amount: 510, paid_amount: 0, status: 'open' },
    ]
    const params = {
      context: 'dfl' as const,
      transactions: [],
      categories: [],
      accounts: [{ id: 'a-1', name: 'Conta PJ', context: 'dfl', balance: 20000, is_archived: false }],
      creditCards: cards,
      creditInvoices: invoices,
      reference: REF,
    }

    // Same-year interval: Jan..Mar 2027
    const q1 = 'Quais as faturas do cartão entre janeiro e março de 2027?'
    const r1 = resolveCertimSemanticTurn(q1, [], params)
    const t1 = [r1.localFallback?.title, ...(r1.localFallback?.lines || [])].join('\n')
    expect(t1).toContain('640,00')
    expect(t1).toContain('420,00')
    expect(t1).toContain('510,00')

    // Cross-year rollover interval: Dec 2026..Feb 2027
    const q2 = 'Quais as faturas de dezembro de 2026 a fevereiro de 2027?'
    const r2 = resolveCertimSemanticTurn(q2, [], params)
    const t2 = [r2.localFallback?.title, ...(r2.localFallback?.lines || [])].join('\n')
    expect(t2).toContain('300,00')
    expect(t2).toContain('640,00')
    expect(t2).toContain('420,00')
  })
})
