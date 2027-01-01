import { resolveCertimSemanticTurn } from '@/lib/financialReadOnlyQuestions'

const REF = new Date(2026, 11, 30, 12, 0, 0) // 30/12/2026

const makeCategories = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `cat-${i + 1}`,
    name: `Cat ${String(i + 1).padStart(2, '0')}`,
    context: 'dfl' as const,
  }))

const baseAccounts = [
  { id: 'acc-1', name: 'Conta Principal', context: 'dfl', balance: 27237.78, is_archived: false },
]

describe('R28 — Unification of Semantic Authority (Search x Chat parity)', () => {
  test('R28-01 & R28-02: exact parity for cardinality 8 (never 12) and 13th ordinal continuity', () => {
    const categories = makeCategories(16)
    const transactions = categories.map((cat, i) => ({
      id: `tx-inc-${i + 1}`,
      context: 'dfl',
      type: 'income',
      status: 'done',
      affects_balance: true,
      date: '2026-12-10',
      amount: (i + 1) * 100, // Cat 16 = 1600 .. Cat 01 = 100
      category_id: cat.id,
      account_id: 'acc-1',
      description: `Receita ${cat.name}`,
    }))
    const params = { context: 'dfl' as const, transactions, categories, accounts: baseAccounts, reference: REF }

    for (const q of [
      'Ranking de 8 maiores receitas por categoria em dezembro de 2026',
      'Mostre as receitas por categoria em dezembro de 2026 com limite 8 do maior para o menor',
      'Apenas 8 maiores receitas por categoria em dezembro de 2026',
      'Top 8 maiores receitas por categoria em dezembro de 2026',
    ]) {
      const searchTurn = resolveCertimSemanticTurn(q, [], params)
      const chatTurn = resolveCertimSemanticTurn(q, ['Qual foi o gasto sem contar Cat 01 em dezembro de 2026?'], params)
      expect(searchTurn.localFallback?.lines).toEqual(chatTurn.localFallback?.lines)
      const text = [chatTurn.localFallback?.title, ...(chatTurn.localFallback?.lines || [])].join('\n')
      expect(text).toContain('exibindo 8 de 16 elegível(is)')
      expect(text).toContain('1º Cat 16')
      expect(text).toContain('8º Cat 09')
      expect(text).not.toContain('9º Cat 08')
    }

    // 13th ordinal continuity across Search and Chat
    const prior = ['Ranking de 8 maiores receitas por categoria em dezembro de 2026']
    for (const follow of ['E a 13ª?', 'Me diga a 13ª', 'E a 13ª posição?']) {
      const res = resolveCertimSemanticTurn(follow, prior, params)
      const text = [res.localFallback?.title, ...(res.localFallback?.lines || [])].join('\n')
      expect(res.localFallback?.title).toContain('Receitas por categoria')
      expect(text).toContain('13ª maior categoria')
      expect(text).toContain('Cat 04')
      expect(text).toContain('R$ 400,00')
    }
  })

  test('R28-02: tie group crossing requested limit 8 is explicitly annotated as tie expansion', () => {
    const categories = makeCategories(12)
    // 1..7 unique descending (1200..600), 8..10 tied at 500, 11..12 below (200, 100)
    const amounts = [1200, 1100, 1000, 900, 800, 700, 600, 500, 500, 500, 200, 100]
    const transactions = categories.map((cat, i) => ({
      id: `tx-tie-${i + 1}`,
      context: 'dfl',
      type: 'income',
      status: 'done',
      affects_balance: true,
      date: '2026-12-10',
      amount: amounts[i],
      category_id: cat.id,
      account_id: 'acc-1',
      description: `Entrada ${cat.name}`,
    }))
    const res = resolveCertimSemanticTurn(
      'Top 8 maiores receitas por categoria em dezembro de 2026',
      [],
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const text = (res.localFallback?.lines || []).join('\n')
    expect(text).toContain('exibindo 10 de 12 elegível(is)')
    expect(text).toContain('incluindo empate na 8ª posição')
  })

  test('R28-03 & R28-04: idiomatic "sem" does not contaminate exclusions and Q05 resets cleanly after an exclusion turn', () => {
    const categories = [
      { id: 'c-inf', name: 'Infraestrutura', context: 'dfl' as const },
      { id: 'c-fre', name: 'Frete', context: 'dfl' as const },
    ]
    const transactions = [
      { id: 'e-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-05', amount: 1000, category_id: 'c-inf', account_id: 'acc-1', description: 'Servidor' },
      { id: 'e-2', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-06', amount: 400, category_id: 'c-fre', account_id: 'acc-1', description: 'Entrega' },
      { id: 'p-1', context: 'dfl', type: 'expense', status: 'pending', due_date: '2026-12-30', date: '2026-12-30', amount: 4103.83, category_id: 'c-inf', account_id: 'acc-1', description: 'Conta hoje' },
    ]
    const params = { context: 'dfl' as const, transactions, categories, accounts: baseAccounts, reference: REF }

    // Idiomatic "sem" MUST NOT trigger negative exclusion error
    const idiomatic = resolveCertimSemanticTurn(
      'Mostre as despesas por categoria em dezembro de 2026 sem limite',
      [],
      params
    )
    expect(idiomatic.localFallback?.title).toMatch(/Gastos por categoria|Origem de despesas/)
    expect((idiomatic.localFallback?.lines || []).join('\n')).not.toContain('Não identifiquei todas as entidades excluídas')

    // Multi-turn Chat history WITH an earlier real exclusion ("sem contar Infraestrutura")
    const pollutedHistory = [
      'Quanto gastei em dezembro de 2026 sem contar Infraestrutura?',
      'E em novembro?',
    ]

    // Q05 MUST reset cleanly (ZERO contamination, exact balance + available!)
    const q05 = resolveCertimSemanticTurn(
      'Qual é o saldo total da Empresa agora e quanto está disponível?',
      pollutedHistory,
      params
    )
    const q05Text = [q05.localFallback?.title, ...(q05.localFallback?.lines || [])].join('\n')
    expect(q05.localFallback?.title).toContain('Saldo e disponível')
    expect(q05Text).toContain('27.237,78')
    expect(q05Text).toContain('23.133,95')
    expect(q05Text).not.toContain('Exclusões aplicadas')

    // New independent expense query MUST NOT inherit "sem contar Infraestrutura"
    const freshExpense = resolveCertimSemanticTurn(
      'Quanto gastei em dezembro de 2026?',
      pollutedHistory,
      params
    )
    const freshText = (freshExpense.localFallback?.lines || []).join('\n')
    expect(freshText).toContain('1.400,00')
    expect(freshText).not.toContain('Exclusões aplicadas')
  })
})
