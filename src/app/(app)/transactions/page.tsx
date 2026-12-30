// src/app/(app)/transactions/page.tsx
'use client'

import { isInboxCandidate } from '@/lib/inboxPolicy'
import { getFinancialTransactionState, classifyTemporalStatus, formatCivilDateBR } from '@/lib/financialMetrics'
import { groupLedgerMovements } from '@/lib/ledgerMovementView'

import { normalizeFinancialSearch } from '@/lib/financialSearchNormalization'
import SelectField from '@/components/SelectField'
import TransferModal from '@/components/TransferModal'
export const dynamic = 'force-dynamic'

import React, { useDeferredValue, useEffect, useState, useRef, useMemo } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import ContextualCommandBar from '@/components/ContextualCommandBar'
import { isAllowedFinancialMonth } from '@/lib/financialNavigationIntent'
import { useAuth } from '@/lib/hooks/useAuth'
import {
  Search, ChevronLeft, ChevronRight, ReceiptText, Loader2,
  ArrowLeftRight, Download, ArrowDown, ArrowUp, Clock, ChevronDown,
  Check, Image as ImageIcon, Paperclip, CheckCircle, X, SortDesc, SortAsc,
  Filter, User, Target
} from 'lucide-react'
import { format, addMonths, subMonths, startOfMonth, endOfMonth, isToday, isYesterday } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import ContextToggle, { useContext_ } from '@/components/ContextToggle'
import BankLogo from '@/components/BankLogo'
import { useTransactionsList } from '@/hooks/useTransactionsList'
import { useDebtsList } from '@/hooks/useDebtsList'
import { useLocalSync } from '@/hooks/useLocalSync'
import { useLocalData } from '@/hooks/useLocalData'
import { useUserSettings } from '@/hooks/useUserSettings'
import { getDynamicIcon } from '@/lib/iconUtils'
import { useToast } from '@/contexts/ToastContext'
import { exportTransactionsToCSV, downloadCSV } from '@/lib/services/exportService'
import { createPortal } from 'react-dom'
import {
  buildDebtPaymentTotals,
  getDebtRemainingAmount,
  getDebtStatusFromAmounts,
} from '@/lib/debtOperations'
import {
  getPendingDirection,
  getPendingLabel,
  isStandalonePendingReceivable,
  isUrgentDebtDue,
} from '@/lib/pendingOperations'

import { getDebtDueState } from '@/lib/debtOperations'
import { repairFutureScheduledTransactions } from '@/lib/futureTransactionOperations'
import {
  filterTransactionCategories,
} from '@/lib/transactionCategoryOperations'
type QuickFilter = 'all' | 'income' | 'expense' | 'transfer' | 'pending' | 'reserves'
type PendingKind = 'all' | 'payable' | 'receivable'

interface AdvFilters {
  accountId: string;
  categoryId: string;
  minAmount: string;
  maxAmount: string;
  sortBy: 'date' | 'amount' | 'category';
  sortOrder: 'asc' | 'desc';
  searchNotes: boolean;
  status: 'all' | 'done' | 'pending';
}

const defaultAdvFilters: AdvFilters = {
  accountId: '', categoryId: '', minAmount: '', maxAmount: '', sortBy: 'date', sortOrder: 'desc', searchNotes: false, status: 'all'
}

const safeNum = (val: any) => {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  const parsed = typeof val === 'number'
    ? val
    : (() => {
        const raw = String(val ?? '').trim().replace(/[^0-9,.-]+/g, '')
        if (!raw) return Number.NaN
        const normalized = raw.includes(',')
          ? raw.replace(/\./g, '').replace(',', '.')
          : raw
        return Number(normalized)
      })()
  return isNaN(parsed) ? 0 : parsed;
}

const getAttachmentIcon = (url: string | null) => {
  if (!url) return null;
  const isDocument = /\.(pdf|doc|docx|xls|xlsx|csv|txt)(\?|$)/i.test(url.toLowerCase());
  if (isDocument) return <Paperclip size={12} className="text-gray-400 shrink-0" />;
  return <ImageIcon size={12} className="text-blue-400 shrink-0" />;
}

function groupByDate(transactions: any[]) {
  const groups: Record<string, any[]> = Object.create(null)
  transactions.forEach(t => {
    const key = t.date || 'Sem Data'
    if (!groups[key]) groups[key] = []
    groups[key].push(t)
  })
  return groups
}

function dateLabel(dateStr: string) {
  if (dateStr === 'Sem Data') return dateStr;
  const d = new Date(dateStr + 'T12:00:00')
  if (isToday(d)) return 'HOJE'
  if (isYesterday(d)) return 'ONTEM'
  return format(d, "dd 'DE' MMMM", { locale: ptBR }).toUpperCase()
}

