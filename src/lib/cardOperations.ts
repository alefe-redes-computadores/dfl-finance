import { financialOperationId } from '@/lib/financialSyncContract'
// src/lib/cardOperations.ts

import { format } from 'date-fns'
import { db, addToSyncQueue, type LocalTransaction } from './db'

const safeNum = (value: unknown): number => {
  if (value === null || value === undefined || value === '') return 0

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0
  }

  const raw = String(value).trim()

  const normalized =
    raw.includes(',') && raw.includes('.')
      ? raw.replace(/\./g, '').replace(',', '.')
      : raw.replace(',', '.')

  const parsed = Number(normalized.replace(/[^0-9.-]+/g, ''))

  return Number.isFinite(parsed) ? parsed : 0
}

const parseLocalDate = (value: string | Date): Date => {
  if (value instanceof Date) {
    return new Date(
      value.getFullYear(),
      value.getMonth(),
      value.getDate(),
      12
    )
  }

  const [year, month, day] = String(value)
    .slice(0, 10)
    .split('-')
    .map(Number)

  if (!year || !month || !day) {
    throw new Error('Data da compra inválida')
  }

  return new Date(year, month - 1, day, 12)
}

const dateWithClampedDay = (
  year: number,
  month: number,
  day: number
): Date => {
  const maxDay = new Date(year, month + 1, 0, 12).getDate()

  return new Date(
    year,
    month,
    Math.min(Math.max(day, 1), maxDay),
    12
  )
}

export interface CardBillingCycle {
  startDate: string
  closingDate: string
  dueDate: string
}

export const resolveCardBillingCycle = (
  card: any,
  transactionDate: string | Date
): CardBillingCycle => {
  const reference = parseLocalDate(transactionDate)

  const closingDay = Math.min(
    Math.max(Number(card?.closing_day) || 1, 1),
    31
  )

  const dueDay = Math.min(
    Math.max(Number(card?.due_day) || 1, 1),
    31
  )

  let closing = dateWithClampedDay(
    reference.getFullYear(),
    reference.getMonth(),
    closingDay
  )

  if (reference.getTime() > closing.getTime()) {
    closing = dateWithClampedDay(
      reference.getFullYear(),
      reference.getMonth() + 1,
      closingDay
    )
  }

  const previousClosing = dateWithClampedDay(
    closing.getFullYear(),
    closing.getMonth() - 1,
    closingDay
  )

  const start = new Date(previousClosing)
  start.setDate(start.getDate() + 1)

  let due = dateWithClampedDay(
    closing.getFullYear(),
    closing.getMonth(),
    dueDay
  )

  if (due.getTime() <= closing.getTime()) {
    due = dateWithClampedDay(
      closing.getFullYear(),
      closing.getMonth() + 1,
      dueDay
    )
  }

  return {
    startDate: format(start, 'yyyy-MM-dd'),
    closingDate: format(closing, 'yyyy-MM-dd'),
    dueDate: format(due, 'yyyy-MM-dd'),
  }
}

export const getCardBillingCycleForMonth = (
  card: any,
  monthDate: Date
): CardBillingCycle => {
  const closingDay = Math.min(
    Math.max(Number(card?.closing_day) || 1, 1),
    31
  )

  const closing = dateWithClampedDay(
    monthDate.getFullYear(),
    monthDate.getMonth(),
    closingDay
  )

  return resolveCardBillingCycle(card, closing)
}

export const isTransactionInCardCycle = (
  card: any,
  transactionDate: string,
  closingDate: string
): boolean => {
  if (!transactionDate || !closingDate) return false

  return (
    resolveCardBillingCycle(card, transactionDate).closingDate ===
    closingDate
  )
}

export interface OpenCardInvoiceSnapshot {
  amount: number
  billingCycle: CardBillingCycle
  transactionIds: string[]
}

export const isCardExpenseSettled = (
  transaction: any,
  paidInvoiceIds?: Set<string>
): boolean => {
  if (!transaction) return false
  if (transaction.invoice_id && paidInvoiceIds?.has(String(transaction.invoice_id))) {
    return true
  }
  return transaction.affects_balance === true && transaction.status === 'done'
}

