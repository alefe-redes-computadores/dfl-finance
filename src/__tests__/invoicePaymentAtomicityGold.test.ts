/** @jest-environment node */
import 'fake-indexeddb/auto'
import { db } from '@/lib/db'
import { payCardInvoice } from '@/lib/cardOperations'

describe('FIN-14 real Dexie invoice payment atomicity & concurrency', () => {
  const userId = '5a9acbe1-6699-439b-9465-82184f95ae5f'
  const cardId = 'card-atom-1'
  const accountId = 'acc-atom-1'
  const txId = 'tx-card-atom-1'
  const invoiceId = 'inv-atom-1'
  const now = '2026-12-25T12:00:00.000Z'

  beforeEach(async () => {
    await db.accounts.clear()
    await db.credit_cards.clear()
    await db.credit_invoices.clear()
    await db.transactions.clear()
    await db.syncQueue.clear()

    await db.accounts.add({
      id: accountId,
      user_id: userId,
      name: 'Conta PJ',
      balance: 1000.37,
      context: 'dfl',
      type: 'checking',
      is_archived: false,
      created_at: now,
      updated_at: now,
      sync_status: 'synced',
    } as any)

    await db.credit_cards.add({
      id: cardId,
      user_id: userId,
      name: 'Cartão PJ',
      limit_amount: 2000,
      available_limit: 1699.97,
      closing_day: 20,
      due_day: 28,
      payment_account_id: accountId,
      context: 'dfl',
      created_at: now,
      updated_at: now,
      sync_status: 'synced',
    } as any)

    await db.credit_invoices.add({
      id: invoiceId,
      user_id: userId,
      credit_card_id: cardId,
      start_date: '2026-11-21',
      end_date: '2026-12-20',
      closing_date: '2026-12-20',
      due_date: '2026-12-28',
      total_amount: 300.03,
      paid_amount: 0,
      status: 'closed',
      context: 'dfl',
      created_at: now,
      updated_at: now,
      sync_status: 'synced',
    } as any)

    await db.transactions.add({
      id: txId,
      user_id: userId,
      credit_card_id: cardId,
      invoice_id: invoiceId,
      account_id: null,
      type: 'expense',
      amount: 300.03,
      description: 'Compra teste parcelada',
      date: '2026-12-10',
      status: 'pending',
      affects_balance: false,
      context: 'dfl',
      created_at: now,
      updated_at: now,
      sync_status: 'synced',
    } as any)
  })

  test('successive partial payments settle invoice in exact cents with zero double-debit', async () => {
    const p1 = await payCardInvoice({
      userId,
      cardId,
      accountId,
      transactionIds: [txId],
      paymentAmount: 100.0,
    })
    expect(p1.isPartial).toBe(true)
    expect(p1.totalPaid).toBe(100.0)
    expect(p1.remainingAmount).toBe(200.03)
    expect(p1.newAccountBalance).toBe(900.37)

    const p2 = await payCardInvoice({
      userId,
      cardId,
      accountId,
      transactionIds: [txId],
      paymentAmount: 100.0,
    })
    expect(p2.isPartial).toBe(true)
    expect(p2.remainingAmount).toBe(100.03)
    expect(p2.newAccountBalance).toBe(800.37)

    const p3 = await payCardInvoice({
      userId,
      cardId,
      accountId,
      transactionIds: [txId],
      paymentAmount: 100.03,
    })
    expect(p3.isPartial).toBe(false)
    expect(p3.remainingAmount).toBe(0)
    expect(p3.newAccountBalance).toBe(700.34)

    const acc = await db.accounts.get(accountId)
    const inv = await db.credit_invoices.get(invoiceId)
    const origTx = await db.transactions.get(txId)
    expect(acc?.balance).toBe(700.34)
    expect(inv?.status).toBe('paid')
    expect(inv?.paid_amount).toBe(300.03)
    expect(origTx?.status).toBe('done')
    expect(origTx?.affects_balance).toBe(true)
  })

  test('concurrent duplicate full payments debit the account only once', async () => {
    const results = await Promise.allSettled([
      payCardInvoice({ userId, cardId, accountId, transactionIds: [txId] }),
      payCardInvoice({ userId, cardId, accountId, transactionIds: [txId] }),
    ])
    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)

    const acc = await db.accounts.get(accountId)
    expect(acc?.balance).toBe(700.34)
  })

  test('overpayment rejects without mutating account balance or invoice', async () => {
    await expect(
      payCardInvoice({
        userId,
        cardId,
        accountId,
        transactionIds: [txId],
        paymentAmount: 300.04,
      })
    ).rejects.toThrow()

    const acc = await db.accounts.get(accountId)
    const inv = await db.credit_invoices.get(invoiceId)
    expect(acc?.balance).toBe(1000.37)
    expect(inv?.paid_amount).toBe(0)
    expect(inv?.status).toBe('closed')
  })
})
