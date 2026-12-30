// src/lib/financialMetrics.ts
import { isCardExpenseSettled } from './cardSettlementState'
import {
  addMonths,
  endOfMonth,
  format,
  startOfMonth,
  subMonths,
} from 'date-fns'
import { ptBR } from 'date-fns/locale'

export type FinancialContext = 'dfl' | 'personal'

export interface FinancialTransactionLike {
  credit_card_id?: string | null
  invoice_id?: string | null
  transfer_group_id?: string | null
  id?: string
  context?: string | null
  type?: string | null
  amount?: number | null
  status?: string | null
  affects_balance?: boolean | null
  date?: string | null
  due_date?: string | null
  description?: string | null
  category_id?: string | null
  account_id?: string | null
  goal_id?: string | null
}

export interface FinancialFlowSummary {
  income: number
  expense: number
  balance: number
  count: number
}

export interface FinancialPeriodRange {
  start: string
  end: string
}

export interface FinancialAccountLike {
  id?: string
  context?: string | null
  balance?: number | null
  is_archived?: boolean | null
}

export interface FinancialCategoryLike {
  id?: string
  name?: string | null
  color?: string | null
}

/** Shared economic recognition; independent of civil time and invoice payment. */
function financialRecognition(tx: FinancialTransactionLike) {
  const cardPurchase = Boolean(tx.credit_card_id && tx.type === 'expense')
  const economic = !tx.transfer_group_id && tx.type !== 'transfer' && !tx.goal_id &&
    !(tx.invoice_id && !tx.credit_card_id) && (tx.type === 'income' || isExpenseTransaction(tx))
  const cashEffect = tx.status === 'done' && tx.affects_balance !== false && !cardPurchase
  const recognized = economic && (cardPurchase ? tx.status === 'done' || tx.status === 'pending' : cashEffect)
  return {economic, cardPurchase, cashEffect, recognized}
}

/** R22 — Autoridade temporal canônica compartilhada (datas civis ISO yyyy-MM-dd). */
export type TemporalObligationStatus = 'paid' | 'overdue' | 'due_today' | 'forming' | 'future' | 'pending' | 'no_date'

export function formatCivilDateBR(value: unknown): string {
  const iso = String(value || '').slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('/') : ''
}

export function classifyTemporalStatus(params: {
  dueDate?: unknown
  settled?: boolean
  pending?: boolean
  today: string
  forming?: boolean
}): TemporalObligationStatus {
  if (params.settled) return 'paid'
  const iso = String(params.dueDate || '').slice(0, 10)
  const validDue = /^\d{4}-\d{2}-\d{2}$/.test(iso)
  if (!params.pending && !validDue) return 'no_date'
  if (!validDue) return params.forming ? 'forming' : 'pending'
  if (iso < params.today) return 'overdue'
  if (iso === params.today) return 'due_today'
  return params.forming ? 'forming' : 'future'
}

/** Financial state is explicit: a due date is not a settlement event. */
export function getFinancialTransactionState(tx: FinancialTransactionLike, options: { today?: string; paidInvoiceIds?: Set<string>; invoices?: readonly {id?: string; context?: string|null; credit_card_id?: string|null; due_date?: string|null; status?: string|null}[] } = {}) {
  const today = options.today || (tx.status === 'pending' || tx.credit_card_id ? format(new Date(), 'yyyy-MM-dd') : '')
  const invoice = tx.invoice_id ? options.invoices?.find(i=>i.id===tx.invoice_id&&(!i.context||i.context===tx.context)&&(!tx.credit_card_id||!i.credit_card_id||i.credit_card_id===tx.credit_card_id)) : undefined
  const date = String(invoice?.due_date || tx.due_date || (tx.credit_card_id ? '' : tx.date) || '').slice(0, 10)
  const { economic, cardPurchase, cashEffect, recognized } = financialRecognition(tx)
  const settled = cardPurchase ? invoice?.status==='paid' || isCardExpenseSettled(tx, options.invoices === undefined ? options.paidInvoiceIds : undefined) : tx.status === 'done' && tx.affects_balance !== false
  const pending = !settled && (tx.status === 'pending' || (cardPurchase && tx.status === 'done'))
  const temporalStatus = classifyTemporalStatus({ dueDate: date, settled, pending, today })
  return { economic, cardPurchase, cashEffect, settled, pending, recognized, dueDate:date, obligationComponent: cardPurchase || Boolean(invoice),
    overdue: temporalStatus === 'overdue',
    dueToday: temporalStatus === 'due_today',
    future: temporalStatus === 'future' || temporalStatus === 'forming',
    scheduled: pending && Boolean(date) && date >= today,
    temporalStatus,
    // Contradictory legacy flags are visible for review, not an instruction to change funds.
    ambiguousCash: tx.status === 'pending' && tx.affects_balance === true && !cardPurchase }
}