export const getOpenCardInvoiceSnapshot = (
  card: any,
  transactions: any[],
  referenceDate: Date,
  invoices: any[] = []
): OpenCardInvoiceSnapshot => {
  const billingCycle =
    getCardBillingCycleForMonth(
      card,
      referenceDate
    )

  const paidInvoiceIds = new Set<string>()
  const invoiceClosingById = new Map<string, string>()
  for (const inv of invoices || []) {
    if (!inv || inv.credit_card_id !== card.id) continue
    if (inv.id && inv.closing_date) {
      invoiceClosingById.set(String(inv.id), String(inv.closing_date).slice(0, 10))
    }
    if (inv.status === 'paid' && inv.id) {
      paidInvoiceIds.add(String(inv.id))
    }
  }

  const openTransactions =
    transactions.filter(
      (transaction: any) => {
        if (
          transaction.credit_card_id !== card.id ||
          transaction.type !== 'expense' ||
          isCardExpenseSettled(transaction, paidInvoiceIds)
        ) {
          return false
        }
        const linkedClosing = transaction.invoice_id
          ? invoiceClosingById.get(String(transaction.invoice_id))
          : null
        if (linkedClosing) {
          return linkedClosing === billingCycle.closingDate
        }
        return isTransactionInCardCycle(
          card,
          transaction.date,
          billingCycle.closingDate
        )
      }
    )

  return {
    amount: openTransactions.reduce(
      (sum: number, transaction: any) =>
        sum + Math.round(safeNum(transaction.amount) * 100),
      0
    ) / 100,
    billingCycle,
    transactionIds:
      openTransactions
        .map((transaction: any) =>
          String(transaction.id || '')
        )
        .filter(Boolean),
  }
}

export interface CardCycleFinancialSnapshot {
  billingCycle: CardBillingCycle
  invoiceId: string | null
  status:
    | 'empty'
    | 'open'
    | 'overdue'
    | 'paid'
  openAmount: number
  paidAmount: number
  displayAmount: number
  transactionIds: string[]
}

const toCivilDate = (value: string) => {
  const [year, month, day] =
    String(value)
      .slice(0, 10)
      .split('-')
      .map(Number)

  if (!year || !month || !day) {
    return null
  }

  return new Date(
    year,
    month - 1,
    day,
    12
  )
}

export const getCardCycleFinancialSnapshot = (
  card: any,
  transactions: any[],
  invoices: any[],
  referenceDate: Date,
  now = new Date()
): CardCycleFinancialSnapshot => {
  const open =
    getOpenCardInvoiceSnapshot(
      card,
      transactions,
      referenceDate,
      invoices
    )

  const invoice =
    invoices.find(
      (item: any) =>
        item.credit_card_id === card.id &&
        item.closing_date ===
          open.billingCycle.closingDate
    ) || null

  const paidAmount =
    safeNum(invoice?.paid_amount)

  const persistedTotal =
    safeNum(invoice?.total_amount)

  const persistedRemaining =
    invoice && invoice.status !== 'paid'
      ? Math.max(
          0,
          Math.round(persistedTotal * 100) -
            Math.round(paidAmount * 100)
        ) / 100
      : 0

  const effectiveOpenAmount =
    Math.max(
      open.amount,
      persistedRemaining
    )

  let status:
    CardCycleFinancialSnapshot['status'] =
      'empty'

  if (invoice?.status === 'paid') {
    status = 'paid'
  } else if (effectiveOpenAmount > 0) {
    const due =
      toCivilDate(
        invoice?.due_date ||
        open.billingCycle.dueDate
      )

    const today = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      12
    )

    status =
      due && due.getTime() < today.getTime()
        ? 'overdue'
        : 'open'
  }

  const displayAmount =
    status === 'paid'
      ? Math.max(
          persistedTotal,
          paidAmount
        )
      : effectiveOpenAmount

  return {
    billingCycle:
      open.billingCycle,
    invoiceId:
      invoice?.id || null,
    status,
    openAmount:
      effectiveOpenAmount,
    paidAmount,
    displayAmount,
    transactionIds:
      open.transactionIds,
  }
}

