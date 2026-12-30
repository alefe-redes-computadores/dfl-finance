import {
  detectLocalFinancialIntentGuard,
  replayCertimContinuation,
  solveCertimLocalFallback,
} from '@/lib/financialReadOnlyQuestions'

const REF = new Date(2026, 11, 30, 12, 0, 0) // 30/12/2026

const makeCategories = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `cat-${i + 1}`,
    name: `Cat ${String(i + 1).padStart(2, '0')}`,
    context: 'dfl' as const,
  }))

const baseAccounts = [
  { id: 'acc-1', name: 'Conta Principal', context: 'dfl', balance: 15000, is_archived: false },
]

describe('R26 — Canonical Semantic Convergence', () => {
  test('R26-01: ranking separates cardinality from display window, handles >6 and >12 ordinals, and never splits a tie group', () => {
    const categories = makeCategories(14)
    // Categories 1..14 with values: 100..1100 for 1..11, and a 3-way tie at 50 for 12..14
    const transactions = categories.map((cat, i) => ({
      id: `tx-inc-${i + 1}`,
      context: 'dfl',
      type: 'income',
      status: 'done',
      affects_balance: true,
      date: '2026-12-10',
      amount: i < 11 ? (14 - i) * 100 : 50,
      category_id: cat.id,
      account_id: 'acc-1',
      description: `Receita ${cat.name}`,
    }))

    // Descending default window is 12, but 12th, 13th, and 14th are ALL tied at R$ 50,00 -> MUST expand to 14!
    const desc = solveCertimLocalFallback(
      'Qual foi a maior receita por categoria em dezembro de 2026?',
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const descText = [desc?.title, ...(desc?.lines || [])].join('\n')
    expect(desc?.title).toContain('Receitas por categoria')
    expect(descText).toContain('do maior para o menor')
    expect(descText).toContain('exibindo 14 de 14 elegível(is)')
    expect(descText).toContain('12º Cat 12')
    expect(descText).toContain('13º Cat 13')
    expect(descText).toContain('14º Cat 14')

    // Ascending 8th smallest (ordinal > 6)
    const asc8 = solveCertimLocalFallback(
      'Qual foi a 8ª menor receita por categoria em dezembro de 2026?',
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const asc8Text = [asc8?.title, ...(asc8?.lines || [])].join('\n')
    expect(asc8Text).toContain('do menor para o maior')
    expect(asc8Text).toContain('8ª menor categoria')
    expect(asc8Text).toContain('Cat 07')
    expect(asc8Text).toContain('R$ 800,00')

    // Explicit tie at position 1 ascending (3-way tie at R$ 50,00)
    const asc1 = solveCertimLocalFallback(
      'Qual foi a menor receita por categoria em dezembro de 2026?',
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const asc1Text = [asc1?.title, ...(asc1?.lines || [])].join('\n')
    expect(asc1Text).toContain('empate de 3 categoria(s) em R$ 50,00')
    expect(asc1Text).toContain('Cat 12')
    expect(asc1Text).toContain('Cat 13')
    expect(asc1Text).toContain('Cat 14')
  })

  test('R26-01: ordinal-only and superlative follow-ups preserve group, metric, direction, period, and exclusions', () => {
    const categories = makeCategories(9)
    const transactions = categories.map((cat, i) => ({
      id: `tx-r-${i + 1}`,
      context: 'dfl',
      type: 'income',
      status: 'done',
      affects_balance: true,
      date: '2026-12-12',
      amount: (i + 1) * 100,
      category_id: cat.id,
      account_id: 'acc-1',
      description: `Entrada ${cat.name}`,
    }))

    // Standalone ordinal follow-up after an ascending category ranking
    const expanded = replayCertimContinuation(
      'E a 3ª?',
      ['Qual foi a menor receita por categoria em dezembro de 2026?'],
      REF,
      categories
    )
    const ans = solveCertimLocalFallback(expanded, {
      context: 'dfl',
      transactions,
      categories,
      accounts: baseAccounts,
      reference: REF,
    })
    const text = [ans?.title, ...(ans?.lines || [])].join('\n')
    expect(ans?.title).toContain('Receitas por categoria')
    expect(text).toContain('3ª menor categoria')
    expect(text).toContain('Cat 03')
    expect(text).toContain('R$ 300,00')

    // Ordinal follow-up when prior turn has NO explicit month
    const expandedNoMonth = replayCertimContinuation(
      'E a segunda menor receita?',
      ['Qual foi a maior receita por categoria?'],
      REF,
      categories
    )
    const ansNoMonth = solveCertimLocalFallback(expandedNoMonth, {
      context: 'dfl',
      transactions,
      categories,
      accounts: baseAccounts,
      reference: REF,
    })
    expect(ansNoMonth?.title).toContain('Receitas por categoria')
    expect([ansNoMonth?.title, ...(ansNoMonth?.lines || [])].join('\n')).toContain('2ª menor categoria')
  })

  test.each([
    'Quais despesas vencem hoje?',
    'Tenho contas atrasadas?',
    'O que está em atraso?',
    'Quais são as contas a pagar?',
    'Quais os próximos vencimentos?',
    'O que já venceu?',
    'Quais obrigações futuras tenho?',
  ])('R26-02 temporal paraphrase routes to canonical commitments authority: %s', (question) => {
    const guard = detectLocalFinancialIntentGuard(question)
    expect(guard.wantsOverdue).toBe(true)
    expect(guard.isCompound).toBe(false)

    const ans = solveCertimLocalFallback(question, {
      context: 'dfl',
      transactions: [
        { id: 't-over', context: 'dfl', type: 'expense', status: 'pending', due_date: '2026-12-20', date: '2026-12-20', amount: 120, description: 'Aluguel' },
        { id: 't-today', context: 'dfl', type: 'expense', status: 'pending', due_date: '2026-12-30', date: '2026-12-30', amount: 80, description: 'Energia' },
        { id: 't-fut', context: 'dfl', type: 'expense', status: 'pending', due_date: '2027-01-15', date: '2027-01-15', amount: 400, description: 'IPTU' },
      ],
      categories: [],
      accounts: baseAccounts,
      reference: REF,
    })
    expect(ans?.title).toContain('Obrigações e vencimentos')
    const joined = (ans?.lines || []).join('\n')
    expect(joined).toContain('120,00')
    expect(joined).toContain('80,00')
    expect(joined).toContain('400,00')
  })

  test.each([
    'Quanto vou gastar em janeiro de 2027?',
    'Quanto vai sobrar em dezembro de 2026?',
    'Como vai ficar meu saldo ao final de janeiro de 2027?',
    'Como vou encerrar dezembro de 2026?',
    'Saldo projetado de janeiro de 2027',
    'Quanto devo receber em janeiro de 2027?',
  ])('R26-02 projection paraphrase avoids false isCompound and routes to canonical projection: %s', (question) => {
    const guard = detectLocalFinancialIntentGuard(question)
    expect(guard.wantsProjection).toBe(true)
    expect(guard.isCompound).toBe(false)

    const ans = solveCertimLocalFallback(question, {
      context: 'dfl',
      transactions: [
        { id: 'p-1', context: 'dfl', type: 'income', status: 'done', affects_balance: true, date: '2026-12-05', amount: 3000, description: 'Receita dez' },
        { id: 'p-2', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-10', amount: 1200, description: 'Despesa dez' },
      ],
      categories: [],
      accounts: baseAccounts,
      reference: REF,
    })
    expect(ans?.title).toContain('Projeção de caixa')
  })

  test('R26-02 preserves genuine compound detection for current balance + projection', () => {
    const guard = detectLocalFinancialIntentGuard('Qual meu saldo atual e qual a projeção de fechamento?')
    expect(guard.wantsBalance).toBe(true)
    expect(guard.wantsProjection).toBe(true)
    expect(guard.isCompound).toBe(true)
  })

  test('R26-03 flags legacy completed status across category, origin, percentage, compare, and rank without polluting done totals', () => {
    const categories = [
      { id: 'c-del', name: 'Vendas Delivery', context: 'dfl' as const },
      { id: 'c-out', name: 'Outros', context: 'dfl' as const },
    ]
    const transactions = [
      { id: 'd-1', context: 'dfl', type: 'income', status: 'done', affects_balance: true, date: '2026-12-05', amount: 2757.37, category_id: 'c-del', account_id: 'acc-1', description: 'Venda real' },
      { id: 'leg-1', context: 'dfl', type: 'income', status: 'completed', affects_balance: true, date: '2026-12-05', amount: 8420.50, category_id: 'c-del', account_id: 'acc-1', description: 'Repasse legado' },
      { id: 'leg-tr', context: 'dfl', type: 'transfer', status: 'completed', affects_balance: true, date: '2026-12-05', amount: 999, category_id: 'c-del', account_id: 'acc-1', description: 'Transferencia legada' },
      { id: 'o-1', context: 'dfl', type: 'income', status: 'done', affects_balance: true, date: '2026-11-10', amount: 1000, category_id: 'c-del', account_id: 'acc-1', description: 'Venda nov' },
      { id: 'o-2', context: 'dfl', type: 'income', status: 'done', affects_balance: true, date: '2026-12-10', amount: 500, category_id: 'c-out', account_id: 'acc-1', description: 'Outros dez' },
    ]

    const queries = [
      'Quanto recebi em Vendas Delivery em dezembro de 2026?',
      'Qual foi a origem das receitas por categoria em dezembro de 2026?',
      'Qual o percentual de Vendas Delivery nas receitas de dezembro de 2026?',
      'Compare receitas de novembro e dezembro de 2026',
      'Qual foi a maior receita por categoria em dezembro de 2026?',
    ]

    for (const q of queries) {
      const res = solveCertimLocalFallback(q, {
        context: 'dfl',
        transactions,
        categories,
        accounts: baseAccounts,
        reference: REF,
      })
      const text = [res?.title, ...(res?.lines || [])].join('\n')
      expect(text).toContain('status legado fora da base canônica')
      expect(text).toContain('8.420,50')
      expect(text).not.toContain('999,00')
      expect(text).not.toContain('11.177,87') // must NEVER sum 2757.37 + 8420.50
    }
  })
})