/** Historical GOLD name: this predicate is competence, NOT cash settlement. */
export function isRealizedFinancialTransaction(transaction: FinancialTransactionLike) {
  return Boolean(transaction && financialRecognition(transaction).recognized)
}

/** Changing a due date must never turn an unpaid record into a paid one. */
export function settlementAfterDateChange(isPaid: boolean, date: string, today: string) {
  return isPaid && date <= today
}

export function isExpenseTransaction(
  transaction: FinancialTransactionLike
) {
  return (
    transaction.type === 'expense' ||
    transaction.type === 'sangria'
  )
}

export function filterRealizedFinancialTransactions(
  transactions: FinancialTransactionLike[],
  options: {
    context?: FinancialContext
    start?: string
    end?: string
    accountId?: string | null
    categoryId?: string | null
  } = {}
) {
  const {
    context,
    start,
    end,
    accountId,
    categoryId,
  } = options

  return transactions.filter((transaction) => {
    if (!isRealizedFinancialTransaction(transaction)) {
      return false
    }

    if (
      context &&
      transaction.context !== context
    ) {
      return false
    }

    if (
      start &&
      (!transaction.date ||
        transaction.date < start)
    ) {
      return false
    }

    if (
      end &&
      (!transaction.date ||
        transaction.date > end)
    ) {
      return false
    }

    if (
      accountId &&
      transaction.account_id !== accountId
    ) {
      return false
    }

    if (
      categoryId &&
      transaction.category_id !== categoryId
    ) {
      return false
    }

    return true
  })
}

/** Separate recorded competence from payment state; pending card purchases
 * are recognized in competence but must never be described as settled. */
export function getFinancialStateBreakdown(
  transactions: readonly FinancialTransactionLike[],
  options: { context?: FinancialContext; start?: string; end?: string; categoryId?: string; paidInvoiceIds?: Set<string>; today?: string; invoices?: NonNullable<Parameters<typeof getFinancialTransactionState>[1]>['invoices'] } = {},
) {
  const seen = new Set<string>()
  const rows: FinancialTransactionLike[] = []
  const keys = ['competence','realized','pending','overdue','scheduled','ambiguousCash'] as const
  type Bucket = { rows: FinancialTransactionLike[]; count: number; income: number; expense: number }
  const emptyBucket = (): Bucket => ({rows:[],count:0,income:0,expense:0})
  const buckets = {competence:emptyBucket(),realized:emptyBucket(),pending:emptyBucket(),overdue:emptyBucket(),scheduled:emptyBucket(),ambiguousCash:emptyBucket()}
  // One clock and one evaluation per eligible record; sums remain integer cents.
  const stateOptions = {...options,today:options.today || format(new Date(),'yyyy-MM-dd')}
  function add(bucket: Bucket, tx: FinancialTransactionLike, cents: number) {
    bucket.rows.push(tx)
    bucket.count++
    if(tx.type==='income')bucket.income+=cents
    else if(isExpenseTransaction(tx))bucket.expense+=cents
  }
  for(const tx of transactions) {
    if (!tx || (options.context && tx.context !== options.context) ||
        (options.start && (!tx.date || tx.date < options.start)) ||
        (options.end && (!tx.date || tx.date > options.end)) ||
        (options.categoryId && tx.category_id !== options.categoryId) ||
        tx.transfer_group_id || tx.type === 'transfer' || tx.goal_id ||
        (tx.invoice_id && !tx.credit_card_id) ||
        !(tx.type === 'income' || isExpenseTransaction(tx))) continue
    if (tx.id && seen.has(tx.id)) continue
    const state = getFinancialTransactionState(tx,stateOptions)
    if (!state.pending && !state.recognized && !state.settled) continue
    if (tx.id) seen.add(tx.id)
    rows.push(tx)
    const cents=Math.round((Number(tx.amount)||0)*100)
    if(state.recognized)add(buckets.competence,tx,cents)
    if(state.settled)add(buckets.realized,tx,cents)
    if(state.pending)add(buckets.pending,tx,cents)
    if(state.overdue)add(buckets.overdue,tx,cents)
    if(state.scheduled)add(buckets.scheduled,tx,cents)
    if(state.ambiguousCash)add(buckets.ambiguousCash,tx,cents)
  }
  for(const key of keys){buckets[key].income/=100;buckets[key].expense/=100}
  return {...buckets,rows}
}

