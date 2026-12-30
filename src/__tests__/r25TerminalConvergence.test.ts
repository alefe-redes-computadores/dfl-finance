import {
  solveCertimLocalFallback,
  replayCertimContinuation,
} from '@/lib/financialReadOnlyQuestions'

const REF_2026_12_30 = new Date(2026, 11, 30, 12, 0, 0)

describe('R25 — Targeted Terminal Convergence (R25-01 to R25-04)', () => {
  // 8 income categories (> display window of 6) to test full-universe ordinal ranking without truncation
  const categories = [
    { id: 'ci1', name: 'Cat Inc 1', context: 'dfl', type: 'income' },
    { id: 'ci2', name: 'Cat Inc 2', context: 'dfl', type: 'income' },
    { id: 'ci3', name: 'Cat Inc 3', context: 'dfl', type: 'income' },
    { id: 'ci4', name: 'Cat Inc 4', context: 'dfl', type: 'income' },
    { id: 'ci5', name: 'Cat Inc 5', context: 'dfl', type: 'income' },
    { id: 'ci6', name: 'Cat Inc 6', context: 'dfl', type: 'income' },
    { id: 'ci7', name: 'Cat Inc 7', context: 'dfl', type: 'income' },
    { id: 'ci8', name: 'Cat Inc 8', context: 'dfl', type: 'income' },
    { id: 'ce1', name: 'Cat Exp 1', context: 'dfl', type: 'expense' },
  ]
  const accounts = [
    { id: 'a1', name: 'Conta Giro', context: 'dfl', balance: 10000, is_archived: false },
  ]
  const txs = [
    { id: 't1', context: 'dfl', type: 'income' as const, amount: 800, date: '2026-12-01', status: 'done' as const, category_id: 'ci1', account_id: 'a1', description: 'R1' },
    { id: 't2', context: 'dfl', type: 'income' as const, amount: 700, date: '2026-12-02', status: 'done' as const, category_id: 'ci2', account_id: 'a1', description: 'R2' },
    { id: 't3', context: 'dfl', type: 'income' as const, amount: 600, date: '2026-12-03', status: 'done' as const, category_id: 'ci3', account_id: 'a1', description: 'R3' },
    { id: 't4', context: 'dfl', type: 'income' as const, amount: 500, date: '2026-12-04', status: 'done' as const, category_id: 'ci4', account_id: 'a1', description: 'R4' },
    { id: 't5', context: 'dfl', type: 'income' as const, amount: 400, date: '2026-12-05', status: 'done' as const, category_id: 'ci5', account_id: 'a1', description: 'R5' },
    { id: 't6', context: 'dfl', type: 'income' as const, amount: 300, date: '2026-12-06', status: 'done' as const, category_id: 'ci6', account_id: 'a1', description: 'R6' },
    { id: 't7', context: 'dfl', type: 'income' as const, amount: 200, date: '2026-12-07', status: 'done' as const, category_id: 'ci7', account_id: 'a1', description: 'R7' },
    { id: 't8', context: 'dfl', type: 'income' as const, amount: 100, date: '2026-12-08', status: 'done' as const, category_id: 'ci8', account_id: 'a1', description: 'R8' },
    { id: 'te1', context: 'dfl', type: 'expense' as const, amount: 350, date: '2026-12-09', status: 'done' as const, category_id: 'ce1', account_id: 'a1', description: 'E1' },
    { id: 'tp-over', context: 'dfl', type: 'expense' as const, amount: 90, date: '2026-12-20', due_date: '2026-12-20', status: 'pending' as const, category_id: 'ce1', account_id: 'a1', description: 'Conta Atrasada' },
    { id: 'tp-today', context: 'dfl', type: 'expense' as const, amount: 45, date: '2026-12-30', due_date: '2026-12-30', status: 'pending' as const, category_id: 'ce1', account_id: 'a1', description: 'Conta Hoje' },
    { id: 'tp-fut', context: 'dfl', type: 'expense' as const, amount: 210, date: '2026-12-29', due_date: '2027-01-15', status: 'pending' as const, category_id: 'ce1', account_id: 'a1', description: 'Conta Futura' },
  ]
  const params = {
    context: 'dfl' as const,
    transactions: txs as any[],
    categories,
    accounts,
    creditCards: [],
    creditInvoices: [],
    reference: REF_2026_12_30,
  }

  test('R25-01: ranking with >6 categories computes position over full universe, labels direction, and shows requested ordinal', () => {
    const seventh = solveCertimLocalFallback('Qual foi a 7ª maior categoria de receitas em dezembro de 2026?', params)
    expect(seventh).not.toBeNull()
    const text = [seventh!.title, ...seventh!.lines].join('\n')
    expect(text).toMatch(/7ª maior categoria.*Cat Inc 7.*200,00/i)
    expect(text).toMatch(/7º Cat Inc 7/i)
    expect(text).toMatch(/do maior para o menor|8 elegível/i)

    const secondMin = solveCertimLocalFallback('Qual foi a segunda menor categoria de receitas em dezembro de 2026?', params)
    expect(secondMin).not.toBeNull()
    const mText = [secondMin!.title, ...secondMin!.lines].join('\n')
    expect(mText).toMatch(/2ª menor categoria.*Cat Inc 7.*200,00/i)
    expect(mText).toMatch(/do menor para o maior/i)
  })

  test('R25-02: continuity "E a segunda menor receita?" after category ranking preserves category grouping', () => {
    const expanded = replayCertimContinuation(
      'E a segunda menor receita?',
      ['Qual foi a maior categoria de receitas em dezembro de 2026?'],
      REF_2026_12_30,
      categories
    )
    const res = solveCertimLocalFallback(expanded, params)
    expect(res).not.toBeNull()
    const text = [res!.title, ...res!.lines].join('\n')
    expect(text).toMatch(/Receitas por categoria/i)
    expect(text).toMatch(/2ª menor categoria.*Cat Inc 7.*200,00/i)
  })

  test('R25-03: semantic temporal paraphrases resolve overdue, due-today, and future canonically', () => {
    const queries = [
      'Tenho alguma pendência vencida?',
      'O que está por vencer?',
      'O que vence agora?',
      'Quais contas vão vencer?',
      'Há pagamentos atrasados?',
    ]
    for (const q of queries) {
      const res = solveCertimLocalFallback(q, params)
      expect(res).not.toBeNull()
      const text = [res!.title, ...res!.lines].join('\n')
      expect(text).toContain('90,00')
      expect(text).toContain('45,00')
      expect(text).toContain('210,00')
      expect(text).toMatch(/15\/01\/2027/)
    }
  })

  test('R25-04: projection paraphrases ("quanto deve sobrar", "saldo previsto ao final", "como fica meu saldo") use canonical projection authority', () => {
    const queries = [
      'Quanto deve sobrar em dezembro de 2026?',
      'Qual o saldo ao final de dezembro de 2026?',
      'Como fica meu saldo em janeiro de 2027?',
    ]
    for (const q of queries) {
      const res = solveCertimLocalFallback(q, params)
      expect(res).not.toBeNull()
      const text = [res!.title, ...res!.lines].join('\n')
      expect(text).toMatch(/Projeção/i)
      expect(text).toMatch(/10\.000,00/)
    }
  })
})
