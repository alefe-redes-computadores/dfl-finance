import {
  solveCertimLocalFallback,
  replayCertimContinuation,
  detectLocalFinancialIntentGuard,
} from '@/lib/financialReadOnlyQuestions'

const REF_2026_12_30 = new Date(2026, 11, 30, 12, 0, 0)

describe('R23 — Extraordinary Structural Convergence & Terminal Certification', () => {
  const categories = [
    { id: 'cat-exp-a', name: 'Serviços', context: 'dfl', type: 'expense' },
    { id: 'cat-exp-b', name: 'Logística', context: 'dfl', type: 'expense' },
    { id: 'cat-exp-c', name: 'Insumos', context: 'dfl', type: 'expense' },
    { id: 'cat-exp-d', name: 'Insumos e Ingredientes', context: 'dfl', type: 'expense' },
    { id: 'cat-exp-k', name: 'Alfa Operação', context: 'dfl', type: 'expense' },
    { id: 'cat-inc-k', name: 'Alfa Recebimentos', context: 'dfl', type: 'income' },
    { id: 'cat-inc-1', name: 'Consultoria', context: 'dfl', type: 'income' },
    { id: 'cat-inc-2', name: 'Assessoria', context: 'dfl', type: 'income' },
    { id: 'cat-p-exp', name: 'Moradia', context: 'personal', type: 'expense' },
  ]
  const accounts = [
    { id: 'acc-d1', name: 'Banco Empresa', context: 'dfl', balance: 15000, is_archived: false },
    { id: 'acc-p1', name: 'Banco Pessoal', context: 'personal', balance: 5000, is_archived: false },
  ]
  const cards = [
    { id: 'card-p1', name: 'Cartão Viagem', context: 'personal', limit_amount: 5000, closing_day: 10, due_day: 17, is_archived: false },
  ]
  const invoices = [
    {
      id: 'inv-p-jan27',
      context: 'personal',
      credit_card_id: 'card-p1',
      closing_date: '2027-01-10',
      due_date: '2027-01-17',
      total_amount: 640,
      paid_amount: 0,
      status: 'open',
    },
    {
      id: 'inv-p-mar27',
      context: 'personal',
      credit_card_id: 'card-p1',
      closing_date: '2027-03-10',
      due_date: '2027-03-17',
      total_amount: 320,
      paid_amount: 0,
      status: 'open',
    },
    {
      id: 'inv-p-dec26-over',
      context: 'personal',
      credit_card_id: 'card-p1',
      closing_date: '2026-12-10',
      due_date: '2026-12-17',
      total_amount: 180,
      paid_amount: 0,
      status: 'open',
    },
  ]
  const txs = [
    // dfl expenses Dec 2026
    { id: 'tx-1', context: 'dfl', type: 'expense' as const, amount: 900, date: '2026-12-05', status: 'done' as const, category_id: 'cat-exp-a', account_id: 'acc-d1', description: 'Manutenção' },
    { id: 'tx-2', context: 'dfl', type: 'expense' as const, amount: 400, date: '2026-12-08', status: 'done' as const, category_id: 'cat-exp-b', account_id: 'acc-d1', description: 'Frete' },
    { id: 'tx-3', context: 'dfl', type: 'expense' as const, amount: 150, date: '2026-12-10', status: 'done' as const, category_id: 'cat-exp-c', account_id: 'acc-d1', description: 'Materia prima' },
    { id: 'tx-4', context: 'dfl', type: 'expense' as const, amount: 75, date: '2026-12-12', status: 'done' as const, category_id: 'cat-exp-d', account_id: 'acc-d1', description: 'Embalagem' },
    { id: 'tx-5', context: 'dfl', type: 'expense' as const, amount: 220, date: '2026-12-15', status: 'done' as const, category_id: 'cat-exp-k', account_id: 'acc-d1', description: 'Despesa Alfa' },
    // dfl overdue non-card expense
    { id: 'tx-over', context: 'dfl', type: 'expense' as const, amount: 75.9, date: '2026-12-20', due_date: '2026-12-20', status: 'pending' as const, category_id: 'cat-exp-a', account_id: 'acc-d1', description: 'Guia DAS Dezembro' },
    // dfl due today non-card expense
    { id: 'tx-today', context: 'dfl', type: 'expense' as const, amount: 110, date: '2026-12-30', due_date: '2026-12-30', status: 'pending' as const, category_id: 'cat-exp-b', account_id: 'acc-d1', description: 'Frete Hoje' },
    // dfl incomes Dec 2026
    { id: 'tx-i1', context: 'dfl', type: 'income' as const, amount: 3000, date: '2026-12-06', status: 'done' as const, category_id: 'cat-inc-1', account_id: 'acc-d1', description: 'Cliente A' },
    { id: 'tx-i2', context: 'dfl', type: 'income' as const, amount: 1200, date: '2026-12-09', status: 'done' as const, category_id: 'cat-inc-2', account_id: 'acc-d1', description: 'Cliente B' },
    { id: 'tx-i3', context: 'dfl', type: 'income' as const, amount: 500, date: '2026-12-14', status: 'done' as const, category_id: 'cat-inc-k', account_id: 'acc-d1', description: 'Receita Alfa' },
    // personal future card tx + overdue invoice
    { id: 'tx-p-640', context: 'personal', type: 'expense' as const, amount: 640, date: '2026-12-15', due_date: '2027-01-17', status: 'pending' as const, credit_card_id: 'card-p1', invoice_id: 'inv-p-jan27', description: 'Passagem' },
  ]

  const dflParams = {
    context: 'dfl' as const,
    transactions: txs as any[],
    categories,
    accounts,
    creditCards: cards,
    creditInvoices: invoices,
    reference: REF_2026_12_30,
  }
  const personalParams = {
    ...dflParams,
    context: 'personal' as const,
  }

  test('R23 §5: Certim answers overdue obligations canonically, separating overdue / due_today / future', () => {
    const dflRes = solveCertimLocalFallback('O que está vencido?', dflParams)
    expect(dflRes).not.toBeNull()
    const dflText = [dflRes!.title, ...dflRes!.lines].join('\n')
    expect(dflText).toMatch(/vencid/i)
    expect(dflText).toContain('75,90')
    expect(dflText).toMatch(/Guia DAS Dezembro/i)
    expect(dflText).toMatch(/20\/12\/2026/)
    // Due today is listed separately, NOT inside overdue total
    expect(dflText).toContain('110,00')
    expect(dflText).toMatch(/hoje/i)

    const pRes = solveCertimLocalFallback('Quais contas estão vencidas?', personalParams)
    expect(pRes).not.toBeNull()
    const pText = [pRes!.title, ...pRes!.lines].join('\n')
    expect(pText).toContain('180,00')
    expect(pText).toMatch(/17\/12\/2026/)
    // Future R$ 640 due 17/01/2027 MUST be future, never overdue
    expect(pText).toMatch(/futur/i)
    expect(pText).toContain('640,00')
    expect(pText).toMatch(/17\/01\/2027/)
    expect(pText).not.toMatch(/Vencid[oa]s?.*640,00/i)
  })

  test('R23 §5: Certim answers full-year card invoices ("faturas de 2027") without refusing', () => {
    const res = solveCertimLocalFallback('Quais são as faturas do cartão Cartão Viagem em 2027?', personalParams)
    expect(res).not.toBeNull()
    const text = [res!.title, ...res!.lines].join('\n')
    expect(text).toMatch(/2027/)
    expect(text).toContain('640,00')
    expect(text).toContain('320,00')
    expect(text).toContain('960,00')
    expect(text).not.toMatch(/Selecione um mês completo/i)
  })

  test('R23 §5: income category rankings use income title, income categories, and never mix with expenses', () => {
    const maxInc = solveCertimLocalFallback('Qual foi a maior categoria de receitas em dezembro de 2026?', dflParams)
    expect(maxInc).not.toBeNull()
    const maxText = [maxInc!.title, ...maxInc!.lines].join('\n')
    expect(maxText).toMatch(/Receitas por categoria/i)
    expect(maxText).not.toMatch(/Gastos por categoria/i)
    expect(maxText).toMatch(/Consultoria/i)
    expect(maxText).toContain('3.000,00')

    const minInc = solveCertimLocalFallback('Qual foi a menor categoria de receitas em dezembro de 2026?', dflParams)
    expect(minInc).not.toBeNull()
    const minText = [minInc!.title, ...minInc!.lines].join('\n')
    expect(minText).toMatch(/Receitas por categoria/i)
    expect(minText).toMatch(/Alfa Recebimentos/i)
    expect(minText).toContain('500,00')
  })

  test('R23 §4: continuity preserves income metric when switching from max to min category', () => {
    const expanded = replayCertimContinuation(
      'E a menor categoria?',
      ['Qual foi a maior categoria de receitas em dezembro de 2026?'],
      REF_2026_12_30,
      categories
    )
    const res = solveCertimLocalFallback(expanded, dflParams)
    expect(res).not.toBeNull()
    const text = [res!.title, ...res!.lines].join('\n')
    expect(text).toMatch(/Receitas por categoria/i)
    expect(text).toMatch(/Alfa Recebimentos/i)
    expect(text).toContain('500,00')
    expect(text).not.toMatch(/Insumos e Ingredientes/i)
  })

  test('R23 §5: income vs expense category collision resolved by metric scope', () => {
    const intent = detectLocalFinancialIntentGuard('Qual a menor categoria de receitas em dezembro de 2026?', categories)
    expect(intent.wantsTopCategory).toBe(true)
    expect(intent.wantsIncome).toBe(true)

    const expRes = solveCertimLocalFallback('Quanto gastei em Alfa Operação em dezembro de 2026?', dflParams)
    expect(expRes).not.toBeNull()
    expect([expRes!.title, ...expRes!.lines].join('\n')).toContain('220,00')

    const incRes = solveCertimLocalFallback('Quanto recebi em Alfa Recebimentos em dezembro de 2026?', dflParams)
    expect(incRes).not.toBeNull()
    expect([incRes!.title, ...incRes!.lines].join('\n')).toContain('500,00')
  })

  test('R23 §4: switching from expense category query to income in same period preserves period', () => {
    const expanded = replayCertimContinuation(
      'E as receitas?',
      ['Quanto gastei com Serviços em dezembro de 2026?'],
      REF_2026_12_30,
      categories
    )
    const res = solveCertimLocalFallback(expanded, dflParams)
    expect(res).not.toBeNull()
    const text = [res!.title, ...res!.lines].join('\n')
    expect(text).toMatch(/dezembro de 2026/i)
    expect(text).toContain('4.700,00')
  })
})
