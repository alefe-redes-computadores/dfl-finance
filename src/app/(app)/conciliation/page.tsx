'use client'
import PremiumDateField from '@/components/PremiumDateField'

import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  FileSearch,
  Inbox,
  Landmark,
  Pencil,
  ReceiptText,
  RefreshCcw,
  SearchCheck,
  WalletCards,
  X,
} from 'lucide-react'
import PageHeader from '@/components/PageHeader'
import CertimContextualCard from '@/components/CertimContextualCard'
import { db } from '@/lib/db'
import { useAuth } from '@/lib/hooks/useAuth'
import { useContext_ } from '@/components/ContextToggle'
import { useToast } from '@/contexts/ToastContext'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'
import {
  conciliatePendingTransaction,
  saveConciliationReview,
} from '@/lib/conciliationOperations'
import Skeleton from '@/components/Skeleton'
import { resolveKnownCommitments } from '@/lib/financialCommitments'
import { belongsInFinancialInbox, inboxState, pendingDueDate, needsFinancialReview, financialReviewReason } from '@/lib/inboxPolicy'
import { filterConciliationView, type InboxDirection } from '@/lib/conciliationViewPolicy'
import { sortConciliationView, type InboxSort } from '@/lib/conciliationViewSort'
import { StatementConciliationPanel } from '@/components/StatementConciliationPanel'

function safeNum(value: unknown) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function localIsoDate(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatMoney(value: number) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value)
}

function sourceMeta(source?: string | null) {
  switch (source) {
    case 'ai_ocr':
      return { label: 'Comprovante/OCR', review: true, icon: ReceiptText }
    case 'csv':
    case 'csv_import':
    case 'ofx_import':
    case 'ofx_merged':
      return { label: 'Importação · revisar', review: true, icon: FileSearch }
    case 'whatsapp':
      return { label: 'WhatsApp · revisar', review: true, icon: SearchCheck }
    case 'recurring':
      return { label: 'Recorrente', review: false, icon: RefreshCcw }
    default:
      return { label: 'Manual', review: false, icon: Pencil }
  }
}

type ReviewDraft = {
  id: string
  description: string
  amount: string
  date: string
  account_id: string
  category_id: string
  type: string
}

