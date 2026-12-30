import {
  solveCertimLocalFallback,
  replayCertimContinuation,
} from '@/lib/financialReadOnlyQuestions'

const REF_2026_12_30 = new Date(2026, 11, 30, 12, 0, 0)

describe('R24 — Extraordinary Semantic Consolidation & Generalization Matrix', () => {
  // Fresh synthetic dataset distinct from R19-R23
  const categories = [
    { id: 'c-inc-1', name: 'Assinaturas SaaS', context: 'dfl', type: 'income' },
    { id: 'c-inc-2', name: 'Consultoria B2B', context: 'dfl', type: 'income' },
    { id: 'c-inc-3', name: 'Comissões Parceiros', context: 'dfl', type: 'income' },
    { id: 'c-exp-1', name: 'Infraestrutura', context: 'dfl', type: 'expense' },
    { id: 'c-exp-2', name: 'Frete Nacional', context: 'dfl', type: 'expense' },
    { id: 'c-exp-3', name: 'Treinamento Equipe', context: 'dfl', type: 'expense' },
    { id: 'c-exp-4', name: 'Frete Internacional', context: 'dfl', type: 'expense' },
    { id: 'c-exp-same', name: 'Operações', context: 'dfl', type: 'expense' },
    { id: 'c-inc-same', name: 'Operações', context: 'dfl', type: 'income' },
  ]
  const accounts = [
    { id: 'a-1', name: 'Caixa Central', context: 'dfl', balance: 20000, is_archived: false },
    { id: 'a-2', name: 'Conta Reserva', context: 'dfl', balance: 5000, is_archived: false },
  ]
  const txs = [
    // Incomes Dec 2026 (done)
    { id: 'i1', context: 'dfl', type: 'income' as const, amount: 4000, date: '2026-12-03', status: 'done' as const, category_id: 'c-inc-1', account_id: 'a-1', description: 'Plano Pro' },
    { id: 'i2', context: 'dfl', type: 'income' as const, amount: 2500, date: '2026-12-07', status: 'done' as const, category_id: 'c-inc-2', account_id: 'a-1', description: 'Projeto Orion' },
    { id: 'i3', context: 'dfl', type: 'income' as const, amount: 900, date: '2026-12-12', status: 'done' as const, category_id: 'c-inc-3', account_id: 'a-2', description: 'Comissão Q4' },
    { id: 'i4', context: 'dfl', type: 'income' as const, amount: 300, date: '2026-12-18', status: 'done' as const, category_id: 'c-inc-same', account_id: 'a-1', description: 'Ajuste positivo' },
    // Legacy unrecognized status (must NOT silently enter 'done' totals, MUST be flagged in ranking audit!)
    { id: 'i-legacy', context: 'dfl', type: 'income' as const, amount: 7777.77, date: '2026-12-05', status: 'completed' as any, category_id: 'c-inc-1', account_id: 'a-1', description: 'Repasse Legado' },
    // Expenses Dec 2026 (done)
    { id: 'e1', context: 'dfl', type: 'expense' as const, amount: 1800, date: '2026-12-04', status: 'done' as const, category_id: 'c-exp-1', account_id: 'a-1', description: 'Cloud AWS' },
    { id: 'e2', context: 'dfl', type: 'expense' as const, amount: 950, date: '2026-12-08', status: 'done' as const, category_id: 'c-exp-2', account_id: 'a-1', description: 'Entrega Sul' },
    { id: 'e3', context: 'dfl', type: 'expense' as const, amount: 420, date: '2026-12-11', status: 'done' as const, category_id: 'c-exp-3', account_id: 'a-2', description: 'Workshop' },
    { id: 'e4', context: 'dfl', type: 'expense' as const, amount: 110, date: '2026-12-14', status: 'done' as const, category_id: 'c-exp-4', account_id: 'a-1', description: 'Courier' },
    { id: 'e5', context: 'dfl', type: 'expense' as const, amount: 250, date: '2026-12-19', status: 'done' as const, category_id: 'c-exp-same', account_id: 'a-1', description: 'Taxa operacional' },
    // Pending overdue, due today, future
    { id: 'p-over', context: 'dfl', type: 'expense' as const, amount: 145.5, date: '2026-12-22', due_date: '2026-12-22', status: 'pending' as const, category_id: 'c-exp-1', account_id: 'a-1', description: 'Boleto Atrasado' },
    { id: 'p-today', context: 'dfl', type: 'expense' as const, amount: 88.0, date: '2026-12-30', due_date: '2026-12-30', status: 'pending' as const, category_id: 'c-exp-2', account_id: 'a-1', description: 'Vencimento Hoje' },
    { id: 'p-future', context: 'dfl', type: 'expense' as const, amount: 520.0, date: '2026-12-29', due_date: '2027-01-12', status: 'pending' as const, category_id: 'c-exp-3', account_id: 'a-1', description: 'Parcela Futura' },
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

  test('R24-01: natural paraphrases of overdue, due-today, and future obligations', () => {
    const paraphrases = [
      'O que já venceu?',
      'Tenho alguma conta em atraso?',
      'O que passou do vencimento?',
      'Quais são os vencimentos de hoje?',
    ]
    for (const q of paraphrases) {
      const res = solveCertimLocalFallback(q, params)
      expect(res).not.toBeNull()
      const text = [res!.title, ...res!.lines].join('\n')
      expect(text).toContain('145,50')
      expect(text).toContain('88,00')
      expect(text).toContain('520,00')
      expect(text).toMatch(/22\/12\/2026/)
      expect(text).toMatch(/12\/01\/2027/)
      expect(text).not.toMatch(/Vencidos.*520,00/i)
    }
  })

  test('R24-02: ranking shows ordered positions and flags legacy non-canonical status rows without mutating totals', () => {
    const res = solveCertimLocalFallback('Qual foi a maior categoria de receitas em dezembro de 2026?', params)
    expect(res).not.toBeNull()
    const text = [res!.title, ...res!.lines].join('\n')
    expect(text).toMatch(/Assinaturas SaaS.*4\.000,00/)
    expect(text).toMatch(/Consultoria B2B.*2\.500,00/)
    expect(text).toMatch(/Comissões Parceiros.*900,00/)
    // Legacy status='completed' must NOT be silently added into R$ 4.000,00!
    expect(text).not.toContain('11.777,77')
    // Must explicitly warn about unrecognized legacy status row
    expect(text).toMatch(/status legado|completed|fora da base/i)
  })

  test('R24-03: ordinal rankings (segunda maior, segunda menor, 3ª maior, out-of-range) and continuity', () => {
    const secondMax = solveCertimLocalFallback('Qual foi a segunda maior categoria de receitas em dezembro de 2026?', params)
    expect(secondMax).not.toBeNull()
    const t1 = [secondMax!.title, ...secondMax!.lines].join('\n')
    expect(t1).toMatch(/2ª maior categoria.*Consultoria B2B.*2\.500,00/i)

    const secondMin = solveCertimLocalFallback('Qual foi a segunda menor categoria de despesas em dezembro de 2026?', params)
    expect(secondMin).not.toBeNull()
    const t2 = [secondMin!.title, ...secondMin!.lines].join('\n')
    expect(t2).toMatch(/2ª menor categoria.*Operações.*250,00/i)

    const outOfRange = solveCertimLocalFallback('Qual foi a décima maior categoria de receitas em dezembro de 2026?', params)
    expect(outOfRange).not.toBeNull()
    expect([outOfRange!.title, ...outOfRange!.lines].join('\n')).toMatch(/não há 10ª|apenas 4/i)

    // Multi-turn ordinal continuity preserving income metric & period
    const followUp = replayCertimContinuation(
      'E a segunda maior?',
      ['Qual foi a maior categoria de receitas em dezembro de 2026?'],
      REF_2026_12_30,
      categories
    )
    const fRes = solveCertimLocalFallback(followUp, params)
    expect(fRes).not.toBeNull()
    const ft = [fRes!.title, ...fRes!.lines].join('\n')
    expect(ft).toMatch(/Receitas por categoria/i)
    expect(ft).toMatch(/Consultoria B2B.*2\.500,00/i)
  })

  test('R24-04: combined exclusions (category + account + description) stay strictly excluded', () => {
    const res = solveCertimLocalFallback(
      'Quanto gastei em dezembro de 2026, exceto Infraestrutura, sem contar a conta Conta Reserva e tirando Courier?',
      params
    )
    expect(res).not.toBeNull()
    const text = [res!.title, ...res!.lines].join('\n')
    // Remaining done expenses: Frete Nacional (950) + Operações (250) = 1.200,00
    expect(text).toContain('1.200,00')
    expect(text).not.toContain('1.800,00')
    expect(text).not.toContain('420,00')
    expect(text).not.toContain('110,00')
  })

  test('R24-05: multiple included categories sum eligible rows without double counting or collision', () => {
    const res = solveCertimLocalFallback(
      'Quanto gastei em Infraestrutura e Frete Nacional em dezembro de 2026?',
      params
    )
    expect(res).not.toBeNull()
    const text = [res!.title, ...res!.lines].join('\n')
    expect(text).toContain('1.800,00')
    expect(text).toContain('950,00')
    expect(text).toContain('2.750,00')
    expect(text).not.toMatch(/Indique se deseja comparar/i)
  })
})
