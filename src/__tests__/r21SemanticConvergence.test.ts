import { solveCertimLocalFallback } from '@/lib/financialReadOnlyQuestions'

describe('R21 — Structural Semantic Convergence (R21-01 to R21-04)', () => {
  const reference = new Date(2026, 11, 30, 12, 0, 0) // 2026-12-30

  test('R21-01: composes total account balance and operational available cash canonically', () => {
    const accounts = [
      { id: 'a1', name: 'Conta Principal', context: 'dfl', balance: 20000.0, is_archived: false },
      { id: 'a2', name: 'Caixa Operacional', context: 'dfl', balance: 7237.78, is_archived: false },
    ]
    const transactions = [
      {
        id: 't1',
        context: 'dfl',
        type: 'expense',
        description: 'Obrigação vencida',
        amount: 4103.83,
        status: 'pending',
        affects_balance: false,
        date: '2026-12-20',
        due_date: '2026-12-20',
      },
      {
        id: 't2',
        context: 'dfl',
        type: 'expense',
        description: 'Obrigação futura',
        amount: 1000.0,
        status: 'pending',
        affects_balance: false,
        date: '2027-01-15',
        due_date: '2027-01-15',
      },
    ]

    const q1 = solveCertimLocalFallback(
      'Qual é o saldo total da Empresa agora e quanto está disponível?',
      { context: 'dfl', transactions, categories: [], accounts, creditCards: [], creditInvoices: [], reference }
    )
    const text1 = [q1?.title, ...(q1?.lines || [])].join(' ')
    expect(text1).toContain('27.237,78')
    expect(text1).toContain('23.133,95')
    expect(text1).toContain('4.103,83')
    expect(text1).toContain('1.000,00')

    // Unseen paraphrase
    const q2 = solveCertimLocalFallback(
      'Quanto tenho em contas e qual o valor livre hoje?',
      { context: 'dfl', transactions, categories: [], accounts, creditCards: [], creditInvoices: [], reference }
    )
    const text2 = [q2?.title, ...(q2?.lines || [])].join(' ')
    expect(text2).toContain('27.237,78')
    expect(text2).toContain('23.133,95')
  })

  test('R21-02: resolves shared card entity across multiple explicit months without duplication', () => {
    const cards = [
      { id: 'c1', name: 'Cartão Viagem', context: 'personal', closing_day: 10, due_day: 17, limit_amount: 5000 },
      { id: 'c2', name: 'Outro Cartão', context: 'personal', closing_day: 10, due_day: 17, limit_amount: 3000 },
    ]
    const invoices = [
      { id: 'inv-jan', credit_card_id: 'c1', context: 'personal', status: 'open', closing_date: '2027-01-10', due_date: '2027-01-17', total_amount: 640, paid_amount: 0 },
      { id: 'inv-other', credit_card_id: 'c2', context: 'personal', status: 'open', closing_date: '2027-01-10', due_date: '2027-01-17', total_amount: 999, paid_amount: 0 },
    ]
    const tx = [
      { id: 'p1', context: 'personal', type: 'expense', status: 'pending', amount: 640, credit_card_id: 'c1', invoice_id: 'inv-jan', date: '2026-12-15', due_date: '2027-01-17' },
    ]

    const r = solveCertimLocalFallback(
      'Quanto é a fatura do cartão Cartão Viagem em janeiro de 2027 e em fevereiro de 2027?',
      { context: 'personal', transactions: tx, categories: [], creditCards: cards, creditInvoices: invoices, reference }
    )
    const text = [r?.title, ...(r?.lines || [])].join('\n')
    expect(text).toContain('janeiro de 2027')
    expect(text).toContain('fevereiro de 2027')
    expect(text).toContain('640,00')
    expect(text).toContain('0,00')
    expect(text).not.toContain('999,00')

    // Unseen paraphrase (numeric months)
    const r2 = solveCertimLocalFallback(
      'Fatura do Cartão Viagem em 01/2027 e 02/2027',
      { context: 'personal', transactions: tx, categories: [], creditCards: cards, creditInvoices: invoices, reference }
    )
    const text2 = [r2?.title, ...(r2?.lines || [])].join('\n')
    expect(text2).toContain('640,00')
    expect(text2).toContain('0,00')
  })

  test('R21-03: excludes transaction by description before superlative ranking and filters positive marker token', () => {
    const categories = [{ id: 'cat-op', name: 'Operação', type: 'expense', context: 'dfl' }]
    const transactions = [
      { id: 'x-other', context: 'dfl', type: 'expense', category_id: 'cat-op', description: 'Despesa comum externa', amount: 900, status: 'done', affects_balance: true, date: '2026-12-10' },
      { id: 'x-alpha', context: 'dfl', type: 'expense', category_id: 'cat-op', description: 'LOTE X99 Despesa Alfa', amount: 419.4, status: 'done', affects_balance: true, date: '2026-12-15' },
      { id: 'x-beta', context: 'dfl', type: 'expense', category_id: 'cat-op', description: 'LOTE X99 Despesa Beta', amount: 210.2, status: 'done', affects_balance: true, date: '2026-12-16' },
    ]

    const r = solveCertimLocalFallback(
      'Sem contar LOTE X99 Despesa Alfa, qual foi a maior despesa X99 este mês?',
      { context: 'dfl', transactions, categories, reference }
    )
    const text = [r?.title, ...(r?.lines || [])].join(' ')
    expect(text).toContain('Beta')
    expect(text).toContain('210,20')
    expect(text).not.toContain('419,40')
    expect(text).not.toContain('900,00')

    // Unknown exclusion MUST still fail closed (clarify)
    const unknown = solveCertimLocalFallback(
      'Sem contar Registro Inexistente ZZZ, qual foi a maior despesa este mês?',
      { context: 'dfl', transactions, categories, reference }
    )
    expect(unknown?.title).toBe('Consulta precisa de critérios')
  })

  test('R21-04: exact full-name category match wins over partial account token collision unless "conta" is explicit', () => {
    const categories = [{ id: 'c-exact', name: 'Marca Zeta Materiais', type: 'expense', context: 'dfl' }]
    const accounts = [
      { id: 'acc-1', name: 'Marca Conta Antiga A', context: 'dfl', balance: 100, is_archived: false },
      { id: 'acc-2', name: 'Marca Conta Antiga B', context: 'dfl', balance: 200, is_archived: false },
    ]
    const transactions = [
      { id: 'tx-1', context: 'dfl', type: 'expense', category_id: 'c-exact', account_id: 'acc-1', description: 'Compra material', amount: 629.6, status: 'done', affects_balance: true, date: '2026-12-18' },
    ]

    const r = solveCertimLocalFallback(
      'Quanto gastei com Marca Zeta Materiais em dezembro de 2026?',
      { context: 'dfl', transactions, categories, accounts, reference }
    )
    const text = [r?.title, ...(r?.lines || [])].join(' ')
    expect(r?.title).not.toBe('Consulta precisa de critérios')
    expect(text).toContain('629,60')

    // Material ambiguity when "conta" IS explicitly stated MUST still ask for clarification
    const amb = solveCertimLocalFallback(
      'Quanto gastei na conta Marca em dezembro de 2026?',
      { context: 'dfl', transactions, categories, accounts, reference }
    )
    expect(amb?.title).toBe('Consulta precisa de critérios')
  })
})
