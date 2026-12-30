import {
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
  { id: 'acc-1', name: 'Conta Principal', context: 'dfl', balance: 20000, is_archived: false },
]

describe('R27 — Structural Semantic Closure', () => {
  test('R27-01a: "maior para o menor" and "decrescente" sort descending (never invert to ascending)', () => {
    const categories = makeCategories(8)
    const transactions = categories.map((cat, i) => ({
      id: `tx-${i + 1}`,
      context: 'dfl',
      type: 'income',
      status: 'done',
      affects_balance: true,
      date: '2026-12-10',
      amount: (i + 1) * 100, // Cat 01 = 100 .. Cat 08 = 800
      category_id: cat.id,
      account_id: 'acc-1',
      description: `Entrada ${cat.name}`,
    }))

    for (const q of [
      'Liste as receitas por categoria do maior para o menor em dezembro de 2026',
      'Mostre o ranking de receitas por categoria em ordem decrescente em dezembro de 2026',
    ]) {
      const res = solveCertimLocalFallback(q, { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF })
      const text = [res?.title, ...(res?.lines || [])].join('\n')
      expect(text).toContain('do maior para o menor')
      expect(text).toContain('1º Cat 08: **R$ 800,00**')
      expect(text).toContain('8º Cat 01: **R$ 100,00**')
    }

    const asc = solveCertimLocalFallback(
      'Liste as receitas por categoria do menor para o maior em dezembro de 2026',
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const ascText = [asc?.title, ...(asc?.lines || [])].join('\n')
    expect(ascText).toContain('do menor para o maior')
    expect(ascText).toContain('1º Cat 01: **R$ 100,00**')
    expect(ascText).toContain('8º Cat 08: **R$ 800,00**')
  })

  test('R27-01b: requested cardinality of 20 and "todos" are honored instead of capping at 12', () => {
    const categories = makeCategories(22)
    const transactions = categories.map((cat, i) => ({
      id: `tx-22-${i + 1}`,
      context: 'dfl',
      type: 'income',
      status: 'done',
      affects_balance: true,
      date: '2026-12-10',
      amount: (i + 1) * 100,
      category_id: cat.id,
      account_id: 'acc-1',
      description: `Receita ${cat.name}`,
    }))

    const top20 = solveCertimLocalFallback(
      'Liste as 20 maiores receitas por categoria em dezembro de 2026',
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const top20Text = [top20?.title, ...(top20?.lines || [])].join('\n')
    expect(top20Text).toContain('exibindo 20 de 22 elegível(is)')
    expect(top20Text).toContain('1º Cat 22')
    expect(top20Text).toContain('20º Cat 03')
    expect(top20Text).not.toContain('21º Cat 02')

    const all = solveCertimLocalFallback(
      'Mostre todas as receitas por categoria em dezembro de 2026 do maior para o menor',
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const allText = [all?.title, ...(all?.lines || [])].join('\n')
    expect(allText).toContain('exibindo 22 de 22 elegível(is)')
    expect(allText).toContain('22º Cat 01')

    const over = solveCertimLocalFallback(
      'Top 25 maiores receitas por categoria em dezembro de 2026',
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const overText = [over?.title, ...(over?.lines || [])].join('\n')
    expect(overText).toContain('solicitados 25, disponíveis 22')
  })

  test('R27-02: category ordinal without superlative word and continuation after "maior para o menor" work correctly', () => {
    const categories = makeCategories(16)
    const transactions = categories.map((cat, i) => ({
      id: `tx-ord-${i + 1}`,
      context: 'dfl',
      type: 'income',
      status: 'done',
      affects_balance: true,
      date: '2026-12-10',
      amount: (i + 1) * 100, // Cat 16 = 1600 .. Cat 01 = 100
      category_id: cat.id,
      account_id: 'acc-1',
      description: `Entrada ${cat.name}`,
    }))

    const ord3 = solveCertimLocalFallback(
      'Qual é a 3ª categoria de receitas em dezembro de 2026?',
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const ord3Text = [ord3?.title, ...(ord3?.lines || [])].join('\n')
    expect(ord3?.title).toContain('Receitas por categoria')
    expect(ord3Text).toContain('3ª maior categoria')
    expect(ord3Text).toContain('Cat 14')
    expect(ord3Text).toContain('R$ 1.400,00')

    // Continuation after "do maior para o menor" MUST keep descending ('max'), NOT flip to 'min'!
    const expanded = replayCertimContinuation(
      'E a 3ª?',
      ['Liste as receitas por categoria do maior para o menor em dezembro de 2026'],
      REF,
      categories
    )
    const cont = solveCertimLocalFallback(expanded, {
      context: 'dfl',
      transactions,
      categories,
      accounts: baseAccounts,
      reference: REF,
    })
    const contText = [cont?.title, ...(cont?.lines || [])].join('\n')
    expect(contText).toContain('3ª maior categoria')
    expect(contText).toContain('do maior para o menor')
    expect(contText).toContain('Cat 14')
    expect(contText).toContain('R$ 1.400,00')

    // Position beyond default 12
    const ord15 = solveCertimLocalFallback(
      'Qual foi a 15ª maior categoria de receitas em dezembro de 2026?',
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const ord15Text = [ord15?.title, ...(ord15?.lines || [])].join('\n')
    expect(ord15Text).toContain('15ª maior categoria')
    expect(ord15Text).toContain('Cat 02')
    expect(ord15Text).toContain('R$ 200,00')
  })

  test('R27-03: temporal obligation paraphrases respect explicit period and category scope', () => {
    const categories = [
      { id: 'c-ali', name: 'Alimentação', context: 'dfl' as const },
      { id: 'c-alu', name: 'Aluguel', context: 'dfl' as const },
    ]
    const transactions = [
      { id: 't-dec-over', context: 'dfl', type: 'expense', status: 'pending', due_date: '2026-12-20', date: '2026-12-20', amount: 150, category_id: 'c-alu', description: 'Aluguel Dez' },
      { id: 't-today-ali', context: 'dfl', type: 'expense', status: 'pending', due_date: '2026-12-30', date: '2026-12-30', amount: 90, category_id: 'c-ali', description: 'Mercado Hoje' },
      { id: 't-today-alu', context: 'dfl', type: 'expense', status: 'pending', due_date: '2026-12-30', date: '2026-12-30', amount: 700, category_id: 'c-alu', description: 'Sala Hoje' },
      { id: 't-jan-fut', context: 'dfl', type: 'expense', status: 'pending', due_date: '2027-01-15', date: '2027-01-15', amount: 420, category_id: 'c-alu', description: 'IPTU Jan' },
    ]

    const jan = solveCertimLocalFallback(
      'Quais despesas vencem em janeiro de 2027?',
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const janText = [jan?.title, ...(jan?.lines || [])].join('\n')
    expect(jan?.title).toContain('Obrigações e vencimentos')
    expect(janText).toContain('420,00')
    expect(janText).not.toContain('150,00')
    expect(janText).not.toContain('90,00')

    const ali = solveCertimLocalFallback(
      'Quais obrigações de Alimentação vencem hoje?',
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const aliText = [ali?.title, ...(ali?.lines || [])].join('\n')
    expect(ali?.title).toContain('Alimentação')
    expect(aliText).toContain('90,00')
    expect(aliText).not.toContain('700,00')
  })

  test('R27-04: explicit legacy status queries list completed records without polluting done totals or leaking transfers', () => {
    const categories = [{ id: 'c-del', name: 'Vendas Delivery', context: 'dfl' as const }]
    const transactions = [
      { id: 'd-1', context: 'dfl', type: 'income', status: 'done', affects_balance: true, date: '2026-12-05', amount: 2757.37, category_id: 'c-del', description: 'Venda done' },
      { id: 'l-inc', context: 'dfl', type: 'income', status: 'completed', affects_balance: true, date: '2026-12-05', amount: 8420.50, category_id: 'c-del', description: 'Repasse Plataforma A' },
      { id: 'l-exp', context: 'dfl', type: 'expense', status: 'completed', affects_balance: true, date: '2026-12-08', amount: 2380.40, description: 'Despesa legada' },
      { id: 'l-tr', context: 'dfl', type: 'transfer', status: 'completed', affects_balance: true, date: '2026-12-09', amount: 1200, description: 'Transferencia legada' },
      { id: 'l-pers', context: 'personal', type: 'income', status: 'completed', affects_balance: true, date: '2026-12-10', amount: 82277.77, description: 'Pessoal legado' },
    ]

    const allLegacy = solveCertimLocalFallback(
      'Quais registros estão com status legado em dezembro de 2026?',
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const allText = [allLegacy?.title, ...(allLegacy?.lines || [])].join('\n')
    expect(allLegacy?.title).toContain('Registros com status legado')
    expect(allText).toContain('8.420,50')
    expect(allText).toContain('2.380,40')
    expect(allText).toContain('fora dos totais realizados/pendentes')
    expect(allText).not.toContain('1.200,00')
    expect(allText).not.toContain('82.277,77')
    expect(allText).not.toContain('2.757,37')

    const onlyInc = solveCertimLocalFallback(
      'Mostre as receitas com status completed em dezembro de 2026',
      { context: 'dfl', transactions, categories, accounts: baseAccounts, reference: REF }
    )
    const incText = [onlyInc?.title, ...(onlyInc?.lines || [])].join('\n')
    expect(incText).toContain('8.420,50')
    expect(incText).not.toContain('2.380,40')
  })
})