export function getFinancialFlowSummary(
  transactions: FinancialTransactionLike[]
): FinancialFlowSummary {
  const realized =
    transactions.filter(
      isRealizedFinancialTransaction
    )

  const income = sumIncome(realized)
  const expense = sumExpense(realized)

  return {
    income,
    expense,
    balance: income - expense,
    count: realized.length,
  }
}

export function getFinancialFlowForRange(
  transactions: FinancialTransactionLike[],
  range: FinancialPeriodRange,
  options: {
    context?: FinancialContext
    accountId?: string | null
    categoryId?: string | null
  } = {}
): FinancialFlowSummary {
  return getFinancialFlowSummary(
    filterRealizedFinancialTransactions(
      transactions,
      {
        ...options,
        start: range.start,
        end: range.end,
      }
    )
  )
}

export function sumIncome(
  transactions: FinancialTransactionLike[]
) {
  return transactions
    .filter(
      (transaction) =>
        isRealizedFinancialTransaction(transaction) &&
        transaction.type === 'income'
    )
    .reduce(
      (sum, transaction) =>
        sum + (Number(transaction.amount) || 0),
      0
    )
}

export function sumExpense(
  transactions: FinancialTransactionLike[]
) {
  return transactions
    .filter(
      (transaction) =>
        isRealizedFinancialTransaction(transaction) &&
        isExpenseTransaction(transaction)
    )
    .reduce(
      (sum, transaction) =>
        sum + (Number(transaction.amount) || 0),
      0
    )
}

export function getContextBalance(
  accounts: FinancialAccountLike[],
  context?: FinancialContext
) {
  return accounts
    .filter(
      (account) =>
        !account.is_archived &&
        (!context || account.context === context)
    )
    .reduce(
      (sum, account) =>
        sum + (Number(account.balance) || 0),
      0
    )
}

/** A recorded balance is not proof of a clean ledger. Never silently reverse
 * historic ambiguous movements; the account and pending record remain intact. */
export function getAccountBalanceEvidence(accounts: readonly FinancialAccountLike[], transactions: readonly FinancialTransactionLike[], context: FinancialContext) {
  const active = accounts.filter(a => !a.is_archived && a.context === context)
  const ids = new Set(active.map(a => a.id))
  const ambiguous = transactions.filter(tx => tx.context === context && !!tx.account_id && ids.has(tx.account_id) && getFinancialTransactionState(tx).ambiguousCash)
  return { recorded: Math.round(getContextBalance([...active], context)*100)/100, ambiguous, reconciled: ambiguous.length === 0 }
}

export function getMonthRange(date: Date) {
  return {
    start: format(startOfMonth(date), 'yyyy-MM-dd'),
    end: format(endOfMonth(date), 'yyyy-MM-dd'),
  }
}

export function filterTransactionsByMonth(
  transactions: FinancialTransactionLike[],
  date: Date,
  context?: FinancialContext
) {
  const { start, end } = getMonthRange(date)

  return transactions.filter(
    (transaction) =>
      transaction.date &&
      transaction.date >= start &&
      transaction.date <= end &&
      (!context || transaction.context === context) &&
      isRealizedFinancialTransaction(transaction)
  )
}

