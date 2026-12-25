import { isPaceExpense } from '@/lib/financePace'
import { isRealizedFinancialTransaction } from '@/lib/financialMetrics'
import { homeInboxSummary } from '@/lib/homeInboxSummary'
import { DEFAULT_USER_PREFERENCES } from '@/lib/userSettings'
import { answerFinancialQuestion360, interpretFinancialQuestion360 } from '@/lib/financialQuestion360'

describe('Terminal Engineering GOLD regressions (FIN-03, FIN-04, FIN-09, FIN-12)', () => {
  test('FIN-12: credit card purchase linked to invoice_id counts once in both Pace and Metrics', () => {
    const cardPurchase = {
      context: 'dfl' as const,
      type: 'expense' as const,
      amount: 100.01,
      status: 'pending' as const,
      affects_balance: false,
      date: '2026-12-24',
      credit_card_id: 'card-1',
      invoice_id: 'inv-1',
    }
    expect(isRealizedFinancialTransaction(cardPurchase)).toBe(true)
    expect(isPaceExpense(cardPurchase, 'dfl')).toBe(true)
  })

  test('FIN-12: invoice settlement without credit_card_id is excluded in both Pace and Metrics', () => {
    const invoicePayment = {
      context: 'dfl' as const,
      type: 'expense' as const,
      amount: 300.03,
      status: 'done' as const,
      affects_balance: true,
      date: '2026-12-25',
      credit_card_id: null,
      invoice_id: 'inv-1',
    }
    expect(isRealizedFinancialTransaction(invoicePayment)).toBe(false)
    expect(isPaceExpense(invoicePayment, 'dfl')).toBe(false)
  })

  test('FIN-03: homeInboxSummary never reports "Tudo em dia" when sync has pending items', () => {
    const summary = homeInboxSummary(0, 0, 15)
    expect(summary.title).not.toBe('Tudo em dia')
    expect(summary.title).toContain('15')
  })

  test('FIN-04: Certim answers "qual meu saldo?" locally in exact cents with account breakdown', () => {
    const q = interpretFinancialQuestion360('qual meu saldo?')
    expect(q?.kind).toBe('account-balance')
    const answer = answerFinancialQuestion360(
      q!,
      {
        accounts: [
          { id: 'a1', name: 'Conta PJ', balance: 1000.37, context: 'dfl' },
          { id: 'a2', name: 'Reserva PJ', balance: 500.11, context: 'dfl' },
          { id: 'a3', name: 'Pessoal', balance: 9999.99, context: 'personal' },
        ],
      },
      'dfl'
    )
    expect(answer.state).toBe('ready')
    expect(answer.total).toBe(1500.48)
    expect(answer.items?.map(i => i.id)).toEqual(['a1', 'a2'])
  })

  test('FIN-09: Gemini AI preference defaults to false (explicit consent required)', () => {
    expect(DEFAULT_USER_PREFERENCES.ai_enabled).toBe(false)
  })
})
