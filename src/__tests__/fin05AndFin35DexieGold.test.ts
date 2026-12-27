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

  test('R15 FIN-37/35/31-33: safeDate preserves civil dates, budgets exclude virtual goal reserves, and card exposure uses exact cents', async () => {
    const { safeDate, safeFormatDate } = await import('@/lib/safe')
    const { calculateBudgetMetrics } = await import('@/lib/budgetOperations')
    const { getCardOutstandingExposure } = await import('@/lib/cardOperations')

    // FIN-37: civil date strings must never shift back a day in Brazil (UTC-3)
    expect(safeDate('2026-12-26').getDate()).toBe(26)
    expect(safeFormatDate('2026-12-26', 'dd/MM/yyyy')).toBe('26/12/2026')
    expect(safeFormatDate('2027-01-01', 'dd/MM/yyyy')).toBe('01/01/2027')

    // FIN-35: budgets must ignore goal withdrawals, transfers, and invoice settlements
    const budgetMetrics = calculateBudgetMetrics({
      budget: { amount: 100, category_id: 'cat-1', period: 'monthly' },
      referenceDate: new Date(2026, 11, 26, 12, 0, 0),
      transactions: [
        { type: 'expense', status: 'done', date: '2026-12-10', amount: 30.1, category_id: 'cat-1', affects_balance: true },
        { type: 'expense', status: 'done', date: '2026-12-12', amount: 20.2, category_id: 'cat-1', credit_card_id: 'card-1', affects_balance: false },
        { type: 'expense', status: 'done', date: '2026-12-15', amount: 500, category_id: 'cat-1', goal_id: goalId, affects_balance: false },
        { type: 'expense', status: 'done', date: '2026-12-16', amount: 400, category_id: 'cat-1', invoice_id: 'inv-1', affects_balance: true },
        { type: 'expense', status: 'done', date: '2026-12-17', amount: 300, category_id: 'cat-1', transfer_group_id: 'tg-1', affects_balance: false },
      ],
    })
    expect(budgetMetrics.spent).toBe(50.3)
    expect(budgetMetrics.isOverBudget).toBe(false)

    // FIN-31-33: exact cents with zero floating-point drift
    const exposure = getCardOutstandingExposure({ id: 'card-1' }, [
      { credit_card_id: 'card-1', type: 'expense', affects_balance: false, amount: 10.1 },
      { credit_card_id: 'card-1', type: 'expense', affects_balance: false, amount: 20.2 },
    ])
    expect(exposure).toBe(30.3)
  })

  test('R15 closure FIN-04 & FIN-35: category aggregation, projection/category continuity, contextual correction, and zero goal-reserve contamination', async () => {
    const { initialCertimMemory, rememberCertimTurn, resolveCertimFollowUp } = await import('@/lib/certimConversation')
    const { interpretFinancialReadOnlyQuestion, answerFinancialReadOnlyQuestion } = await import('@/lib/financialReadOnlyQuestions')

    const refNow = new Date(2026, 11, 26, 12, 0, 0)
    const cats = [
      { id: 'c-food', name: 'Alimentação' },
      { id: 'c-fuel', name: 'Combustível' },
    ]
    const txs = [
      { id: 't1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-10', amount: 120.5, category_id: 'c-food' },
      { id: 't2', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-12', amount: 80.25, category_id: 'c-fuel' },
      // Virtual goal withdrawal — MUST NOT contaminate category or total expense aggregations
      { id: 't3', context: 'dfl', type: 'expense', status: 'done', affects_balance: false, goal_id: goalId, date: '2026-12-15', amount: 900, category_id: 'c-food' },
    ]

    // 1. Category aggregation (excluding virtual goal reserve)
    const qCat = interpretFinancialReadOnlyQuestion('quanto gastei com alimentação este mês', refNow)
    expect(qCat?.kind).toBe('category-expense')
    const aCat = answerFinancialReadOnlyQuestion(qCat!, txs as any, cats, 'dfl')
    expect(aCat.state).toBe('ready')
    expect(aCat.expense).toBe(120.5)

    const qTop = interpretFinancialReadOnlyQuestion('gastos por categoria este mês', refNow)
    expect(qTop?.kind).toBe('top-category')
    const aTop = answerFinancialReadOnlyQuestion(qTop!, txs as any, cats, 'dfl')
    expect(aTop.state).toBe('ready')
    expect(aTop.category).toBe('Alimentação')
    // GOLD-F10: top-category now returns full period expense total + itemized category breakdown
    expect(aTop.expense).toBe(200.75)
    expect(aTop.breakdown?.[0]?.name).toBe('Alimentação')
    expect(aTop.breakdown?.[0]?.amount).toBe(120.5)

    // 2. Category continuity across follow-ups and context switch
    let mem = rememberCertimTurn(initialCertimMemory('dfl'), 'quanto gastei com alimentação este mês', 'dfl')
    expect(mem.lastMetric).toBe('category')
    expect(mem.lastCategory).toBe('alimentacao')
    const prevCat = resolveCertimFollowUp(mem, 'e no mês passado?', 'dfl')
    expect(prevCat?.rewrittenQuery).toContain('alimentacao')
    expect(prevCat?.rewrittenQuery).toContain('mês passado')

    // 3. Projection continuity across context switch
    mem = rememberCertimTurn(initialCertimMemory('dfl'), 'projeção financeira este mês', 'dfl')
    expect(mem.lastMetric).toBe('projection')
    const projPersonal = resolveCertimFollowUp(mem, 'e no pessoal?', 'dfl')
    expect(projPersonal?.targetContext).toBe('personal')
    expect(projPersonal?.rewrittenQuery).toContain('projeção financeira')

    // 4. Contextual intent correction (metric + context)
    const fixIncome = resolveCertimFollowUp(mem, 'na verdade quero ver as receitas', 'dfl')
    expect(fixIncome?.rewrittenQuery).toContain('quanto recebi')
    const fixCat = resolveCertimFollowUp(mem, 'na verdade por categoria', 'dfl')
    expect(fixCat?.rewrittenQuery).toContain('onde eu mais gastei')
    const fixProj = resolveCertimFollowUp(fixCat!.memory, 'na verdade quero ver a projeção', 'dfl')
    expect(fixProj?.rewrittenQuery).toContain('projeção financeira')
    const fixCtx = resolveCertimFollowUp(fixProj!.memory, 'na verdade no pessoal', 'dfl')
    expect(fixCtx?.targetContext).toBe('personal')
    expect(fixCtx?.rewrittenQuery).toContain('projeção financeira')
  })

  test('FIN-04 unseen phrasings: multi-turn continuity, category isolation, month shift, intent corrections, and memory reset', async () => {
    const { initialCertimMemory, rememberCertimTurn, resolveCertimFollowUp } = await import('@/lib/certimConversation')
    const { interpretFinancialReadOnlyQuestion, answerFinancialReadOnlyQuestion } = await import('@/lib/financialReadOnlyQuestions')

    const refNow = new Date(2026, 11, 26, 12, 0, 0)
    const cats = [
      { id: 'c-trans', name: 'Transporte' },
      { id: 'c-health', name: 'Saúde' },
    ]
    const txs = [
      { id: 'u1', context: 'personal', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-08', amount: 45.75, category_id: 'c-trans' },
      { id: 'u2', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-08', amount: 999.0, category_id: 'c-trans' },
      { id: 'u3', context: 'personal', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-14', amount: 210.0, category_id: 'c-health' },
      { id: 'u4', context: 'personal', type: 'expense', status: 'done', affects_balance: false, goal_id: goalId, date: '2026-12-15', amount: 1500.0, category_id: 'c-health' },
    ]

    // Strict context isolation: personal query must NEVER include dfl R$ 999.00 nor virtual goal R$ 1500.00
    const qTrans = interpretFinancialReadOnlyQuestion('quanto gastei com transporte este mês', refNow)
    expect(qTrans?.kind).toBe('category-expense')
    const aTrans = answerFinancialReadOnlyQuestion(qTrans!, txs as any, cats, 'personal')
    expect(aTrans.expense).toBe(45.75)

    // Unseen multi-turn chain: category -> specific month -> correction to balance -> correction to enterprise -> reset
    let mem = rememberCertimTurn(initialCertimMemory('personal'), 'quanto gastei com transporte este mês', 'personal')
    const toMar = resolveCertimFollowUp(mem, 'e em março?', 'personal')
    expect(toMar?.rewrittenQuery).toContain('transporte')
    expect(toMar?.rewrittenQuery).toContain('marco')

    // Context guard: memory from 'personal' must not leak into 'dfl'
    expect(resolveCertimFollowUp(toMar!.memory, 'e no mês passado?', 'dfl')).toBeNull()

    const toBalance = resolveCertimFollowUp(toMar!.memory, 'na verdade quero saldo', 'personal')
    expect(toBalance?.rewrittenQuery).toBe('qual meu saldo')

    const toCompany = resolveCertimFollowUp(toBalance!.memory, 'na verdade na empresa', 'personal')
    expect(toCompany?.targetContext).toBe('dfl')

    const toInvoices = resolveCertimFollowUp(toCompany!.memory, 'na verdade faturas', 'dfl')
    expect(toInvoices?.rewrittenQuery).toBe('faturas em aberto')

    const cleared = resolveCertimFollowUp(toInvoices!.memory, 'esquecer conversa', 'dfl')
    expect(cleared?.memory.turns).toBe(0)
    expect(cleared?.memory.lastMetric).toBeNull()
  })

  test('GF01/GF02/GF06/GF07: card limit reconciles persisted invoices without 0% or double-count, Certim reads projection/category, trust signal has no contradiction, and dates render in pt-BR', async () => {
    const { getCardLimitSnapshot } = await import('@/lib/cardOperations')
    const { interpretFinancialReadOnlyQuestion } = await import('@/lib/financialReadOnlyQuestions')
    const { homeTrustSignal } = await import('@/lib/homeDecisionSnapshot')
    const { safeFormatDate } = await import('@/lib/safe')

    const refDate = new Date(2026, 11, 26, 12, 0, 0)

    // GF01 Scenario A: PJ card with persisted closed unpaid invoice of R$ 3.359,50 and NO loose transactions -> MUST NOT show 0%!
    const pjCard = { id: 'pj-card', name: 'PJ', limit_amount: 5000, closing_day: 20, due_day: 28 }
    const pjInvoices = [
      { id: 'pj-inv-1', credit_card_id: 'pj-card', closing_date: '2026-12-20', due_date: '2026-12-28', total_amount: 3359.5, paid_amount: 0, status: 'closed' },
    ]
    const pjSnap = getCardLimitSnapshot(pjCard, [], pjInvoices, refDate, refDate)
    expect(pjSnap.committedLimit).toBe(3359.5)
    expect(pjSnap.availableLimit).toBe(1640.5)
    expect(pjSnap.utilizationPercent).toBe(67.2)
    expect(pjSnap.isHighUtilization).toBe(false)

    // GF01 Scenario B: Card with matching invoice AND loose transactions -> ZERO double-counting!
    const b1083Txs = [
      { id: 'b-tx-1', credit_card_id: 'pj-card', invoice_id: 'pj-inv-1', type: 'expense', affects_balance: false, date: '2026-12-10', amount: 3359.5 },
    ]
    const noDouble = getCardLimitSnapshot(pjCard, b1083Txs, pjInvoices, refDate, refDate)
    expect(noDouble.committedLimit).toBe(3359.5)

    // GF01 Scenario C: Future January invoice tracked in futureExposure
    const janInvoice = [
      { id: 'pj-inv-jan', credit_card_id: 'pj-card', closing_date: '2027-01-20', due_date: '2027-01-28', total_amount: 1000, paid_amount: 0, status: 'open' },
    ]
    const withFuture = getCardLimitSnapshot(pjCard, [], [...pjInvoices, ...janInvoice], refDate, refDate)
    expect(withFuture.committedLimit).toBe(4359.5)
    expect(withFuture.futureExposure).toBe(1000)
    expect(withFuture.availableLimit).toBe(640.5)
    expect(withFuture.isHighUtilization).toBe(true)

    // GF01/GOLD-F09 Scenario D: Pending PJ installment with affects_balance=true MUST NOT produce false R$ 0,00
    const pjFutureInstallments = [
      { id: 'pj-jan-2', credit_card_id: 'pj-card', invoice_id: null, type: 'expense', status: 'pending', affects_balance: true, date: '2027-01-03', amount: 450 },
      { id: 'pj-feb-3', credit_card_id: 'pj-card', invoice_id: null, type: 'expense', status: 'pending', affects_balance: true, date: '2027-02-03', amount: 450 },
      { id: 'pj-settled', credit_card_id: 'pj-card', invoice_id: null, type: 'expense', status: 'done', affects_balance: true, date: '2026-12-02', amount: 99.9 },
    ]
    const futureSnap = getCardLimitSnapshot(pjCard, pjFutureInstallments, [], new Date(2027, 0, 15, 12), refDate)
    expect(futureSnap.currentInvoiceAmount).toBe(450)
    expect(futureSnap.futureExposure).toBe(450)
    expect(futureSnap.committedLimit).toBe(900)

    // GF02/GOLD-F10: natural projection and category phrasings resolve locally (never null)
    expect(interpretFinancialReadOnlyQuestion('quanto gastei por categoria este mês', refDate)?.kind).toBe('top-category')
    expect(interpretFinancialReadOnlyQuestion('quais meus gastos por categoria?', refDate)?.kind).toBe('top-category')
    // Upgraded from generic 'flow' to explicit 'projection' kind with linear methodology
    expect(interpretFinancialReadOnlyQuestion('projeção de fechamento do mês', refDate)?.kind).toBe('projection')
    expect(interpretFinancialReadOnlyQuestion('como vai fechar o mês?', refDate)?.kind).toBe('projection')

    // GF06: zero contradiction when online queue is empty with server ACK timestamp
    const trust = homeTrustSignal({
      isOnline: true,
      isSyncing: false,
      hasSyncFailure: false,
      pendingCount: 0,
      hasFinancialOutbox: false,
      isBalanceReconciling: false,
      balanceVerifiedAt: null,
      lastSuccessfulSyncAt: '2026-12-26T16:35:00Z',
    })
    expect(trust.label).toBe('Sincronização confirmada · conferindo saldo')
    expect(trust.tone).toBe('neutral')

    // GF07: Brazilian Portuguese month abbreviation (never "26 de Dec")
    expect(safeFormatDate('2026-12-26', "dd 'de' MMM")).toMatch(/26 de dez/i)
  })

  it('GOLD-F11 & GF02 dynamic categories: classifies review-required errors safely and resolves unseen named categories locally', () => {
    const { isReviewRequiredError, CONVERSATIONAL_SYNC_TABLES } = require('@/lib/atomicFinancialSync')
    const {
      interpretFinancialReadOnlyQuestion,
      answerFinancialReadOnlyQuestion,
    } = require('@/lib/financialReadOnlyQuestions')
    expect(CONVERSATIONAL_SYNC_TABLES.has('chat_history')).toBe(true)
    expect(CONVERSATIONAL_SYNC_TABLES.has('chat_sessions')).toBe(true)
    expect(CONVERSATIONAL_SYNC_TABLES.has('transactions')).toBe(false)
    expect(isReviewRequiredError('Registro da fila ausente ou sem proprietário válido.')).toBe(true)
    expect(isReviewRequiredError('DFL_REVIEW_REQUIRED: operação conversacional preservada')).toBe(true)
    expect(isReviewRequiredError('network timeout')).toBe(false)

    const refDate = new Date(2026, 11, 26, 12)
    const cats = [
      { id: 'c-tax', name: 'Impostos' },
      { id: 'c-energy', name: 'Energia Elétrica' },
    ]
    const txs = [
      { id: 't1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, category_id: 'c-tax', amount: 312.45, date: '2026-12-10' },
      { id: 't2', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, category_id: 'c-energy', amount: 189.9, date: '2026-12-12' },
    ]
    const q1 = interpretFinancialReadOnlyQuestion('quanto gastei na categoria Impostos este mês', refDate)
    expect(q1?.kind).toBe('category-expense')
    const a1 = answerFinancialReadOnlyQuestion(q1!, txs as any, cats, 'dfl', refDate)
    expect(a1.state).toBe('ready')
    expect(a1.category).toBe('Impostos')
    expect(a1.expense).toBe(312.45)

    const q2 = interpretFinancialReadOnlyQuestion('despesas de Impostos', refDate)
    expect(q2?.kind).toBe('category-expense')
    expect(answerFinancialReadOnlyQuestion(q2!, txs as any, cats, 'dfl', refDate).expense).toBe(312.45)

    const q3 = interpretFinancialReadOnlyQuestion('total em energia eletrica', refDate)
    expect(q3?.kind).toBe('category-expense')
    expect(answerFinancialReadOnlyQuestion(q3!, txs as any, cats, 'dfl', refDate).expense).toBe(189.9)
  })
})
