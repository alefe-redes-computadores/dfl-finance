import {
  detectExplicitCertimContext,
  resolveCertimSemanticTurn,
} from '@/lib/financialReadOnlyQuestions'

const REF = new Date(2026, 11, 30, 12, 0, 0) // 30/12/2026

const categories = [
  { id: 'c-dfl-1', name: 'Infraestrutura', context: 'dfl' as const },
  { id: 'c-per-1', name: 'Supermercado', context: 'personal' as const },
]

const accounts = [
  { id: 'a-dfl', name: 'Conta PJ', context: 'dfl', balance: 27237.78, is_archived: false },
  { id: 'a-per', name: 'Conta PF', context: 'personal', balance: 3500.0, is_archived: false },
]

const transactions = [
  { id: 'tx-dfl-exp', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-05', amount: 4219.43, category_id: 'c-dfl-1', account_id: 'a-dfl', description: 'Servidor PJ' },
  { id: 'tx-dfl-uncat', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-06', amount: 176.69, category_id: null, account_id: 'a-dfl', description: 'Avulso sem cat' },
  { id: 'tx-per-exp', context: 'personal', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-07', amount: 111.11, category_id: 'c-per-1', account_id: 'a-per', description: 'Mercado PF' },
]

describe('R29 — Contextual Authority & State Integrity', () => {
  test.each([
    'Quanto gastei no meu pessoal em dezembro de 2026?',
    'Para o pessoal, qual o saldo?',
    'Apenas pessoal: quanto recebi em dezembro de 2026?',
    'Despesas pessoais em dezembro de 2026',
    'E no meu pessoal?',
    'Pessoal: faturas de janeiro de 2027',
    'Receitas PF em dezembro de 2026',
  ])('R29-P0: Empresa context NEVER silently answers explicit Pessoal request: %s', (question) => {
    expect(detectExplicitCertimContext(question)).toBe('personal')
    const turn = resolveCertimSemanticTurn(
      question,
      ['Quanto gastei em dezembro de 2026?'],
      { context: 'dfl', transactions, categories, accounts, reference: REF }
    )
    expect(turn.localQuestion).toBeNull()
    const text = [turn.localFallback?.title, ...(turn.localFallback?.lines || [])].join('\n')
    expect(text).toContain('Contexto diferente')
    expect(text).toContain('Pessoal')
    expect(text).not.toContain('4.219,43')
    expect(text).not.toContain('27.237,78')
  })

  test.each([
    'Quanto gastei na minha empresa em dezembro de 2026?',
    'Receitas PJ em dezembro de 2026',
    'Saldo empresarial',
    'Empresa: despesas em dezembro de 2026',
  ])('R29-P0: Pessoal context NEVER silently answers explicit Empresa request: %s', (question) => {
    expect(detectExplicitCertimContext(question)).toBe('dfl')
    const turn = resolveCertimSemanticTurn(
      question,
      ['Quanto gastei em dezembro de 2026?'],
      { context: 'personal', transactions, categories, accounts, reference: REF }
    )
    expect(turn.localQuestion).toBeNull()
    const text = [turn.localFallback?.title, ...(turn.localFallback?.lines || [])].join('\n')
    expect(text).toContain('Contexto diferente')
    expect(text).toContain('Empresa')
    expect(text).not.toContain('111,11')
    expect(text).not.toContain('3.500,00')
  })

  test('R29-P0: dual-context question is explicitly refused without mixing bases', () => {
    const q = 'Compare despesas da Empresa e do Pessoal em dezembro de 2026'
    expect(detectExplicitCertimContext(q)).toBe('both')
    const turn = resolveCertimSemanticTurn(q, [], {
      context: 'dfl',
      transactions,
      categories,
      accounts,
      reference: REF,
    })
    const text = [turn.localFallback?.title, ...(turn.localFallback?.lines || [])].join('\n')
    expect(text).toContain('Contextos misturados')
    expect(text).not.toContain('4.219,43')
    expect(text).not.toContain('111,11')
  })

  test('R29-P0: matching explicit context succeeds accurately and quoted "pessoal" does not false-block', () => {
    const per = resolveCertimSemanticTurn(
      'Quanto gastei no meu pessoal em dezembro de 2026?',
      [],
      { context: 'personal', transactions, categories, accounts, reference: REF }
    )
    const perText = [per.localFallback?.title, ...(per.localFallback?.lines || [])].join('\n')
    expect(perText).toContain('111,11')
    expect(perText).not.toContain('4.219,43')
    expect(perText).not.toContain('Contexto diferente')

    expect(detectExplicitCertimContext('Quanto gastei com descrição "uso pessoal" em dezembro de 2026?')).toBeNull()
  })

  test('R29-P1: "sem categoria" filters strictly to uncategorized records in the active context', () => {
    const turn = resolveCertimSemanticTurn(
      'Quanto gastei sem categoria em dezembro de 2026?',
      ['Quanto gastei em dezembro de 2026 sem contar Infraestrutura?'],
      { context: 'dfl', transactions, categories, accounts, reference: REF }
    )
    const text = [turn.localFallback?.title, ...(turn.localFallback?.lines || [])].join('\n')
    expect(turn.localFallback?.title).toContain('Lançamentos sem categoria')
    expect(text).toContain('176,69')
    expect(text).toContain('Avulso sem cat')
    expect(text).not.toContain('4.219,43')
    expect(text).not.toContain('111,11')
  })
})
