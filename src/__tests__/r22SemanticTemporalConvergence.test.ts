import {
  solveCertimLocalFallback,
  replayCertimContinuation,
  findCertimMonth,
} from '@/lib/financialReadOnlyQuestions'
import { getFinancialTransactionState } from '@/lib/financialMetrics'
import { resolveKnownCommitments } from '@/lib/financialCommitments'
import { collectUnifiedSignals } from '@/lib/unifiedIntelligenceSignals'

const REF_2026_12_30 = new Date(2026, 11, 30, 12, 0, 0)

describe('R22 — Absolute Semantic & Temporal Authority Convergence', () => {
  describe('Temporal authority (R22 §3)', () => {
    const personalAccounts = [
      { id: 'acc-p1', name: 'Conta Pessoal', context: 'personal', balance: 5000, is_archived: false },
    ]
    const personalCards = [
      { id: 'card-p1', name: 'Cartão Viagem', context: 'personal', limit_amount: 5000, closing_day: 10, due_day: 17, is_archived: false },
    ]
    const personalInvoices = [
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
    ]
    const personalTxs = [
      {
        id: 'tx-p-640',
        context: 'personal',
        type: 'expense' as const,
        amount: 640,
        date: '2026-12-15',
        due_date: '2027-01-17',
        status: 'pending' as const,
        credit_card_id: 'card-p1',
        invoice_id: 'inv-p-jan27',
        description: 'Passagem Aérea',
        affects_balance: false,
      },
    ]

    test('future obligation R$ 640 due 17/01/2027 is NOT overdue on 30/12/2026 across all authorities', () => {
      const txState = getFinancialTransactionState(personalTxs[0], {
        today: '2026-12-30',
        invoices: personalInvoices,
      })
      expect(txState.overdue).toBe(false)
      expect(txState.scheduled).toBe(true)

      const known = resolveKnownCommitments(
        'personal',
        personalTxs as any[],
        { creditCards: personalCards as any[], creditInvoices: personalInvoices as any[] },
        REF_2026_12_30
      )
      const invEntry = known.entries.find((e) => e.id === 'invoice:inv-p-jan27')
      expect(invEntry).toBeDefined()
      expect(invEntry?.date).toBe('2027-01-17')
      expect(invEntry?.overdue).toBe(false)

      const signals = collectUnifiedSignals({
        context: 'personal',
        todayIso: '2026-12-30',
        cards: personalCards as any[],
        invoices: personalInvoices as any[],
      })
      expect(signals.find((s) => s.id === 'invoice-inv-p-jan27')).toBeUndefined()

      // Certim saldo + disponível must NOT deduct future 17/01/2027 as overdue
      const res = solveCertimLocalFallback(
        'Qual é o saldo total da Pessoal agora e quanto está disponível?',
        {
          context: 'personal',
          transactions: personalTxs as any[],
          categories: [],
          accounts: personalAccounts,
          creditCards: personalCards,
          creditInvoices: personalInvoices,
          reference: REF_2026_12_30,
        }
      )
      expect(res).not.toBeNull()
      const text = [res!.title, ...res!.lines].join('\n')
      expect(text).toContain('5.000,00')
      expect(text).toContain('640,00')
      expect(text).toMatch(/futur/i)
      // Available must still be 5.000,00 (not 4.360,00)
      expect(text).toMatch(/Disponível operacional hoje:.*5\.000,00/i)
    })

    test('shared trailing year is preserved across 2 and 3 future months in card queries', () => {
      const twoMonths = solveCertimLocalFallback(
        'Quanto é a fatura do cartão Cartão Viagem em janeiro e fevereiro de 2027?',
        {
          context: 'personal',
          transactions: personalTxs as any[],
          categories: [],
          accounts: personalAccounts,
          creditCards: personalCards,
          creditInvoices: personalInvoices,
          reference: REF_2026_12_30,
        }
      )
      expect(twoMonths).not.toBeNull()
      const twoText = [twoMonths!.title, ...twoMonths!.lines].join('\n')
      expect(twoText).toMatch(/janeiro de 2027/i)
      expect(twoText).toMatch(/fevereiro de 2027/i)
      expect(twoText).not.toMatch(/janeiro de 2026/i)
      expect(twoText).toContain('640,00')

      const threeMonths = solveCertimLocalFallback(
        'Faturas do cartão Cartão Viagem em janeiro, fevereiro e março de 2027',
        {
          context: 'personal',
          transactions: personalTxs as any[],
          categories: [],
          accounts: personalAccounts,
          creditCards: personalCards,
          creditInvoices: personalInvoices,
          reference: REF_2026_12_30,
        }
      )
      expect(threeMonths).not.toBeNull()
      const threeText = [threeMonths!.title, ...threeMonths!.lines].join('\n')
      expect(threeText).toMatch(/janeiro de 2027/i)
      expect(threeText).toMatch(/fevereiro de 2027/i)
      expect(threeText).toMatch(/março de 2027/i)
      expect(threeText).not.toMatch(/2026/i)
    })

    test('bare month name with explicit future intent rolls over to 2027 from December 2026', () => {
      const res = solveCertimLocalFallback(
        'Qual é a próxima fatura do cartão Cartão Viagem em janeiro?',
        {
          context: 'personal',
          transactions: personalTxs as any[],
          categories: [],
          accounts: personalAccounts,
          creditCards: personalCards,
          creditInvoices: personalInvoices,
          reference: REF_2026_12_30,
        }
      )
      expect(res).not.toBeNull()
      const text = [res!.title, ...res!.lines].join('\n')
      expect(text).toMatch(/janeiro de 2027/i)
      expect(text).not.toMatch(/janeiro de 2026/i)
      expect(text).toContain('640,00')
    })

    test('due_today (30/12/2026) is distinguished from overdue (29/12/2026) and future (17/01/2027)', () => {
      const todaySignal = collectUnifiedSignals({
        context: 'personal',
        todayIso: '2026-12-30',
        cards: personalCards as any[],
        invoices: [
          {
            id: 'inv-today',
            context: 'personal',
            credit_card_id: 'card-p1',
            due_date: '2026-12-30',
            total_amount: 100,
            paid_amount: 0,
            status: 'open',
          },
          {
            id: 'inv-over',
            context: 'personal',
            credit_card_id: 'card-p1',
            due_date: '2026-12-29',
            total_amount: 200,
            paid_amount: 0,
            status: 'open',
          },
        ] as any[],
      })
      const sigToday = todaySignal.find((s) => s.id === 'invoice-inv-today')
      const sigOver = todaySignal.find((s) => s.id === 'invoice-inv-over')
      expect(sigToday?.evidence).toMatch(/vence hoje/i)
      expect(sigToday?.evidence).not.toMatch(/vencida/i)
      expect(sigOver?.evidence).toMatch(/vencida/i)
    })

    test('explicit full date with year is never replaced by current year', () => {
      expect(findCertimMonth('vencimento 17/01/2027', REF_2026_12_30)?.start).toBe('2027-01-17')
      expect(findCertimMonth('2027-02-05', REF_2026_12_30)?.start).toBe('2027-02-05')
    })
  })

  describe('Exclusions, min-category, paraphrases & unseen data (R22 §4)', () => {
    const categories = [
      { id: 'cat-op', name: 'Operação', context: 'dfl', type: 'expense' },
      { id: 'cat-tr', name: 'Transporte', context: 'dfl', type: 'expense' },
      { id: 'cat-lz', name: 'Lazer', context: 'dfl', type: 'expense' },
      { id: 'cat-mk', name: 'Marketing Digital', context: 'dfl', type: 'expense' },
      { id: 'cat-inc-op', name: 'Operação', context: 'dfl', type: 'income' },
    ]
    const accounts = [
      { id: 'acc-1', name: 'Conta Principal', context: 'dfl', balance: 27227.78, is_archived: false },
      { id: 'acc-2', name: 'Banco Marketing', context: 'dfl', balance: 0, is_archived: false },
    ]
    const txs = [
      { id: 't1', context: 'dfl', type: 'expense' as const, amount: 419.4, date: '2026-12-10', status: 'done' as const, category_id: 'cat-op', account_id: 'acc-1', description: 'Despesa Alfa X99' },
      { id: 't2', context: 'dfl', type: 'expense' as const, amount: 210.2, date: '2026-12-12', status: 'done' as const, category_id: 'cat-op', account_id: 'acc-1', description: 'Despesa Beta X99' },
      { id: 't3', context: 'dfl', type: 'expense' as const, amount: 900.0, date: '2026-12-14', status: 'done' as const, category_id: 'cat-op', account_id: 'acc-1', description: 'Despesa Externa Sem Código' },
      { id: 't4', context: 'dfl', type: 'expense' as const, amount: 150.0, date: '2026-12-15', status: 'done' as const, category_id: 'cat-tr', account_id: 'acc-1', description: 'Corrida' },
      { id: 't5', context: 'dfl', type: 'expense' as const, amount: 80.0, date: '2026-12-16', status: 'done' as const, category_id: 'cat-lz', account_id: 'acc-1', description: 'Cinema' },
      { id: 't6', context: 'dfl', type: 'expense' as const, amount: 50.0, date: '2026-12-17', status: 'done' as const, category_id: 'cat-mk', account_id: 'acc-1', description: 'Anúncio' },
      // Unseen synthetic markers
      { id: 't7', context: 'dfl', type: 'expense' as const, amount: 777.0, date: '2026-12-18', status: 'done' as const, category_id: 'cat-op', account_id: 'acc-1', description: 'Projeto Sigma Z77' },
      { id: 't8', context: 'dfl', type: 'expense' as const, amount: 333.5, date: '2026-12-19', status: 'done' as const, category_id: 'cat-op', account_id: 'acc-1', description: 'Projeto Omega Z77' },
    ]
    const baseParams = {
      context: 'dfl' as const,
      transactions: txs as any[],
      categories,
      accounts,
      creditCards: [],
      creditInvoices: [],
      reference: REF_2026_12_30,
    }

    test('description exclusion works across natural phrasings ("sem contar a despesa Alfa", "exceto descrição Alfa", filler words)', () => {
      const variants = [
        'Qual foi a maior despesa com X99 em dezembro de 2026, sem contar a Alfa?',
        'Qual foi a maior despesa com X99 em dezembro de 2026, sem contar a despesa Alfa?',
        'Qual foi a maior despesa entre as que têm X99 em dezembro de 2026, sem contar a Alfa?',
        'Qual foi a maior despesa com X99 em dezembro de 2026, exceto descrição Alfa?',
        'Qual foi a maior despesa com X99 em dezembro de 2026, sem considerar o lançamento Alfa?',
      ]
      for (const q of variants) {
        const res = solveCertimLocalFallback(q, baseParams)
        expect(res).not.toBeNull()
        const text = [res!.title, ...res!.lines].join('\n')
        expect(text).toContain('210,20')
        expect(text).not.toMatch(/419,40/)
        expect(text).not.toMatch(/900,00/)
      }
    })

    test('unseen synthetic marker/description exclusion works with zero hardcode', () => {
      const res = solveCertimLocalFallback(
        'Qual foi a maior despesa com Z77 em dezembro de 2026, sem considerar Sigma?',
        baseParams
      )
      expect(res).not.toBeNull()
      const text = [res!.title, ...res!.lines].join('\n')
      expect(text).toContain('333,50')
      expect(text).not.toContain('777,00')
    })

    test('simple and double category exclusions NEVER re-include excluded categories on menor categoria', () => {
      const res = solveCertimLocalFallback(
        'Qual a menor categoria em dezembro de 2026, sem contar Marketing Digital e Lazer?',
        baseParams
      )
      expect(res).not.toBeNull()
      const text = [res!.title, ...res!.lines].join('\n')
      expect(text).toMatch(/Transporte/i)
      expect(text).toContain('150,00')
      expect(text).not.toMatch(/Menor categoria.*(?:Marketing Digital|Lazer)/i)

      const resNem = solveCertimLocalFallback(
        'Qual a menor categoria de despesas em dezembro de 2026, sem Marketing Digital nem Lazer?',
        baseParams
      )
      expect(resNem).not.toBeNull()
      const textNem = [resNem!.title, ...resNem!.lines].join('\n')
      expect(textNem).toMatch(/Transporte/i)
      expect(textNem).toContain('150,00')
      expect(textNem).not.toMatch(/Menor categoria.*(?:Marketing Digital|Lazer)/i)
    })

    test('exact full-name category wins over partial account collision', () => {
      const res = solveCertimLocalFallback(
        'Quanto gastei com Marketing Digital em dezembro de 2026?',
        baseParams
      )
      expect(res).not.toBeNull()
      const text = [res!.title, ...res!.lines].join('\n')
      expect(text).toContain('50,00')
      expect(text).not.toMatch(/ambígu|compatíveis/i)
    })
  })

  describe('Conversational continuity & corrections (R22 §5)', () => {
    const categories = [
      { id: 'cat-op', name: 'Operação', context: 'dfl', type: 'expense' },
      { id: 'cat-tr', name: 'Transporte', context: 'dfl', type: 'expense' },
      { id: 'cat-lz', name: 'Lazer', context: 'dfl', type: 'expense' },
    ]
    const txs = [
      { id: 't1', context: 'dfl', type: 'expense' as const, amount: 500, date: '2026-12-10', status: 'done' as const, category_id: 'cat-op', description: 'Fornecedor' },
      { id: 't2', context: 'dfl', type: 'expense' as const, amount: 120, date: '2026-12-11', status: 'done' as const, category_id: 'cat-tr', description: 'Corrida' },
      { id: 't3', context: 'dfl', type: 'expense' as const, amount: 80, date: '2026-12-12', status: 'done' as const, category_id: 'cat-lz', description: 'Lanche' },
      { id: 't4', context: 'dfl', type: 'expense' as const, amount: 300, date: '2026-11-10', status: 'done' as const, category_id: 'cat-op', description: 'Fornecedor Nov' },
    ]
    const baseParams = {
      context: 'dfl' as const,
      transactions: txs as any[],
      categories,
      accounts: [{ id: 'a1', name: 'Conta Principal', context: 'dfl', balance: 1000 }],
      creditCards: [],
      creditInvoices: [],
      reference: REF_2026_12_30,
    }

    test('follow-up "E a menor categoria?" preserves period and exclusion from prior turn', () => {
      const expanded = replayCertimContinuation(
        'E a menor categoria?',
        ['Quanto gastei em dezembro de 2026 sem contar Lazer?'],
        REF_2026_12_30,
        categories
      )
      const res = solveCertimLocalFallback(expanded, baseParams)
      expect(res).not.toBeNull()
      const text = [res!.title, ...res!.lines].join('\n')
      expect(text).toMatch(/Transporte/i)
      expect(text).toContain('120,00')
      expect(text).not.toMatch(/Menor categoria.*Lazer/i)
    })

    test('correction "Na verdade, sem exclusões" clears previous exclusion and restores lowest category', () => {
      const expanded = replayCertimContinuation(
        'Na verdade, sem exclusões',
        ['Qual a menor categoria em dezembro de 2026 sem contar Lazer?'],
        REF_2026_12_30,
        categories
      )
      const res = solveCertimLocalFallback(expanded, baseParams)
      expect(res).not.toBeNull()
      const text = [res!.title, ...res!.lines].join('\n')
      expect(text).toMatch(/Lazer/i)
      expect(text).toContain('80,00')
    })

    test('follow-up period change preserves active ranking and exclusions', () => {
      const expanded = replayCertimContinuation(
        'E em novembro de 2026?',
        ['Qual a maior categoria em dezembro de 2026 sem contar Lazer?'],
        REF_2026_12_30,
        categories
      )
      const res = solveCertimLocalFallback(expanded, baseParams)
      expect(res).not.toBeNull()
      const text = [res!.title, ...res!.lines].join('\n')
      expect(text).toMatch(/novembro de 2026/i)
      expect(text).toContain('300,00')
    })
  })
})