export const getCardOutstandingExposure = (
  card: any,
  transactions: any[]
) => {
  const cents = transactions
    .filter(
      (transaction: any) =>
        transaction.credit_card_id === card.id &&
        transaction.type === 'expense' &&
        !isCardExpenseSettled(transaction)
    )
    .reduce(
      (sum: number, transaction: any) =>
        sum + Math.round(safeNum(transaction.amount) * 100),
      0
    )
  return cents / 100
}

export interface CardLimitSnapshot {
  limitTotal: number
  committedLimit: number
  availableLimit: number
  utilizationPercent: number
  currentInvoiceAmount: number
  futureExposure: number
  overdueInvoicesAmount: number
  invoiceStatus: CardCycleFinancialSnapshot['status']
  billingCycle: CardBillingCycle
  isHighUtilization: boolean
}

/**
 * GOLD-F01 — Autoridade compartilhada de limite total, comprometido, disponível,
 * exposição futura e utilização percentual em centavos inteiros.
 * Reconcilia transações não liquidadas + faturas persistidas (credit_invoices) por ciclo,
 * impedindo tanto o falso 0% (fatura fechada sem transação solta) quanto a dupla contagem.
 */
export const getCardLimitSnapshot = (
  card: any,
  transactions: any[],
  invoices: any[] = [],
  referenceDate: Date = new Date(),
  now = new Date()
): CardLimitSnapshot => {
  const limitTotalCents = Math.max(0, Math.round(safeNum(card?.limit_amount ?? card?.limit) * 100))
  const cycle = getCardCycleFinancialSnapshot(card, transactions, invoices, referenceDate, now)
  const currentClosing = cycle.billingCycle.closingDate

  // Sum unpaid persisted invoices grouped by closing_date
  const invoiceRemainingByClosing = new Map<string, { cents: number; dueDate: string | null }>()
  const paidClosings = new Set<string>()
  const paidInvoiceIds = new Set<string>()
  for (const inv of invoices || []) {
    if (!inv || inv.credit_card_id !== card?.id) continue
    const closing = String(inv.closing_date || '').slice(0, 10)
    if (inv.status === 'paid') {
      if (closing) paidClosings.add(closing)
      if (inv.id) paidInvoiceIds.add(String(inv.id))
      continue
    }
    const remCents = Math.max(0, Math.round(safeNum(inv.total_amount) * 100) - Math.round(safeNum(inv.paid_amount) * 100))
    if (remCents > 0 && closing) {
      const prev = invoiceRemainingByClosing.get(closing)
      invoiceRemainingByClosing.set(closing, {
        cents: (prev?.cents || 0) + remCents,
        dueDate: inv.due_date || prev?.dueDate || null,
      })
    }
  }

  // Sum unpaid card expense transactions grouped by their invoice closing_date (skipping paid invoices)
  const txByClosing = new Map<string, number>()
  const invoiceClosingById = new Map<string, string>()
  for (const inv of invoices || []) {
    if (inv?.id && inv?.closing_date) {
      invoiceClosingById.set(String(inv.id), String(inv.closing_date).slice(0, 10))
    }
  }
  for (const tx of transactions || []) {
    if (!tx || tx.credit_card_id !== card?.id || tx.type !== 'expense') continue
    if (isCardExpenseSettled(tx, paidInvoiceIds)) continue
    const closing = (tx.invoice_id && invoiceClosingById.get(String(tx.invoice_id)))
      || (tx.date ? getCardBillingCycleForMonth(card, toCivilDate(tx.date) || referenceDate).closingDate : currentClosing)
    if (paidClosings.has(closing)) continue
    txByClosing.set(closing, (txByClosing.get(closing) || 0) + Math.round(safeNum(tx.amount) * 100))
  }

  // Reconcile per closing cycle using max(invoiceRemaining, txSum) -> zero double-count, zero false 0%
  const allClosings = new Set<string>([
    ...Array.from(invoiceRemainingByClosing.keys()),
    ...Array.from(txByClosing.keys()),
  ])

  const todayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).getTime()
  let committedCents = 0
  let futureCents = 0
  let overdueCents = 0

  for (const closing of Array.from(allClosings)) {
    const invInfo = invoiceRemainingByClosing.get(closing)
    const txCents = txByClosing.get(closing) || 0
    const cycleCents = Math.max(invInfo?.cents || 0, txCents)
    if (cycleCents <= 0) continue
    committedCents += cycleCents
    if (closing > currentClosing) {
      futureCents += cycleCents
    } else if (invInfo?.dueDate) {
      const due = toCivilDate(invInfo.dueDate)
      if (due && due.getTime() < todayNoon) overdueCents += cycleCents
    }
  }

  const availableCents = Math.max(0, limitTotalCents - committedCents)
  const utilizationPercent = limitTotalCents > 0
    ? Math.round((committedCents / limitTotalCents) * 1000) / 10
    : 0

  return {
    limitTotal: limitTotalCents / 100,
    committedLimit: committedCents / 100,
    availableLimit: availableCents / 100,
    utilizationPercent,
    currentInvoiceAmount: cycle.openAmount,
    futureExposure: futureCents / 100,
    overdueInvoicesAmount: overdueCents / 100,
    invoiceStatus: cycle.status,
    billingCycle: cycle.billingCycle,
    isHighUtilization: limitTotalCents > 0 && committedCents / limitTotalCents >= 0.8,
  }
}

