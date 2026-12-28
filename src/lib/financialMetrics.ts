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

export function isRealizedFinancialTransaction(
  transaction: FinancialTransactionLike
) {
  if (!transaction) return false
  if (transaction.transfer_group_id || transaction.type === 'transfer' || transaction.goal_id) return false
  // Purchase recognizes expense; invoice settlement moves cash only.
  if (transaction.credit_card_id && transaction.type === 'expense') return ['done','pending'].includes(String(transaction.status))
  if (transaction.invoice_id && !transaction.credit_card_id) return false
  if (transaction.status !== 'done' || transaction.affects_balance === false) return false

  return (
    transaction.type === 'income' ||
    transaction.type === 'expense' ||
    transaction.type === 'sangria'
  )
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
  options: { context?: FinancialContext; start?: string; end?: string; categoryId?: string; paidInvoiceIds?: Set<string> } = {},
) {
  const seen = new Set<string>()
  const rows = transactions.filter(tx => {
    if (!tx || (options.context && tx.context !== options.context) ||
        (options.start && (!tx.date || tx.date < options.start)) ||
        (options.end && (!tx.date || tx.date > options.end)) ||
        (options.categoryId && tx.category_id !== options.categoryId) ||
        tx.transfer_group_id || tx.type === 'transfer' || tx.goal_id ||
        (tx.invoice_id && !tx.credit_card_id) ||
        !(tx.type === 'income' || isExpenseTransaction(tx))) return false
    if (tx.status !== 'pending' && !isRealizedFinancialTransaction(tx)) return false
    if (tx.id && seen.has(tx.id)) return false
    if (tx.id) seen.add(tx.id)
    return true
  })
  const summarize = (items: FinancialTransactionLike[]) => {
    const cents = (predicate: (tx: FinancialTransactionLike) => boolean) =>
      items.filter(predicate).reduce((total, tx) => total + Math.round((Number(tx.amount) || 0) * 100), 0) / 100
    return { rows: items, count: items.length, income: cents(tx => tx.type === 'income'), expense: cents(isExpenseTransaction) }
  }
  const settled = (tx: FinancialTransactionLike) => tx.credit_card_id && tx.type === 'expense'
    ? isCardExpenseSettled(tx, options.paidInvoiceIds)
    : tx.status === 'done'
  return {
    competence: summarize(rows.filter(isRealizedFinancialTransaction)),
    realized: summarize(rows.filter(settled)),
    pending: summarize(rows.filter(tx => !settled(tx))),
    rows,
  }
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