function formatCurrency(val: number) {
  return `R$ ${(val || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const TransactionsSkeleton = () => (
  <div className="space-y-8 animate-pulse pt-4">
    {[1, 2].map((group) => (
      <div key={group}>
        <div className="h-3 bg-gray-200 dark:bg-slate-700/50 rounded-full w-24 mb-4 ml-2"></div>
        <div className="bg-white dark:bg-slate-800 rounded-[22px] border border-gray-100 dark:border-slate-700/50 overflow-hidden shadow-[0_2px_15px_rgba(0,0,0,0.02)]">
          {[1, 2, 3].map((item, idx) => (
            <div key={item} className={`px-5 py-4 flex items-center gap-4 ${idx !== 2 ? 'border-b border-gray-50 dark:border-slate-700/50' : ''}`}>
              <div className="w-[42px] h-[42px] rounded-[16px] bg-gray-100 dark:bg-slate-700/50 shrink-0"></div>
              <div className="flex-1 space-y-2.5">
                <div className="h-3.5 bg-gray-200 dark:bg-slate-600 rounded w-3/4"></div>
                <div className="h-2.5 bg-gray-100 dark:bg-slate-700 rounded w-1/3"></div>
              </div>
              <div className="flex flex-col items-end space-y-2.5">
                <div className="h-3.5 bg-gray-200 dark:bg-slate-600 rounded w-20"></div>
                <div className="h-2.5 bg-gray-100 dark:bg-slate-700 rounded w-12"></div>
              </div>
            </div>
          ))}
        </div>
      </div>
    ))}
  </div>
)

function ExportFeedbackOverlay({ status, onClose }: { status: 'idle' | 'exporting' | 'success', onClose: () => void }) {
  if (status === 'idle') return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 backdrop-blur-sm" onClick={status === 'exporting' ? undefined : onClose}>
      <div className="bg-white dark:bg-slate-800 w-11/12 max-w-sm rounded-[32px] p-8 animate-in zoom-in-95 duration-300 shadow-2xl flex flex-col items-center" onClick={e => e.stopPropagation()}>
        {status === 'exporting' ? (
          <div className="flex flex-col items-center py-6">
            <Loader2 size={48} className="text-teal-500 animate-spin mb-4" />
            <h3 className="font-bold text-xl text-gray-800 dark:text-gray-100 tracking-tight">Gerando Extrato...</h3>
            <p className="text-sm text-gray-500 mt-2 text-center font-medium">Processando suas transações localmente.</p>
          </div>
        ) : (
          <div className="flex flex-col items-center py-6 animate-in zoom-in duration-500">
            <div className="w-20 h-20 bg-emerald-50 dark:bg-emerald-900/30 rounded-full flex items-center justify-center mb-6 shadow-lg shadow-emerald-500/20">
              <CheckCircle size={40} className="text-emerald-500 animate-bounce" />
            </div>
            <h3 className="font-bold text-2xl text-gray-800 dark:text-gray-100 mb-2 text-center tracking-tight">Extrato Gerado!</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 text-center max-w-[250px] mb-8 font-medium">
              Acesse a <strong className="text-emerald-600 dark:text-emerald-400">pasta de downloads</strong> do seu celular para abrir o arquivo.
            </p>
            <button type="button" onClick={onClose} className="w-full bg-gray-100 dark:bg-slate-700 text-gray-800 dark:text-gray-200 py-4 rounded-[18px] font-bold hover:bg-gray-200 dark:hover:bg-slate-600 transition-colors active:scale-95">
              Concluir
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function PendingCard({
  txs,
  debts,
  loading,
  hideValues=false,
}: {
  hideValues?:boolean
  txs: any[]
  debts: any[]
  loading: boolean
}) {
  const [collapsed, setCollapsed] = useState(false)
  const router = useRouter()

  if (loading) return null

  const totalItems = txs.length + debts.length
  if (totalItems === 0) return null

  const totalExpense = txs
    .filter(
      (tx) =>
        getPendingDirection(tx) === 'payable'
    )
    .reduce(
      (sum, tx) => sum + safeNum(tx.amount),
      0
    )

  const transactionReceivables = txs
    .filter((tx) =>
      isStandalonePendingReceivable(tx)
    )
    .reduce(
      (sum, tx) => sum + safeNum(tx.amount),
      0
    )

  const debtReceivables = debts.reduce(
    (sum, debt) =>
      sum + safeNum(debt.remaining),
    0
  )

  const totalIncome =
    transactionReceivables + debtReceivables

  const fmt = (value: number) => hideValues?'••••':
    `R$ ${Math.abs(value).toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`

  return (
    <div className="mb-5">
      <button
        type="button"
        onClick={() => setCollapsed((current) => !current)}
        className="w-full rounded-[18px] border border-gray-200/70 bg-white px-4 py-3.5 shadow-sm transition-all active:scale-[0.99] dark:border-slate-700 dark:bg-slate-800"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[16px] bg-amber-50 dark:bg-amber-900/20">
              <Clock
                size={18}
                className="text-amber-600 dark:text-amber-400"
              />
            </div>

            <div className="min-w-0 text-left">
              <p className="truncate text-[14px] font-semibold text-gray-900 dark:text-gray-100">
                {totalItems}{' '}
                {totalItems === 1
                  ? 'pendência'
                  : 'pendências'}
              </p>
              <p className="mt-0.5 text-[11px] text-gray-400 dark:text-gray-500">
                {txs.length} lançamento{txs.length === 1 ? '' : 's'} pendente{txs.length === 1 ? '' : 's'}{debts.length > 0 ? ` · ${debts.length} recebível${debts.length === 1 ? '' : 'is'} de Quem me deve` : ''}
              </p>
            </div>
          </div>

          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 dark:bg-slate-700">
            <ChevronDown
              size={17}
              className={`text-gray-500 transition-transform duration-300 dark:text-gray-300 ${
                collapsed ? '-rotate-90' : ''
              }`}
            />
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-[15px] bg-red-50/70 px-3 py-2.5 text-left dark:bg-red-500/5">
            <p className="text-[9px] font-bold uppercase tracking-[0.1em] text-red-400">
              A pagar
            </p>
            <p className="mt-0.5 truncate text-[13px] font-bold text-red-600 dark:text-red-400">
              {fmt(totalExpense)}
            </p>
          </div>

          <div className="rounded-[15px] bg-emerald-50/70 px-3 py-2.5 text-left dark:bg-emerald-500/5">
            <p className="text-[9px] font-bold uppercase tracking-[0.1em] text-emerald-500">
              A receber
            </p>
            <p className="mt-0.5 truncate text-[13px] font-bold text-emerald-600 dark:text-emerald-400">
              {fmt(totalIncome)}
            </p>
          </div>
        </div>
      </button>

      {!collapsed && (
        <div className="mt-2 overflow-hidden rounded-[18px] border border-gray-200/70 bg-white shadow-sm animate-in fade-in slide-in-from-top-2 duration-300 dark:border-slate-700 dark:bg-slate-800">
          {debts.map((debt, index) => (
            <button
              key={`debt-${debt.id}`}
              type="button"
              onClick={() =>
                router.push(
                  `/debts/details?id=${encodeURIComponent(debt.id)}`
                )
              }
              className={`flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-gray-50 active:bg-gray-100 dark:hover:bg-slate-700/50 ${
                index !== debts.length - 1 ||
                txs.length > 0
                  ? 'border-b border-gray-100 dark:border-slate-700/55'
                  : ''
              }`}
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
                <User size={19} />
              </div>

              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-semibold text-gray-900 dark:text-gray-100">
                  {debt.person_name || 'Valor a receber'}
                </p>
                <p className="mt-0.5 truncate text-[11.5px] font-medium text-emerald-600 dark:text-emerald-400">
                  Quem me deve · A receber
                </p>
              </div>

              <p className="shrink-0 text-[14px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                +{fmt(debt.remaining)}
              </p>
            </button>
          ))}

          {txs.map((tx, index) => (
            <MemoTransactionItem
              key={tx.id}
              transaction={tx}
              index={index}
              totalItems={txs.length}
              hideValues={hideValues}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function TransactionItem({ transaction, index, totalItems, hideValues=false }: { transaction: any; index: number; totalItems: number; hideValues?:boolean }) {
  const router = useRouter()

  const isPending = transaction.financialState?.pending ?? transaction.status === 'pending'
  const amount = safeNum(transaction.amount)
  const IconComp =
    transaction.type === 'transfer'
      ? ArrowLeftRight
      : getDynamicIcon(transaction.categories?.icon)

  const attachmentIcon = getAttachmentIcon(transaction.receipt_url)

  const isIncome = transaction.type === 'income'
  const isExpense =
    transaction.type === 'expense' ||
    transaction.type === 'sangria'
  const isTransfer = transaction.type === 'transfer'
  const isVirtualReserve = Boolean(transaction.goal_id)
  const pendingLabel = (() => {
    if (!isPending) return ''
    const dueIso = transaction.financialState?.dueDate || transaction.due_date || ''
    const dueBr = formatCivilDateBR(dueIso)
    const status = transaction.financialState?.temporalStatus || classifyTemporalStatus({
      dueDate: dueIso,
      settled: false,
      pending: true,
      today: format(new Date(), 'yyyy-MM-dd'),
    })
    if (transaction.financialState?.obligationComponent) {
      if (!dueBr) return 'Na fatura · vencimento a conferir'
      if (status === 'overdue') return `Na fatura · vencida em ${dueBr}`
      if (status === 'due_today') return `Na fatura · vence hoje (${dueBr})`
      return `Na fatura · vence ${dueBr}`
    }
    if (status === 'overdue') return dueBr ? `Vencida (${dueBr})` : 'Pendente vencido'
    if (status === 'due_today') return dueBr ? `Vence hoje (${dueBr})` : 'Vence hoje'
    const base = getPendingLabel(transaction)
    return dueBr ? `${base} · vence ${dueBr}` : base
  })()

  let amountColorClass = 'text-gray-900 dark:text-gray-100'
  let amountPrefix = ''
  let defaultName = 'Transação'
  let typeLabel = 'Movimentação'

  if (isVirtualReserve) {
    amountColorClass = 'text-teal-700 dark:text-teal-300'
    amountPrefix = ''
    defaultName = 'Reserva de meta'
    typeLabel = 'Reserva virtual'
  } else if (isIncome) {
    amountColorClass = 'text-emerald-600 dark:text-emerald-400'
    amountPrefix = '+'
    defaultName = 'Receita'
    typeLabel = 'Receita'
  } else if (isExpense) {
    amountColorClass = 'text-rose-600 dark:text-rose-400'
    amountPrefix = '−'
    defaultName = transaction.type === 'sangria' ? 'Sangria' : 'Despesa'
    typeLabel = transaction.type === 'sangria' ? 'Sangria' : 'Despesa'
  } else if (isTransfer) {
    amountColorClass = 'text-blue-600 dark:text-blue-400'
    amountPrefix = transaction.description?.toLowerCase().includes('de ') ? '+' : '−'
    defaultName = 'Transferência'
    typeLabel = 'Transferência'
  }

  const categoryColor = transaction.categories?.color || '#64748b'
  const title =
    transaction.description ||
    transaction.categories?.name ||
    defaultName

  const secondaryParts = [
    transaction.categories?.name,
    transaction.accounts?.name,
  ].filter(Boolean)

  if (isTransfer && transaction._transferView) {
    const from = transaction._fromAccount
    const to = transaction._toAccount
    return (
      <button data-finance-list-row type="button" onClick={() => transaction.id && router.push(`/transactions/details?id=${transaction.id}`)} className={`w-full px-4 py-4 text-left transition active:bg-slate-100/70 dark:active:bg-slate-700/50 ${index !== totalItems - 1 ? 'border-b border-gray-100 dark:border-slate-700/55' : ''}`}>
        <div className="flex items-center gap-3">
          <div className="flex shrink-0 items-center -space-x-2">
            <div className="relative z-10 rounded-[14px] bg-white p-0.5 shadow-sm dark:bg-slate-800"><BankLogo color={from?.color} name={from?.name || 'Conta'} size="sm" /></div>
            <div className="rounded-[14px] bg-white p-0.5 shadow-sm dark:bg-slate-800"><BankLogo color={to?.color} name={to?.name || 'Conta'} size="sm" /></div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2"><p className="truncate text-[14px] font-bold text-gray-900 dark:text-gray-100">{from?.name || 'Origem'} <span className="text-gray-400">→</span> {to?.name || 'Destino'}</p></div>
            <p className="mt-1 truncate text-[11px] font-medium text-gray-400 dark:text-gray-500">Transferência · {transaction.description || 'Movimentação entre contas'}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[14px] font-bold tabular-nums text-gray-900 dark:text-gray-100">{hideValues?'••••':formatCurrency(amount)}</p>
            <div className="mt-1 flex items-center justify-end gap-2 text-[10px] font-bold"><span className="text-rose-500">− saída</span><ArrowLeftRight size={11} className="text-gray-400"/><span className="text-emerald-500">+ entrada</span></div>
          </div>
        </div>
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={() => {
        if (transaction.id) {
          router.push(`/transactions/details?id=${transaction.id}`)
        }
      }}
      data-finance-list-row
      className={`group relative w-full px-4 py-3.5 text-left transition-colors active:bg-gray-100/80 dark:active:bg-slate-700/70 ${
        isPending
          ? 'bg-amber-50/45 dark:bg-amber-950/10'
          : isVirtualReserve
            ? 'bg-teal-50/35 dark:bg-teal-950/10'
            : 'bg-transparent hover:bg-gray-50/80 dark:hover:bg-slate-700/35'
      } ${
        index !== totalItems - 1
          ? 'border-b border-gray-100 dark:border-slate-700/55'
          : ''
      }`}
    >
      <div className="flex items-center gap-3">
        <div className="relative shrink-0">
          <div
            className="flex h-11 w-11 items-center justify-center rounded-[15px]"
            style={{
              backgroundColor: isVirtualReserve ? 'rgba(15, 118, 110, 0.12)' : `${categoryColor}14`,
              color: isVirtualReserve ? '#0F766E' : categoryColor,
            }}
          >
            <IconComp size={20} strokeWidth={2.15} />
          </div>

          {isPending && (
            <div className="absolute -bottom-1 -right-1 flex h-[17px] w-[17px] items-center justify-center rounded-full border-2 border-white bg-amber-500 dark:border-slate-800">
              <Clock size={8} strokeWidth={2.8} className="text-white" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <p className="truncate text-[14px] font-semibold leading-5 text-gray-900 dark:text-gray-100">
              {title}
            </p>

            {attachmentIcon && (
              <span className="shrink-0">
                {attachmentIcon}
              </span>
            )}

            {isVirtualReserve && (
              <span className="shrink-0 rounded-full bg-teal-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.06em] text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                Reserva
              </span>
            )}

            {transaction.source === 'whatsapp' && (
              <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.06em] text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
                WhatsApp
              </span>
            )}
          </div>

          <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1.5 text-[11.5px] text-gray-400 dark:text-gray-500">
            {isVirtualReserve ? (
              <span className="truncate font-medium text-teal-700/85 dark:text-teal-300/85">
                Reserva virtual · Sem movimentação de caixa
              </span>
            ) : secondaryParts.length > 0 ? (
              <>
                <span className="truncate">
                  {secondaryParts.join(' · ')}
                </span>

                {isPending && (
                  <>
                    <span className="shrink-0 text-gray-300 dark:text-slate-600">
                      ·
                    </span>
                    <span className="min-w-0 break-words font-medium text-amber-600 dark:text-amber-400">
                      {pendingLabel}
                    </span>{transaction.financialState?.ambiguousCash && <span className="font-medium text-amber-700 dark:text-amber-300">Revisar saldo</span>}
                  </>
                )}
              </>
            ) : (
              <span className={isPending ? 'text-amber-600 dark:text-amber-400' : ''}>
                {isPending ? pendingLabel : transaction.financialState?.settled && transaction.credit_card_id ? 'Fatura liquidada' : typeLabel}{transaction.financialState?.ambiguousCash && ' · Revisar saldo'}
              </span>
            )}
          </div>
        </div>

        <div className="shrink-0 pl-2 text-right">
          <p
            className={`whitespace-nowrap text-[14px] font-bold tabular-nums tracking-[-0.01em] ${amountColorClass} ${
              isPending ? 'opacity-75' : ''
            }`}
          >
            {hideValues?'••••':amountPrefix+formatCurrency(amount)}
          </p>

          {(isTransfer && !isPending) && (
            <p
              className="mt-0.5 text-[10.5px] font-medium text-blue-500 dark:text-blue-400"
            >
              Transferência
            </p>
          )}
        </div>
      </div>
    </button>
  )
}

// V192: memoizacao sem comparador por ID.
// Alteracoes nas propriedades continuam atualizando o card.
const MemoTransactionItem = React.memo(TransactionItem)
MemoTransactionItem.displayName = 'MemoTransactionItem'

export default function TransactionsPage() {
  const { user } = useAuth()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [commandTransferOpen, setCommandTransferOpen] = useState(false)
  useEffect(() => { setCommandTransferOpen(searchParams.get('action') === 'transfer') }, [searchParams])
  const closeCommandTransfer = () => {
    setCommandTransferOpen(false)
    const params = new URLSearchParams(searchParams.toString()); params.delete('action')
    router.replace(`/transactions${params.size ? `?${params}` : ''}`)
  }
  const { effectiveContext } = useContext_()
  const { showToast } = useToast()
  const { pendingCount } = useLocalSync()
  const {settings:privacySettings,loading:privacyLoading,unverified:privacyUnverified}=useUserSettings()
  const hideValues=privacyUnverified||(privacyLoading||!privacySettings||privacySettings.preferences.hide_overview_values)

  const [quickFilter, setQuickFilter] =
    useState<QuickFilter>('all')
  const [pendingKind, setPendingKind] =
    useState<PendingKind>('all')
  const [advFilters, setAdvFilters] = useState<AdvFilters>(defaultAdvFilters)
  const [showFilterDrawer, setShowFilterDrawer] = useState(false)
  const [tempFilters, setTempFilters] = useState<AdvFilters>(defaultAdvFilters)

  const [loadingPulse, setLoadingPulse] = useState(false)
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [exportStatus, setExportStatus] = useState<'idle' | 'exporting' | 'success'>('idle')

  const exportMenuRef = useRef<HTMLDivElement>(null)

  const [search, setSearch] = useState('')
  // A digitação mantém prioridade sobre o filtro da lista.
  const deferredSearch = useDeferredValue(search)
  const searchUpdating = search !== deferredSearch
  const normalizedSearch = normalizeFinancialSearch(deferredSearch)
  const [currentDate, setCurrentDate] = useState(new Date())

  useEffect(() => {
    if (!user?.id) return

    repairFutureScheduledTransactions(user.id).catch((error) => {
      console.error(
        'Erro ao reparar lançamentos futuros:',
        error
      )
    })
  }, [user?.id])

  useEffect(() => {
    const filter = searchParams.get('filter')
    const kind = searchParams.get('kind')
    const month = searchParams.get('month')
    if (isAllowedFinancialMonth(month)) {
      const [year, monthNumber] = month.split('-').map(Number)
      setCurrentDate(current => format(current, 'yyyy-MM') === month
        ? current : new Date(year, monthNumber - 1, 15, 12))
    }

    if (
      filter === 'all' ||
      filter === 'income' ||
      filter === 'expense' ||
      filter === 'transfer' ||
      filter === 'pending'
    ) {
      setQuickFilter(filter)
    }

    if (
      kind === 'payable' ||
      kind === 'receivable'
    ) {
      setPendingKind(kind)
    } else {
      setPendingKind('all')
    }
  }, [searchParams])

  const startMonth = format(
    startOfMonth(currentDate),
    'yyyy-MM-dd'
  )
  const endMonth = format(
    endOfMonth(currentDate),
    'yyyy-MM-dd'
  )
  const todayIso = format(new Date(), 'yyyy-MM-dd')

  // ✅ HOOK ESPECÍFICO DE LISTAGEM
  const { data: transactions, loading } =
    useTransactionsList(effectiveContext)
  const {
    data: localDebts,
    loading: debtsLoading,
  } = useDebtsList(effectiveContext)
  const pageLoading = loading || debtsLoading

  // ✅ CATEGORIAS E CONTAS (useLocalData mantido para joins)
  const { data: localCategories } = useLocalData({
    table: 'categories' as any,
    filters: { context: effectiveContext },
  })

  const { data: localAccounts } = useLocalData({
    table: 'accounts' as any,
    filters: { context: effectiveContext },
  })

  const {data:localInvoices}=useLocalData({table:'credit_invoices' as any,filters:{context:effectiveContext}})
  const paidInvoiceIds=useMemo(()=>new Set<string>((localInvoices||[]).filter((i:any)=>i.status==='paid').map((i:any)=>String(i.id))),[localInvoices])

  // ✅ useMemo para consolidar dados
  const filterCategoryType =
    quickFilter === 'income'
      ? 'income'
      : quickFilter === 'expense'
        ? 'expense'
        : quickFilter === 'pending'
          ? pendingKind === 'receivable'
            ? 'income'
            : pendingKind === 'payable'
              ? 'expense'
              : null
          : null

  const drawerCategories =
    useMemo(() => {
      if (!filterCategoryType) {
        return [...(localCategories || [])]
          .filter(
            (category: any) =>
              category.is_archived !== true
          )
          .sort((a: any, b: any) => {
            const typeCompare =
              String(a.type || '')
                .localeCompare(
                  String(b.type || '')
                )

            if (typeCompare !== 0) {
              return typeCompare
            }

            const orderA =
              a.order_index ?? 9999

            const orderB =
              b.order_index ?? 9999

            if (orderA !== orderB) {
              return orderA - orderB
            }

            return String(a.name || '')
              .localeCompare(
                String(b.name || ''),
                'pt-BR'
              )
          })
      }

      return filterTransactionCategories(
        localCategories || [],
        filterCategoryType,
        effectiveContext
      )
    }, [
      localCategories,
      filterCategoryType,
      effectiveContext,
    ])

  const selectedAdvancedCategory =
    advFilters.categoryId
      ? (localCategories || []).find(
          (category: any) =>
            category.id ===
            advFilters.categoryId
        )
      : null

  const advancedCategoryCompatible =
    !advFilters.categoryId ||
    !filterCategoryType ||
    Boolean(
      selectedAdvancedCategory &&
      selectedAdvancedCategory.type ===
        filterCategoryType
    )

  const effectiveCategoryFilter =
    advancedCategoryCompatible
      ? advFilters.categoryId
      : ''


  /*
   * Índices de apresentação em memória.
   *
   * Antes cada transação executava `.find()` em categorias e contas.
   * Com centenas/milhares de lançamentos isso transformava o join
   * visual em O(transações × categorias/contas).
   *
   * Os Maps são reconstruídos somente quando suas respectivas
   * coleções mudam e cada lookup passa a ser O(1).
   */
  const categoryById = useMemo(
    () =>
      new Map(
        (localCategories || []).map(
          (category: any) => [
            category.id,
            category,
          ]
        )
      ),
    [localCategories]
  )

  const accountById = useMemo(
    () =>
      new Map(
        (localAccounts || []).map(
          (account: any) => [
            account.id,
            account,
          ]
        )
      ),
    [localAccounts]
  )

  const transactionsWithJoin = useMemo(() => {
    return (transactions || []).map((tx: any) => {
      const category =
        categoryById.get(
          tx.category_id
        ) as any

      const account =
        accountById.get(
          tx.account_id
        ) as any

      return {
        ...tx,
        financialState:getFinancialTransactionState(tx,{today:todayIso,paidInvoiceIds,invoices:localInvoices||[]}),
        categories: category
          ? {
              name: category.name,
              icon: category.icon,
              color: category.color,
            }
          : null,
        accounts: account
          ? {
              name: account.name,
              color: account.color,
            }
          : null,
      }
    })
  }, [
    transactions,
    categoryById,
    accountById, paidInvoiceIds, todayIso, localInvoices,
  ])

  const debtPaymentsById = useMemo(
    () =>
      buildDebtPaymentTotals(
        transactions || []
      ),
    [transactions]
  )

  const openDebtReceivables = useMemo(() => {
    return (localDebts || [])
      .map((debt: any) => {
        const totalCents = Math.round(
          safeNum(debt.total_amount) * 100
        )
        const paidCents =
          debtPaymentsById.get(debt.id) || 0
        const status =
          debt.status === 'cancelled'
            ? 'cancelled'
            : getDebtStatusFromAmounts(
                totalCents,
                paidCents
              )
        const remaining = getDebtRemainingAmount(
          safeNum(debt.total_amount),
          paidCents / 100
        )

        return {
          ...debt,
          paid_amount: paidCents / 100,
          remaining,
          status,
        }
      })
      .filter(
        (debt: any) =>
          debt.status !== 'paid' &&
          debt.status !== 'cancelled' &&
          debt.remaining > 0
      )
  }, [localDebts, debtPaymentsById])

  const isCurrentMonth =
    format(currentDate, 'yyyy-MM') ===
    format(new Date(), 'yyyy-MM')

  const debtReceivablesForPeriod = useMemo(() => {
    if (!isCurrentMonth) {
      return []
    }

    return openDebtReceivables.filter(
      (debt: any) =>
        isUrgentDebtDue(
          debt.due_date
        )
    )
  }, [
    openDebtReceivables,
    isCurrentMonth,
  ])

  // ✅ FILTROS
  const filtered = useMemo(
    () =>
      transactionsWithJoin.filter((t: any) => {
    if (t.date < startMonth || t.date > endMonth) return false

    const isVirtualReserve = Boolean(t.goal_id)
    if (quickFilter === 'reserves' && !isVirtualReserve) return false
    if (quickFilter === 'income' && (t.type !== 'income' || isVirtualReserve)) return false
    if (quickFilter === 'expense' && ((t.type !== 'expense' && t.type !== 'sangria') || isVirtualReserve)) return false
    if (quickFilter === 'transfer' && t.type !== 'transfer') return false
    if (
      quickFilter === 'pending' &&
      !(t.financialState?.pending ?? t.status === 'pending')
    ) {
      return false
    }

    if (
      quickFilter === 'pending' &&
      (!isInboxCandidate(t) || String(t.financialState?.dueDate || t.date || '').slice(0, 10) > todayIso)
    ) {
      return false
    }

    if (quickFilter === 'pending') {
      const direction = getPendingDirection(t)

      if (
        pendingKind === 'payable' &&
        direction !== 'payable'
      ) {
        return false
      }

      if (
        pendingKind === 'receivable' &&
        direction !== 'receivable'
      ) {
        return false
      }
    }

    if (advFilters.status !== 'all' && (t.financialState?.pending ? 'pending' : t.financialState?.settled ? 'done' : t.status) !== advFilters.status) return false
    if (advFilters.accountId && t.account_id !== advFilters.accountId) return false
    if (effectiveCategoryFilter && t.category_id !== effectiveCategoryFilter) return false
    if (advFilters.minAmount && safeNum(t.amount) < safeNum(advFilters.minAmount)) return false
    if (advFilters.maxAmount && safeNum(t.amount) > safeNum(advFilters.maxAmount)) return false

    if (deferredSearch) {
      const term = normalizedSearch
      const desc = normalizeFinancialSearch(t.description || '')
      const cat = normalizeFinancialSearch(t.categories?.name || '')
      const notes = normalizeFinancialSearch(t.notes || '')

      if (advFilters.searchNotes) {
        if (!desc.includes(term) && !cat.includes(term) && !notes.includes(term)) return false
      } else {
        if (!desc.includes(term) && !cat.includes(term)) return false
      }
    }
    return true
  }).sort((a: any, b: any) => {
    const orderMult = advFilters.sortOrder === 'asc' ? 1 : -1;

    if (advFilters.sortBy === 'date') {
      const dateA = String(
        a.date || a.created_at || ''
      )
      const dateB = String(
        b.date || b.created_at || ''
      )

      return dateA.localeCompare(dateB) * orderMult
    }
    if (advFilters.sortBy === 'amount') {
      return (safeNum(a.amount) - safeNum(b.amount)) * orderMult;
    }
    if (advFilters.sortBy === 'category') {
      const catA = a.categories?.name || '';
      const catB = b.categories?.name || '';
      return catA.localeCompare(catB) * orderMult;
    }
    return 0;
      }),
    [
      transactionsWithJoin,
      startMonth,
      endMonth,
      quickFilter,
      pendingKind,
      deferredSearch,
      normalizedSearch,
      todayIso,
      effectiveCategoryFilter,
      advFilters,
    ]
  );

  const pendingSummaryTxs = useMemo(
    () => transactionsWithJoin.filter(
    (tx: any) => {
      if (
        tx.date < startMonth ||
        tx.date > endMonth ||
        !isInboxCandidate(tx) ||
        (tx.financialState?.dueDate || tx.date) > todayIso ||
        !(tx.financialState?.pending ?? tx.status === 'pending')
      ) {
        return false
      }

      if (
        advFilters.status !== 'all' &&
        advFilters.status !== 'pending'
      ) {
        return false
      }

      if (
        advFilters.accountId &&
        tx.account_id !== advFilters.accountId
      ) {
        return false
      }

      if (
        effectiveCategoryFilter &&
        tx.category_id !== effectiveCategoryFilter
      ) {
        return false
      }

      if (
        advFilters.minAmount &&
        safeNum(tx.amount) <
          safeNum(advFilters.minAmount)
      ) {
        return false
      }

      if (
        advFilters.maxAmount &&
        safeNum(tx.amount) >
          safeNum(advFilters.maxAmount)
      ) {
        return false
      }

      if (deferredSearch) {
        const term = normalizedSearch
        const description = normalizeFinancialSearch(
          tx.description || ''
        )
        const category = normalizeFinancialSearch(
          tx.categories?.name || ''
        )
        const notes = normalizeFinancialSearch(
          tx.notes || ''
        )

        if (advFilters.searchNotes) {
          return (
            description.includes(term) ||
            category.includes(term) ||
            notes.includes(term)
          )
        }

        return (
          description.includes(term) ||
          category.includes(term)
        )
      }

      return true
    }
  ),
    [
      transactionsWithJoin,
      startMonth,
      endMonth,
      todayIso,
      advFilters.status,
      advFilters.accountId,
      advFilters.minAmount,
      advFilters.maxAmount,
      advFilters.searchNotes,
      effectiveCategoryFilter,
      deferredSearch,
      normalizedSearch,
    ]
  )
  const pendingTxs = useMemo(
    () => filtered.filter(
      (tx: any) => isInboxCandidate(tx) && (tx.financialState?.dueDate || tx.date) <= todayIso
    ),
    [filtered,todayIso]
  )
  // V80 — o ledger preserva duas pernas; o extrato apresenta uma transferência.
  const displayTxs = useMemo(() => groupLedgerMovements(filtered).map(({ row: out, legs, transfer }) => {
    if (!transfer) return out
    const incoming = legs.find((leg: any) => leg.id !== out.id)
    return {
      ...out,
      _transferView: true,
      _fromAccount: accountById.get(out.account_id) || null,
      _toAccount: accountById.get(out.to_account_id) || accountById.get(incoming?.account_id) || null,
    }
  }), [filtered, accountById])
  // V189: agrupar apenas quando os lancamentos exibidos mudarem.
  const grouped = useMemo(
    () => groupByDate(displayTxs),
    [displayTxs]
  )

  const debtSearchTerm = normalizedSearch.trim()

  const visibleDebtReceivables = useMemo(() => {
    if (quickFilter !== 'pending') return []

    if (pendingKind === 'payable') return []

    if (
      advFilters.accountId ||
      effectiveCategoryFilter ||
      advFilters.status === 'done'
    ) {
      return []
    }

    return debtReceivablesForPeriod
      .filter((debt: any) => {
        if (advFilters.minAmount) {
          if (
            safeNum(debt.remaining) <
            safeNum(advFilters.minAmount)
          ) {
            return false
          }
        }

        if (advFilters.maxAmount) {
          if (
            safeNum(debt.remaining) >
            safeNum(advFilters.maxAmount)
          ) {
            return false
          }
        }

        if (!debtSearchTerm) return true

        const person = String(
          debt.person_name || ''
        ).toLowerCase()
        const description = String(
          debt.description || ''
        ).toLowerCase()

        return (
          person.includes(debtSearchTerm) ||
          description.includes(debtSearchTerm)
        )
      })
      .sort((a: any, b: any) => {
        const dueA = String(
          a.due_date || '9999-12-31'
        )
        const dueB = String(
          b.due_date || '9999-12-31'
        )

        return dueA.localeCompare(dueB)
      })
  }, [
    quickFilter,
    pendingKind,
    advFilters.accountId,
    effectiveCategoryFilter,
    advFilters.status,
    advFilters.minAmount,
    advFilters.maxAmount,
    debtReceivablesForPeriod,
    debtSearchTerm,
  ])

  const pendingCardDebts = useMemo(
    () => (quickFilter === 'all' ||
    quickFilter === 'income'
      ? debtReceivablesForPeriod.filter(
          (debt: any) => {
            if (!debtSearchTerm) return true

            return (
              String(debt.person_name || '')
                .toLowerCase()
                .includes(debtSearchTerm) ||
              String(debt.description || '')
                .toLowerCase()
                .includes(debtSearchTerm)
            )
          }
        )
      : []),
    [quickFilter, debtReceivablesForPeriod, debtSearchTerm]
  )
  // V191: uma passagem pelas transações e outra pelas dívidas.
  // As regras de classificação e a origem dos valores permanecem iguais.
  const pendingTotals = useMemo(() => {
    let payable = 0
    let receivableTransactions = 0

    for (const tx of pendingSummaryTxs) {
      if (getPendingDirection(tx) === 'payable') {
        payable += safeNum(tx.amount)
      }

      if (isStandalonePendingReceivable(tx)) {
        receivableTransactions += safeNum(tx.amount)
      }
    }

    let receivableDebts = 0

    for (const debt of debtReceivablesForPeriod) {
      receivableDebts += safeNum(debt.remaining)
    }

    return {
      payable,
      receivableTransactions,
      receivableDebts,
    }
  }, [pendingSummaryTxs, debtReceivablesForPeriod])

  const pendingPayableTotal = pendingTotals.payable
  const pendingReceivableTxTotal = pendingTotals.receivableTransactions
  const pendingDebtTotal = pendingTotals.receivableDebts
  const pendingReceivableTotal =
    pendingReceivableTxTotal + pendingDebtTotal

  const hasVisibleRows =
    displayTxs.length > 0 ||
    visibleDebtReceivables.length > 0

  // V189: reutilizar datas ordenadas enquanto lista e ordem
  // permanecerem iguais.
  const sortedDates = useMemo(
    () => Object.keys(grouped).sort(
      (a, b) =>
        advFilters.sortOrder === 'desc'
          ? b.localeCompare(a)
          : a.localeCompare(b)
    ),
    [grouped, advFilters.sortOrder]
  )

  // V194: datas agrupadas so precisam ser formatadas quando
  // os grupos ou o dia de referencia mudarem.
  const dateLabels = useMemo(
    () => new Map(
      sortedDates.map(date => [
        date,
        date === todayIso ? 'HOJE' : dateLabel(date)
      ])
    ),
    [sortedDates, todayIso]
  )

  // ✅ REMOVIDO useEffect com reload

  useEffect(() => {
    setLoadingPulse(pageLoading)
  }, [pageLoading])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) setShowExportMenu(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleExport = async (range: string) => {
    setShowExportMenu(false)
    if (!user?.id) return

    setExportStatus('exporting')
    try {
      const { csv, filename } = await exportTransactionsToCSV(user.id, effectiveContext, range)
      downloadCSV(csv, filename)
      setExportStatus('success')
      setTimeout(() => setExportStatus('idle'), 5000)
    } catch (err: any) {
      console.error(err)
      showToast(err.message || 'Erro ao exportar extrato.', 'error')
      setExportStatus('idle')
    }
  }

  const applyAdvancedFilters = () => {
    setAdvFilters(tempFilters)
    setShowFilterDrawer(false)
  }

  const resetAdvancedFilters = () => {
    // Limpar afeta somente o rascunho. A consulta muda exclusivamente ao aplicar.
    setTempFilters(defaultAdvFilters)
  }

  const hasAdvancedFilters =
    Boolean(
      advFilters.accountId ||
      effectiveCategoryFilter ||
      advFilters.minAmount ||
      advFilters.maxAmount ||
      advFilters.sortBy !== 'date' ||
      advFilters.sortOrder !== 'desc' ||
      advFilters.searchNotes ||
      advFilters.status !== 'all'
    );

  const hasActiveView = hasAdvancedFilters || quickFilter !== 'all' || pendingKind !== 'all' || Boolean(search.trim()) || !isCurrentMonth
  function resetVisibleView() {
    setSearch('')
    setQuickFilter('all')
    setPendingKind('all')
    setAdvFilters(defaultAdvFilters)
    setTempFilters(defaultAdvFilters)
    setCurrentDate(new Date())
    setShowFilterDrawer(false)
    router.replace('/transactions')
  }

  return (
    <div className="max-w-md mx-auto min-h-screen bg-[#F7F6F2] dark:bg-[#0E151B] pb-28 font-sans relative transition-colors duration-300">
      <TransferModal isOpen={commandTransferOpen} onClose={closeCommandTransfer} context={effectiveContext} />

      {(pageLoading || pendingCount > 0) && (
        <div className="fixed top-6 right-6 z-50">
          <div className="w-2.5 h-2.5 bg-teal-500 rounded-full animate-pulse shadow-[0_0_10px_rgba(20,184,166,0.8)]" />
        </div>
      )}

      <ExportFeedbackOverlay status={exportStatus} onClose={() => setExportStatus('idle')} />

      <div data-r463-scroll="normal" className="relative z-30 border-b border-gray-200/70 bg-[#F7F6F2] px-4 pb-3 pt-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto max-w-md">
          <div className="mb-3 flex items-center justify-between">
            <div className="min-w-0">
              <h1 className="text-[20px] font-bold tracking-[-0.025em] text-gray-950 dark:text-white">
                Transações
              </h1>
              <p className="mt-0.5 text-[11.5px] font-medium text-gray-400 dark:text-gray-500">
                Movimentações do seu financeiro
              </p>
            </div>

            <div className="relative shrink-0" ref={exportMenuRef}>
              <button
                type="button"
                aria-expanded={showExportMenu}
                aria-controls="dfl-export-options"
                aria-label="Exportar transações"
                title="Exportar"
                onClick={() => setShowExportMenu(!showExportMenu)}
                className={`flex h-10 w-10 items-center justify-center rounded-[14px] border transition-all active:scale-95 ${
                  showExportMenu
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-gray-200 bg-white text-gray-600 shadow-sm hover:bg-gray-50 dark:border-slate-700 dark:bg-slate-800 dark:text-gray-300 dark:hover:bg-slate-700'
                }`}
              >
                <Download size={17} />
              </button>

              {showExportMenu && (
                <div id="dfl-export-options" className="absolute right-0 top-[46px] z-50 w-48 rounded-[18px] border border-gray-200/80 bg-white p-2 shadow-xl shadow-black/10 animate-in fade-in zoom-in-95 duration-150 dark:border-slate-700 dark:bg-slate-800">
                  <div className="px-3 pb-1.5 pt-1">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400 dark:text-gray-500">
                      Exportar extrato
                    </p>
                  </div>

                  {[
                    { key: '7', label: 'Últimos 7 dias' },
                    { key: '14', label: 'Últimos 14 dias' },
                    { key: '30', label: 'Últimos 30 dias' },
                    { key: 'total', label: 'Todo o período' },
                  ].map(opt => (
                    <button
                      type="button"
                      key={opt.key}
                      onClick={() => handleExport(opt.key)}
                      className="flex w-full items-center rounded-[13px] px-3 py-2.5 text-left text-[13px] font-medium text-gray-700 transition-colors hover:bg-gray-50 active:bg-gray-100 dark:text-gray-200 dark:hover:bg-slate-700"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="mb-2.5 flex items-center gap-2">
            <div className="flex h-11 min-w-0 flex-1 items-center rounded-[15px] border border-gray-200/80 bg-white px-1 shadow-sm dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                aria-label="Mês anterior"
                onClick={() => setCurrentDate(subMonths(currentDate, 1))}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 active:scale-95 dark:hover:bg-slate-700 dark:hover:text-gray-200"
              >
                <ChevronLeft size={17} />
              </button>

              <div className="min-w-0 flex-1 text-center">
                <p className="truncate text-[13px] font-semibold capitalize text-gray-800 dark:text-gray-100">
                  {format(currentDate, 'MMMM yyyy', { locale: ptBR })}
                </p>
              </div>

              <button
                type="button"
                aria-label="Próximo mês"
                onClick={() => setCurrentDate(addMonths(currentDate, 1))}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 active:scale-95 dark:hover:bg-slate-700 dark:hover:text-gray-200"
              >
                <ChevronRight size={17} />
              </button>
            </div>

            <button
              type="button"
              aria-label="Filtros avançados"
              onClick={() => {
                setTempFilters(advFilters)
                setShowFilterDrawer(true)
              }}
              className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] border shadow-sm transition-all active:scale-95 ${
                hasAdvancedFilters
                  ? 'border-teal-600 bg-teal-600 text-white'
                  : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-50 dark:border-slate-700 dark:bg-slate-800 dark:text-gray-400 dark:hover:bg-slate-700'
              }`}
            >
              <Filter size={17} />

              {hasAdvancedFilters && (
                <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-[#F7F6F2] bg-amber-500 dark:border-[#0E151B]" />
              )}
            </button>
          </div>

          <div className="mb-2.5">
            <ContextToggle />
          </div>

          <ContextualCommandBar scope="transactions" />

          <div className="mb-2.5 flex h-11 items-center gap-2 rounded-[15px] border border-gray-200/80 bg-white px-3 shadow-sm transition-all focus-within:border-teal-500/50 focus-within:ring-2 focus-within:ring-teal-500/10 dark:border-slate-700 dark:bg-slate-800">
            <Search size={17} className="shrink-0 text-gray-400" />

            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar por nome ou categoria"
              aria-label="Buscar transações por nome ou categoria"
              aria-describedby="transaction-search-status"
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent text-[13.5px] font-medium text-gray-800 outline-none placeholder:text-gray-400 dark:text-gray-100"
            />

            {search && (
              <button
                type="button"
                aria-label="Limpar busca"
                onClick={() => setSearch('')}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-slate-700 dark:hover:text-gray-300"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div
            id="transaction-search-status" data-search-mode="deferred"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="empty:hidden px-1 text-[11px] font-medium text-gray-500 dark:text-gray-400"
          >
            {search.trim() && (
              searchUpdating ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 size={12} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                  Atualizando resultados…
                </span>
              ) : (
                <span>
                  {displayTxs.length} lançamento(s) encontrado(s)
                  {visibleDebtReceivables.length > 0
                    ? ` · ${visibleDebtReceivables.length} valor(es) a receber`
                    : ''}
                </span>
              )
            )}
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-[16px] bg-gray-100 p-1 sm:grid-cols-6 dark:bg-slate-800/80">
            {[
              {
                key: 'all',
                label: 'Todas',
                icon: ReceiptText,
                active: 'bg-white text-gray-900 shadow-sm dark:bg-slate-700 dark:text-white',
              },
              {
                key: 'income',
                label: 'Receitas',
                icon: ArrowUp,
                active: 'bg-emerald-50 text-emerald-700 shadow-sm dark:bg-emerald-500/15 dark:text-emerald-400',
              },
              {
                key: 'expense',
                label: 'Despesas',
                icon: ArrowDown,
                active: 'bg-rose-50 text-rose-700 shadow-sm dark:bg-rose-500/15 dark:text-rose-400',
              },
              {
                key: 'transfer',
                label: 'Transf.',
                icon: ArrowLeftRight,
                active: 'bg-blue-50 text-blue-700 shadow-sm dark:bg-blue-500/15 dark:text-blue-400',
              },
              {
                key: 'pending',
                label: 'Pend.',
                icon: Clock,
                active: 'bg-amber-50 text-amber-700 shadow-sm dark:bg-amber-500/15 dark:text-amber-400',
              },
              {
                key: 'reserves',
                label: 'Reservas',
                icon: Target,
                active: 'bg-teal-50 text-teal-700 shadow-sm dark:bg-teal-500/15 dark:text-teal-300',
              },
            ].map(f => {
              const QuickIcon = f.icon
              const selected = quickFilter === f.key

              return (
                <button
                  type="button"
                  key={f.key}
                  aria-pressed={selected}
                  onClick={() => setQuickFilter(f.key as QuickFilter)}
                  className={`flex h-[42px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-[12px] border border-transparent text-[9.5px] font-semibold transition-all active:scale-[0.97] ${
                    selected
                      ? f.active
                      : 'bg-transparent text-gray-500 hover:bg-white/70 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-slate-700/70 dark:hover:text-gray-200'
                  }`}
                >
                  <QuickIcon size={15} strokeWidth={2.25} />
                  <span className="max-w-full truncate px-0.5">
                    {f.label}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="mt-2 flex min-h-9 flex-wrap items-center justify-between gap-2 px-1" aria-live="polite">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {pageLoading ? 'Conferindo lançamentos…' : `${displayTxs.length} lançamento${displayTxs.length === 1 ? '' : 's'}${visibleDebtReceivables.length ? ` · ${visibleDebtReceivables.length} a receber` : ''}`}
            </p>
            {hasActiveView && <button type="button" onClick={resetVisibleView} className="min-h-10 rounded-xl border border-teal-200 px-3 text-[11px] font-bold text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-teal-800 dark:text-teal-300">Limpar visualização</button>}
          </div>
          {quickFilter === 'pending' && (
            <div className="mt-2">
            <p className="mb-1.5 px-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">Pendências de {format(currentDate, 'MMMM yyyy', { locale: ptBR })} até hoje{isCurrentMonth ? '; dívidas vencidas ou de hoje incluídas' : ''}. Não inclui faturas futuras.</p>
            <div className="grid grid-cols-3 gap-1 rounded-[14px] border border-gray-200/70 bg-white p-1 dark:border-slate-700 dark:bg-slate-800">
              {[
                {
                  key: 'all',
                  label: 'Tudo',
                  display: `${
                    pendingSummaryTxs.length +
                    debtReceivablesForPeriod.length
                  } itens`,
                },
                {
                  key: 'payable',
                  label: 'A pagar',
                  display: hideValues?'••••':formatCurrency(
                    pendingPayableTotal
                  ),
                },
                {
                  key: 'receivable',
                  label: 'A receber',
                  display: hideValues?'••••':formatCurrency(
                    pendingReceivableTotal
                  ),
                },
              ].map((option) => (
                <button
                  type="button"
                  key={option.key}
                  aria-pressed={pendingKind === option.key}
                  onClick={() =>
                    setPendingKind(
                      option.key as PendingKind
                    )
                  }
                  className={`rounded-[11px] px-2 py-2 text-center transition-all active:scale-[0.97] ${
                    pendingKind === option.key
                      ? option.key === 'payable'
                        ? 'bg-red-50 text-red-600 shadow-sm dark:bg-red-500/10 dark:text-red-400'
                        : option.key === 'receivable'
                          ? 'bg-emerald-50 text-emerald-700 shadow-sm dark:bg-emerald-500/10 dark:text-emerald-400'
                          : 'bg-gray-100 text-gray-900 shadow-sm dark:bg-slate-700 dark:text-white'
                      : 'text-gray-400 hover:bg-gray-50 dark:text-gray-500 dark:hover:bg-slate-700/50'
                  }`}
                >
                  <span className="block text-[10px] font-bold">
                    {option.label}
                  </span>
                  <span className="mt-0.5 block break-words text-[11px] font-semibold tabular-nums opacity-80">
                    {option.display}
                  </span>
                </button>
              ))}
            </div>
            </div>
          )}

          {quickFilter === 'pending' && (
            <button
              type="button"
              onClick={() => router.push('/conciliation')}
              className="mt-2 flex h-10 w-full items-center justify-between rounded-[14px] border border-amber-200/70 bg-amber-50/70 px-3 text-left transition-all active:scale-[0.985] dark:border-amber-500/20 dark:bg-amber-500/10"
            >
              <span className="min-w-0">
                <span className="block text-[11px] font-bold text-amber-800 dark:text-amber-300">
                  Revisar e conciliar
                </span>

                <span className="block truncate text-[9.5px] font-medium text-amber-700/70 dark:text-amber-400/70">
                  Somente vencidas e de hoje entram na fila operacional
                </span>
              </span>

              <ChevronRight
                size={15}
                className="shrink-0 text-amber-500"
              />
            </button>
          )}
        </div>
      </div>

      <div className="px-4 pt-3">
        {pageLoading ? (
          <TransactionsSkeleton />
        ) : !hasVisibleRows ? (
          <div className="flex flex-col items-center py-20 text-gray-400 dark:text-gray-500 animate-in fade-in duration-300">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-gray-200/70 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
              <ReceiptText
                size={28}
                className="opacity-30"
              />
            </div>
            <p className="text-[15px] font-semibold text-gray-800 dark:text-gray-200">
              Nenhum registro
            </p>
            <p className="mt-1 max-w-[240px] text-center text-[12px] text-gray-400 dark:text-gray-500">
              {quickFilter === 'pending'
                ? 'Nenhuma conta a pagar ou valor a receber neste período.'
                : 'Tente alterar os filtros ou adicione um novo registro.'}
            </p>
          </div>
        ) : (
          <>
            {quickFilter !== 'pending' &&
              !hasAdvancedFilters &&
              (pendingTxs.length > 0 ||
                pendingCardDebts.length > 0) && (
                <PendingCard
                  txs={pendingTxs}
                  debts={pendingCardDebts}
                  loading={false}
                  hideValues={hideValues}
                />
              )}

            {quickFilter === 'pending' &&
              visibleDebtReceivables.length > 0 && (
                <div className="mb-4">
                  <div className="mb-2 flex items-center gap-2 px-1">
                    <p className="text-[10px] font-bold uppercase tracking-[0.11em] text-emerald-600 dark:text-emerald-400">
                      Quem me deve
                    </p>
                    <div className="h-px flex-1 bg-emerald-100 dark:bg-emerald-500/10" />
                  </div>

                  <div className="overflow-hidden rounded-[18px] border border-emerald-100 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.025)] dark:border-emerald-500/10 dark:bg-slate-800/80">
                    {visibleDebtReceivables.map(
                      (debt: any, index: number) => (
                        <button
                          key={debt.id}
                          type="button"
                          onClick={() =>
                            router.push(
                              `/debts/details?id=${encodeURIComponent(debt.id)}`
                            )
                          }
                          data-finance-list-row
                          className={`flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-emerald-50/40 active:bg-emerald-50 dark:hover:bg-emerald-500/5 ${
                            index !==
                            visibleDebtReceivables.length -
                              1
                              ? 'border-b border-gray-100 dark:border-slate-700/55'
                              : ''
                          }`}
                        >
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
                            <User size={19} />
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-semibold text-gray-900 dark:text-gray-100">
                              {debt.person_name ||
                                'Valor a receber'}
                            </p>
                            <p className="mt-0.5 truncate text-[11.5px] font-medium text-emerald-600 dark:text-emerald-400">
                              A receber
                              {debt.due_date
                                ? ` · ${dateLabel(
                                    debt.due_date
                                  )}`
                                : ' · Sem vencimento'}
                            </p>
                          </div>

                          <p className="shrink-0 text-[14px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                            {hideValues?'••••':'+'+formatCurrency(debt.remaining)}
                          </p>
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}

            <div aria-busy={searchUpdating}
              className="space-y-4 pb-24 animate-in fade-in duration-500">
              {sortedDates.map(date => (
                <div
                  key={date}
                  className="relative [content-visibility:auto] [contain-intrinsic-size:auto_180px]"
                >
                  <div className="mb-2 flex items-center gap-2 px-1">
                    <p className="text-[10px] font-bold uppercase tracking-[0.11em] text-gray-400 dark:text-gray-500">
                      {dateLabels.get(date) ?? date}
                    </p>
                    <div className="h-px flex-1 bg-gray-200/80 dark:bg-slate-800" />
                  </div>

                  <div className="overflow-hidden rounded-[18px] border border-gray-200/70 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.025)] dark:border-slate-800 dark:bg-slate-800/80">
                    {grouped[date].map((t, index) => (
                      <MemoTransactionItem
                        key={t.id}
                        transaction={t}
                        index={index}
                        totalItems={grouped[date].length}
                        hideValues={hideValues}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {showFilterDrawer && createPortal(
        <div className="fixed inset-0 z-[99999] flex items-end justify-center bg-black/40 backdrop-blur-sm transition-opacity duration-300">
          <div className="absolute inset-0" onClick={() => setShowFilterDrawer(false)} />

          <div role="dialog" aria-modal="true" aria-label="Filtros avançados" className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-t-[32px] flex flex-col animate-in slide-in-from-bottom-full duration-300 motion-reduce:animate-none shadow-2xl max-h-[85dvh]">
            
            <div className="shrink-0 px-6 pt-4 pb-4 border-b border-gray-100 dark:border-slate-800/60 bg-white dark:bg-slate-900 rounded-t-[32px]">
              <div className="w-12 h-1.5 bg-gray-200 dark:bg-slate-700 rounded-full mx-auto mb-6" />
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-[20px] font-bold text-gray-900 dark:text-white">Filtros</h2>
                  <p className="text-[13px] text-gray-500 dark:text-gray-400 mt-1">Refine a análise exibida</p>
                </div>
                <button onClick={() => setShowFilterDrawer(false)} className="p-2 -mr-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 touch-manipulation" type="button" aria-label="Fechar filtros avançados" title="Fechar filtros avançados">
                  <X size={22} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6 pb-6 custom-scrollbar">
              
              <div>
                <label className="text-[14px] font-bold text-gray-800 dark:text-gray-200 mb-3 block">Status</label>
                <div className="flex bg-gray-50 dark:bg-slate-800 p-1 rounded-[16px] border border-gray-100 dark:border-slate-700">
                  {[
                    { key: 'all', label: 'Todos' },
                    { key: 'done', label: 'Efetivados' },
                    { key: 'pending', label: 'Pendentes' }
                  ].map(opt => (
                    <button
                      key={opt.key}
                      onClick={() => setTempFilters({ ...tempFilters, status: opt.key as any })}
                      className={`flex-1 py-2.5 text-[13px] font-bold rounded-[12px] transition-all ${
                        tempFilters.status === opt.key
                          ? 'bg-white dark:bg-slate-700 text-gray-900 dark:text-white shadow-sm'
                          : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-[14px] font-bold text-gray-800 dark:text-gray-200 mb-3 block">Conta</label>
                <div className="relative">
                  <SelectField value={tempFilters.accountId} onChange={(value) => setTempFilters({ ...tempFilters, accountId: value })} title="Filtrar por conta" placeholder="Todas as contas" options={[{value:'',label:'Todas as contas'}, ...(localAccounts || []).map((acc:any)=>({value:acc.id,label:acc.name}))]} className="h-[54px] rounded-[18px] border-gray-100 bg-gray-50 dark:border-slate-700 dark:bg-slate-800" />
                  <ChevronDown size={18} className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                </div>
              </div>

              <div>
                <label className="text-[14px] font-bold text-gray-800 dark:text-gray-200 mb-3 block">Categoria</label>
                <div className="relative">
                  <SelectField value={tempFilters.categoryId} onChange={(value) => setTempFilters({ ...tempFilters, categoryId: value })} title="Filtrar por categoria" placeholder="Todas as categorias" options={[{value:'',label:'Todas as categorias'}, ...drawerCategories.map((cat:any)=>({value:cat.id,label:cat.name}))]} className="h-[54px] rounded-[18px] border-gray-100 bg-gray-50 dark:border-slate-700 dark:bg-slate-800" />
                  <ChevronDown size={18} className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                </div>
              </div>

              <div>
                <label className="text-[14px] font-bold text-gray-800 dark:text-gray-200 mb-3 block">Faixa de Valor</label>
                <div className="flex gap-3">
                  <div className="flex-1 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-[18px] p-3 px-4 focus-within:ring-2 focus-within:ring-teal-500/20 transition-all">
                    <span className="text-[11px] text-gray-400 font-semibold mb-1 block">Mínimo</span>
                    <div className="flex items-center">
                      <span className="text-[14px] text-gray-400 font-semibold mr-1.5">R$</span>
                      <input type="text" inputMode="decimal" enterKeyHint="done" placeholder="0,00" value={tempFilters.minAmount} onChange={(e) => setTempFilters({ ...tempFilters, minAmount: e.target.value })} className="bg-transparent w-full text-[15px] font-bold outline-none text-gray-800 dark:text-gray-200" />
                    </div>
                  </div>
                  <div className="flex-1 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-[18px] p-3 px-4 focus-within:ring-2 focus-within:ring-teal-500/20 transition-all">
                    <span className="text-[11px] text-gray-400 font-semibold mb-1 block">Máximo</span>
                    <div className="flex items-center">
                      <span className="text-[14px] text-gray-400 font-semibold mr-1.5">R$</span>
                      <input type="text" inputMode="decimal" enterKeyHint="done" placeholder="0,00" value={tempFilters.maxAmount} onChange={(e) => setTempFilters({ ...tempFilters, maxAmount: e.target.value })} className="bg-transparent w-full text-[15px] font-bold outline-none text-gray-800 dark:text-gray-200" />
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[14px] font-bold text-gray-800 dark:text-gray-200 mb-3 block">Ordenar por</label>
                <div className="flex flex-wrap gap-2">
                  {[
                    { key: 'date', label: 'Data' },
                    { key: 'amount', label: 'Valor' },
                    { key: 'category', label: 'Categoria' }
                  ].map(o => (
                    <button
                      key={o.key} type="button"
                      onClick={() => setTempFilters({ ...tempFilters, sortBy: o.key as any })}
                      className={`px-4 py-2.5 rounded-[14px] text-[13px] font-bold transition-all ${
                        tempFilters.sortBy === o.key 
                          ? 'bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-400 ring-1 ring-teal-500/50' 
                          : 'bg-gray-50 dark:bg-slate-800 text-gray-600 dark:text-gray-300 border border-gray-100 dark:border-slate-700'
                      }`}
                    >
                      {o.label}
                    </button>
                  ))}

                  <div className="w-[1px] h-6 bg-gray-200 dark:bg-slate-700 my-auto mx-1" />

                  <button
                    type="button"
                    onClick={() => setTempFilters({ ...tempFilters, sortOrder: tempFilters.sortOrder === 'asc' ? 'desc' : 'asc' })}
                    className="px-4 py-2.5 rounded-[14px] bg-gray-50 dark:bg-slate-800 text-gray-600 dark:text-gray-300 border border-gray-100 dark:border-slate-700 text-[13px] font-bold flex items-center gap-2 hover:bg-gray-100 transition-colors"
                  >
                    {tempFilters.sortOrder === 'asc' ? <SortAsc size={16} /> : <SortDesc size={16} />}
                    <span className="whitespace-nowrap">{tempFilters.sortOrder === 'asc' ? 'Crescente' : 'Decrescente'}</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between mt-2">
                <div>
                  <p className="text-[14px] font-bold text-gray-800 dark:text-gray-200">Buscar nas observações</p>
                  <p className="text-[12px] text-gray-400 mt-0.5">Incluir descrições detalhadas na busca</p>
                </div>
                <button
                  type="button"
                  onClick={() => setTempFilters({ ...tempFilters, searchNotes: !tempFilters.searchNotes })}
                  className={`w-12 h-7 rounded-full relative transition-colors shadow-inner shrink-0 ${tempFilters.searchNotes ? 'bg-teal-600' : 'bg-gray-200 dark:bg-slate-700'}`}
                >
                  <div className={`absolute top-1 w-5 h-5 bg-white rounded-full transition-transform shadow-sm ${tempFilters.searchNotes ? 'right-1' : 'left-1'}`} />
                </button>
              </div>

            </div>

            <div className="shrink-0 px-6 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] bg-white dark:bg-slate-900 border-t border-gray-100 dark:border-slate-800/60">
              <div className="flex gap-3">
                <button 
                  type="button" 
                  onClick={resetAdvancedFilters} 
                  className="w-1/3 py-4 bg-gray-50 dark:bg-slate-800 text-gray-700 dark:text-gray-300 rounded-[18px] font-bold active:scale-[0.98] transition-all text-[15px]"
                >
                  Limpar
                </button>
                <button 
                  type="button" 
                  onClick={applyAdvancedFilters} 
                  className="w-2/3 py-4 bg-teal-700 text-white rounded-[18px] font-bold shadow-sm shadow-teal-700/20 active:scale-[0.98] transition-all text-[15px]"
                >
                  Aplicar filtros
                </button>
              </div>
            </div>

          </div>
        </div>,
        document.body
      )}

    </div>
  )
}
