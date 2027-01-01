// src/app/(app)/cards/details/page.tsx
'use client'

import { toLocalCivilDate } from '@/lib/civilDate'
import PageHeader from '@/components/PageHeader'

import { useEffect, useState, useCallback, useRef, Suspense, useMemo } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createPortal } from 'react-dom'
import { useAuth } from '@/lib/hooks/useAuth'
import {
  ChevronLeft,
  Edit2,
  Loader2,
  CreditCard,
  Calendar,
  Check,
  Clock,
  RefreshCw,
  Wallet,
  ChevronRight,
  X,
  CheckCircle2,
} from 'lucide-react'
import { format, addMonths } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { useToast } from '@/contexts/ToastContext'
import { useContext_ } from '@/components/ContextToggle'
import { useLocalData } from '@/hooks/useLocalData'
import { useCardById } from '@/hooks/useCardById'
import { useCardTransactions } from '@/hooks/useCardTransactions'
import {
  getCardBillingCycleForMonth,
  getCardCycleFinancialSnapshot,
  getCardLimitSnapshot,
  isTransactionInCardCycle,
  payCardInvoice,
} from '@/lib/cardOperations'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'

const safeNum = (value: unknown): number => {
  if (value === null || value === undefined || value === '') return 0
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  const raw = String(value).trim().replace(/\s/g, '').replace(/^R\$/i, '')
  if (!raw) return 0
  const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw
  const parsed = Number(normalized.replace(/[^0-9.-]+/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}

const formatCurrency = (val: number) =>
  `R$ ${(val || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`

const getLimitColor = (percent: number) => {
  if (percent >= 90) {
    return {
      bar: 'bg-red-500',
      text: 'text-red-600 dark:text-red-400',
      soft: 'bg-red-50 dark:bg-red-900/20',
      border: 'border-red-200 dark:border-red-800/60',
    }
  }

  if (percent >= 70) {
    return {
      bar: 'bg-orange-500',
      text: 'text-orange-600 dark:text-orange-400',
      soft: 'bg-orange-50 dark:bg-orange-900/20',
      border: 'border-orange-200 dark:border-orange-800/60',
    }
  }

  if (percent >= 50) {
    return {
      bar: 'bg-amber-500',
      text: 'text-amber-600 dark:text-amber-400',
      soft: 'bg-amber-50 dark:bg-amber-900/20',
      border: 'border-amber-200 dark:border-amber-800/60',
    }
  }
  return {
    bar: 'bg-emerald-500',
    text: 'text-emerald-600 dark:text-emerald-400',
    soft: 'bg-emerald-50 dark:bg-emerald-900/20',
    border: 'border-emerald-200 dark:border-emerald-800/60',
  }
}

const getBrandLabel = (brand: string | null) => {
  if (!brand) return null

  const brands: Record<string, string> = {
    visa: 'Visa',
    mastercard: 'Mastercard',
    elo: 'Elo',
    amex: 'American Express',
    hipercard: 'Hipercard',
  }

  return brands[brand.toLowerCase()] || brand
}

const CardDetailSkeleton = () => (
  <div className="animate-pulse px-4 pt-4 space-y-4">
    <div className="rounded-[28px] border border-gray-100 bg-white p-6 shadow-sm dark:border-slate-700/50 dark:bg-slate-800">
      <div className="mb-4 flex items-center gap-4">
        <div className="h-14 w-14 rounded-[18px] bg-gray-200 dark:bg-slate-700" />
        <div className="space-y-2">
          <div className="h-5 w-32 rounded bg-gray-200 dark:bg-slate-700" />
          <div className="h-3 w-24 rounded bg-gray-100 dark:bg-slate-700/50" />
        </div>
      </div>
      <div className="mb-3 h-3 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-slate-700">
        <div className="h-full w-2/3 rounded-full bg-gray-200 dark:bg-slate-600" />
      </div>
      <div className="flex justify-between">
        <div className="h-3 w-24 rounded bg-gray-100 dark:bg-slate-700/50" />
        <div className="h-3 w-20 rounded bg-gray-100 dark:bg-slate-700/50" />
      </div>
    </div>
  </div>
)

function CardDetailContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const rawId = searchParams.get('id')
  const id = useMemo(() => rawId?.trim() || null, [rawId])
  const { user } = useAuth()
  const { context } = useContext_()
  const { showToast } = useToast()
  const { vibrate, success, error: hapticError } = useHapticFeedback()

  const requestedMonth = searchParams.get('month')
  const [currentMonth, setCurrentMonth] = useState(() => {
    if (!requestedMonth || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(requestedMonth)) return new Date()
    const [year,month] = requestedMonth.split('-').map(Number)
    return new Date(year, month-1, 15, 12)
  })
  useEffect(() => {
    if (!requestedMonth || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(requestedMonth)) return
    const [year,month] = requestedMonth.split('-').map(Number)
    setCurrentMonth(previous => format(previous,'yyyy-MM') === requestedMonth ? previous : new Date(year,month-1,15,12))
  }, [requestedMonth, id])
  const [refreshing, setRefreshing] = useState(false)
  const [showPayModal, setShowPayModal] = useState(false)
  const [paying, setPaying] = useState(false)
  const [selectedPayerAccountId, setSelectedPayerAccountId] = useState('')
  const [paymentMode, setPaymentMode] = useState<'full' | 'partial'>('full')
  const [partialAmountInput, setPartialAmountInput] = useState('')

  const { data: cardData, loading: cardLoading, notFound } = useCardById(id)
  const { data: allTransactions, loading: txLoading } = useCardTransactions(id)

  const { data: localAccounts } = useLocalData({
    table: 'accounts' as any,
    filters: { context },
  })

  const { data: localInvoices } = useLocalData({
    table: 'credit_invoices' as any,
    filters: { context },
  })

  const containerRef = useRef<HTMLDivElement>(null)
  const pullStartY = useRef(0)
  const isPulling = useRef(false)

  // ✅ CORRIGIDO: usando cardLoading em vez de loading
  const handleTouchStart = useCallback(
    (e: TouchEvent) => {
      if (window.scrollY > 10 || cardLoading) return
      pullStartY.current = e.touches[0].clientY
      isPulling.current = true
    },
    [cardLoading]
  )

  const handleTouchEnd = useCallback(() => {
    isPulling.current = false
  }, [])

  const handleTouchMove = useCallback(
    (e: TouchEvent) => {
      if (!isPulling.current || refreshing) return

      const pullDistance = e.touches[0].clientY - pullStartY.current

      if (pullDistance > 60) {
        setRefreshing(true)
        isPulling.current = false
        vibrate([10])

        /*
         * Os dados desta tela vêm de useLiveQuery e reagem
         * automaticamente às alterações do Dexie.
         * O gesto continua oferecendo feedback tátil/visual,
         * sem fingir que dispara uma sincronização inexistente.
         */
        setTimeout(
          () => setRefreshing(false),
          350
        )
      }
    },
    [refreshing, vibrate]
  )

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    container.addEventListener('touchstart', handleTouchStart, { passive: true })
    container.addEventListener('touchmove', handleTouchMove, { passive: true })
    container.addEventListener('touchend', handleTouchEnd, { passive: true })

    return () => {
      container.removeEventListener('touchstart', handleTouchStart)
      container.removeEventListener('touchmove', handleTouchMove)
      container.removeEventListener('touchend', handleTouchEnd)
    }
  }, [handleTouchStart, handleTouchMove, handleTouchEnd])

  const card = cardData

  const selectedCycle = useMemo(
    () =>
      card
        ? getCardBillingCycleForMonth(card, currentMonth)
        : null,
    [card, currentMonth]
  )

  const transactions = useMemo(() => {
    if (!card || !selectedCycle) return []

    return (allTransactions || [])
      .filter((t: any) =>
        isTransactionInCardCycle(
          card,
          t.date,
          selectedCycle.closingDate
        )
      )
      .sort(
        (a: any, b: any) =>
          new Date(b.date || 0).getTime() -
          new Date(a.date || 0).getTime()
      )
  }, [allTransactions, card, selectedCycle])

  const cycleSnapshot = useMemo(
    () =>
      card
        ? getCardCycleFinancialSnapshot(
            card,
            allTransactions || [],
            localInvoices || [],
            currentMonth
          )
        : null,
    [
      card,
      allTransactions,
      localInvoices,
      currentMonth,
    ]
  )

  const openTransactions = useMemo(
    () => {
      if (!cycleSnapshot) return []

      const ids =
        new Set(
          cycleSnapshot.transactionIds
        )

      return (allTransactions || []).filter(
        (transaction: any) =>
          ids.has(transaction.id)
      )
    },
    [
      allTransactions,
      cycleSnapshot,
    ]
  )

  const totalFatura =
    cycleSnapshot?.displayAmount || 0

  const openFatura =
    cycleSnapshot?.openAmount || 0

  const limitSnapshot = useMemo(
    () =>
      card
        ? getCardLimitSnapshot(
            card,
            allTransactions || [],
            localInvoices || [],
            currentMonth
          )
        : null,
    [card, allTransactions, localInvoices, currentMonth]
  )

  const limitPercent = limitSnapshot?.utilizationPercent ?? 0

  const limitColor =
    useMemo(
      () =>
        getLimitColor(limitPercent),
      [limitPercent]
    )

  const available = limitSnapshot?.availableLimit ?? 0

  const futureExposure = limitSnapshot?.futureExposure ?? 0

  const todayIso = useMemo(() => format(new Date(), 'yyyy-MM-dd'), [])
  const isFutureCycle = Boolean(
    cycleSnapshot?.billingCycle?.closingDate &&
      cycleSnapshot.billingCycle.closingDate > todayIso
  )
  const invoiceHeading = useMemo(() => {
    if (cycleSnapshot?.status === 'paid') return 'Fatura paga'
    if (cycleSnapshot?.status === 'overdue') return 'Fatura vencida'
    if (isFutureCycle) return 'Próxima fatura'
    return 'Fatura atual'
  }, [cycleSnapshot?.status, isFutureCycle])

  const transactionsSumCents = useMemo(
    () =>
      transactions.reduce(
        (sum: number, tx: any) =>
          tx?.type === 'expense'
            ? sum + Math.round((Number(tx.amount) || 0) * 100)
            : sum,
        0
      ),
    [transactions]
  )
  const unitemizedDiffCents = Math.max(
    0,
    Math.round((Number(totalFatura) || 0) * 100) - transactionsSumCents
  )

  const isNearLimit = limitPercent >= 90
  const brandLabel = useMemo(() => getBrandLabel(card?.brand || null), [card?.brand])
  const monthLabel = useMemo(
    () => format(currentMonth, 'MMMM yyyy', { locale: ptBR }),
    [currentMonth]
  )

  const handlePayFatura = async () => {
    if (!user?.id || !card) return

    if (openFatura <= 0 || openTransactions.length === 0) {
      showToast('Esta fatura não possui compras abertas.', 'warning')
      hapticError()
      return
    }

    setPaying(true)

    try {
      const accounts = (localAccounts || []) as any[]
      const resolvedAccountId = selectedPayerAccountId || card.payment_account_id
      const targetAccount =
        accounts.find(
          (account) =>
            account.id === resolvedAccountId && !account.is_archived
        )

      if (!targetAccount) {
        showToast(
          'Selecione uma conta pagadora antes de pagar a fatura.',
          'warning'
        )
        hapticError()
        return
      }

      const parsedPartial =
        paymentMode === 'partial'
          ? Number(partialAmountInput.replace(/\./g, '').replace(',', '.'))
          : undefined

      if (paymentMode === 'partial' && (!Number.isFinite(parsedPartial) || (parsedPartial ?? 0) <= 0)) {
        showToast('Informe um valor parcial válido maior que zero.', 'warning')
        hapticError()
        return
      }

      const payResult = await payCardInvoice({
        userId: user.id,
        cardId: card.id,
        accountId: targetAccount.id,
        transactionIds: openTransactions.map((transaction: any) => transaction.id),
        paymentAmount: parsedPartial,
      })

      success()
      showToast(
        payResult.isPartial
          ? `Pagamento parcial registrado! Resta ${formatCurrency(payResult.remainingAmount)}.`
          : 'Fatura paga com sucesso!',
        'success'
      )
      setPaymentMode('full')
      setPartialAmountInput('')
      setShowPayModal(false)
    } catch (err: any) {
      hapticError()
      showToast(`Erro ao pagar: ${err.message}`, 'error')
    } finally {
      setPaying(false)
    }
  }

  if (!id) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#F7F6F2] p-6 dark:bg-[#0E151B]">
        <div className="max-w-sm text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-500 dark:bg-red-500/10">
            <X size={32} />
          </div>
          <p className="text-lg font-semibold text-gray-800 dark:text-gray-100">Cartão não identificado</p>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">O ID do cartão não foi fornecido.</p>
          <button
            onClick={() => router.back()}
            className="mt-6 inline-flex items-center gap-2 rounded-[20px] bg-teal-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700"
          >
            <ChevronLeft size={18} />
            Voltar
          </button>
        </div>
      </div>
    )
  }

  if (cardLoading) {
    return (
      <div className="mx-auto min-h-screen max-w-md bg-[#F7F6F2] pb-20 font-sans transition-colors duration-300 dark:bg-[#0E151B]">
        <div className="sticky top-0 z-30 flex items-center justify-between border-b border-gray-200/60 bg-[#F7F6F2]/95 px-4 py-3 backdrop-blur-xl dark:border-slate-800 dark:bg-[#0E151B]/95">
          <div className="h-10 w-10 animate-pulse rounded-full bg-gray-200 dark:bg-slate-700" />
          <div className="h-5 w-32 animate-pulse rounded bg-gray-200 dark:bg-slate-700" />
          <div className="w-10" />
        </div>
        <CardDetailSkeleton />
      </div>
    )
  }

  if (notFound || !card) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#F7F6F2] p-6 dark:bg-[#0E151B]">
        <div className="max-w-sm text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-500 dark:bg-red-500/10">
            <X size={32} />
          </div>
          <p className="text-lg font-semibold text-gray-800 dark:text-gray-100">Cartão não encontrado</p>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">O cartão que você procura não existe ou foi removido.</p>
          <button
            onClick={() => router.back()}
            className="mt-6 inline-flex items-center gap-2 rounded-[20px] bg-teal-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700"
          >
            <ChevronLeft size={18} />
            Voltar
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className="mx-auto min-h-screen max-w-md bg-[#F7F6F2] pb-24 font-sans transition-colors duration-300 dark:bg-[#0E151B]"
    >
      {refreshing && (
        <div className="pointer-events-none fixed left-0 right-0 top-0 z-50 flex justify-center pt-6">
          <div className="flex items-center gap-2 rounded-full bg-white px-4 py-2 shadow-[0_4px_20px_rgba(0,0,0,0.1)] animate-in slide-in-from-top-2 duration-300 dark:bg-slate-800">
            <RefreshCw size={16} className="animate-spin text-teal-600" />
            <span className="text-[12px] font-semibold text-teal-600">Atualizando...</span>
          </div>
        </div>
      )}

      <PageHeader
        variant="internal"
        title={card.name}
        subtitle="Detalhes do cartão"
        onBack={() => router.push('/cards')}
        rightSlot={
          <button
            type="button"
            onClick={() => {
              vibrate([5])
              router.push(`/cards/new?edit=${card.id}`)
            }}
            aria-label="Editar cartão"
            className="flex h-10 w-10 items-center justify-center rounded-[14px] border border-black/5 bg-white text-teal-700 transition active:scale-95 dark:border-white/10 dark:bg-[#131C24] dark:text-teal-400"
          >
            <Edit2 size={18} />
          </button>
        }
      />

      <div className="animate-in space-y-3 px-4 pt-4 fade-in duration-300">
        <div
          className={`relative overflow-hidden rounded-[22px] border bg-white p-4 shadow-sm dark:bg-slate-900 ${
            isNearLimit
              ? 'border-red-200 dark:border-red-800/70'
              : 'border-gray-100 dark:border-slate-700/50'
          }`}
        >
          <div
            className={`absolute left-0 right-0 top-0 h-1 rounded-t-[22px] ${
              isNearLimit ? 'bg-red-500' : limitPercent >= 70 ? 'bg-orange-500' : 'bg-teal-500'
            }`}
          />

          <div className="mt-1 mb-4 flex items-center gap-3">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-[15px] text-white shadow-sm"
              style={{ backgroundColor: card.color || '#f97316' }}
            >
              <CreditCard size={24} />
            </div>

            <div className="min-w-0">
              <p className="truncate text-[16px] font-semibold leading-tight text-gray-800 dark:text-gray-200">
                {card.name}
              </p>

              <div className="mt-1 flex items-center gap-2 text-[12px] text-gray-500 dark:text-gray-400">
                {brandLabel && <span className="font-semibold">{brandLabel}</span>}
                {card.last_four && (
                  <>
                    <span className="h-1 w-1 rounded-full bg-gray-300 dark:bg-gray-600" />
                    <span className="font-medium">•••• {card.last_four}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="mb-4">
            <div className="mb-3 flex items-end justify-between gap-4">
              <div>
                <p className="mb-1 text-[12px] font-medium text-gray-500 dark:text-gray-400">
                  {invoiceHeading}
                </p>
                <p className="leading-none text-[26px] font-bold tracking-tight text-gray-900 dark:text-gray-100">
                  {formatCurrency(totalFatura)}
                </p>
                {cycleSnapshot?.status === 'paid' && (
                  <p className="mt-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    Quitada
                  </p>
                )}
                {cycleSnapshot?.status === 'overdue' && (
                  <p className="mt-1 text-[11px] font-semibold text-red-500 dark:text-red-400">
                    Vencida
                  </p>
                )}
                {cycleSnapshot?.status === 'open' && isFutureCycle && (
                  <p className="mt-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                    Em formação
                  </p>
                )}
              </div>

              <div className="text-right">
                <p className="mb-1 text-[12px] font-medium text-gray-500 dark:text-gray-400">
                  Limite
                </p>
                <p className="text-[13px] font-semibold text-gray-600 dark:text-gray-300">
                  {formatCurrency(Number(card.limit_amount) || 0)}
                </p>
              </div>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-gray-100 shadow-inner dark:bg-slate-700/50">
              <div
                className={`h-full rounded-full transition-all duration-1000 ease-out ${limitColor.bar}`}
                style={{ width: `${limitPercent}%` }}
              />
            </div>

            <div className="mt-2 flex items-center justify-between gap-3">
              <span className={`text-[12px] font-semibold ${limitColor.text}`}>
                {limitPercent.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% utilizado
              </span>

              {available > 0 ? (
                <span className="text-[12px] font-semibold text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(available)} disponível
                </span>
              ) : (
                <span className="text-[12px] font-semibold text-red-500">Sem limite disponível</span>
              )}
            </div>
            {futureExposure > 0 && (
              <p className="mt-1.5 text-[11px] font-medium text-gray-500 dark:text-gray-400">
                Exposição futura (parcelas/próximos ciclos): {formatCurrency(futureExposure)}
              </p>
            )}
          </div>

          <div
            className={`mb-4 flex items-center justify-center gap-3 rounded-[16px] border px-3 py-2.5 text-[12px] ${
              limitColor.soft
            } ${isNearLimit ? limitColor.border : 'border-gray-100 dark:border-slate-700/50'}`}
          >
            <div className="flex items-center gap-1.5 text-gray-600 dark:text-gray-300">
              <Calendar size={14} />
              <span className="font-medium">Fecha dia {card.closing_day}</span>
            </div>

            <span className="h-1.5 w-1.5 rounded-full bg-gray-300 dark:bg-gray-600" />

            <div className="flex items-center gap-1.5 text-gray-600 dark:text-gray-300">
              <Calendar size={14} />
              <span className="font-medium">Vence dia {card.due_day}</span>
            </div>
          </div>

          {openFatura > 0 &&
            cycleSnapshot?.status !== 'paid' &&
            !isFutureCycle && (
            <button
              onClick={() => {
                vibrate([10])
                setShowPayModal(true)
              }}
              className="flex w-full items-center justify-center gap-2 rounded-[16px] bg-teal-600 py-3.5 text-[14px] font-semibold text-white shadow-lg shadow-teal-600/30 transition-transform active:scale-[0.98] hover:bg-teal-700"
            >
              <Wallet size={18} />
              Pagar fatura
            </button>
          )}
        </div>

        <div className="flex items-center justify-center gap-3 py-1">
          <button
            type="button"
            aria-label="Mês anterior"
            onClick={() => {
              vibrate([5])
              setCurrentMonth((prev) => addMonths(prev, -1))
            }}
            className="rounded-full border border-gray-100 bg-white p-2.5 text-gray-400 shadow-sm transition-colors active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:hover:text-gray-300"
          >
            <ChevronLeft size={18} />
          </button>

          <div className="min-w-[170px] rounded-full border border-gray-100 bg-white px-4 py-2 text-center shadow-sm dark:border-slate-700 dark:bg-slate-800">
            <span className="text-[14px] font-semibold capitalize tracking-[0.01em] text-gray-800 dark:text-gray-200">
              {monthLabel}
            </span>
          </div>

          <button
            type="button"
            aria-label="Próximo mês"
            onClick={() => {
              vibrate([5])
              setCurrentMonth((prev) => addMonths(prev, 1))
            }}
            className="rounded-full border border-gray-100 bg-white p-2.5 text-gray-400 shadow-sm transition-colors active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:hover:text-gray-300"
          >
            <ChevronRight size={18} />
          </button>
        </div>

        <div className="rounded-[28px] border border-gray-100 bg-white p-5 shadow-sm dark:border-slate-700/50 dark:bg-slate-800">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-[16px] font-bold text-gray-800 dark:text-gray-100">
              Transações do cartão
            </h3>
            <span className="rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-gray-500 dark:bg-slate-700/60 dark:text-gray-300">
              {transactions.length}
            </span>
          </div>

          {transactions.length === 0 ? (
            <div className="py-8 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-gray-50 dark:bg-slate-700/50">
                <CreditCard size={20} className="text-gray-400" />
              </div>
              <p className="text-[13px] font-medium text-gray-500 dark:text-gray-400">
                {cycleSnapshot?.status === 'paid'
                  ? 'Fatura histórica paga (sem lançamentos detalhados nesta base).'
                  : unitemizedDiffCents > 0
                    ? 'Fatura registrada sem itens individuais vinculados.'
                    : 'Nenhuma transação neste período.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {transactions.map((tx: any) => {
                const isPending =
                  cycleSnapshot?.status !== 'paid' &&
                  tx.type === 'expense' &&
                  !(tx.affects_balance === true && tx.status === 'done')

                return (
                  <button
                    key={tx.id}
                    onClick={() => {
                      vibrate([5])
                      router.push(`/transactions/details?id=${tx.id}`)
                    }}
                    className={`flex w-full items-center justify-between rounded-[20px] border px-3.5 py-3.5 text-left transition-all active:scale-[0.98] ${
                      isPending
                        ? 'border-orange-100 bg-orange-50 dark:border-orange-900/40 dark:bg-orange-900/10'
                        : 'border-transparent bg-gray-50/70 dark:bg-slate-700/30'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <div
                        className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[14px] ${
                          isPending
                            ? 'bg-orange-100 dark:bg-orange-900/30'
                            : 'bg-emerald-50 dark:bg-emerald-900/30'
                        }`}
                      >
                        {isPending ? (
                          <Clock size={18} className="text-orange-500" />
                        ) : (
                          <Check size={18} className="text-emerald-500" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-semibold text-gray-800 dark:text-gray-200">
                          {tx.description || tx.categories?.name || 'Compra'}
                        </p>
                        <p className="mt-0.5 text-[12px] font-medium text-gray-400 dark:text-gray-500">
                          {format(toLocalCivilDate(tx.date), "dd 'de' MMM", { locale: ptBR })}
                        </p>
                      </div>
                    </div>

                    <p className="ml-3 flex-shrink-0 text-[15px] font-bold text-red-500">
                      - {formatCurrency(Number(tx.amount) || 0)}
                    </p>
                  </button>
                )
              })}
            </div>
          )}

          {totalFatura > 0 && (
            <div className="mt-4 space-y-2 border-t border-gray-100 pt-4 text-[12px] dark:border-slate-700/60">
              {transactions.length > 0 && (
                <div className="flex items-center justify-between text-gray-500 dark:text-gray-400">
                  <span>Itens listados ({transactions.length})</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(transactionsSumCents / 100)}
                  </span>
                </div>
              )}
              {unitemizedDiffCents > 0 && (
                <div className="flex items-center justify-between text-amber-700 dark:text-amber-300">
                  <span>Saldo anterior / itens não detalhados</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(unitemizedDiffCents / 100)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between pt-1 text-[13px] font-bold text-gray-900 dark:text-gray-100">
                <span>Total reconciliado</span>
                <span className="tabular-nums">{formatCurrency(totalFatura)}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {showPayModal && createPortal(
        (() => {
          const activeAccounts = ((localAccounts || []) as any[]).filter(
            (account) => !account.is_archived
          )
          const resolvedAccountId = selectedPayerAccountId || card?.payment_account_id || activeAccounts[0]?.id || ''
          const payerAccount = activeAccounts.find((account) => account.id === resolvedAccountId) || null
          const invoiceCents = Math.round((Number(openFatura) || 0) * 100)
          const parsedPartial =
            paymentMode === 'partial'
              ? Number(partialAmountInput.replace(/\./g, '').replace(',', '.'))
              : openFatura
          const payCents =
            paymentMode === 'partial'
              ? (Number.isFinite(parsedPartial) && parsedPartial > 0 ? Math.round(parsedPartial * 100) : 0)
              : invoiceCents
          const validAmount = payCents > 0 && payCents <= invoiceCents
          const payerBalanceCents = Math.round((Number(payerAccount?.balance) || 0) * 100)
          const remainingAfterCents = payerBalanceCents - payCents
          const remainingInvoiceCents = Math.max(0, invoiceCents - payCents)

          return (
            <div
              className="fixed inset-0 z-[600] flex items-end justify-center"
              onClick={() => setShowPayModal(false)}
            >
              <div className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity" />

              <div
                className="relative w-full max-w-lg rounded-t-[32px] bg-white p-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-bottom-8 duration-300 dark:bg-[#131C24]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mx-auto mb-5 h-1.5 w-12 rounded-full bg-gray-200 dark:bg-slate-700" />

                <div className="mb-5 flex items-center justify-between">
                  <h3 className="text-[20px] font-bold text-gray-800 dark:text-gray-100">
                    Pagar fatura
                  </h3>

                  <button
                    type="button"
                    aria-label="Fechar pagamento de fatura"
                    onClick={() => {
                      vibrate([5])
                      setShowPayModal(false)
                    }}
                    className="rounded-full bg-gray-100 p-2 text-gray-400 active:scale-95 dark:bg-slate-700"
                  >
                    <X size={20} />
                  </button>
                </div>

                {/* Seletor de conta pagadora */}
                <div className="mb-3">
                  <label htmlFor="invoice-payer-account" className="mb-1.5 block text-[12px] font-semibold text-gray-600 dark:text-slate-300">
                    Conta pagadora
                  </label>
                  <select
                    id="invoice-payer-account"
                    value={resolvedAccountId}
                    onChange={(e) => setSelectedPayerAccountId(e.target.value)}
                    className="min-h-12 w-full rounded-[16px] border border-black/10 bg-gray-50 px-3 text-[14px] font-medium text-gray-900 outline-none focus:border-emerald-500 dark:border-white/10 dark:bg-[#0E151B] dark:text-white"
                  >
                    {activeAccounts.length === 0 ? (
                      <option value="">Nenhuma conta ativa disponível</option>
                    ) : (
                      activeAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} · {formatCurrency(Number(acc.balance) || 0)}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {/* Integral vs Parcial */}
                <div className="mb-3 grid grid-cols-2 gap-2 rounded-[16px] bg-gray-100 p-1 dark:bg-[#0E151B]">
                  <button
                    type="button"
                    aria-pressed={paymentMode === 'full'}
                    onClick={() => setPaymentMode('full')}
                    className={`min-h-10 rounded-[12px] text-[13px] font-semibold transition ${
                      paymentMode === 'full'
                        ? 'bg-white text-emerald-700 shadow-sm dark:bg-[#1A252F] dark:text-[#50C9A0]'
                        : 'text-gray-500 dark:text-slate-400'
                    }`}
                  >
                    Valor integral
                  </button>
                  <button
                    type="button"
                    aria-pressed={paymentMode === 'partial'}
                    onClick={() => setPaymentMode('partial')}
                    className={`min-h-10 rounded-[12px] text-[13px] font-semibold transition ${
                      paymentMode === 'partial'
                        ? 'bg-white text-emerald-700 shadow-sm dark:bg-[#1A252F] dark:text-[#50C9A0]'
                        : 'text-gray-500 dark:text-slate-400'
                    }`}
                  >
                    Pagamento parcial
                  </button>
                </div>

                {paymentMode === 'partial' && (
                  <div className="mb-3">
                    <label htmlFor="invoice-partial-amount" className="mb-1.5 block text-[12px] font-semibold text-gray-600 dark:text-slate-300">
                      Valor a pagar agora (R$)
                    </label>
                    <input
                      id="invoice-partial-amount"
                      type="text"
                      inputMode="decimal"
                      value={partialAmountInput}
                      onChange={(e) => setPartialAmountInput(e.target.value)}
                      placeholder="Ex.: 50,00"
                      className={`min-h-12 w-full rounded-[16px] border bg-gray-50 px-3 text-[15px] font-semibold tabular-nums text-gray-900 outline-none dark:bg-[#0E151B] dark:text-white ${
                        partialAmountInput && !validAmount
                          ? 'border-red-500'
                          : 'border-black/10 focus:border-emerald-500 dark:border-white/10'
                      }`}
                    />
                    {partialAmountInput && !validAmount && (
                      <p className="mt-1 text-[11px] font-medium text-red-500">
                        Informe um valor entre R$ 0,01 e {formatCurrency(openFatura)}.
                      </p>
                    )}
                  </div>
                )}

                <div className="mb-4 rounded-[20px] border border-black/5 bg-gray-50 p-4 dark:border-white/10 dark:bg-[#0E151B]">
                  <div className="mb-2 flex items-center justify-between gap-4 text-[13px]">
                    <span className="text-gray-500 dark:text-slate-400">Cartão · vencimento</span>
                    <span className="font-semibold text-gray-800 dark:text-gray-200">{card.name} · dia {card.due_day}</span>
                  </div>
                  {payerAccount && (
                    <div className="mb-2 flex items-center justify-between gap-4 text-[13px]">
                      <span className="text-gray-500 dark:text-slate-400">Saldo da conta após pago</span>
                      <span className={`font-semibold tabular-nums ${remainingAfterCents < 0 ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {formatCurrency(remainingAfterCents / 100)}
                      </span>
                    </div>
                  )}
                  <div className="mb-2 flex items-center justify-between gap-4 text-[13px]">
                    <span className="text-gray-500 dark:text-slate-400">Saldo restante da fatura</span>
                    <span className="font-semibold tabular-nums text-gray-800 dark:text-gray-200">
                      {formatCurrency(remainingInvoiceCents / 100)}
                    </span>
                  </div>
                  <div className="my-2.5 h-px w-full bg-gray-200 dark:bg-slate-700" />
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[13px] font-medium text-gray-500 dark:text-slate-400">
                      {paymentMode === 'partial' ? 'Pagamento parcial agora' : 'Valor integral da fatura'}
                    </span>
                    <span className="text-[22px] font-bold tracking-tight tabular-nums text-red-500">
                      {formatCurrency(payCents / 100)}
                    </span>
                  </div>
                </div>

                <p className="mb-5 px-2 text-center text-[12px] font-medium leading-relaxed text-gray-500 dark:text-slate-400">
                  {payerAccount
                    ? 'O pagamento debita somente a conta selecionada e não duplica as compras originais como despesa.'
                    : 'Cadastre ou reative uma conta neste contexto para pagar a fatura.'}
                </p>

                <button
                  type="button"
                  onClick={() => {
                    vibrate([10, 50])
                    handlePayFatura()
                  }}
                  disabled={paying || !payerAccount || !validAmount}
                  className="flex w-full items-center justify-center gap-2 rounded-[20px] bg-teal-600 py-4 text-[16px] font-bold text-white shadow-lg shadow-teal-600/20 transition-all active:scale-[0.98] disabled:opacity-50 hover:bg-teal-700"
                >
                  {paying ? (
                    <Loader2 size={22} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={22} />
                  )}
                  {paying ? 'Processando...' : paymentMode === 'partial' ? 'Confirmar pagamento parcial' : 'Confirmar pagamento integral'}
                </button>
              </div>
            </div>
          )
        })(),
        document.body
      )}
    </div>
  )
}

export default function CardDetailPage() {
  return (
    <Suspense fallback={<CardDetailSkeleton />}>
      <CardDetailContent />
    </Suspense>
  )
}