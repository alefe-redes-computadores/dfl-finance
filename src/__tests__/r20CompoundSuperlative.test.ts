import { solveCertimLocalFallback } from '@/lib/financialReadOnlyQuestions'

describe('R20 — Diagnóstico causal de perguntas compostas com superlativo', () => {
  const reference = new Date(2026, 11, 29, 12)
  const categories = [
    { id: 'i', name: 'Insumos', type: 'expense', context: 'dfl' },
    { id: 's', name: 'Serviços', type: 'expense', context: 'dfl' },
    { id: 't', name: 'Transporte', type: 'expense', context: 'dfl' },
  ]
  const transactions = [
    { id: 'i1', category_id: 'i', description: 'Insumos A', amount: 100 },
    { id: 's1', category_id: 's', description: 'Serviços B', amount: 60 },
    { id: 't1', category_id: 't', description: 'Frete C', amount: 25 },
  ].map((tx) => ({
    ...tx,
    context: 'dfl' as const,
    type: 'expense' as const,
    date: '2026-12-20',
    status: 'done' as const,
    affects_balance: true,
  }))
  const data = { context: 'dfl' as const, categories, transactions, reference }

  test('composta com "e onde mais gastei" resolve ambos os temas', () => {
    const r = solveCertimLocalFallback('Quanto gastei em dezembro e onde mais gastei?', data)
    expect(r?.title).toContain('múltiplos temas')
    const text = r?.lines.join(' ') || ''
    expect(text).toContain('185,00')
    expect(text).toContain('Insumos · R$ 100,00')
  })

  test('composta com "e a maior categoria" (sem "qual") resolve ambos os temas', () => {
    const r = solveCertimLocalFallback('Quanto gastei em dezembro e a maior categoria?', data)
    expect(r?.title).toContain('múltiplos temas')
    const text = r?.lines.join(' ') || ''
    expect(text).toContain('185,00')
    // R22: 'e a maior categoria' is now routed through the canonical rank engine (so exclusions always apply),
    // which returns 'Maior categoria · competência reconhecida: **Insumos · R$ 100,00**.'
    expect(text).toMatch(/Maior categoria.*Insumos.*100,00/)
  })

  test('exclusão inicial com "e onde mais gastei" propaga exclusão para o superlativo', () => {
    const r = solveCertimLocalFallback('Deixando Insumos de fora, quanto gastei em dezembro e onde mais gastei?', data)
    expect(r?.title).toContain('múltiplos temas')
    const text = r?.lines.join(' ') || ''
    expect(text).toContain('85,00')
    expect(text).toContain('Serviços · R$ 60,00')
    expect(text).not.toContain('R$ 100,00')
  })

  test('exclusão ao final da pergunta composta também restringe o total e o ranking', () => {
    const r = solveCertimLocalFallback('Quanto gastei em dezembro e qual categoria teve a maior despesa deixando Insumos de fora?', data)
    expect(r?.title).toContain('múltiplos temas')
    const text = r?.lines.join(' ') || ''
    expect(text).toContain('85,00')
    expect(text).toContain('Serviços · R$ 60,00')
    expect(text).not.toContain('R$ 100,00')
  })

  test('composta saldo + maior categoria com exclusão resolve os dois sem misturar saldo com período', () => {
    const r = solveCertimLocalFallback(
      'Qual meu saldo e qual a maior categoria de despesas em dezembro deixando Insumos de fora?',
      {
        ...data,
        accounts: [{ id: 'a1', name: 'Conta DFL', context: 'dfl', balance: 500, is_archived: false }],
      }
    )
    expect(r?.title).toContain('múltiplos temas')
    const text = r?.lines.join(' ') || ''
    expect(text).toContain('500,00')
    expect(text).toContain('Serviços · R$ 60,00')
    expect(text).not.toContain('R$ 100,00')
  })
})
