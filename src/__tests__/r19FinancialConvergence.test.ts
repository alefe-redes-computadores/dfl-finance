import { homeInboxSummary } from '@/lib/homeInboxSummary'
import { buildMonthlyCashProjection } from '@/lib/financialProjection'
import {
  replayCertimContinuation,
  solveCertimLocalFallback,
} from '@/lib/financialReadOnlyQuestions'

describe('R19 Financial Convergence (M02 / M03 / M04 / M05)', () => {
  const ref = new Date(2026, 11, 29, 12, 0, 0) // 2026-12-29

  it('M02/M05: homeInboxSummary never reports "Tudo em dia" with overdue or open future obligations', () => {
    const overdueOne = homeInboxSummary(0, 0, 0, { overdueCount: 1 })
    expect(overdueOne.title).toBe('1 vencida')
    expect(overdueOne.detail).toContain('1 obrigação em atraso')
    expect(overdueOne.title).not.toBe('Tudo em dia')

    const overdueMany = homeInboxSummary(0, 0, 0, { overdueCount: 3 })
    expect(overdueMany.title).toBe('3 vencidas')
    expect(overdueMany.detail).toContain('3 obrigações em atraso')

    const futureOnly = homeInboxSummary(0, 0, 0, {
      overdueCount: 0,
      openInvoiceTotal: 1150,
      upcomingObligationsTotal: 1269.9,
    })
    expect(futureOnly.title).toBe('Sem atrasos hoje')
    expect(futureOnly.detail).toContain('futuros em aberto')
    expect(futureOnly.title).not.toBe('Tudo em dia')

    const clean = homeInboxSummary(0, 0, 0, {
      overdueCount: 0,
      openInvoiceTotal: 0,
      upcomingObligationsTotal: 0,
    })
    expect(clean.title).toBe('Tudo em dia')
  })

  it('M03: monthly cash projection and Certim jan/2027 projection reconcile to the exact cent', () => {
    const accounts = [
      { id: 'acc-1', name: 'Conta Pessoal Corrente', context: 'personal', balance: 4280.4, is_archived: false },
      { id: 'acc-2', name: 'Reserva Emergência', context: 'personal', balance: 12500.0, is_archived: false },
    ]
    const transactions = [
      {
        id: 'tx-inc',
        context: 'personal',
        type: 'income',
        description: 'Pró-labore Mensal',
        amount: 4500,
        status: 'done',
        affects_balance: true,
        date: '2026-12-05',
        category_id: 'cat-inc',
        account_id: 'acc-1',
      },
      {
        id: 'tx-rent',
        context: 'personal',
        type: 'expense',
        description: 'Aluguel Residencial',
        amount: 1450,
        status: 'done',
        affects_balance: true,
        date: '2026-12-10',
        category_id: 'cat-home',
        account_id: 'acc-1',
      },
      {
        id: 'tx-card',
        context: 'personal',
        type: 'expense',
        description: 'Supermercado Mensal',
        amount: 640,
        status: 'pending',
        affects_balance: true,
        date: '2026-12-15',
        due_date: '2027-01-17',
        credit_card_id: 'card-1',
        invoice_id: 'inv-1',
        category_id: 'cat-food',
      },
    ]
    const categories = [
      { id: 'cat-home', name: 'Moradia' },
      { id: 'cat-food', name: 'Alimentação' },
      { id: 'cat-inc', name: 'Renda' },
    ]
    const creditCards = [
      { id: 'card-1', name: 'Cartão Pessoal', context: 'personal', closing_day: 10, due_day: 17, limit_amount: 6000 },
    ]
    const creditInvoices = [
      {
        id: 'inv-1',
        credit_card_id: 'card-1',
        context: 'personal',
        closing_date: '2027-01-10',
        due_date: '2027-01-17',
        total_amount: 1150,
        paid_amount: 0,
        status: 'open',
      },
    ]
    const commitments = {
      subscriptions: [
        {
          id: 'sub-1',
          context: 'personal',
          name: 'Internet Residencial',
          amount: 119.9,
          due_day: 10,
          next_due_date: '2027-01-10',
          status: 'active',
        },
      ],
    }

    const model = buildMonthlyCashProjection(
      {
        context: 'personal',
        now: ref,
        accounts: accounts as any,
        transactions: transactions as any,
        categories: categories as any,
        creditCards: creditCards as any,
        creditInvoices: creditInvoices as any,
        subscriptions: commitments.subscriptions as any,
      },
      2
    )

    for (const point of model.points) {
      const opening = Math.round(point.openingBalance * 100)
      const income = Math.round(point.income * 100)
      const expense = Math.round(point.expense * 100)
      const closing = Math.round(point.balance * 100)
      expect(opening + income - expense).toBe(closing)
    }

    const janAnswer = solveCertimLocalFallback('qual a projeção para janeiro de 2027?', {
      context: 'personal',
      transactions: transactions as any,
      categories,
      accounts,
      creditCards,
      creditInvoices,
      commitments,
      reference: ref,
    })
    expect(janAnswer).not.toBeNull()
    const joined = [janAnswer?.title, ...(janAnswer?.lines || [])].join('\n')
    expect(joined).toContain('Saldo atual (hoje)')
    expect(joined).toContain('Saldo projetado ao início de janeiro de 2027')
    expect(joined).toContain('Reconciliação:')
    expect(joined).toContain('1.150,00')
  })

  it('M04: Certim keeps exclusions across superlative follow-ups, handles corrections, and splits compound connectors', () => {
    const categories = [
      { id: 'c1', name: 'Moradia' },
      { id: 'c2', name: 'Alimentação' },
      { id: 'c3', name: 'Transporte' },
    ]
    const expanded = replayCertimContinuation(
      'qual a maior categoria?',
      ['despesas de dezembro de 2026 exceto Moradia'],
      ref,
      categories
    )
    expect(expanded.toLowerCase()).toContain('moradia')
    expect(expanded.toLowerCase()).toContain('exceto')
    expect(expanded).toContain('12/2026')

    const corrected = replayCertimContinuation(
      'mude para fevereiro de 2027',
      ['projeção para janeiro de 2027'],
      ref
    )
    expect(corrected.toLowerCase()).toBe('projecao em 02/2027')

    const compound = solveCertimLocalFallback('qual meu saldo junto com minhas faturas em aberto?', {
      context: 'personal',
      transactions: [],
      categories,
      accounts: [{ id: 'a1', name: 'Conta', context: 'personal', balance: 1000, is_archived: false }],
      creditCards: [{ id: 'card-1', name: 'Visa', context: 'personal', closing_day: 10, due_day: 17, limit_amount: 5000 }],
      creditInvoices: [{ id: 'inv-1', credit_card_id: 'card-1', context: 'personal', closing_date: '2026-12-10', due_date: '2026-12-17', total_amount: 300, paid_amount: 0, status: 'open' }],
      reference: ref,
    })
    expect(compound).not.toBeNull()
    const text = [compound?.title, ...(compound?.lines || [])].join(' ')
    expect(text).toContain('1.000,00')
    expect(text).toContain('300,00')
  })
})