export default function ConciliationPage() {
  const router = useRouter()
  const { user } = useAuth()
  const { context, appMode } = useContext_()
  const effectiveContext = appMode === 'personal_only' ? 'personal' : context
  const [activeTab, setActiveTab] = useState<'inbox' | 'statement'>('inbox')
  const { showToast } = useToast()
  const { light, success, error: errorHaptic } = useHapticFeedback()
  const [processingId, setProcessingId] = useState<string | null>(null)
  const [review, setReview] = useState<ReviewDraft | null>(null)
  const [filter, setFilter] = useState<'all' | 'overdue' | 'today' | 'review'>('all')
  const [search, setSearch] = useState('')
  const [direction, setDirection] = useState<InboxDirection>('all')
  const [sortMode, setSortMode] = useState<InboxSort>('priority')
  const [visibleLimit, setVisibleLimit] = useState(30)

  // R389: filtros sempre operam sobre a lista completa.
  // Apenas a renderizacao dos cards e progressiva.
  useEffect(() => {
    setVisibleLimit(30)
  }, [filter, search, direction, sortMode, effectiveContext])

  const data = useLiveQuery(async () => {
    if (!user?.id) return { transactions: [], accounts: [], categories: [], otherObligations: [] }

    const [transactions, accounts, categories, creditCards, creditInvoices, debts, loans, financings] = await Promise.all([
      db.transactions.where('[user_id+context]').equals([user.id, effectiveContext]).toArray(),
      db.accounts.where('[user_id+context]').equals([user.id, effectiveContext]).toArray(),
      db.categories.where('[user_id+context]').equals([user.id, effectiveContext]).toArray(),
      db.credit_cards.where('[user_id+context]').equals([user.id,effectiveContext]).toArray(),
      db.credit_invoices.where('user_id').equals(user.id).filter(i=>i.context===effectiveContext).toArray(),
      db.debts.where('[user_id+context]').equals([user.id,effectiveContext]).toArray(),
      db.loans.where('[user_id+context]').equals([user.id,effectiveContext]).toArray(),
      db.financings.where('[user_id+context]').equals([user.id,effectiveContext]).toArray(),
    ])

    const today = localIsoDate()

    return {
      otherObligations: resolveKnownCommitments(effectiveContext,transactions,{creditCards,creditInvoices,debts,loans,financings}).entries.filter(e=>e.source!=='transaction'&&e.direction==='expense'&&e.overdue),
      transactions: transactions
        .filter((tx: any) => {
          return belongsInFinancialInbox(tx, today)
        })
        .sort((a: any, b: any) => {
          const reviewDiff = Number(sourceMeta(b.source).review) - Number(sourceMeta(a.source).review)
          if (reviewDiff) return reviewDiff
          return String(pendingDueDate(a) || '').localeCompare(String(pendingDueDate(b) || ''))
        }),
      accounts: accounts.filter((item: any) => item.context === effectiveContext && !item.is_archived),
      categories: categories.filter((item: any) => item.context === effectiveContext),
    }
  }, [user?.id, effectiveContext])

  const transactions = useMemo(() => data?.transactions ?? [], [data?.transactions])
  const accounts = useMemo(() => data?.accounts ?? [], [data?.accounts])
  const categories = useMemo(() => data?.categories ?? [], [data?.categories])
  const loading = data === undefined
  const today = localIsoDate()

  const stats = useMemo(() => {
    return transactions.reduce(
      (acc, tx: any) => {
        const date = pendingDueDate(tx)
        const amount = safeNum(tx.amount)
        if (date && date < today) acc.overdue++
        if (date === today) acc.today++
        if (inboxState(tx, today).review) acc.review++
        if (tx.type === 'income') acc.receivable += amount
        else acc.payable += amount
        return acc
      },
      { overdue: 0, today: 0, review: 0, payable: 0, receivable: 0 }
    )
  }, [transactions, today])

  const visible = useMemo(() => {
    return transactions.filter((tx: any) => {
      const date = pendingDueDate(tx)
      if (filter === 'overdue') return Boolean(date && date < today)
      if (filter === 'today') return date === today
      if (filter === 'review') return inboxState(tx, today).review
      return true
    })
  }, [transactions, filter, today])

  const displayed = useMemo(
    () => sortConciliationView(
      filterConciliationView(visible, direction, search),
      sortMode,
      pendingDueDate,
      tx => inboxState(tx, today).review,
      today
    ),
    [visible, direction, search, sortMode, today]
  )

  const renderedPendings = useMemo(
    () => displayed.slice(0, visibleLimit),
    [displayed, visibleLimit]
  )

  const remainingPendings = Math.max(
    0,
    displayed.length - renderedPendings.length
  )

  const accountMap = useMemo(
    () => new Map(accounts.map((item: any) => [item.id, item])),
    [accounts]
  )
  const categoryMap = useMemo(
    () => new Map(categories.map((item: any) => [item.id, item])),
    [categories]
  )

  const openReview = (tx: any) => {
    light()
    setReview({
      id: tx.id,
      description: tx.description || '',
      amount: String(safeNum(tx.amount)),
      date: pendingDueDate(tx) || '',
      account_id: tx.account_id || '',
      category_id: tx.category_id || '',
      type: tx.type,
    })
  }

  const saveReview = async () => {
    if (!user?.id || !review || processingId) return
    setProcessingId(review.id)
    try {
      await saveConciliationReview(user.id, review.id, {
        description: review.description,
        amount: Number(review.amount.replace(',', '.')),
        date: review.date,
        account_id: review.account_id,
        category_id: review.category_id || null,
      })
      success()
      showToast('Revisão salva sem movimentar saldo. Itens futuros continuam no planejamento.', 'success')
      setReview(null)
    } catch (error: any) {
      errorHaptic()
      showToast(error?.message || 'Não foi possível salvar a revisão.', 'error')
    } finally {
      setProcessingId(null)
    }
  }

  const conciliate = async (tx: any) => {
    if (!user?.id || processingId) return
    if (!tx.account_id) {
      openReview(tx)
      showToast('Escolha a conta antes de conciliar.', 'warning')
      return
    }

    setProcessingId(tx.id)
    try {
      const result = await conciliatePendingTransaction(user.id, tx.id)
      success()
      showToast(
        result.alreadyDone
          ? 'Esta transação já estava concluída.'
          : tx.type === 'income'
            ? 'Recebimento conciliado e saldo atualizado.'
            : 'Pagamento conciliado e saldo atualizado.',
        'success'
      )
    } catch (error: any) {
      errorHaptic()
      showToast(error?.message || 'Não foi possível conciliar.', 'error')
    } finally {
      setProcessingId(null)
    }
  }

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[#F7F6F2] px-4 pt-6 dark:bg-[#0E151B]">
        <Skeleton count={6} />
      </div>
    )
  }

  return (
    <div className="mx-auto min-h-[100dvh] max-w-md bg-[#F7F6F2] pb-28 transition-colors dark:bg-[#0E151B]">
      <PageHeader
        variant="internal"
        title="Inbox financeira"
        subtitle="Revise pendências e confirmações · extrato bancário em Importar"
        onBack={() => router.push('/more')}
        backLabel="Voltar para Mais opções"
        certimHref="/search"
        rightSlot={
          <div className="flex h-10 min-w-10 items-center justify-center rounded-[14px] bg-emerald-500/10 px-3 text-[12px] font-semibold text-emerald-700 dark:bg-[#50C9A0]/15 dark:text-[#50C9A0]">
            {transactions.length}
          </div>
        }
      />

      <main className="space-y-4 px-4 pt-3">
        <div role="tablist" aria-label="Modo de conciliação" className="grid grid-cols-2 gap-1.5 rounded-[16px] bg-black/5 p-1 dark:bg-white/5">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'inbox'}
            onClick={() => setActiveTab('inbox')}
            className={`min-h-10 rounded-[12px] text-[12px] font-semibold transition ${
              activeTab === 'inbox'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#131C24] dark:text-[#F3F5F7]'
                : 'text-slate-500 dark:text-[#9DB4CA]'
            }`}
          >
            Inbox ({transactions.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'statement'}
            onClick={() => setActiveTab('statement')}
            className={`min-h-10 rounded-[12px] text-[12px] font-semibold transition ${
              activeTab === 'statement'
                ? 'bg-white text-emerald-700 shadow-sm dark:bg-[#131C24] dark:text-[#50C9A0]'
                : 'text-slate-500 dark:text-[#9DB4CA]'
            }`}
          >
            Extrato × Lançamentos
          </button>
        </div>

        {activeTab === 'statement' ? (
          <StatementConciliationPanel />
        ) : (
        <>
        <CertimContextualCard
          form={transactions.length > 0 ? 'contextual' : 'silent'}
          title={transactions.length > 0 ? `${transactions.length} lançamento(s) aguardando revisão` : undefined}
          evidence={transactions.length > 0 ? 'Revise categoria, conta e descrição antes de confirmar. Nada é alterado automaticamente.' : undefined}
        />
        <section aria-label="Encontrar pendências" className="rounded-2xl border border-black/5 bg-white p-3 dark:border-white/10 dark:bg-[#131C24]">
          <label htmlFor="conciliation-search" className="text-[11px] font-bold text-gray-600 dark:text-slate-300">
            Buscar nesta Inbox
          </label>
          <input
            id="conciliation-search"
            type="search"
            value={search}
            onChange={e=>setSearch(e.target.value)}
            placeholder="Descrição ou origem..."
            className="mt-2 min-h-11 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
          <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label="Tipo de movimentação">
            {([
              ['all','Todas'],
              ['expense','Saídas'],
              ['income','Entradas']
            ] as const).map(([value,label])=>(
              <button key={value} type="button"
                onClick={()=>setDirection(value)}
                aria-pressed={direction===value}
                className={`min-h-11 rounded-xl border px-2 text-xs font-semibold ${
                  direction===value
                    ? 'border-sky-600 bg-sky-50 text-sky-800 dark:bg-sky-900/30 dark:text-sky-200'
                    : 'border-gray-200 text-gray-500 dark:border-slate-700 dark:text-slate-300'
                }`}
              >{label}</button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label htmlFor="conciliation-sort" className="text-[11px] font-semibold text-gray-600 dark:text-slate-300">
              Ordenar
            </label>
            <select id="conciliation-sort" value={sortMode}
              onChange={e=>setSortMode(e.target.value as InboxSort)}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-2 text-xs text-gray-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white">
              <option value="priority">Prioridade</option>
              <option value="date">Vencimento</option>
              <option value="amount">Maior valor</option>
            </select>
            <button type="button"
              onClick={()=>{
                setSearch('')
                setDirection('all')
                setFilter('all')
                setSortMode('priority')
              }}
              className="min-h-11 rounded-xl border border-gray-200 px-3 text-xs font-semibold text-gray-600 dark:border-slate-700 dark:text-slate-200">
              Limpar filtros
            </button>
          </div>
          <p role="status" aria-live="polite" aria-atomic="true" className="mt-2 text-[11px] leading-relaxed text-gray-500 dark:text-slate-400">
            {renderedPendings.length} exibidas de {displayed.length} encontradas ({transactions.length} na Inbox).
            Valores da Inbox não equivalem a saldo bancário confirmado.
          </p>
        </section>
        <section className="overflow-hidden rounded-[26px] border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-slate-900">
          <div className="p-4">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400">
                <Inbox size={21} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-bold text-gray-900 dark:text-white">O que precisa de você</p>
                <p className="mt-0.5 text-[11px] leading-4 text-gray-400">
                  Pendências de lançamentos para conciliar, inclusive importações. Faturas e contratos são tratados na área responsável.
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2">
              {[
                { label: 'Atrasadas', value: stats.overdue, icon: AlertCircle, cls: 'text-red-600 bg-red-50 dark:bg-red-500/10 dark:text-red-400' },
                { label: 'Hoje', value: stats.today, icon: Clock3, cls: 'text-amber-700 bg-amber-50 dark:bg-amber-500/10 dark:text-amber-400' },
                { label: 'Revisar', value: stats.review, icon: SearchCheck, cls: 'text-violet-700 bg-violet-50 dark:bg-violet-500/10 dark:text-violet-400' },
              ].map(({ label, value, icon: Icon, cls }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setFilter(label === 'Atrasadas' ? 'overdue' : label === 'Hoje' ? 'today' : 'review')}
                  className={`min-w-0 rounded-[17px] p-3 text-left active:scale-[0.98] ${cls}`}
                >
                  <Icon size={16} />
                  <p className="mt-2 text-[19px] font-bold leading-none">{value}</p>
                  <p className="mt-1 truncate text-[9px] font-bold uppercase tracking-wide opacity-70">{label}</p>
                </button>
              ))}
            </div>

            {Boolean(data?.otherObligations?.length) && <div className="mt-3 rounded-xl border border-amber-200 p-3 text-xs dark:border-amber-800">
              <p className="font-semibold">{data?.otherObligations?.length} obrigação(ões) vencida(s) em faturas ou contratos</p>
              <p className="mt-1">Conferir na área responsável; não entram novamente na lista de lançamentos.</p>
            </div>}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="min-w-0 rounded-[17px] border border-red-100 bg-red-50/40 p-3 dark:border-red-500/10 dark:bg-red-500/5">
                <p className="text-[9px] font-bold uppercase tracking-wide text-red-500/70">A pagar</p>
                <p className="mt-1 truncate text-[13px] font-bold text-red-600 dark:text-red-400">{formatMoney(stats.payable)}</p>
              </div>
              <div className="min-w-0 rounded-[17px] border border-emerald-100 bg-emerald-50/40 p-3 dark:border-emerald-500/10 dark:bg-emerald-500/5">
                <p className="text-[9px] font-bold uppercase tracking-wide text-emerald-600/70">A receber</p>
                <p className="mt-1 truncate text-[13px] font-bold text-emerald-700 dark:text-emerald-400">{formatMoney(stats.receivable)}</p>
              </div>
            </div>
          </div>

          <div className="flex gap-2 overflow-x-auto border-t border-gray-100 px-4 py-3 scrollbar-hide dark:border-slate-800">
            {[
              ['all', 'Todas'],
              ['overdue', 'Atrasadas'],
              ['today', 'Hoje'],
              ['review', 'Automação'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => { light(); setFilter(key as typeof filter) }}
                className={`shrink-0 rounded-full border px-3 py-2 text-[11px] font-bold ${
                  filter === key
                    ? 'border-gray-900 bg-gray-900 text-white dark:border-white dark:bg-white dark:text-gray-900'
                    : 'border-gray-200 bg-white text-gray-500 dark:border-slate-700 dark:bg-slate-900 dark:text-gray-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </section>

        {displayed.length === 0 ? (
          <section className="flex flex-col items-center justify-center rounded-[26px] border border-black/5 bg-white px-6 py-14 text-center shadow-sm dark:border-white/5 dark:bg-slate-900">
            <div className="flex h-14 w-14 items-center justify-center rounded-[20px] bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
              <Check size={24} />
            </div>
            <h2 className="mt-4 text-[16px] font-bold text-gray-900 dark:text-white">
              {transactions.length === 0 ? 'Inbox em dia' : 'Nenhum resultado para os filtros'}
            </h2>
            <p className="mt-1 max-w-[250px] text-[11px] leading-5 text-gray-400">
              {transactions.length === 0
                ? 'Nenhum item desta fila exige revisão agora. Cartões e contratos continuam nos seus próprios fluxos.'
                : 'As outras pendências continuam preservadas na caixa de revisão.'}
            </p>
            {transactions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSearch('')
                  setDirection('all')
                  setFilter('all')
                  setSortMode('priority')
                  setVisibleLimit(30)
                }}
                className="mt-4 min-h-11 rounded-2xl border border-teal-200 px-5 text-xs font-bold text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-teal-800 dark:text-teal-300"
              >
                Limpar filtros e ver pendências
              </button>
            )}
          </section>
        ) : (
          <section className="space-y-2.5">
            {renderedPendings.map((tx: any) => {
              const account = tx.account_id ? accountMap.get(tx.account_id) : null
              const category = tx.category_id ? categoryMap.get(tx.category_id) : null
              const meta = sourceMeta(tx.source)
              const SourceIcon = meta.icon
              const overdue = inboxState(tx, today).overdue
              const isIncome = tx.type === 'income'
              const busy = processingId === tx.id

              return (
                <article
                  key={tx.id}
                  className="overflow-hidden rounded-[24px] border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-slate-900"
                >
                  <button
                    type="button"
                    onClick={() => openReview(tx)}
                    className="w-full p-4 text-left active:bg-gray-50 dark:active:bg-slate-800"
                  >
                    <div className="flex items-start gap-3">
                      <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] ${
                        isIncome
                          ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400'
                          : 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400'
                      }`}>
                        {isIncome ? <ArrowUpRight size={20} /> : <ArrowDownRight size={20} />}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-bold text-gray-900 dark:text-white">
                              {tx.description || 'Transação sem descrição'}
                            </p>
                            <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[10px] font-semibold text-gray-400">
                              <SourceIcon size={12} className="shrink-0" />
                              <span className="truncate">{meta.label}</span>
                              <span>•</span>
                              <span className={overdue ? 'text-red-500' : ''}>
                                {pendingDueDate(tx)?.split('-').reverse().join('/') || 'Revisar data'}
                              </span>
                            </div>
                          </div>
                          <p className={`shrink-0 text-[14px] font-bold ${isIncome ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-900 dark:text-white'}`}>
                            {formatMoney(safeNum(tx.amount))}
                          </p>
                        </div>

                        <div className="mt-3 flex flex-wrap gap-1.5">
                          <span className={`max-w-full truncate rounded-full px-2.5 py-1 text-[9.5px] font-bold ${
                            account
                              ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400'
                          }`}>
                            {account?.name || 'Conta pendente'}
                          </span>
                          <span className="max-w-full truncate rounded-full bg-gray-50 px-2.5 py-1 text-[9.5px] font-bold text-gray-500 dark:bg-slate-800 dark:text-gray-400">
                            {category?.name || 'Sem categoria'}
                          </span>
                          {(needsFinancialReview(tx) || !pendingDueDate(tx)) && (
                            <span className="rounded-full bg-violet-50 px-2.5 py-1 text-[9.5px] font-bold text-violet-700 dark:bg-violet-500/10 dark:text-violet-400">
                              {financialReviewReason(tx) === 'whatsapp'
                                ? 'WhatsApp · revisar dados'
                                : financialReviewReason(tx) === 'ocr'
                                  ? 'Comprovante · revisar dados'
                                  : financialReviewReason(tx) === 'import'
                                    ? 'Importação · revisar dados'
                                    : 'Revisão recomendada'}
                            </span>
                          )}
                        </div>
                      </div>
                      <ChevronRight size={16} className="mt-1 shrink-0 text-gray-300" />
                    </div>
                  </button>

                  <div className="grid grid-cols-2 gap-2 border-t border-gray-100 p-2.5 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => openReview(tx)}
                      disabled={busy}
                      className="flex h-10 items-center justify-center gap-2 rounded-[15px] bg-gray-50 text-[11px] font-bold text-gray-600 active:scale-[0.98] disabled:opacity-50 dark:bg-slate-800 dark:text-gray-300"
                    >
                      <Pencil size={14} /> Revisar
                    </button>
                    <button
                      type="button"
                      onClick={() => void conciliate(tx)}
                      disabled={busy || inboxState(tx, today).future || !pendingDueDate(tx)}
                      className="flex h-10 items-center justify-center gap-2 rounded-[15px] bg-gray-900 text-[11px] font-bold text-white active:scale-[0.98] disabled:opacity-50 dark:bg-white dark:text-gray-900"
                    >
                      <Check size={14} /> {busy ? 'Conciliando…' : inboxState(tx, today).future ? 'Revisar para planejar' : !pendingDueDate(tx) ? 'Revisar data' : 'Conciliar'}
                    </button>
                  </div>
                </article>
              )
            })}
            {remainingPendings > 0 && (
              <div className="rounded-2xl border border-gray-200 bg-white p-3 text-center dark:border-slate-700 dark:bg-slate-900">
                <p role="status" className="mb-2 text-xs text-gray-500 dark:text-slate-400">
                  {renderedPendings.length} de {displayed.length} pendências exibidas
                </p>
                <button
                  type="button"
                  onClick={() => setVisibleLimit(current => current + 30)}
                  className="min-h-11 w-full rounded-xl bg-gray-950 px-4 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:bg-white dark:text-gray-950"
                >
                  Carregar mais ({remainingPendings} restantes)
                </button>
              </div>
            )}
          </section>
        )}
        </>
        )}
      </main>

      {review && createPortal(
        <div
          className="fixed inset-0 z-[99999] flex items-end justify-center bg-black/50 backdrop-blur-sm"
          onClick={() => !processingId && setReview(null)}
        >
          <div
            className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-[32px] bg-white px-5 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-3 shadow-2xl dark:bg-slate-900"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1.5 w-11 rounded-full bg-slate-200 dark:bg-slate-700" />

            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400">
                <SearchCheck size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-[17px] font-bold text-gray-900 dark:text-white">Revisar pendência</h2>
                <p className="mt-0.5 text-[11px] leading-4 text-gray-400">
                  Corrija os dados antes de movimentar o saldo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReview(null)}
                className="flex h-9 w-9 items-center justify-center rounded-[14px] bg-gray-50 text-gray-400 dark:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 touch-manipulation"
               aria-label="Fechar revisão" title="Fechar revisão">
                <X size={17} />
              </button>
            </div>

            <div className="mt-5 space-y-3">
              <label className="block">
                <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-gray-400">Descrição</span>
                <input
                  value={review.description}
                  onChange={(e) => setReview({ ...review, description: e.target.value })}
                  className="h-12 w-full rounded-[17px] border border-gray-200 bg-gray-50 px-3.5 text-[13px] font-semibold text-gray-800 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-gray-100"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block min-w-0">
                  <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-gray-400">Valor</span>
                  <div className="relative">
                    <CircleDollarSign size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      inputMode="decimal"
                      value={review.amount}
                      onChange={(e) => setReview({ ...review, amount: e.target.value })}
                      className="h-12 w-full min-w-0 rounded-[17px] border border-gray-200 bg-gray-50 pl-9 pr-3 text-[13px] font-bold text-gray-800 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-gray-100"
                    />
                  </div>
                </label>

                <label className="block min-w-0">
                  <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-gray-400">Data</span>
                  <PremiumDateField label="Data da conciliação" value={review.date} onChange={date => setReview({ ...review, date })} />
                </label>
              </div>

              <label className="block">
                <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-gray-400">Conta</span>
                <div className="relative">
                  <Landmark size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <select
                    value={review.account_id}
                    onChange={(e) => setReview({ ...review, account_id: e.target.value })}
                    className="h-12 w-full appearance-none rounded-[17px] border border-gray-200 bg-gray-50 pl-9 pr-8 text-[12px] font-bold text-gray-800 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-gray-100"
                  >
                    <option value="">Escolha uma conta</option>
                    {accounts.map((account: any) => (
                      <option key={account.id} value={account.id}>{account.name}</option>
                    ))}
                  </select>
                </div>
              </label>

              <label className="block">
                <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-gray-400">Categoria</span>
                <div className="relative">
                  <WalletCards size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <select
                    value={review.category_id}
                    onChange={(e) => setReview({ ...review, category_id: e.target.value })}
                    className="h-12 w-full appearance-none rounded-[17px] border border-gray-200 bg-gray-50 pl-9 pr-8 text-[12px] font-bold text-gray-800 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-gray-100"
                  >
                    <option value="">Sem categoria</option>
                    {categories
                      .filter((category: any) => category.type === (review.type === 'income' ? 'income' : 'expense'))
                      .map((category: any) => (
                        <option key={category.id} value={category.id}>{category.name}</option>
                      ))}
                  </select>
                </div>
              </label>
            </div>

            <div className="sticky bottom-0 mt-5 grid grid-cols-2 gap-3 bg-white pb-1 pt-2 dark:bg-slate-900">
              <button
                type="button"
                disabled={Boolean(processingId)}
                onClick={() => setReview(null)}
                className="h-12 rounded-[18px] bg-gray-100 text-[12px] font-bold text-gray-600 disabled:opacity-50 dark:bg-slate-800 dark:text-gray-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={Boolean(processingId)}
                onClick={() => void saveReview()}
                className="flex h-12 items-center justify-center gap-2 rounded-[18px] bg-teal-600 text-[12px] font-bold text-white disabled:opacity-50"
              >
                <Check size={15} /> {processingId ? 'Salvando…' : 'Salvar revisão'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