export const splitMoneyIntoInstallments = (
  totalAmount: number,
  installments: number
) => {
  const count =
    Math.max(
      1,
      Math.floor(
        Number(installments) || 1
      )
    )

  const totalCents =
    Math.max(
      0,
      Math.round(
        safeNum(totalAmount) * 100
      )
    )

  const baseCents =
    Math.floor(
      totalCents / count
    )

  const remainder =
    totalCents -
    baseCents * count

  return Array.from(
    { length: count },
    (_, index) =>
      (
        baseCents +
        (index < remainder ? 1 : 0)
      ) / 100
  )
}

interface ReconcileCardInvoiceCycleInput {
  userId: string
  card: any
  transactionDate: string | Date
}

export async function reconcileCardInvoiceCycle({
  userId,
  card,
  transactionDate,
}: ReconcileCardInvoiceCycleInput): Promise<any | null> {
  if (!userId || !card?.id) {
    throw new Error('Cartão ou usuário não identificado')
  }

  if (card.user_id !== userId) {
    throw new Error(
      'Usuário não autorizado a acessar este cartão'
    )
  }

  const cycle = resolveCardBillingCycle(card, transactionDate)

  const cardTransactions: any[] = await db.transactions
    .where('[user_id+credit_card_id]')
    .equals([userId, card.id])
    .toArray()

  const openTransactions = cardTransactions.filter(
    (tx: any) =>
      tx.type === 'expense' &&
      tx.affects_balance !== true &&
      isTransactionInCardCycle(
        card,
        tx.date,
        cycle.closingDate
      )
  )

  const total = openTransactions.reduce(
    (sum: number, tx: any) =>
      sum + safeNum(tx.amount),
    0
  )

  const invoices: any[] = await db.credit_invoices
    .where('[user_id+credit_card_id]')
    .equals([userId, card.id])
    .toArray()

  let invoice: any = invoices.find(
    (item: any) =>
      item.closing_date === cycle.closingDate
  )

  /*
   * V55 — uma fatura paga é histórico financeiro fechado.
   *
   * Depois do pagamento as compras do ciclo passam a
   * affects_balance=true. Portanto total pode naturalmente chegar
   * a zero numa reconciliação posterior sem que isso autorize
   * apagar, zerar ou reabrir a fatura paga.
   */
  if (invoice?.status === 'paid') {
    if (total > 0) {
      throw new Error(
        'Esta compra pertence a uma fatura que já foi paga. Altere a data da compra ou registre o ajuste em uma fatura aberta.'
      )
    }

    return invoice
  }

  if (!invoice && total <= 0) {
    return null
  }

  const now = new Date().toISOString()

  if (
    invoice &&
    invoice.status !== 'paid' &&
    total <= 0
  ) {
    await db.credit_invoices.delete(
      invoice.id
    )

    await addToSyncQueue(
      userId,
      'credit_invoices',
      'delete',
      invoice.id,
      invoice
    )

    return null
  }

  if (!invoice) {
    invoice = {
      id: crypto.randomUUID(),
      user_id: userId,
      context: card.context,
      credit_card_id: card.id,

      total_amount: total,
      paid_amount: 0,

      start_date: cycle.startDate,
      end_date: cycle.closingDate,
      closing_date: cycle.closingDate,
      due_date: cycle.dueDate,

      status: 'open',

      created_at: now,
      updated_at: now,

      sync_status: 'pending',
      sync_attempts: 0,
    }

    await db.credit_invoices.add(invoice)

    await addToSyncQueue(
      userId,
      'credit_invoices',
      'create',
      invoice.id,
      invoice
    )
  } else {
    const updatedInvoice = {
      ...invoice,

      total_amount: total,
      paid_amount: Number(invoice.paid_amount || 0),

      start_date: cycle.startDate,
      end_date: cycle.closingDate,
      closing_date: cycle.closingDate,
      due_date: cycle.dueDate,

      status: total > 0 ? 'open' : invoice.status,

      updated_at: now,
      sync_status: 'pending',
    }

    await db.credit_invoices.put(updatedInvoice)

    await addToSyncQueue(
      userId,
      'credit_invoices',
      'update',
      invoice.id,
      updatedInvoice
    )

    invoice = updatedInvoice
  }

  /*
   * Compatibilidade com histórico legado:
   * qualquer compra aberta pertencente ao ciclo passa a apontar
   * para a credit_invoice canônica.
   */
  for (const tx of openTransactions) {
    if (tx.invoice_id === invoice.id) {
      continue
    }

    const updatedTx = {
      ...tx,
      invoice_id: invoice.id,
      updated_at: now,
      sync_status: 'pending',
    }

    await db.transactions.put(updatedTx)

    await addToSyncQueue(
      userId,
      'transactions',
      'update',
      tx.id,
      updatedTx
    )
  }

  return invoice
}