export function getMonthlyFlow(
  transactions: FinancialTransactionLike[],
  date: Date,
  context?: FinancialContext
) {
  const monthTransactions = filterTransactionsByMonth(
    transactions,
    date,
    context
  )

  return getFinancialFlowSummary(
    monthTransactions
  )
}

export function getHistoricalMonthlyAverages(
  transactions: FinancialTransactionLike[],
  referenceDate: Date,
  months = 6,
  context?: FinancialContext
) {
  const samples = Array.from(
    { length: Math.max(0, months) },
    (_, index) => {
      const monthTransactions = filterTransactionsByMonth(
        transactions,
        subMonths(referenceDate, index + 1),
        context
      )

      if (monthTransactions.length === 0) return null

      const income = sumIncome(monthTransactions)
      const expense = sumExpense(monthTransactions)

      return {
        income,
        expense,
        net: income - expense,
      }
    }
  ).filter((sample): sample is { income: number; expense: number; net: number } => sample !== null)

  if (samples.length === 0) {
    return {
      averageIncome: 0,
      averageExpense: 0,
      averageNet: 0,
      monthsUsed: 0,
    }
  }

  const averageIncome = samples.reduce((sum, sample) => sum + sample.income, 0) / samples.length
  const averageExpense = samples.reduce((sum, sample) => sum + sample.expense, 0) / samples.length
  const averageNet = samples.reduce((sum, sample) => sum + sample.net, 0) / samples.length

  return {
    averageIncome,
    averageExpense,
    averageNet,
    monthsUsed: samples.length,
  }
}

export function buildMonthlyProjection({
  currentBalance,
  averageIncome,
  averageExpense,
  referenceDate,
  months = 12,
}: {
  currentBalance: number
  averageIncome: number
  averageExpense: number
  referenceDate: Date
  months?: number
}) {
  return Array.from({ length: months + 1 }, (_, index) => {
    if (index === 0) {
      return {
        name: 'HOJE',
        otimista: currentBalance,
        realista: currentBalance,
        pessimista: currentBalance,
      }
    }

    const monthDate = addMonths(referenceDate, index)
    const name = format(monthDate, 'MMM', {
      locale: ptBR,
    }).toUpperCase()

    const optimisticNet =
      averageIncome * 1.1 - averageExpense * 0.9

    const realisticNet =
      averageIncome - averageExpense

    const pessimisticNet =
      averageIncome * 0.9 - averageExpense * 1.2

    return {
      name,
      otimista:
        currentBalance + optimisticNet * index,
      realista:
        currentBalance + realisticNet * index,
      pessimista:
        currentBalance + pessimisticNet * index,
    }
  })
}

export function buildDailyProjection({
  currentBalance,
  averageIncome,
  averageExpense,
  referenceDate,
  days = 30,
}: {
  currentBalance: number
  averageIncome: number
  averageExpense: number
  referenceDate: Date
  days?: number
}) {
  const dailyNet =
    (averageIncome - averageExpense) / 30

  return Array.from({ length: days + 1 }, (_, index) => {
    const date = new Date(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate() + index
    )

    return {
      projection_date: format(date, 'yyyy-MM-dd'),
      projected_balance:
        currentBalance + dailyNet * index,
    }
  })
}

export function buildCategoryDistribution(
  transactions: FinancialTransactionLike[],
  categories: FinancialCategoryLike[],
  date: Date,
  context: FinancialContext
) {
  const categoryById = new Map(
    categories.map((category) => [
      category.id,
      category,
    ])
  )

  const map = new Map<
    string,
    {
      name: string
      value: number
      color: string
    }
  >()

  filterTransactionsByMonth(
    transactions,
    date,
    context
  )
    .filter(isExpenseTransaction)
    .forEach((transaction) => {
      const category = categoryById.get(
        transaction.category_id ?? ''
      )

      const name =
        category?.name || 'Geral'

      const color =
        category?.color || '#64748b'

      const current = map.get(name) || {
        name,
        value: 0,
        color,
      }

      current.value +=
        Number(transaction.amount) || 0

      map.set(name, current)
    })

  return Array.from(map.values()).sort(
    (a, b) => b.value - a.value
  )
}
