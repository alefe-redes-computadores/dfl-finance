/** @jest-environment node */
import 'fake-indexeddb/auto'
import { db } from '@/lib/db'
import { isRealizedFinancialTransaction } from '@/lib/financialMetrics'

describe('FIN-35 & FIN-05 real Dexie lifecycle integrity', () => {
  const userId = '5a9acbe1-6699-439b-9465-82184f95ae5f'
  const goalId = 'goal-dexie-1'
  const accId = 'acc-dexie-1'
  const now = '2026-12-26T00:00:00.000Z'

  beforeEach(async () => {
    await db.accounts.clear()
    await db.goals.clear()
    await db.transactions.clear()

    await db.accounts.add({
      id: accId,
      user_id: userId,
      name: 'Conta Teste',
      balance: 1000,
      context: 'dfl',
      type: 'checking',
      is_archived: false,
      created_at: now,
      updated_at: now,
      sync_status: 'synced',
    } as any)

    await db.goals.add({
      id: goalId,
      user_id: userId,
      name: 'Reserva Teste',
      context: 'dfl',
      target_amount: 500,
      saved_amount: 0,
      status: 'active',
      created_at: now,
      updated_at: now,
      sync_status: 'synced',
    } as any)
  })

  test('FIN-35: goal deposits and partial/full withdrawals track exact cents without affecting cash or revenue/expense', async () => {
    await db.transactions.bulkAdd([
      {
        id: 'g-dep-1',
        user_id: userId,
        context: 'dfl',
        type: 'income',
        amount: 200.55,
        description: 'Contribuição meta',
        date: '2026-12-26',
        status: 'done',
        affects_balance: false,
        goal_id: goalId,
        created_at: now,
        updated_at: now,
        sync_status: 'synced',
      } as any,
      {
        id: 'g-wdr-1',
        user_id: userId,
        context: 'dfl',
        type: 'expense',
        amount: 50.22,
        description: 'Retirada parcial meta',
        date: '2026-12-26',
        status: 'done',
        affects_balance: false,
        goal_id: goalId,
        created_at: now,
        updated_at: now,
        sync_status: 'synced',
      } as any,
    ])

    const goalTxs = await db.transactions.filter((tx: any) => tx.goal_id === goalId).toArray()
    expect(goalTxs).toHaveLength(2)

    const savedCents = goalTxs.reduce((sum, tx: any) => {
      const c = Math.round(Number(tx.amount) * 100)
      return tx.type === 'income' ? sum + c : sum - c
    }, 0)
    expect(savedCents / 100).toBe(150.33)

    // Neither deposit nor withdrawal counts as realized revenue/expense
    for (const tx of goalTxs) {
      expect(isRealizedFinancialTransaction(tx as any)).toBe(false)
    }

    // Account cash balance remains strictly untouched
    const acc = await db.accounts.get(accId)
    expect(acc?.balance).toBe(1000)

    // Full remaining withdrawal settles virtual reserve to exactly 0.00
    await db.transactions.add({
      id: 'g-wdr-2',
      user_id: userId,
      context: 'dfl',
      type: 'expense',
      amount: 150.33,
      description: 'Retirada final meta',
      date: '2026-12-26',
      status: 'done',
      affects_balance: false,
      goal_id: goalId,
      created_at: now,
      updated_at: now,
      sync_status: 'synced',
    } as any)

    const afterFull = await db.transactions.filter((tx: any) => tx.goal_id === goalId).toArray()
    const remainingCents = afterFull.reduce((sum, tx: any) => {
      const c = Math.round(Number(tx.amount) * 100)
      return tx.type === 'income' ? sum + c : sum - c
    }, 0)
    expect(remainingCents).toBe(0)
  })

  test('FIN-05: deleting a single transaction removes only the target record and preserves unrelated entries', async () => {
    await db.transactions.bulkAdd([
      {
        id: 'tx-keep',
        user_id: userId,
        context: 'dfl',
        type: 'expense',
        amount: 42.1,
        description: 'Manter',
        date: '2026-12-26',
        status: 'done',
        affects_balance: true,
        account_id: accId,
        created_at: now,
        updated_at: now,
        sync_status: 'synced',
      } as any,
      {
        id: 'tx-del',
        user_id: userId,
        context: 'dfl',
        type: 'expense',
        amount: 19.99,
        description: 'Excluir',
        date: '2026-12-26',
        status: 'done',
        affects_balance: true,
        account_id: accId,
        created_at: now,
        updated_at: now,
        sync_status: 'synced',
      } as any,
    ])

    await db.transactions.delete('tx-del')
    expect(await db.transactions.get('tx-del')).toBeUndefined()
    expect((await db.transactions.get('tx-keep'))?.description).toBe('Manter')
    expect(await db.transactions.count()).toBe(1)
  })

  test('FIN-28/32/33: getCardCycleFinancialSnapshot reconciles persisted closed and paid invoices identically', async () => {
    const { getCardCycleFinancialSnapshot } = await import('@/lib/cardOperations')
    const card = {
      id: 'card-pj-1',
      name: 'Cartão PJ Compras',
      closing_day: 20,
      due_day: 28,
      credit_limit: 10000,
    }
    const refDate = new Date(2026, 11, 26, 12, 0, 0)
    const cycleInfo = getCardCycleFinancialSnapshot(card, [], [], refDate, refDate)

    // Closed unpaid invoice persisted remotely must be reflected in openAmount & displayAmount
    const unpaidInvoice = {
      id: 'inv-1',
      credit_card_id: card.id,
      closing_date: cycleInfo.billingCycle.closingDate,
      due_date: cycleInfo.billingCycle.dueDate,
      total_amount: 3359.5,
      paid_amount: 0,
      status: 'closed',
    }
    const snapUnpaid = getCardCycleFinancialSnapshot(card, [], [unpaidInvoice], refDate, refDate)
    expect(snapUnpaid.openAmount).toBe(3359.5)
    expect(snapUnpaid.displayAmount).toBe(3359.5)
    expect(snapUnpaid.status).toBe('open')

    // Paid invoice must yield openAmount === 0 so Home never counts it as pending
    const paidInvoice = { ...unpaidInvoice, paid_amount: 3359.5, status: 'paid' }
    const snapPaid = getCardCycleFinancialSnapshot(card, [], [paidInvoice], refDate, refDate)
    expect(snapPaid.openAmount).toBe(0)
    expect(snapPaid.status).toBe('paid')
  })

  test('FIN-35/36/04: pace excludes goal reserves, mock conciliation uses local civil YYYY-MM-DD, and Certim resolves context/navigation intents', async () => {
    const { isPaceExpense } = await import('@/lib/financePace')
    const { generateMockTransactions } = await import('@/lib/conciliationUtils')
    const { resolveCertimNavigationIntent } = await import('@/lib/certimConversation')

    // Goal reserve expense must never count as economic expense in Pace
    expect(
      isPaceExpense(
        {
          id: 'g-tx-1',
          context: 'dfl',
          date: '2026-12-26',
          amount: 100,
          type: 'expense',
          status: 'done',
          affects_balance: false,
          goal_id: goalId,
        } as any,
        'dfl'
      )
    ).toBe(false)

    // Civil dates strictly match YYYY-MM-DD
    const suggestions = generateMockTransactions(5)
    for (const s of suggestions) {
      expect(s.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }

    // Certim navigation intent resolves Cards/Goals/Accounts cleanly
    expect(resolveCertimNavigationIntent('abrir cartões')?.href).toBe('/cards')
    expect(resolveCertimNavigationIntent('ir para metas')?.href).toBe('/goals')
  })
})