interface PayCardInvoiceInput {
  userId: string
  cardId: string
  accountId: string
  transactionIds: string[]
  /** Optional partial payment amount in BRL; defaults to full remaining invoice balance. */
  paymentAmount?: number
}

interface PayCardInvoiceResult {
  totalPaid: number
  remainingAmount: number
  isPartial: boolean
  paymentTransactionId: string
  affectedTransactions: number
  newAccountBalance: number
  invoiceId: string | null
}

export async function payCardInvoice({
  userId,
  cardId,
  accountId,
  transactionIds,
  paymentAmount,
}: PayCardInvoiceInput): Promise<PayCardInvoiceResult> {
  if (!userId) {
    throw new Error('Usuário não identificado')
  }

  if (!cardId) {
    throw new Error('Cartão não identificado')
  }

  if (!accountId) {
    throw new Error('Conta de pagamento não identificada')
  }

  const uniqueTransactionIds = Array.from(
    new Set(transactionIds.filter(Boolean))
  )

  if (uniqueTransactionIds.length === 0) {
    throw new Error(
      'Não existem compras abertas para pagar'
    )
  }

  return db.transaction(
    'rw',

    db.credit_cards,
    db.credit_invoices,
    db.accounts,
    db.transactions,
    db.syncQueue,

    async () => {
      const freshCard: any =
        await db.credit_cards.get(cardId)

      if (!freshCard) {
        throw new Error('Cartão não encontrado')
      }

      if (freshCard.user_id !== userId) {
        throw new Error(
          'Usuário não autorizado a acessar este cartão'
        )
      }

      const freshAccount: any =
        await db.accounts.get(accountId)

      if (!freshAccount) {
        throw new Error(
          'Conta de pagamento não encontrada'
        )
      }

      if (freshAccount.user_id !== userId) {
        throw new Error(
          'Usuário não autorizado a usar esta conta'
        )
      }

      /*
       * Os IDs enviados pela UI servem apenas para identificar
       * qual ciclo o usuário está pagando.
       *
       * A autoridade financeira continua aqui: relemos tudo
       * diretamente do Dexie.
       */
      const requested: any[] = []

      for (const transactionId of uniqueTransactionIds) {
        const tx: any =
          await db.transactions.get(transactionId)

        if (!tx) {
          continue
        }

        if (tx.user_id !== userId) {
          throw new Error(
            'Foi encontrada uma compra pertencente a outro usuário'
          )
        }

        if (tx.credit_card_id !== cardId) {
          throw new Error(
            'Foi encontrada uma compra pertencente a outro cartão'
          )
        }

        if (
          tx.type !== 'expense' ||
          tx.affects_balance === true
        ) {
          continue
        }

        requested.push(tx)
      }

      if (requested.length === 0) {
        throw new Error(
          'Esta fatura já foi paga ou não possui compras abertas'
        )
      }

      const targetCycle = resolveCardBillingCycle(
        freshCard,
        requested[0].date
      )

      if (
        requested.some(
          (tx) =>
            !isTransactionInCardCycle(
              freshCard,
              tx.date,
              targetCycle.closingDate
            )
        )
      ) {
        throw new Error(
          'As compras selecionadas pertencem a faturas diferentes'
        )
      }

      /*
       * Cria/reconcilia a fatura real antes de pagar.
       * Isso também incorpora compras antigas sem invoice_id.
       */
      const invoice = await reconcileCardInvoiceCycle({
        userId,
        card: freshCard,
        transactionDate: requested[0].date,
      })

      /*
       * Não confiamos na lista passada pela tela.
       * Pagamos TODAS as compras abertas pertencentes ao ciclo.
       */
      const allCardTransactions: any[] =
        await db.transactions
          .where('[user_id+credit_card_id]')
          .equals([userId, cardId])
          .toArray()

      const freshTransactions =
        allCardTransactions.filter(
          (tx: any) =>
            tx.type === 'expense' &&
            tx.affects_balance !== true &&
            isTransactionInCardCycle(
              freshCard,
              tx.date,
              targetCycle.closingDate
            )
        )

      if (freshTransactions.length === 0) {
        throw new Error(
          'Esta fatura já foi paga ou não possui compras abertas'
        )
      }

      const invoiceTotalCents = freshTransactions.reduce(
        (sum: number, tx: any) =>
          sum + Math.round(safeNum(tx.amount) * 100),
        0
      )

      if (
        !Number.isFinite(invoiceTotalCents) ||
        invoiceTotalCents <= 0
      ) {
        throw new Error(
          'O valor da fatura é inválido'
        )
      }

      const alreadyPaidCents = Math.max(
        0,
        Math.round(safeNum(invoice?.paid_amount) * 100)
      )
      const remainingBeforeCents = Math.max(
        0,
        invoiceTotalCents - alreadyPaidCents
      )

      if (remainingBeforeCents <= 0) {
        throw new Error(
          'Esta fatura já foi totalmente paga'
        )
      }

      const requestedCents =
        paymentAmount !== undefined && Number.isFinite(Number(paymentAmount))
          ? Math.round(Number(paymentAmount) * 100)
          : remainingBeforeCents

      if (requestedCents <= 0) {
        throw new Error(
          'Informe um valor de pagamento maior que zero'
        )
      }

      if (requestedCents > remainingBeforeCents) {
        throw new Error(
          'O valor informado é maior que o saldo restante da fatura'
        )
      }

      const payCents = requestedCents
      const totalPaid = payCents / 100
      const newPaidTotalCents = alreadyPaidCents + payCents
      const remainingAfterCents = Math.max(0, invoiceTotalCents - newPaidTotalCents)
      const isPartial = remainingAfterCents > 0

      const paymentIdempotencyKey = invoice?.id
        ? financialOperationId(
            isPartial
              ? `${userId}:card_invoice_payment:${invoice.id}:${alreadyPaidCents}:${payCents}`
              : `${userId}:card_invoice_payment:${invoice.id}`
          )
        : null

      if (paymentIdempotencyKey) {
        const duplicateTx = await db.transactions
          .where('user_id')
          .equals(userId)
          .filter((item: any) => item.idempotency_key === paymentIdempotencyKey)
          .first()
        if (duplicateTx) {
          throw new Error('Este pagamento de fatura já foi registrado.')
        }
      }

      const now = new Date().toISOString()

      const newAccountBalance =
        (Math.round(safeNum(freshAccount.balance) * 100) - payCents) / 100

      const updatedAccount = {
        ...freshAccount,
        balance: newAccountBalance,
        updated_at: now,
        sync_status: 'pending',
      }

      await db.accounts.put(updatedAccount)

      await addToSyncQueue(
        userId,
        'accounts',
        'update',
        accountId,
        updatedAccount
      )

      const paymentTransactionId =
        crypto.randomUUID()

      const paymentTransaction: LocalTransaction = {
        id: paymentTransactionId,

        user_id: userId,

        type: 'expense',
        amount: totalPaid,

        description: isPartial
          ? `Pagamento parcial fatura ${freshCard.name}`
          : `Pagamento fatura ${freshCard.name}`,

        account_id: accountId,
        credit_card_id: null,

        /*
         * Esta movimentação representa a liquidação, não uma segunda
         * despesa econômica. Mantemos vínculo explícito com a fatura
         * e identidade semântica estável para auditoria/idempotência.
         */
        invoice_id:
          invoice?.id ?? null,

        idempotency_key: paymentIdempotencyKey,

        date: format(new Date(), 'yyyy-MM-dd'),
        status: 'done',

        context:
          freshAccount.context ??
          freshCard.context,

        /*
         * A compra original é a despesa econômica.
         * Esta movimentação registra somente a liquidação da fatura.
         * O saldo da conta já foi debitado acima, portanto ela não
         * pode entrar novamente nas métricas de despesas.
         */
        affects_balance: false,

        created_at: now,
        updated_at: now,

        sync_status: 'pending',
        sync_attempts: 0,
      }

      await db.transactions.add(
        paymentTransaction
      )

      await addToSyncQueue(
        userId,
        'transactions',
        'create',
        paymentTransactionId,
        paymentTransaction
      )

      let affectedTransactions = 0
      if (!isPartial) {
        for (const tx of freshTransactions) {
          const updatedTx = {
            ...tx,

            invoice_id:
              invoice?.id ??
              tx.invoice_id ??
              null,

            status: 'done',
            affects_balance: true,

            updated_at: now,
            sync_status: 'pending',
          }

          await db.transactions.put(updatedTx)

          await addToSyncQueue(
            userId,
            'transactions',
            'update',
            tx.id,
            updatedTx
          )
          affectedTransactions++
        }
      }

      if (invoice) {
        const updatedInvoice = {
          ...invoice,

          total_amount: Math.max(
            Number(invoice.total_amount || 0),
            invoiceTotalCents / 100
          ),
          paid_amount: newPaidTotalCents / 100,

          status: isPartial ? (invoice.status === 'closed' ? 'closed' : 'open') : 'paid',
          paid_at: isPartial ? invoice.paid_at ?? null : now,

          updated_at: now,
          sync_status: 'pending',
        }

        await db.credit_invoices.put(
          updatedInvoice
        )

        await addToSyncQueue(
          userId,
          'credit_invoices',
          'update',
          invoice.id,
          updatedInvoice
        )
      }

      return {
        totalPaid,
        remainingAmount: remainingAfterCents / 100,
        isPartial,
        paymentTransactionId,

        affectedTransactions,

        newAccountBalance,

        invoiceId: invoice?.id ?? null,
      }
    }
  )
}
