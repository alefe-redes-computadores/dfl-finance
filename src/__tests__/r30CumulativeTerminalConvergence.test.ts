import {
  detectExplicitCertimContext,
  resolveCertimSemanticTurn,
} from '@/lib/financialReadOnlyQuestions'

const REF = new Date(2026, 11, 30, 12, 0, 0) // 30/12/2026

const makeCategories = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `cat-${i + 1}`,
    name: `Cat ${String(i + 1).padStart(2, '0')}`,
    context: 'dfl' as const,
  }))

describe('R30 — Cumulative Terminal Convergence Matrix', () => {
  test('R30-Q06: card named with PJ/Empresarial is NOT falsely blocked as cross-context', () => {
    const cards = [
      { id: 'card-pj', name: 'Cartão Empresarial', context: 'dfl', limit_amount: 5000, closing_day: 10, due_day: 17 },
    ]
    const invoices = [
      { id: 'inv-jan', context: 'dfl', credit_card_id: 'card-pj', closing_date: '2027-01-10', due_date: '2027-01-17', total_amount: 640, paid_amount: 0, status: 'open' },
    ]
    const query = 'Quanto é a fatura do cartão Cartão Empresarial em janeiro e fevereiro de 2027?'
    expect(detectExplicitCertimContext(query, cards)).toBeNull()

    const turn = resolveCertimSemanticTurn(query, [], {
      context: 'dfl',
      transactions: [],
      categories: [],
      accounts: [{ id: 'a-1', name: 'Conta PJ', context: 'dfl', balance: 27237.78, is_archived: false }],
      creditCards: cards,
      creditInvoices: invoices,
      reference: REF,
    })
    const text = [turn.localFallback?.title, ...(turn.localFallback?.lines || [])].join('\n')
    expect(text).not.toContain('Contexto diferente')
    expect(text).toContain('640,00')
    expect(text).toContain('Cartão Empresarial')
  })

  test('R30-Q05: unified balance + operational available holds in both Search and multi-turn Chat', () => {
    const accounts = [{ id: 'a-1', name: 'Conta PJ', context: 'dfl', balance: 27237.78, is_archived: false }]
    const transactions = [
      { id: 'p-1', context: 'dfl', type: 'expense', status: 'pending', due_date: '2026-12-30', date: '2026-12-30', amount: 4103.83, account_id: 'a-1', description: 'Folha hoje' },
    ]
    const q = 'Qual é o saldo total da Empresa agora e quanto está disponível?'
    const params = { context: 'dfl' as const, transactions, categories: [], accounts, reference: REF }

    const search = resolveCertimSemanticTurn(q, [], params)
    const chat = resolveCertimSemanticTurn(q, ['Quanto gastei em dezembro de 2026 sem contar Folha?', 'E em novembro?'], params)

    for (const res of [search, chat]) {
      const text = [res.localFallback?.title, ...(res.localFallback?.lines || [])].join('\n')
      expect(res.localFallback?.title).toContain('Saldo e disponível')
      expect(text).toContain('27.237,78')
      expect(text).toContain('23.133,95')
      expect(text).not.toContain('Exclusões aplicadas')
    }
  })

  test('R30-cumulative: context isolation, cardinality 8/20, direction desc, 13th ordinal, sem categoria, and legacy all hold together', () => {
    const categories = makeCategories(22)
    const accounts = [{ id: 'a-1', name: 'Conta PJ', context: 'dfl', balance: 15000, is_archived: false }]
    const transactions = [
      ...categories.map((cat, i) => ({
        id: `inc-${i + 1}`,
        context: 'dfl',
        type: 'income',
        status: 'done',
        affects_balance: true,
        date: '2026-12-10',
        amount: (i + 1) * 100,
        category_id: cat.id,
        account_id: 'a-1',
        description: `Receita ${cat.name}`,
      })),
      { id: 'uncat-1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-12', amount: 176.69, category_id: null, account_id: 'a-1', description: 'Sem cat dez' },
      { id: 'leg-1', context: 'dfl', type: 'income', status: 'completed', affects_balance: true, date: '2026-12-05', amount: 8420.5, category_id: 'cat-1', account_id: 'a-1', description: 'Legado' },
      { id: 'pf-1', context: 'personal', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-05', amount: 99.9, category_id: null, account_id: 'a-pf', description: 'PF' },
    ]
    const params = { context: 'dfl' as const, transactions, categories, accounts, reference: REF }

    // 1. Cross-context explicit block (no silent substitution)
    const cross = resolveCertimSemanticTurn('Quanto gastei no meu pessoal em dezembro de 2026?', [], params)
    expect(cross.localFallback?.title).toBe('Contexto diferente')
    expect((cross.localFallback?.lines || []).join('\n')).not.toContain('176,69')

    // 2. Cardinality 8 and 20, descending direction
    const top8 = resolveCertimSemanticTurn('Ranking de 8 maiores receitas por categoria em dezembro de 2026 do maior para o menor', [], params)
    const top8Text = (top8.localFallback?.lines || []).join('\n')
    expect(top8Text).toContain('do maior para o menor')
    expect(top8Text).toContain('exibindo 8 de 22 elegível(is)')
    expect(top8Text).toContain('1º Cat 22')
    expect(top8Text).toContain('8º Cat 15')
    expect(top8Text).not.toContain('9º Cat 14')

    const top20 = resolveCertimSemanticTurn('Liste as 20 maiores receitas por categoria em dezembro de 2026', [], params)
    expect((top20.localFallback?.lines || []).join('\n')).toContain('exibindo 20 de 22 elegível(is)')

    // 3. 13th ordinal continuity
    const ord13 = resolveCertimSemanticTurn('E a 13ª?', ['Ranking de 8 maiores receitas por categoria em dezembro de 2026'], params)
    const ord13Text = (ord13.localFallback?.lines || []).join('\n')
    expect(ord13Text).toContain('13ª maior categoria')
    expect(ord13Text).toContain('Cat 10')

    // 4. Explicit "sem categoria"
    const uncat = resolveCertimSemanticTurn('Quais lançamentos estão sem categoria em dezembro de 2026?', [], params)
    const uncatText = [uncat.localFallback?.title, ...(uncat.localFallback?.lines || [])].join('\n')
    expect(uncat.localFallback?.title).toContain('Lançamentos sem categoria')
    expect(uncatText).toContain('176,69')
    expect(uncatText).not.toContain('99,90')

    // 5. Explicit legacy status
    const leg = resolveCertimSemanticTurn('Quais registros estão com status legado em dezembro de 2026?', [], params)
    const legText = [leg.localFallback?.title, ...(leg.localFallback?.lines || [])].join('\n')
    expect(leg.localFallback?.title).toContain('Registros com status legado')
    expect(legText).toContain('8.420,50')
  })
})
