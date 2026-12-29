// src/app/(app)/home/page.tsx
'use client'
export const dynamic = 'force-dynamic'

import { belongsInFinancialInbox, pendingDueDate, needsFinancialReview } from '@/lib/inboxPolicy'
import { homeInboxSummary } from '@/lib/homeInboxSummary'
import { homeOperationalInsight } from '@/lib/homeOperationalInsight'
import { homeOperationalAction } from '@/lib/homeOperationalAction'
import { resolveKnownCommitments } from '@/lib/financialCommitments'
import { useEffect, useState, useCallback, useRef, lazy, Suspense, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import ContextualCommandBar from '@/components/ContextualCommandBar'
import HomeDecisionPulse from '@/components/home/HomeDecisionPulse'
import { useAuth } from '@/lib/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import { db } from '@/lib/db'
import { getDynamicIcon } from '@/lib/iconUtils'
import {
  Eye, EyeOff, ChevronRight, ChevronLeft, ArrowDown, ArrowUp,
  Plus, Clock, Check, CreditCard, Wallet, Settings2,
  AlertTriangle, Image as ImageIcon, Paperclip,
  Sun, Moon, Sunrise, Sunset, RefreshCw, ArrowRightLeft, Building2, User,
  SearchX, Sparkles,
} from 'lucide-react'
import { format, startOfMonth, endOfMonth, addMonths, subMonths, differenceInDays } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import ContextToggle, { useContext_ } from '@/components/ContextToggle'
import { useLocalSync } from '@/hooks/useLocalSync'
import { createHomeStartupSyncGate, canReuseHomeSync } from '@/lib/homeStartupSync'
import NotificationBell from '@/components/NotificationBell'
import { isNotificationRead } from '@/lib/notificationUtils'
import SyncButton from '@/components/SyncButton'
import BankLogo from '@/components/BankLogo'
import { useToast } from '@/contexts/ToastContext'
import Skeleton from '@/components/Skeleton'
import HomeLoadingSkeleton from '@/components/home/HomeLoadingSkeleton'
import { UndoToast } from '@/components/ui/UndoToast'
import { useLocalData } from '@/hooks/useLocalData'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'
import { useUserSettings } from '@/hooks/useUserSettings'
import {
  safeNumber,
  safeDate,
  safeFormatDate,
  safeArray,
  safeNavigate,
} from '@/lib/safe'
import EmptyState from '@/components/EmptyState'

const ProjectionChart = lazy(() => import('@/components/ProjectionChart'))
const NotificationCenter = lazy(() => import('@/components/NotificationCenter'))
const SyncStatusModal = lazy(() => import('@/components/SyncStatusModal'))
const PersonalizeModal = lazy(() => import('@/components/PersonalizeModal'))
import {
  getCardCycleFinancialSnapshot,
} from '@/lib/cardOperations'
import {
  getDebtDueState,
  getDebtRemainingAmount,
  getDebtStatusFromAmounts,
  getDueDateState,
  buildDebtPaymentTotals,
} from '@/lib/debtOperations'
import {
  getPendingDirection,
  getPendingLabel,
  isStandalonePendingReceivable,
} from '@/lib/pendingOperations'
import { groupLedgerMovements } from '@/lib/ledgerMovementView'
import { getMonthlyFlow, getFinancialTransactionState, getAccountBalanceEvidence } from '@/lib/financialMetrics'
import {
  buildFinancialIntelligence,
  selectFinancialInsights,
  type FinancialInsight,
} from '@/lib/financial-intelligence'

// ALL_SECTIONS COM DESCRIÇÕES PARA O PERSONALIZE MODAL
const ALL_SECTIONS = [
  { id: 'balance', label: 'Saldo Total', description: 'Visão consolidada do seu patrimônio' },
  { id: 'income-expense', label: 'Receitas e despesas', description: 'Entradas e saídas do mês' },
  { id: 'pendings', label: 'Pendências', description: 'Prioridades, contas e vencimentos' },
  { id: 'intelligence', label: 'Centro financeiro', description: 'Saúde, planejamento e prioridades calculadas pelos seus dados' },
  { id: 'accounts', label: 'Contas', description: 'Suas contas bancárias' },
  { id: 'projection', label: 'Projeção de Saldo', description: 'Previsão para os próximos 30 dias' },
  { id: 'recent', label: 'Transações Recentes', description: 'Últimas movimentações' },
  { id: 'next-card', label: 'Próxima Fatura', description: 'Próximo vencimento do cartão' },
  { id: 'receivables', label: 'A Receber', description: 'Valores a receber de terceiros' },
  { id: 'financings', label: 'Financiamentos', description: 'Parcelas de financiamentos ativos' },
  { id: 'budgets', label: 'Orçamentos', description: 'Acompanhamento de orçamentos' },
  { id: 'cards', label: 'Cartões', description: 'Cartões de crédito' },
  { id: 'loans', label: 'Empréstimos entre Contextos', description: 'Transferências entre PF e PJ' },
]
const DEFAULT_SECTION_ORDER = ALL_SECTIONS.map(s => s.id)
const FIXED_SECTIONS = ['balance', 'income-expense', 'pendings', 'intelligence', 'accounts', 'cards', 'recent']

const getContextLabel = (ctx: string) => ctx === 'dfl' ? 'PJ' : 'PF'
const getContextIcon = (ctx: string) => ctx === 'dfl' ? <Building2 size={14} className="text-blue-500" /> : <User size={14} className="text-emerald-500" />

function getGreeting(): { text: string; icon: React.ReactNode } {
  const hour = new Date().getHours()
  if (hour >= 5 && hour < 12) return { text: 'Bom dia', icon: <Sunrise size={18} className="text-amber-500 shrink-0" /> }
  if (hour >= 12 && hour < 18) return { text: 'Boa tarde', icon: <Sun size={18} className="text-amber-500 shrink-0" /> }
  if (hour >= 18 && hour < 22) return { text: 'Boa noite', icon: <Sunset size={18} className="text-indigo-400 shrink-0" /> }
  return { text: 'Boa noite', icon: <Moon size={18} className="text-indigo-400 shrink-0" /> }
}

function HomeContent() {
  const { user } = useAuth()
  const router = useRouter()
  const { context, appMode, effectiveContext } = useContext_()
  const { showToast } = useToast()
  const { success: hapticSuccess, vibrate } = useHapticFeedback()

  const [showOperationalDetail, setShowOperationalDetail] = useState(false)
  const [showAllHomePriorities, setShowAllHomePriorities] = useState(false)
  const [homeFocusMode, setHomeFocusMode] = useState(true)
  const [currentDate, setCurrentDate] = useState(new Date())

  const monthLabel = format(currentDate, 'MMMM yyyy', { locale: ptBR })
  const isCurrentMonth = format(currentDate, 'yyyy-MM') === format(new Date(), 'yyyy-MM')
  const greeting = getGreeting()
  const firstName = (user?.user_metadata?.name || 'Visitante').split(' ')[0]

  const [refreshing, setRefreshing] = useState(false)
  const [isInitialLoad, setIsInitialLoad] = useState(true)
  const [isClient, setIsClient] = useState(false)
  const [attemptedScope, setAttemptedScope] = useState<string | null>(null)
  const startupGate = useRef(createHomeStartupSyncGate())
  const [showBalanceUpdated, setShowBalanceUpdated] = useState(false)

  const [showNotifications, setShowNotifications] = useState(false)
  const { settings: notificationSettings,loading: preferencesLoading,unverified: preferencesUnverified,updateSettings } = useUserSettings()
  const hideBalance = preferencesUnverified || (preferencesLoading || !notificationSettings || notificationSettings.preferences.hide_overview_values)
  const [privacySaving,setPrivacySaving]=useState(false)
  const privacyFlight=useRef(false)
  const toggleOverviewPrivacy=async()=>{
    if(!notificationSettings||preferencesLoading||privacyFlight.current)return
    privacyFlight.current=true;setPrivacySaving(true)
    try{await updateSettings({preferences:{hide_overview_values:!hideBalance}})}catch{showToast('Não foi possível atualizar a privacidade.','error')}finally{privacyFlight.current=false;setPrivacySaving(false)}
  }
  const notificationsEnabled =
    notificationSettings?.preferences.push_notifications ?? false

  const [enabledSections, setEnabledSections] = useState<string[]>(DEFAULT_SECTION_ORDER)
  const [showPersonalizeModal, setShowPersonalizeModal] = useState(false)
  const [personalizeOrder, setPersonalizeOrder] = useState<typeof ALL_SECTIONS>(ALL_SECTIONS)
  const [personalizeEnabled, setPersonalizeEnabled] = useState<Set<string>>(new Set(DEFAULT_SECTION_ORDER))

  const [undoToast, setUndoToast] = useState<{ message: string; onUndo: () => void } | null>(null)
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false)

  const {
    isOnline,
    ownerId: syncOwnerId,
    sessionEpoch,
    pendingCount,
    reviewRequiredCount,
    pendingVerified,
    isSyncing,
    isBalanceReconciling,
    balanceVerifiedAt,
    forceSync,
    reconcileBalance,
    lastSyncError,
    lastSuccessfulSyncAt,
    hasFinancialOutbox,
  } = useLocalSync()
  const hasSyncFailure = Boolean(lastSyncError)
  const startupScope = user?.id && user.id === syncOwnerId ? JSON.stringify([user.id, sessionEpoch]) : null
  const currentStartupScope = useRef(startupScope)
  currentStartupScope.current = startupScope
  const syncAttempted = startupScope !== null && attemptedScope === startupScope

  // R453: preferência visual por usuário/contexto. Nenhum dado financeiro é gravado.
  const homeFocusKey = user?.id ? `dfl_home_focus_r453_${user.id}_${effectiveContext}` : ''
  useEffect(() => {
    if (!homeFocusKey) return
    try { setHomeFocusMode(localStorage.getItem(homeFocusKey) !== 'full') }
    catch { setHomeFocusMode(true) }
  }, [homeFocusKey])
  const toggleHomeFocus = () => {
    const next = !homeFocusMode
    setHomeFocusMode(next)
    if (homeFocusKey) {
      try { localStorage.setItem(homeFocusKey, next ? 'focus' : 'full') }
      catch { /* preferencia visual opcional */ }
    }
    vibrate([8])
  }

  useEffect(() => {
    setIsClient(true)
  }, [])

  useEffect(() => {
    if (!isOnline || isBalanceReconciling || !balanceVerifiedAt) {
      setShowBalanceUpdated(false)
      return
    }

    setShowBalanceUpdated(true)
    const timer = window.setTimeout(() => setShowBalanceUpdated(false), 1500)
    return () => window.clearTimeout(timer)
  }, [balanceVerifiedAt, isBalanceReconciling, isOnline])

  const { data: rawTransactions, loading: txLoading } = useLocalData({
    table: 'transactions' as any,
    filters: { context: effectiveContext },
  })
  const { data: rawCategories, loading: catLoading } = useLocalData({
    table: 'categories' as any,
    filters: { context: effectiveContext }
  })
  const { data: rawAccounts, loading: accLoading, reload: reloadAccounts } = useLocalData({
    table: 'accounts' as any,
    filters: { context: effectiveContext }
  })

  const { data: rawDebts, loading: debtsLoading, reload: reloadDebts } = useLocalData({
    table: 'debts' as any,
    filters: { context: effectiveContext }
  })

  const { data: rawFinancings, loading: finLoading } = useLocalData({
    table: 'financings' as any,
    filters: { context: effectiveContext, status: 'active' }
  })
  const { data: rawCards, loading: cardsLoading } = useLocalData({
    table: 'credit_cards' as any,
    filters: { context: effectiveContext, is_archived: false }
  })
  const { data: rawBudgets, loading: budgetsLoading } = useLocalData({
    table: 'budgets' as any,
    filters: { context: effectiveContext }
  })
  const { data: rawLoans, loading: loansLoading } = useLocalData({
    table: 'loans' as any,
    filters: { context: effectiveContext }
  })
  const { data: rawSubscriptions, loading: subscriptionsLoading } = useLocalData({
    table: 'subscriptions' as any,
    filters: { context: effectiveContext }
  })
  const { data: rawGoals, loading: goalsLoading } = useLocalData({
    table: 'goals' as any,
    filters: { context: effectiveContext }
  })
  const { data: rawCreditInvoices, loading: creditInvoicesLoading } = useLocalData({
    table: 'credit_invoices' as any,
    filters: { context: effectiveContext }
  })
  const { data: rawNotifications, reload: reloadNotifs } = useLocalData({
    table: 'notifications' as any,
    filters: { user_id: user?.id }
  })

  const localTransactions = useMemo(() => safeArray(rawTransactions), [rawTransactions])
  const localCategories = useMemo(() => safeArray(rawCategories), [rawCategories])
  const localAccountsData = useMemo(() => safeArray(rawAccounts), [rawAccounts])
  const localDebts = useMemo(() => safeArray(rawDebts), [rawDebts])
  const localFinancings = useMemo(() => safeArray(rawFinancings), [rawFinancings])
  const localCards = useMemo(() => safeArray(rawCards), [rawCards])
  const localBudgets = useMemo(() => safeArray(rawBudgets), [rawBudgets])
  const localLoans = useMemo(() => safeArray(rawLoans), [rawLoans])
  const localSubscriptions = useMemo(() => safeArray(rawSubscriptions), [rawSubscriptions])
  const localGoals = useMemo(() => safeArray(rawGoals), [rawGoals])
  const localCreditInvoices = useMemo(() => safeArray(rawCreditInvoices), [rawCreditInvoices])
  const homeChangeRows = useMemo(() => {
    const paidIds = new Set(localCreditInvoices.filter(invoice=>invoice.status==='paid').map(invoice=>invoice.id))
    return localTransactions.map(tx=>({...tx,settledByInvoice:Boolean(tx.credit_card_id && tx.invoice_id && paidIds.has(tx.invoice_id))}))
  }, [localTransactions,localCreditInvoices])
  const localNotifications = useMemo(() => safeArray(rawNotifications), [rawNotifications])

  const isDataLoading = txLoading || catLoading || accLoading || debtsLoading || finLoading || cardsLoading || budgetsLoading || loansLoading || subscriptionsLoading || goalsLoading || creditInvoicesLoading

  // V161 R7.1: indicador discreto; notifique apenas sync demorado ou falha.
  // O temporizador e cancelado imediatamente quando a sincronizacao termina.
  useEffect(() => {
    if (!isSyncing || !isOnline) return
    const timer = window.setTimeout(() => {
      showToast('A sincronizacao esta demorando mais de 10 segundos. Seus dados locais continuam preservados.', 'warning')
    }, 10_000)
    return () => window.clearTimeout(timer)
  }, [isSyncing, isOnline, showToast])

  // Alertas usam o ToastProvider global, que ja centraliza os avisos na tela.
  useEffect(() => {
    if (!hasSyncFailure || !isOnline) return
    showToast('A ultima sincronizacao nao foi concluida. Seus dados locais permanecem preservados.', 'error')
  }, [hasSyncFailure, isOnline, showToast])

  useEffect(() => {
    if (!user?.id || !startupScope || !isOnline || !isClient || syncAttempted) return
    if (!startupGate.current.claim(startupScope)) return
    const storageKey = `dfl_home_last_autosync_${user.id}`
    let lastSyncAt = 0
    try { lastSyncAt = Number(window.sessionStorage.getItem(storageKey) || 0) }
    catch { /* Storage opcional não bloqueia a sincronização. */ }
    if (canReuseHomeSync(lastSyncAt, Date.now(), pendingVerified, pendingCount)) {
      setAttemptedScope(startupScope)
      return
    }
    // Preserve a reconciliação rápida de saldo e o pull completo já autorizado.
    // Mudanças da fila durante a mesma abertura não disparam novas cadeias.
    void reconcileBalance()
      .then(() => currentStartupScope.current === startupScope ? forceSync({ silentSuccess: true }) : null)
      .then(result => {
        if (currentStartupScope.current !== startupScope) return
        if (result?.success) {
          try { window.sessionStorage.setItem(storageKey, String(Date.now())) }
          catch { /* A confirmação remota não depende do storage da visita. */ }
        }
        setAttemptedScope(startupScope)
      })
      .catch(err => {
        if (currentStartupScope.current !== startupScope) return
        console.error('Home: erro na sincronização de abertura:', err)
        setAttemptedScope(startupScope)
      })
  }, [user?.id, startupScope, isOnline, isClient, syncAttempted,
    pendingCount, pendingVerified, reconcileBalance, forceSync])

  useEffect(() => {
    if (!isDataLoading) {
      setIsInitialLoad(false)
    }
  }, [isDataLoading])

  const start = useMemo(() => format(startOfMonth(currentDate), 'yyyy-MM-dd'), [currentDate])
  const end = useMemo(() => format(endOfMonth(currentDate), 'yyyy-MM-dd'), [currentDate])
  // A Home pode permanecer aberta durante a virada do dia no PWA/APK.
  // Atualizamos somente quando a data local muda, sem polling de dados ou sync.
  const [todayIso, setTodayIso] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  useEffect(() => {
    const refreshDay = () => {
      const nextDay = format(new Date(), 'yyyy-MM-dd')
      setTodayIso(previous => previous === nextDay ? previous : nextDay)
    }
    refreshDay()
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshDay()
    }, 60_000)
    document.addEventListener('visibilitychange', refreshDay)
    window.addEventListener('focus', refreshDay)
    window.addEventListener('pageshow', refreshDay)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshDay)
      window.removeEventListener('focus', refreshDay)
      window.removeEventListener('pageshow', refreshDay)
    }
  }, [])
  const today = useMemo(() => new Date(), [])

  const getCardDueDate = useCallback((
    dueDay: number | null | undefined,
    year: number,
    month: number
  ) => {
    const normalizedDueDay = Math.max(
      1,
      Math.min(31, safeNumber(dueDay) || 1)
    )

    const lastDayOfMonth = new Date(year, month + 1, 0).getDate()
    const clampedDay = Math.min(normalizedDueDay, lastDayOfMonth)

    return new Date(year, month, clampedDay, 12, 0, 0, 0)
  }, [])

  const getNextCardDueDate = useCallback((
    dueDay: number | null | undefined,
    referenceDate: Date = new Date()
  ) => {
    const reference = new Date(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate(),
      12,
      0,
      0,
      0
    )

    let dueDate = getCardDueDate(
      dueDay,
      reference.getFullYear(),
      reference.getMonth()
    )

    if (dueDate < reference) {
      const nextMonthReference = new Date(
        reference.getFullYear(),
        reference.getMonth() + 1,
        1,
        12,
        0,
        0,
        0
      )

      dueDate = getCardDueDate(
        dueDay,
        nextMonthReference.getFullYear(),
        nextMonthReference.getMonth()
      )
    }

    return dueDate
  }, [getCardDueDate])

  const getDaysUntilCardDue = useCallback((
    dueDay: number | null | undefined,
    referenceDate: Date = new Date()
  ) => {
    const reference = new Date(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate(),
      12,
      0,
      0,
      0
    )

    return differenceInDays(
      getNextCardDueDate(dueDay, reference),
      reference
    )
  }, [getNextCardDueDate])

  const categoryById = useMemo(
    () => new Map(localCategories.map((category: any) => [category.id, category])),
    [localCategories]
  )

  const accountById = useMemo(
    () => new Map(localAccountsData.map((account: any) => [account.id, account])),
    [localAccountsData]
  )

  const transactionsWithJoin = useMemo(() => {
    return localTransactions.map((tx: any) => {
      const category = categoryById.get(tx.category_id) as any
      const account = accountById.get(tx.account_id) as any

      return {
        ...tx,
        categories: category
          ? { name: category.name, icon: category.icon, color: category.color }
          : null,
        accounts: account
          ? { name: account.name, color: account.color }
          : null,
      }
    })
  }, [localTransactions, categoryById, accountById])

  const monthTransactions = useMemo(() =>
    transactionsWithJoin
      .filter((t: any) => t.date >= start && t.date <= end)
      .sort((a: any, b: any) => {
        const timeA = new Date(a.created_at || a.date || 0).getTime()
        const timeB = new Date(b.created_at || b.date || 0).getTime()
        return timeB - timeA
      }),
  [transactionsWithJoin, start, end])

  const summary = useMemo(
    () => getMonthlyFlow(localTransactions, currentDate, effectiveContext),
    [localTransactions, currentDate, effectiveContext]
  )

  const monthMovementView = useMemo(() => groupLedgerMovements(monthTransactions).map(({row}) => row), [monthTransactions])
  const recentTransactions = useMemo(() => monthMovementView.slice(0, 4), [monthMovementView])

  const balanceEvidence=useMemo(()=>getAccountBalanceEvidence(localAccountsData,localTransactions,effectiveContext),[localAccountsData,localTransactions,effectiveContext])
  const pendingByAccount = useMemo(() => {
    const result = new Map<string, { income: number; expense: number }>()

    for (const tx of monthTransactions) {
      const state=getFinancialTransactionState(tx,{today:todayIso})
      if (!tx.account_id || !state.pending || state.ambiguousCash || !state.economic || state.cardPurchase) continue

      const pendingDate = String(tx.date || '').slice(0, 10)
      if (!pendingDate || pendingDate > todayIso) continue

      const current = result.get(tx.account_id) || { income: 0, expense: 0 }
      const amount = safeNumber(tx.amount)

      if (tx.type === 'income') current.income += amount
      if (tx.type === 'expense' || tx.type === 'sangria') current.expense += amount

      result.set(tx.account_id, current)
    }

    return result
  }, [monthTransactions, todayIso])

  const accounts = useMemo(() => {
    return localAccountsData
      .filter((acc: any) => !acc.is_archived)
      .map((acc: any) => {
        const pending = pendingByAccount.get(acc.id) || { income: 0, expense: 0 }
        const previsto = safeNumber(acc.balance) + pending.income - pending.expense
        return { ...acc, previsto }
      })
      .sort((a: any, b: any) => safeNumber(b.balance) - safeNumber(a.balance))
  }, [localAccountsData, pendingByAccount])

  const cards = useMemo(() => {
    return localCards.map((card: any) => {
      const cycle = getCardCycleFinancialSnapshot(card, localTransactions, localCreditInvoices, currentDate)
      return {
        ...card,
        faturaAtual: cycle.openAmount,
        invoiceStatus: cycle.status,
        billingCycle: cycle.billingCycle,
      }
    })
  }, [localCards, localTransactions, localCreditInvoices, currentDate])

  const debtPaymentsById = useMemo(
    () => buildDebtPaymentTotals(localTransactions),
    [localTransactions]
  )

  const debtsList = useMemo(() => {
    return localDebts
      .map((debt: any) => {
        const totalAmountCents = Math.round(safeNumber(debt.total_amount) * 100)
        const paidAmountCents = debtPaymentsById.get(debt.id) || 0
        const status =
          debt.status === 'cancelled'
            ? 'cancelled'
            : getDebtStatusFromAmounts(totalAmountCents, paidAmountCents)
        const percent =
          totalAmountCents > 0
            ? (paidAmountCents / totalAmountCents) * 100
            : 0

        return {
          ...debt,
          paid_amount: paidAmountCents / 100,
          percent: Math.min(percent, 100),
          status,
        }
      })
      .filter((debt: any) => debt.status !== 'paid' && debt.status !== 'cancelled')
  }, [localDebts, debtPaymentsById])

  const financialIntelligence = useMemo(
    () => buildFinancialIntelligence({
      context: effectiveContext,
      transactions: localTransactions,
      accounts,
      categories: localCategories,
      debts: localDebts,
      subscriptions: localSubscriptions,
      budgets: localBudgets,
      goals: localGoals,
      loans: localLoans,
      financings: localFinancings,
      creditCards: localCards,
      creditInvoices: localCreditInvoices,
    }),
    [
      effectiveContext,
      localTransactions,
      accounts,
      localCategories,
      localDebts,
      localSubscriptions,
      localBudgets,
      localGoals,
      localLoans,
      localFinancings,
      localCards,
      localCreditInvoices,
    ]
  )

  const intelligenceHighlights = useMemo(
    () => selectFinancialInsights(financialIntelligence, { limit: 1 }),
    [financialIntelligence]
  )

  const pendings = useMemo(() => {
    // Home é operacional: resume somente o que já venceu ou vence hoje.
    // Lançamentos futuros continuam no ledger e nas telas de planejamento,
    // mas não inflam a fila de ação imediata.
    const inboxItems = localTransactions.filter((tx: any) => belongsInFinancialInbox(tx, todayIso))
    const allPending = inboxItems.filter((tx: any) => {
      const date = pendingDueDate(tx)
      return Boolean(date && date <= todayIso)
    })

    const toPay = allPending
      .filter(
        (tx: any) =>
          getPendingDirection(tx) === 'payable' &&
          !tx.credit_card_id
      )
      .reduce(
        (sum: number, tx: any) =>
          sum + safeNumber(tx.amount),
        0
      )

    const transactionReceivables = allPending
      .filter((tx: any) =>
        isStandalonePendingReceivable(tx)
      )
      .reduce(
        (sum: number, tx: any) =>
          sum + safeNumber(tx.amount),
        0
      )

    const debtReceivables = debtsList.reduce(
      (sum: number, debt: any) =>
        sum +
        getDebtRemainingAmount(
          safeNumber(debt.total_amount),
          safeNumber(debt.paid_amount)
        ),
      0
    )

    const toReceive =
      transactionReceivables + debtReceivables

    const faturas = cards.reduce(
      (sum: number, card: any) =>
        sum + safeNumber(card.faturaAtual),
      0
    )

    return {
      toPay,
      toReceive,
      faturas,
      transactionReceivables,
      debtReceivables,
      actionableCount: inboxItems.length,
      overdueCount: allPending.filter(
        (tx: any) =>
          String(pendingDueDate(tx) || todayIso) < todayIso
      ).length,
      dueTodayCount: allPending.filter(
        (tx: any) =>
          pendingDueDate(tx) === todayIso
      ).length,
      reviewCount: inboxItems.filter((tx: any) => needsFinancialReview(tx) || !pendingDueDate(tx)).length,
    }
  }, [localTransactions, cards, debtsList, todayIso])

  const knownCommitments = useMemo(
    () =>
      resolveKnownCommitments(
        effectiveContext,
        localTransactions,
        {
          creditCards: localCards,
          creditInvoices: localCreditInvoices,
          debts: localDebts,
          loans: localLoans,
          financings: localFinancings,
          subscriptions: localSubscriptions,
        },
        currentDate
      ),
    [
      effectiveContext,
      localTransactions,
      localCards,
      localCreditInvoices,
      localDebts,
      localLoans,
      localFinancings,
      localSubscriptions,
      currentDate,
    ]
  )

  const canonicalOverdueCount = useMemo(
    () =>
      Math.max(
        pendings.overdueCount,
        knownCommitments.entries.filter((e) => e.direction === 'expense' && e.overdue).length
      ),
    [pendings.overdueCount, knownCommitments]
  )

  const futureObligationsTotal = useMemo(
    () =>
      knownCommitments.entries
        .filter((e) => e.direction === 'expense' && e.date > todayIso)
        .reduce((sum, e) => sum + e.amount, 0),
    [knownCommitments, todayIso]
  )

  const inboxSummary = useMemo(
    () =>
      homeInboxSummary(
        pendings.actionableCount,
        pendings.reviewCount,
        typeof pendingCount === 'number' ? pendingCount : 0,
        {
          overdueCount: canonicalOverdueCount,
          openInvoiceTotal: pendings.faturas,
          upcomingObligationsTotal: futureObligationsTotal,
        }
      ),
    [
      pendings.actionableCount,
      pendings.reviewCount,
      pendings.faturas,
      pendingCount,
      canonicalOverdueCount,
      futureObligationsTotal,
    ]
  )

  const homePriorityAlerts = useMemo(() => {
    type HomePriorityAlert = {
      id: string
      kind: 'debt' | 'card' | 'transaction'
      direction: 'receivable' | 'payable' | 'invoice'
      title: string
      subtitle: string
      amount: number
      severity: number
      targetId: string
    }

    const alerts: HomePriorityAlert[] = []

    for (const debt of debtsList) {
      const dueState = getDebtDueState(debt.due_date)

      if (
        !dueState.isOverdue &&
        !dueState.isToday &&
        !dueState.isNearDue
      ) {
        continue
      }

      const remaining = getDebtRemainingAmount(
        safeNumber(debt.total_amount),
        safeNumber(debt.paid_amount)
      )

      if (remaining <= 0) continue

      const daysOverdue = Math.abs(
        dueState.daysUntilDue || 0
      )

      const dueLabel = dueState.isToday
        ? 'Vence hoje'
        : dueState.isOverdue
          ? `Atrasado há ${daysOverdue} dia${daysOverdue === 1 ? '' : 's'}`
          : dueState.daysUntilDue === 1
            ? 'Vence amanhã'
            : `Vence em ${dueState.daysUntilDue} dias`

      alerts.push({
        id: `debt-${debt.id}`,
        kind: 'debt',
        direction: 'receivable',
        title: debt.person_name || 'Valor a receber',
        subtitle: `A receber · ${dueLabel}`,
        amount: remaining,
        severity: dueState.isOverdue
          ? 0
          : dueState.isToday
            ? 1
            : 2,
        targetId: debt.id,
      })
    }

    for (const tx of localTransactions) {
      const direction = getPendingDirection(tx)

      if (!direction) continue

      if (
        direction === 'receivable' &&
        tx.debt_id
      ) {
        continue
      }

      const dueState = getDueDateState(tx.due_date || tx.date)

      if (
        !dueState.isOverdue &&
        !dueState.isToday &&
        !(
          dueState.daysUntilDue !== null &&
          dueState.daysUntilDue > 0 &&
          dueState.daysUntilDue <= 3
        )
      ) {
        continue
      }

      const daysOverdue = Math.abs(
        dueState.daysUntilDue || 0
      )

      const dueLabel = dueState.isToday
        ? 'Vence hoje'
        : dueState.isOverdue
          ? `Atrasado há ${daysOverdue} dia${daysOverdue === 1 ? '' : 's'}`
          : dueState.daysUntilDue === 1
            ? 'Vence amanhã'
            : `Vence em ${dueState.daysUntilDue} dias`

      alerts.push({
        id: `transaction-${tx.id}`,
        kind: 'transaction',
        direction,
        title:
          tx.description ||
          (direction === 'receivable'
            ? 'Receita pendente'
            : 'Despesa pendente'),
        subtitle: `${getPendingLabel(tx)} · ${dueLabel}`,
        amount: safeNumber(tx.amount),
        severity: dueState.isOverdue
          ? 0
          : dueState.isToday
            ? 1
            : 2,
        targetId: tx.id,
      })
    }

    for (const card of cards) {
      const amount = safeNumber(card.faturaAtual)

      if (amount <= 0) continue

      const days = getDaysUntilCardDue(
        card.due_day,
        today
      )

      if (days < 0 || days > 5) continue

      alerts.push({
        id: `card-${card.id}`,
        kind: 'card',
        direction: 'invoice',
        title: card.name || 'Cartão',
        subtitle:
          days === 0
            ? 'Fatura · Vence hoje'
            : days === 1
              ? 'Fatura · Vence amanhã'
              : `Fatura · Vence em ${days} dias`,
        amount,
        severity:
          days === 0
            ? 1
            : days <= 2
              ? 2
              : 3,
        targetId: card.id,
      })
    }

    return alerts.sort(
      (a, b) =>
        a.severity - b.severity ||
        b.amount - a.amount
    )
  }, [debtsList, localTransactions, cards, today, getDaysUntilCardDue])

  const visiblePriorityAlerts = useMemo(
    () =>
      homePriorityAlerts.slice(
        0,
        2
      ),
    [homePriorityAlerts]
  )

  // A Home continua compacta por padrao, mas permite
  // consultar todas as prioridades sem perder o contexto.
  const displayedPriorityAlerts = useMemo(
    () => showAllHomePriorities
      ? homePriorityAlerts
      : visiblePriorityAlerts,
    [showAllHomePriorities, homePriorityAlerts, visiblePriorityAlerts]
  )

  const hiddenPriorityAlertsCount =
    useMemo(
      () =>
        Math.max(
          0,
          homePriorityAlerts.length -
            visiblePriorityAlerts.length
        ),
      [
        homePriorityAlerts.length,
        visiblePriorityAlerts.length,
      ]
    )

  const financings = localFinancings

  const spentByCategory = useMemo(() => {
    const result = new Map<string, number>()

    for (const tx of monthTransactions) {
      if (
        !tx.category_id ||
        tx.status !== 'done' ||
        (tx.type !== 'expense' && tx.type !== 'sangria')
      ) continue

      result.set(
        tx.category_id,
        (result.get(tx.category_id) || 0) + safeNumber(tx.amount)
      )
    }

    return result
  }, [monthTransactions])

  const budgets = useMemo(() => {
    const budgetsWithSpent = localBudgets.map((budget: any) => {
      const cat = categoryById.get(budget.category_id) as any
      const spent = spentByCategory.get(budget.category_id) || 0
      const amount = safeNumber(budget.amount)
      const remaining = amount - spent
      const percent = amount > 0 ? (spent / amount) * 100 : 0

      return {
        ...budget,
        name: cat?.name ?? budget.name,
        icon: cat?.icon ?? budget.icon,
        color: cat?.color ?? budget.color,
        spent,
        remaining,
        percent: Math.min(percent, 100),
      }
    })

    return budgetsWithSpent
      .sort((a: any, b: any) => b.percent - a.percent)
      .slice(0, 3)
  }, [localBudgets, categoryById, spentByCategory])

  const loans = useMemo(() => {
    return localLoans
      .filter((l: any) => l.status === 'active' || l.status === 'completed')
      .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  }, [localLoans])

  const notificationsMap = useMemo(() => {
    const contextCardIds = new Set(localCards.map((c: any) => String(c.id)))
    return localNotifications
      .filter((n: any) => {
        if (n.context && n.context !== effectiveContext) return false
        const cardId = n.card_id || n.cardId
        if (cardId && !contextCardIds.has(String(cardId))) return false
        return true
      })
      .map((n: any) => ({ ...n, isRead: n.is_read || n.isRead, cardId: n.card_id || n.cardId }))
      .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  }, [localNotifications, localCards, effectiveContext])

  const unreadNotifications = useMemo(() => notificationsMap.filter((n: any) => !isNotificationRead(n)).length, [notificationsMap])
  const criticalCount = useMemo(() => notificationsMap.filter((n: any) => n.severity === 'critical' && !isNotificationRead(n)).length, [notificationsMap])

  useEffect(() => {
    if (!user?.id || localCards.length === 0) return

    const generateNotifs = async () => {
      const now = new Date()

      const realCards = localCards.map((card: any) => {
        const cycle = getCardCycleFinancialSnapshot(card, localTransactions, localCreditInvoices, now)
        return { ...card, faturaAtual: cycle.openAmount, billingCycle: cycle.billingCycle }
      })

      let addedNew = false

      for (const card of realCards) {
        if (safeNumber(card.faturaAtual) <= 0) continue

        const dueDate = new Date(
          `${card.billingCycle.dueDate}T12:00:00`
        )

        const referenceDate = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate(),
          12,
          0,
          0,
          0
        )

        const days = differenceInDays(
          dueDate,
          referenceDate
        )

        if (days > 3) continue

        const dueKey =
          `${dueDate.getFullYear()}-${String(
            dueDate.getMonth() + 1
          ).padStart(2, '0')}`

        const notifData = {
          id: `invoice-soon-${card.id}-${dueKey}`,
          user_id: user.id,
          context: effectiveContext,
          type: 'invoice_soon',
          title: `Fatura próxima: ${card.name}`,
          subtitle:
            days === 0
              ? 'Vence hoje'
              : days === 1
              ? 'Vence amanhã'
              : `Vence em ${days} dias`,
          card_id: card.id,
          severity: 'warning',
          read: false,
          created_at: new Date().toISOString()
        }

        const existing = await db
          .table('notifications')
          .get(notifData.id)

        if (!existing) {
          // Esta notificação é derivada dos próprios dados locais do cartão.
          // Não precisa entrar na fila remota: qualquer dispositivo pode
          // reconstruí-la a partir dos dados financeiros sincronizados.
          await db.table('notifications').put({
            ...notifData,
            sync_status: 'synced'
          })

          addedNew = true
        }
      }

      if (addedNew) {
        reloadNotifs()
      }
    }

    generateNotifs()
  }, [
    localCards,
    localTransactions,
    localCreditInvoices,
    effectiveContext,
    user?.id,
    reloadNotifs
  ])

  useEffect(() => {
    if (user?.id && isOnline) {
      supabase.from('home_layout').select('section_order').match({ user_id: user.id, context }).single().then(({ data }) => {
        if (data?.section_order) {
          const knownIds = new Set(ALL_SECTIONS.map((section) => section.id))
          const normalized = data.section_order.filter((id: string) => knownIds.has(id))
          for (const fixedId of FIXED_SECTIONS) {
            if (!normalized.includes(fixedId)) {
              const defaultIndex = DEFAULT_SECTION_ORDER.indexOf(fixedId)
              normalized.splice(Math.min(Math.max(defaultIndex, 0), normalized.length), 0, fixedId)
            }
          }
          setEnabledSections(normalized)
          setPersonalizeOrder(ALL_SECTIONS.filter((section) => normalized.includes(section.id)))
          setPersonalizeEnabled(new Set(normalized))
        }
      })
    }
  }, [user?.id, context, isOnline])

  const saveLayout = async (order: string[]): Promise<boolean> => {
    // A personalização permanece visível nesta sessão, mas só confirmamos
    // persistência quando a operação remota realmente terminar sem erro.
    setEnabledSections(order)
    if (!user?.id || !isOnline) return false
    try {
      const { error } = await supabase.from('home_layout').upsert(
        { user_id: user.id, context, section_order: order },
        { onConflict: 'user_id,context' }
      )
      if (error) throw error
      return true
    } catch (error) {
      console.warn('[Home] Falha ao persistir personalização', error)
      return false
    }
  }

  const containerRef = useRef<HTMLDivElement>(null)
  const pullStartY = useRef(0)
  const isPulling = useRef(false)

  const handleTouchStart = useCallback((e: TouchEvent) => {
    if (window.scrollY > 10 || isDataLoading) return
    pullStartY.current = e.touches[0].clientY
    isPulling.current = true
  }, [isDataLoading])

  const handleTouchMove = useCallback(async (e: TouchEvent) => {
    if (!isPulling.current || refreshing) return
    const pullDistance = e.touches[0].clientY - pullStartY.current
    if (pullDistance > 60) {
      setRefreshing(true)
      isPulling.current = false
      vibrate(10)
      try {
        const result = await forceSync()
        const actionablePending = result.actionablePendingCount ?? result.pendingCount
        const reviewPending = result.reviewRequiredCount ?? 0
        if (result.success && actionablePending === 0) {
          hapticSuccess()
          if (reviewPending > 0) {
            showToast(`Dados financeiros confirmados · ${reviewPending} item(ns) de conversa aguardam revisão.`, 'info')
          }
        } else if (!result.success && actionablePending === 0) {
          showToast('Não foi possível confirmar a atualização. Seus dados locais foram preservados.', 'warning')
        }
      } catch (error) {
        console.warn('[Home] Atualização manual falhou', error)
        showToast('Falha na atualização. Tente novamente quando houver conexão.', 'error')
      } finally {
        setRefreshing(false)
      }
    }
  }, [refreshing, forceSync, vibrate, showToast, hapticSuccess])

  const handleTouchEnd = useCallback(() => { isPulling.current = false }, [])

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

  const toggleSection = (id: string) => { setPersonalizeEnabled(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next }) }
  const moveSection = (id: string, direction: 'up' | 'down') => { setPersonalizeOrder((prev) => { const currentIndex = prev.findIndex((item) => item.id === id); if (currentIndex === -1) return prev; const newOrder = [...prev]; const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1; if (targetIndex >= 0 && targetIndex < newOrder.length) { [newOrder[currentIndex], newOrder[targetIndex]] = [newOrder[targetIndex], newOrder[currentIndex]] } return newOrder }) }
  const handleSavePersonalize = async () => {
    const finalOrder = personalizeOrder.filter(s => personalizeEnabled.has(s.id)).map(s => s.id)
    const saved = await saveLayout(finalOrder)
    if (saved) {
      setShowPersonalizeModal(false)
      showToast('Tela inicial personalizada!', 'success')
      hapticSuccess()
    } else {
      showToast('Preferência aplicada nesta sessão, mas não salva na nuvem. Tente novamente.', 'warning')
    }
  }
  const openPersonalize = () => { const enabledOrder = enabledSections.map(id => ALL_SECTIONS.find(s => s.id === id)).filter(Boolean) as typeof ALL_SECTIONS; const missing = ALL_SECTIONS.filter(s => !enabledSections.includes(s.id)); setPersonalizeOrder([...enabledOrder, ...missing]); setPersonalizeEnabled(new Set(enabledSections)); setShowPersonalizeModal(true) }

  const formatCurrency = (val: number) => `R$ ${safeNumber(val).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const totalAccountsBalance = useMemo(
    () =>
      accounts.reduce(
        (acc, curr) =>
          acc +
          safeNumber(
            curr.balance
          ),
        0
      ),
    [accounts]
  )

  const operationalCommitted = useMemo(() => knownCommitments.entries.filter(e => e.direction === 'expense' && e.date <= todayIso).reduce((sum,e) => sum + e.amount,0), [knownCommitments,todayIso])

  const operationalAvailable = useMemo(
    () => totalAccountsBalance - operationalCommitted,
    [totalAccountsBalance, operationalCommitted]
  )

  const operationalInsight = useMemo(
    () => homeOperationalInsight({
      available: operationalAvailable,
      committed: operationalCommitted,
      reviewCount: inboxSummary.review
    }),
    [operationalAvailable, operationalCommitted, inboxSummary.review]
  )


  const operationalAction = useMemo(
    () => homeOperationalAction({
      available: operationalAvailable,
      reviewCount: inboxSummary.review,
      hidden: hideBalance
    }),
    [operationalAvailable, inboxSummary.review, hideBalance]
  )

  const openCards = useMemo(
    () =>
      cards.filter(
        (card: any) =>
          safeNumber(
            card.faturaAtual
          ) > 0
      ),
    [cards]
  )

  const sortedByDue = useMemo(
    () =>
      [...openCards].sort(
        (a: any, b: any) =>
          getNextCardDueDate(
            a.due_day,
            today
          ).getTime() -
          getNextCardDueDate(
            b.due_day,
            today
          ).getTime()
      ),
    [
      openCards,
      getNextCardDueDate,
      today,
    ]
  )

  const nextCard =
    sortedByDue.length > 0
      ? sortedByDue[0]
      : null

  const allCardsPaid =
    cards.length > 0 &&
    openCards.length === 0

  const getAttachmentIcon = (url: string | null) => {
    if (!url) return null;
    const isDocument = /\.(pdf|doc|docx|xls|xlsx|csv|txt)(\?|$)/i.test(url.toLowerCase());
    if (isDocument) return <Paperclip size={12} className="text-gray-500 shrink-0" />;
    return <ImageIcon size={12} className="text-blue-500 shrink-0" />;
  }

  const handleHideCard = (sectionId: string, sectionLabel: string) => {
    const removedSection = sectionId
    const removedLabel = sectionLabel
    setEnabledSections(prev => prev.filter(id => id !== removedSection))
    vibrate(10)
    setUndoToast({ message: `"${removedLabel}" ocultado`, onUndo: () => { setEnabledSections(prev => { const restored = [...prev, removedSection]; return restored.sort((a, b) => { const idxA = ALL_SECTIONS.findIndex(s => s.id === a); const idxB = ALL_SECTIONS.findIndex(s => s.id === b); return idxA - idxB }) }); showToast(`"${removedLabel}" restaurado`, 'success'); setUndoToast(null) } })
    setTimeout(() => { setEnabledSections(current => { if (!current.includes(removedSection)) saveLayout(current); return current }); setUndoToast(null) }, 3500)
  }

  const getBalanceStyle = (val: number) => { if (val > 0) return 'text-emerald-600 font-semibold'; if (val < 0) return 'text-red-500 font-semibold'; return 'text-gray-800 dark:text-gray-200 font-semibold' }

  const goToTransaction = (id?: string) => { if (!id) return; safeNavigate(router, '/transactions/details', id) }
  const goToLoan = (id?: string) => { if (!id) return; safeNavigate(router, '/loans/details', id) }
  const goToCard = (id?: string) => { if (!id) return; safeNavigate(router, '/cards/details', id) }
  const goToDebt = (id?: string) => { if (!id) return; safeNavigate(router, '/debts/details', id) }
  const goToFinancing = (id?: string) => { if (!id) return; safeNavigate(router, '/financings/details', id) }
  const goToBudget = (id?: string) => { if (!id) return; safeNavigate(router, '/budgets/details', id) }
  const goToAccount = (id?: string) => { if (!id) return; safeNavigate(router, '/accounts/details', id) }

  const renderSection = (sectionId: string) => {
    const sectionLabel = ALL_SECTIONS.find(s => s.id === sectionId)?.label || sectionId
    const isFixed = FIXED_SECTIONS.includes(sectionId)

    switch (sectionId) {
      case 'balance':
        return (
          <div key="balance" className="mb-3 sm:mb-4">
            <div data-r463-balance="compact" className="relative isolate overflow-hidden rounded-[24px] border border-slate-200/80 bg-gradient-to-br from-white via-white to-teal-50/70 px-5 py-4 shadow-[0_8px_24px_rgba(15,23,42,0.05)] sm:px-6 sm:py-5 dark:border-slate-700/80 dark:from-slate-800 dark:via-slate-800 dark:to-teal-950/25">
              <div className="relative z-10 mb-2 flex items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-300">
                    Saldo total
                  </span>
                  {!balanceEvidence.reconciled ? <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">Saldo registrado · {balanceEvidence.ambiguous.length} pendência(s) com efeito de caixa ambíguo. Revise no Extrato antes de conciliar.</p> : hasSyncFailure ? (
                    <p className="mt-1 text-[10px] font-semibold normal-case tracking-normal text-rose-600 dark:text-rose-400">
                      Falha na confirmação remota · saldo local ({pendingCount || 0} na fila)
                    </p>
                  ) : !pendingVerified ? (
                    <p className="mt-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">Conferindo fila local…</p>
                  ) : (typeof pendingCount === 'number' && pendingCount > 0) ? (
                    <p className="mt-1 text-[10px] font-semibold normal-case tracking-normal text-amber-700 dark:text-amber-300">
                      {Math.max(0,pendingCount-reviewRequiredCount)} aguardando confirmação{reviewRequiredCount > 0 ? ` · ${reviewRequiredCount} de conversa em revisão` : ''}
                    </p>
                  ) : isOnline && (isBalanceReconciling || !balanceVerifiedAt) ? (
                    <p className="mt-1 text-[10px] font-medium normal-case tracking-normal text-teal-600 dark:text-teal-400">
                      Atualizando saldo…
                    </p>
                  ) : !isOnline ? (
                    <p className="mt-1 text-[10px] font-medium normal-case tracking-normal text-gray-400 dark:text-gray-500">
                      Saldo salvo no dispositivo
                    </p>
                  ) : showBalanceUpdated ? (
                    <p className="mt-1 text-[10px] font-medium normal-case tracking-normal text-emerald-600 dark:text-emerald-400">
                      Saldo confirmado
                    </p>
                  ) : null}
                </div>

                <button
                  onClick={() => {
                    void toggleOverviewPrivacy();
                    vibrate(10);
                  }}
                  type="button"
                  disabled={preferencesLoading||!notificationSettings||privacySaving}
                  aria-label={hideBalance ? "Mostrar saldos" : "Ocultar saldos"}
                  aria-pressed={hideBalance}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-slate-200/80 bg-white/65 text-slate-500 transition-colors hover:bg-white hover:text-slate-800 active:scale-95 dark:border-slate-600/60 dark:bg-slate-700/50 dark:text-slate-300 dark:hover:bg-slate-700 motion-reduce:transition-none"
                >
                  {hideBalance ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>

              <button
                onClick={() => {
                  vibrate([5])
                  router.push('/transactions')
                }}
                type="button"
                aria-label="Ver transações"
                className="group relative z-10 block w-full min-w-0 text-left transition-transform active:scale-[0.99] motion-reduce:transition-none"
              >
                <h1
                  className={`min-w-0 break-words text-[clamp(1.75rem,7.5vw,2.35rem)] leading-[1.14] font-bold tabular-nums ${
                    hideBalance
                      ? "text-gray-900 dark:text-gray-50 tracking-[0.18em]"
                      : totalAccountsBalance > 0
                        ? "text-emerald-600 dark:text-emerald-400 tracking-tight"
                        : totalAccountsBalance < 0
                          ? "text-red-500 dark:text-red-400 tracking-tight"
                          : "text-gray-900 dark:text-gray-50 tracking-tight"
                  }`}
                >
                  {hideBalance ? "••••" : formatCurrency(totalAccountsBalance)}
                </h1>

              </button>
            </div>
          </div>
        )
      case 'income-expense':
        return (
          <div key="income-expense" className="mb-4 sm:mb-5">
            <div className="overflow-hidden rounded-[24px] border border-slate-200/80 bg-white shadow-[0_7px_24px_rgba(15,23,42,0.045)] dark:border-slate-700/80 dark:bg-slate-800 dark:shadow-none">
              <div className="px-4 pt-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-400 dark:text-gray-500">
                  Movimentação do mês
                </p>
              </div>

              <div className="grid grid-cols-2 divide-x divide-slate-100 dark:divide-slate-700/70">
                <button
                  type="button"
                  onClick={() => router.push("/transactions?filter=income")}
                  className="group flex min-w-0 items-start gap-2.5 px-3 py-4 text-left transition-colors sm:items-center sm:gap-3 sm:px-4 hover:bg-gray-50 active:bg-gray-100 dark:hover:bg-slate-700/40 dark:active:bg-slate-700"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-emerald-50 text-emerald-500 dark:bg-emerald-500/10 dark:text-emerald-400">
                    <ArrowUp size={18} />
                  </div>

                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-gray-500 dark:text-gray-400">
                      Receitas
                    </p>
                    <p className="mt-1 break-words text-[clamp(0.85rem,3.5vw,1.08rem)] font-bold leading-tight tabular-nums text-emerald-600 dark:text-emerald-400">
                      {hideBalance ? "••••" : formatCurrency(summary.income)}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => router.push("/transactions?filter=expense")}
                  className="group flex min-w-0 items-start gap-2.5 px-3 py-4 text-left transition-colors sm:items-center sm:gap-3 sm:px-4 hover:bg-gray-50 active:bg-gray-100 dark:border-slate-700/70 dark:hover:bg-slate-700/40 dark:active:bg-slate-700"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-red-50 text-red-500 dark:bg-red-500/10 dark:text-red-400">
                    <ArrowDown size={18} />
                  </div>

                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-gray-500 dark:text-gray-400">
                      Despesas
                    </p>
                    <p className="mt-1 break-words text-[clamp(0.85rem,3.5vw,1.08rem)] font-bold leading-tight tabular-nums text-red-500 dark:text-red-400">
                      {hideBalance ? "••••" : formatCurrency(summary.expense)}
                    </p>
                  </div>
                </button>
              </div>

              <button
                type="button"
                onClick={() => router.push('/analysis')}
                className="flex w-full items-center justify-between border-t border-gray-100 px-4 py-3 text-left transition-colors hover:bg-gray-50 active:bg-gray-100 dark:border-slate-700/70 dark:hover:bg-slate-700/40 dark:active:bg-slate-700"
              >
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-gray-400 dark:text-gray-500">
                    Resultado do mês
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-gray-500 dark:text-gray-400">
                    Receitas menos despesas
                  </p>
                </div>

                <p
                  className={`max-w-[52%] break-words text-right text-[15px] font-bold tabular-nums ${
                    summary.balance > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : summary.balance < 0
                      ? 'text-red-500 dark:text-red-400'
                      : 'text-gray-500 dark:text-gray-400'
                  }`}
                >
                  {hideBalance ? '••••' : formatCurrency(summary.balance)}
                </p>
              </button>
            </div>
          </div>
        )
      case 'intelligence': {
        const priorityInsight =
          intelligenceHighlights[0] as
            | FinancialInsight
            | undefined

        if (!priorityInsight) return null

        return (
          <div
            key="intelligence"
            className="mb-5"
          >
            <button
              type="button"
              onClick={() =>
                router.push('/analysis#intelligence')
              }
              className="flex w-full items-center gap-3 rounded-[22px] border border-gray-200/70 bg-white px-4 py-3 text-left shadow-sm transition-all active:scale-[0.99] dark:border-slate-700 dark:bg-slate-800"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-400">
                <Sparkles size={18} />
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-400 dark:text-gray-500">
                  Centro financeiro
                </p>

                <p className="mt-0.5 line-clamp-2 text-[13px] font-semibold text-gray-900 dark:text-gray-100">
                  {hideBalance?'Observação financeira disponível':priorityInsight.title}
                </p>

                <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-gray-500 dark:text-gray-400">
                  {hideBalance?'Consulte a análise para revisar a evidência.':priorityInsight.message}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1 text-[10px] font-semibold text-teal-700 dark:text-teal-400">
                <ChevronRight size={15} />
              </div>
            </button>
          </div>
        )
      }
      case 'projection':
        return (
          <div key="projection" className="mb-5 relative">
            {!isFixed && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  handleHideCard('projection', 'Projeção de Saldo')
                }}
                className="absolute bottom-3 right-3 z-10 p-1.5 rounded-full bg-white/80 dark:bg-slate-800/80 border border-gray-200/60 dark:border-slate-700/60 text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700 transition-all active:scale-95 shadow-sm"
                title="Ocultar seção"
              >
                <EyeOff size={13} />
              </button>
            )}

            <Suspense fallback={<Skeleton variant="card" height="220px" borderRadius="24px" />}>
              <ProjectionChart
                hideBalance={hideBalance}
                formatCurrency={formatCurrency}
              />
            </Suspense>
          </div>
        )
      case 'loans':
        if (appMode === 'personal_only') return null
        if (loans.length === 0) return null
        return (
          <div key="loans" className="mb-5 relative">
            {!isFixed && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  handleHideCard('loans', 'Empréstimos entre Contextos')
                }}
                className="absolute bottom-3 right-3 z-10 p-1.5 rounded-full bg-white/80 dark:bg-slate-800/80 border border-gray-200/60 dark:border-slate-700/60 text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700 transition-all active:scale-95 shadow-sm"
                title="Ocultar seção"
              >
                <EyeOff size={13} />
              </button>
            )}

            <div className="overflow-hidden rounded-[24px] border border-gray-200/70 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm">
              <div
                className="flex items-center justify-between px-4 py-3.5 cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-slate-700/30 active:bg-gray-100 dark:active:bg-slate-700"
                onClick={() => router.push("/loans")}
              >
                <h3 className="text-[15px] font-semibold text-gray-900 dark:text-gray-100">
                  Empréstimos entre Contextos
                </h3>
                <ChevronRight size={18} className="text-gray-300 dark:text-gray-600" />
              </div>

              <div className="flex flex-col">
                {loans.slice(0, 3).map((loan: any, index: number) => {
                  const progress = safeNumber(loan.total_amount) > 0
                    ? ((safeNumber(loan.total_amount) - safeNumber(loan.remaining_amount)) / safeNumber(loan.total_amount)) * 100
                    : 0;
                  const dueDate = safeDate(loan.due_date)
                  const isOverdue = dueDate ? differenceInDays(dueDate, today) < 0 : false;

                  return (
                    <div
                      key={loan.id}
                      onClick={() => goToLoan(loan.id)}
                      className={`cursor-pointer px-4 py-3.5 transition-colors hover:bg-gray-50 dark:hover:bg-slate-700/50 active:bg-gray-100 ${
                        index !== Math.min(loans.length, 3) - 1 ? "border-b border-gray-100 dark:border-slate-700/50" : ""
                      }`}
                    >
                      <div className="mb-3 flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-teal-50 text-teal-600 dark:bg-teal-900/30 dark:text-teal-400">
                            <ArrowRightLeft size={18} />
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px] font-medium text-gray-500">
                              {getContextIcon(loan.source_context)}
                              <span>{getContextLabel(loan.source_context)}</span>
                              <ArrowRightLeft size={10} className="text-gray-400" />
                              {getContextIcon(loan.dest_context)}
                              <span>{getContextLabel(loan.dest_context)}</span>
                            </div>
                            <p className="mt-1 text-[12px] font-medium text-gray-400 dark:text-gray-500">
                              {safeNumber(loan.paid_installments)}/{safeNumber(loan.total_installments)} parcelas
                            </p>
                          </div>
                        </div>

                        <p className="shrink-0 text-[15px] font-bold text-teal-600 dark:text-teal-400">
                          {hideBalance ? "••••" : formatCurrency(safeNumber(loan.remaining_amount))}
                        </p>
                      </div>

                      <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-slate-700">
                        <div
                          className={`h-full rounded-full transition-all duration-700 ${
                            isOverdue ? "bg-red-500" : "bg-teal-500"
                          }`}
                          style={{ width: `${Math.min(progress, 100)}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-medium text-gray-400 dark:text-gray-500">
                        <span>{Math.min(progress, 100).toFixed(0)}% pago</span>
                        <span>
                          {loan.due_date ? `Vence ${safeFormatDate(loan.due_date, 'dd/MM')}` : "Sem prazo"}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )
      case 'next-card':
        if (!nextCard && !allCardsPaid) return null
        return (
          <div key="next-card" className="mb-5 relative">
            {!isFixed && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  handleHideCard("next-card", "Próxima Fatura")
                }}
                className="absolute bottom-3 right-3 z-10 p-1.5 rounded-full bg-white/80 dark:bg-slate-800/80 border border-gray-200/60 dark:border-slate-700/60 text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700 transition-all active:scale-95 shadow-sm"
                title="Ocultar seção"
              >
                <EyeOff size={13} />
              </button>
            )}

            {nextCard ? (
              <button
                type="button"
                onClick={() => goToCard(nextCard.id)}
                className="w-full overflow-hidden rounded-[24px] border border-orange-200/70 bg-white text-left shadow-sm transition-all hover:shadow-md active:scale-[0.99] dark:border-orange-900/40 dark:bg-slate-800"
              >
                <div className="flex items-center justify-between gap-3 px-4 pt-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-orange-50 text-orange-500 dark:bg-orange-500/10">
                      <CreditCard size={20} />
                    </div>

                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-orange-500">
                        Próxima fatura
                      </p>
                      <p className="truncate text-[14px] font-semibold text-gray-900 dark:text-gray-100">
                        {nextCard.name}
                      </p>
                    </div>
                  </div>

                  <ChevronRight size={18} className="shrink-0 text-orange-300 dark:text-orange-700" />
                </div>

                <div className="flex items-end justify-between gap-4 px-4 pb-4 pt-3">
                  <div>
                    <p className="text-[11px] font-medium text-gray-400 dark:text-gray-500">
                      Valor em aberto
                    </p>
                    <p className="mt-1 text-[22px] font-bold leading-none tracking-tight text-orange-500">
                      {hideBalance ? "••••" : formatCurrency(safeNumber(nextCard.faturaAtual))}
                    </p>
                  </div>

                  <div className="shrink-0 rounded-full bg-orange-50 px-3 py-1.5 text-[11px] font-semibold text-orange-600 dark:bg-orange-500/10 dark:text-orange-400">
                    Vence dia {nextCard.due_day}
                  </div>
                </div>
              </button>
            ) : allCardsPaid ? (
              <div className="flex items-center gap-3 rounded-[20px] border border-emerald-200/70 bg-emerald-50/40 px-4 py-3.5 dark:border-emerald-900/50 dark:bg-emerald-900/10">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400">
                  <Check size={17} />
                </div>

                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-emerald-700 dark:text-emerald-400">
                    Faturas em dia
                  </p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-500">
                    Nenhuma fatura aberta neste período.
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        )
      case 'pendings': {
        const hasPendingItems =
          safeNumber(pendings.toPay) > 0 ||
          safeNumber(pendings.toReceive) > 0 ||
          safeNumber(pendings.faturas) > 0

        const hasPriorities = visiblePriorityAlerts.length > 0

        return (
          <div key="pendings" className="mb-5">
            <div className="overflow-hidden rounded-[24px] border border-gray-200/70 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
              <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-teal-600 dark:text-teal-400">
                    Agora
                  </p>
                  <h3 className="mt-0.5 text-[15px] font-semibold text-gray-900 dark:text-gray-100">
                    {hasPriorities ? 'O que precisa de você' : 'Seu financeiro agora'}
                  </h3>

                  {(pendings.actionableCount > 0 || canonicalOverdueCount > 0 || futureObligationsTotal > 0) && (
                    <p className="mt-1 text-[10.5px] font-medium text-gray-500 dark:text-gray-400">
                      {canonicalOverdueCount > 0
                        ? `${canonicalOverdueCount} vencida${canonicalOverdueCount === 1 ? '' : 's'}`
                        : 'Sem atrasos hoje'}

                      {pendings.dueTodayCount > 0
                        ? ` • ${pendings.dueTodayCount} para hoje`
                        : ''}

                      {canonicalOverdueCount === 0 && pendings.dueTodayCount === 0 && futureObligationsTotal > 0
                        ? ' • Compromissos futuros em aberto'
                        : ''}
                    </p>
                  )}
                </div>

                {hasPriorities ? (
                  <div role="status" aria-label={`${homePriorityAlerts.length} prioridades identificadas`} className="flex h-8 min-w-8 items-center justify-center rounded-full bg-orange-50 px-2 text-[11px] font-bold text-orange-500 dark:bg-orange-500/10 dark:text-orange-400">
                    {homePriorityAlerts.length}
                  </div>
                ) : hasPendingItems || canonicalOverdueCount > 0 || futureObligationsTotal > 0 ? (
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-50 text-amber-500 dark:bg-amber-500/10 dark:text-amber-400">
                    <Clock size={15} />
                  </div>
                ) : (
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-50 text-emerald-500 dark:bg-emerald-500/10 dark:text-emerald-400">
                    <Check size={15} />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-gray-100 px-3 py-3 dark:border-slate-700/60">
                <button
                  type="button"
                  onClick={() => router.push('/accounts')}
                  aria-label={hideBalance
                    ? 'Ver contas. Valor operacional oculto'
                    : `Ver contas. Disponível hoje: ${formatCurrency(operationalAvailable)}`}
                  className="min-w-0 rounded-[17px] bg-teal-50/70 p-3 text-left transition active:scale-[0.985] dark:bg-teal-500/10"
                >
                  <p className="text-[9px] font-bold uppercase tracking-[0.1em] text-teal-700/70 dark:text-teal-400/70">
                    Disponível hoje
                  </p>
                  <p className={`mt-1 break-words text-[clamp(0.82rem,3.5vw,0.94rem)] font-bold leading-tight tabular-nums ${
                    operationalAvailable < 0
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-teal-800 dark:text-teal-300'
                  }`}>
                    {hideBalance ? '••••' : formatCurrency(operationalAvailable)}
                  </p>
                  <p className="mt-1 text-[9.5px] leading-4 text-teal-700/60 dark:text-teal-400/60">
                    {operationalAvailable < 0
                      ? 'Vencidos e de hoje superam o saldo'
                      : 'Saldo menos vencidos e de hoje'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => router.push('/conciliation')}
                  aria-label={inboxSummary.accessible}
                  className="min-w-0 rounded-[17px] bg-violet-50/70 p-3 text-left transition active:scale-[0.985] dark:bg-violet-500/10"
                >
                  <p className="text-[9px] font-bold uppercase tracking-[0.1em] text-violet-700/70 dark:text-violet-400/70">
                    Inbox financeira
                  </p>
                  <p className="mt-1 break-words text-[13.5px] font-bold leading-tight text-violet-800 dark:text-violet-300">
                    {inboxSummary.title}
                  </p>
                  <p className="mt-1 text-[9.5px] leading-4 text-violet-700/60 dark:text-violet-400/60">
                    {inboxSummary.detail}
                  </p>
                </button>
              </div>

              <div className="border-t border-gray-100 px-3 pb-3 dark:border-slate-700/60">
                <button
                  type="button"
                  aria-expanded={showOperationalDetail}
                  aria-controls="operational-detail-v205"
                  onClick={() => setShowOperationalDetail(value => !value)}
                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-2 text-left text-[11px] font-semibold text-gray-600 transition-colors hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 dark:text-gray-300 dark:hover:bg-slate-800"
                >
                  <span>Como o disponível é calculado?</span>
                  <ChevronRight
                    size={15}
                    aria-hidden="true"
                    className={showOperationalDetail ? 'rotate-90 transition-transform' : 'transition-transform'}
                  />
                </button>

                {showOperationalDetail && (
                  <div
                    id="operational-detail-v205"
                    className="space-y-2 rounded-xl bg-gray-50 px-3 py-3 text-xs dark:bg-slate-800/70"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-gray-500 dark:text-gray-400">Saldo das contas (caixa)</span>
                      <strong className="tabular-nums text-gray-800 dark:text-gray-100">
                        {hideBalance ? '••••' : formatCurrency(totalAccountsBalance)}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-gray-500 dark:text-gray-400">Compromissos vencidos e de hoje</span>
                      <strong className="tabular-nums text-gray-800 dark:text-gray-100">
                        {hideBalance ? '••••' : formatCurrency(operationalCommitted)}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-gray-200 pt-2 dark:border-slate-700">
                      <span className="font-bold text-gray-700 dark:text-gray-200">Disponível operacional hoje</span>
                      <strong className="tabular-nums text-teal-700 dark:text-teal-300">
                        {hideBalance ? '••••' : formatCurrency(operationalAvailable)}
                      </strong>
                    </div>
                    {futureObligationsTotal > 0 && (
                      <div className="flex items-center justify-between gap-3 border-t border-dashed border-gray-200 pt-2 dark:border-slate-700">
                        <span className="text-gray-500 dark:text-gray-400">Faturas e obrigações futuras</span>
                        <strong className="tabular-nums text-amber-700 dark:text-amber-300">
                          {hideBalance ? '••••' : formatCurrency(futureObligationsTotal)}
                        </strong>
                      </div>
                    )}
                    <p className="leading-relaxed text-gray-500 dark:text-gray-400">
                      Caixa vs. competência: compras no cartão entram na fatura do ciclo e só saem do disponível quando a fatura vence ou é paga. Receitas previstas não aumentam o disponível antes do recebimento.
                    </p>
                    <p
                      role="status"
                      className="rounded-lg border border-gray-200 px-2 py-2 text-[11px] leading-relaxed text-gray-600 dark:border-slate-700 dark:text-gray-300"
                    >
                      {hideBalance
                        ? 'Análise financeira oculta enquanto os saldos estiverem protegidos.'
                        : operationalInsight}
                    </p>
                    <button
                      type="button"
                      onClick={() => router.push(operationalAction.href)}
                      className="flex min-h-11 w-full items-center justify-between rounded-xl bg-teal-50 px-3 text-left text-xs font-semibold text-teal-800 transition active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 dark:bg-teal-500/10 dark:text-teal-300"
                      aria-label={`${operationalAction.label}. ${operationalAction.reason}`}
                    >
                      <span className="min-w-0">
                        <span className="block">{operationalAction.label}</span>
                        <span className="mt-1 block text-[10px] font-normal leading-4 text-teal-700/80 dark:text-teal-300/80">
                          {operationalAction.reason}
                        </span>
                      </span>
                      <ChevronRight size={16} aria-hidden="true" className="shrink-0" />
                    </button>
                  </div>
                )}
              </div>

              {hasPriorities && (
                <div id="home-priorities-list" className="border-t border-gray-100 dark:border-slate-700/60">
                  {displayedPriorityAlerts.map((alert, index) => {
                    const isDebt = alert.kind === 'debt'
                    const isCard = alert.kind === 'card'
                    const isTransaction =
                      alert.kind === 'transaction'
                    const isReceivable =
                      alert.direction === 'receivable'
                    const isPayable =
                      alert.direction === 'payable'
                    const isCritical = alert.severity === 0
                    const isToday =
                      alert.subtitle.includes('Vence hoje')

                    return (
                      <button
                        key={alert.id}
                        type="button"
                        onClick={() => {
                          if (isDebt) {
                            goToDebt(alert.targetId)
                            return
                          }

                          if (isTransaction) {
                            goToTransaction(alert.targetId)
                            return
                          }

                          goToCard(alert.targetId)
                        }}
                        className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 active:bg-gray-100 dark:hover:bg-slate-700/50 ${
                          index !== visiblePriorityAlerts.length - 1
                            ? 'border-b border-gray-100 dark:border-slate-700/50'
                            : ''
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] ${
                              isReceivable
                                ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400'
                                : isPayable
                                  ? 'bg-red-50 text-red-500 dark:bg-red-500/10 dark:text-red-400'
                                  : 'bg-orange-50 text-orange-500 dark:bg-orange-500/10 dark:text-orange-400'
                            }`}
                          >
                            {isDebt ? (
                              <User size={16} />
                            ) : isCard ? (
                              <CreditCard size={16} />
                            ) : isReceivable ? (
                              <ArrowUp size={16} />
                            ) : (
                              <ArrowDown size={16} />
                            )}
                          </div>

                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold text-gray-900 dark:text-gray-100">
                              {alert.title}
                            </p>
                            <p
                              className={`mt-0.5 text-[11px] font-medium ${
                                isCritical
                                  ? 'text-red-500 dark:text-red-400'
                                  : isToday
                                    ? 'text-orange-500 dark:text-orange-400'
                                    : 'text-amber-500 dark:text-amber-400'
                              }`}
                            >
                              {alert.subtitle}
                            </p>
                          </div>
                        </div>

                        <p
                          className={`shrink-0 text-[14px] font-bold ${
                            isReceivable
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : isPayable
                                ? 'text-red-500 dark:text-red-400'
                                : 'text-orange-500 dark:text-orange-400'
                          }`}
                        >
                          {hideBalance ? '••••' : formatCurrency(alert.amount)}
                        </p>
                      </button>
                    )
                  })}

                  {hiddenPriorityAlertsCount > 0 && (
                    <div className="border-t border-gray-100 px-3 py-2.5 dark:border-slate-700/50">
                      <button
                        type="button"
                        aria-expanded={showAllHomePriorities}
                        aria-controls="home-priorities-list"
                        onClick={() => setShowAllHomePriorities(current => !current)}
                        className="min-h-11 w-full rounded-xl border border-gray-200 px-3 text-xs font-bold text-gray-700 transition-colors active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-700 dark:text-slate-200"
                      >
                        {showAllHomePriorities
                          ? 'Recolher prioridades'
                          : `Ver todas as prioridades (+${hiddenPriorityAlertsCount})`}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {pendings.actionableCount > 0 && (
                <div className="border-t border-gray-100 px-3 py-2.5 dark:border-slate-700/60">
                  <button
                    type="button"
                    onClick={() => router.push('/conciliation')}
                    className="flex w-full items-center justify-between gap-3 rounded-[16px] bg-gray-50 px-3.5 py-3 text-left transition-all hover:bg-gray-100 active:scale-[0.985] dark:bg-slate-900/55 dark:hover:bg-slate-900"
                  >
                    <div className="min-w-0">
                      <p className="text-[12px] font-bold text-gray-800 dark:text-gray-100">
                        Abrir Inbox financeira
                      </p>

                      <p className="mt-0.5 text-[10.5px] text-gray-400 dark:text-gray-500">
                        Revise {pendings.actionableCount}{' '}
                        item{pendings.actionableCount === 1 ? '' : 's'} que já exige atenção. O futuro continua no planejamento.
                      </p>
                    </div>

                    <ChevronRight
                      size={17}
                      className="shrink-0 text-gray-300 dark:text-slate-600"
                    />
                  </button>
                </div>
              )}

              {hasPendingItems && (
                <div className="px-3 pb-2">
                  <p className="px-2 pt-2 text-xs leading-relaxed text-gray-500 dark:text-gray-400">A pagar até hoje; a receber inclui dívidas abertas. Faturas: competência de {monthLabel}.</p>
                <div
                  className={`grid grid-cols-3 gap-1 px-2 pb-2 pt-2 ${
                    hasPriorities
                      ? 'border-t border-gray-100 dark:border-slate-700/60'
                      : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => router.push('/transactions?filter=pending&kind=payable')}
                    className="min-w-0 rounded-[16px] px-2 py-2.5 text-left transition-colors hover:bg-red-50/60 active:scale-[0.97] dark:hover:bg-red-500/5"
                  >
                    <p className="text-[11px] font-semibold leading-tight text-gray-500 dark:text-gray-400">
                      A pagar até hoje
                    </p>
                    <p
                      className={`mt-1 break-words text-[12px] font-bold ${
                        safeNumber(pendings.toPay) > 0
                          ? 'text-red-500 dark:text-red-400'
                          : 'text-gray-300 dark:text-gray-600'
                      }`}
                    >
                      {hideBalance ? '•••' : formatCurrency(pendings.toPay)}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => router.push('/transactions?filter=pending&kind=receivable')}
                    className="min-w-0 rounded-[16px] px-2 py-2.5 text-left transition-colors hover:bg-emerald-50/60 active:scale-[0.97] dark:hover:bg-emerald-500/5"
                  >
                    <p className="text-[11px] font-semibold leading-tight text-gray-500 dark:text-gray-400">
                      A receber em aberto
                    </p>
                    <p
                      className={`mt-1 break-words text-[12px] font-bold ${
                        safeNumber(pendings.toReceive) > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-gray-300 dark:text-gray-600'
                      }`}
                    >
                      {hideBalance ? '•••' : formatCurrency(pendings.toReceive)}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => router.push('/cards')}
                    className="min-w-0 rounded-[16px] px-2 py-2.5 text-left transition-colors hover:bg-orange-50/60 active:scale-[0.97] dark:hover:bg-orange-500/5"
                  >
                    <p className="text-[11px] font-semibold leading-tight text-gray-500 dark:text-gray-400">
                      Faturas do mês
                    </p>
                    <p
                      className={`mt-1 break-words text-[12px] font-bold ${
                        safeNumber(pendings.faturas) > 0
                          ? 'text-orange-500 dark:text-orange-400'
                          : 'text-gray-300 dark:text-gray-600'
                      }`}
                    >
                      {hideBalance ? '•••' : formatCurrency(pendings.faturas)}
                    </p>
                  </button>
                </div>
                </div>
              )}

              {!hasPriorities && !hasPendingItems && (
                <div className="border-t border-gray-100 px-4 py-3 dark:border-slate-700/60">
                  <div className={`flex items-center gap-2 rounded-[16px] px-3 py-3 ${
                    canonicalOverdueCount > 0
                      ? 'bg-orange-50/70 dark:bg-orange-500/10'
                      : futureObligationsTotal > 0
                        ? 'bg-amber-50/60 dark:bg-amber-500/10'
                        : 'bg-emerald-50/60 dark:bg-emerald-500/5'
                  }`}>
                    {canonicalOverdueCount > 0 || futureObligationsTotal > 0 ? (
                      <Clock size={15} className={`shrink-0 ${canonicalOverdueCount > 0 ? 'text-orange-500' : 'text-amber-500'}`} />
                    ) : (
                      <Check size={15} className="shrink-0 text-emerald-500" />
                    )}
                    <p className={`text-[12px] font-medium ${
                      canonicalOverdueCount > 0
                        ? 'text-orange-800 dark:text-orange-300'
                        : futureObligationsTotal > 0
                          ? 'text-amber-800 dark:text-amber-300'
                          : 'text-emerald-700 dark:text-emerald-400'
                    }`}>
                      {canonicalOverdueCount > 0
                        ? canonicalOverdueCount === 1
                          ? 'Há 1 obrigação vencida neste contexto. Revise suas contas e faturas.'
                          : `Há ${canonicalOverdueCount} obrigações vencidas neste contexto. Revise suas contas e faturas.`
                        : typeof pendingCount === 'number' && pendingCount > 0
                          ? `Sem prioridades vencendo. Há ${pendingCount} ${pendingCount === 1 ? 'registro local aguardando revisão ou confirmação' : 'registros locais aguardando revisão ou confirmação'}.`
                          : futureObligationsTotal > 0
                            ? 'Sem atrasos hoje, mas há faturas ou compromissos futuros em aberto.'
                            : 'Tudo em dia. Nenhuma prioridade financeira aberta.'}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )
      }
      case 'receivables':
        if (debtsList.length === 0) return null
        return (
          <div key="receivables" className="mb-5 relative">
            {!isFixed && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  handleHideCard("receivables", "A Receber")
                }}
                className="absolute bottom-3 right-3 z-10 p-1.5 rounded-full bg-white/80 dark:bg-slate-800/80 border border-gray-200/60 dark:border-slate-700/60 text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700 transition-all active:scale-95 shadow-sm"
                title="Ocultar seção"
              >
                <EyeOff size={13} />
              </button>
            )}

            <div className="overflow-hidden rounded-[24px] border border-gray-200/70 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm">
              <div
                className="flex items-center justify-between px-4 py-3.5 cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-slate-700/30 active:bg-gray-100 dark:active:bg-slate-700"
                onClick={() => router.push("/debts")}
              >
                <h3 className="text-[15px] font-semibold text-gray-900 dark:text-gray-100">
                  A Receber
                </h3>
                <ChevronRight size={18} className="text-gray-300 dark:text-gray-600" />
              </div>

              <div className="flex flex-col">
                {debtsList.slice(0, 3).map((debt: any, index: number) => {
                  const IconComp = getDynamicIcon(debt.icon || "user");
                  const remaining = safeNumber(debt.total_amount) - safeNumber(debt.paid_amount);
                  const dueState = getDebtDueState(debt.due_date);
                  const daysUntilDue = dueState.daysUntilDue;
                  const isOverdue = dueState.isOverdue;
                  const isDueToday = dueState.isToday;
                  const percent = Math.min(debt.percent, 100);

                  return (
                    <div
                      key={debt.id}
                      onClick={() => goToDebt(debt.id)}
                      className={`cursor-pointer px-4 py-3.5 transition-colors hover:bg-gray-50 dark:hover:bg-slate-700/50 active:bg-gray-100 ${
                        index !== Math.min(debtsList.length, 3) - 1 ? "border-b border-gray-100 dark:border-slate-700/50" : ""
                      }`}
                    >
                      <div className="mb-3 flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px]"
                            style={{ backgroundColor: `${debt.color}15`, color: debt.color }}
                          >
                            <IconComp size={18} />
                          </div>

                          <div className="min-w-0">
                            <p className="truncate text-[14px] font-semibold text-gray-900 dark:text-gray-100">
                              {debt.person_name}
                            </p>
                            <p
                              className={`mt-0.5 text-[12px] font-medium ${
                                isOverdue ? "text-red-500" : "text-gray-400 dark:text-gray-500"
                              }`}
                            >
                              {isOverdue
                                ? `Atrasado ${Math.abs(daysUntilDue || 0)} dia${Math.abs(daysUntilDue || 0) === 1 ? '' : 's'}`
                                : isDueToday
                                ? 'Vence hoje'
                                : debt.due_date
                                ? `Vence ${safeFormatDate(debt.due_date, 'dd/MM')}`
                                : "Sem prazo"}
                            </p>
                          </div>
                        </div>

                        <p className="shrink-0 text-[15px] font-bold text-emerald-600 dark:text-emerald-400">
                          {hideBalance ? "••••" : formatCurrency(remaining)}
                        </p>
                      </div>

                      <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-slate-700">
                        <div
                          className={`h-full rounded-full transition-all duration-700 ${
                            isOverdue ? "bg-red-500" : remaining <= 0 ? "bg-emerald-500" : "bg-teal-500"
                          }`}
                          style={{ width: `${percent}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-medium text-gray-400 dark:text-gray-500">
                        <span>{percent.toFixed(0)}% pago</span>
                        <span>{hideBalance ? "••••" : formatCurrency(safeNumber(debt.total_amount))}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )
      case 'financings':
        if (financings.length === 0) return null
        return (
          <div key="financings" className="mb-5 relative">
            {!isFixed && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  handleHideCard("financings", "Financiamentos")
                }}
                className="absolute bottom-3 right-3 z-10 p-1.5 rounded-full bg-white/80 dark:bg-slate-800/80 border border-gray-200/60 dark:border-slate-700/60 text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700 transition-all active:scale-95 shadow-sm"
                title="Ocultar seção"
              >
                <EyeOff size={13} />
              </button>
            )}

            <div className="overflow-hidden rounded-[24px] border border-gray-200/70 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm">
              <div
                className="flex items-center justify-between px-4 py-3.5 cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-slate-700/30 active:bg-gray-100 dark:active:bg-slate-700"
                onClick={() => router.push("/financings")}
              >
                <h3 className="text-[15px] font-semibold text-gray-900 dark:text-gray-100">
                  Financiamentos
                </h3>
                <ChevronRight size={18} className="text-gray-300 dark:text-gray-600" />
              </div>

              <div className="flex flex-col">
                {financings.slice(0, 3).map((fin: any, index: number) => {
                  const IconComp = getDynamicIcon(fin.icon || "wallet");
                  const remaining = safeNumber(fin.total_installments) - safeNumber(fin.current_installment) + 1;
                  const dueDate = safeDate(fin.next_due_date);
                  const isOverdue = dueDate ? differenceInDays(dueDate, today) < 0 : false;

                  return (
                    <div
                      key={fin.id}
                      onClick={() => goToFinancing(fin.id)}
                      className={`cursor-pointer px-4 py-3.5 transition-colors hover:bg-gray-50 dark:hover:bg-slate-700/50 active:bg-gray-100 ${
                        index !== Math.min(financings.length, 3) - 1 ? "border-b border-gray-100 dark:border-slate-700/50" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px]"
                            style={{ backgroundColor: `${fin.color}15`, color: fin.color }}
                          >
                            <IconComp size={18} />
                          </div>

                          <div className="min-w-0">
                            <p className="truncate text-[14px] font-semibold text-gray-900 dark:text-gray-100">
                              {fin.name}
                            </p>
                            <p
                              className={`mt-0.5 text-[12px] font-medium ${
                                isOverdue ? "text-red-500" : "text-gray-400 dark:text-gray-500"
                              }`}
                            >
                              {remaining} px de {hideBalance?'••••':formatCurrency(safeNumber(fin.installment_value))}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 pt-2">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-gray-100 dark:bg-slate-700">
                            <div
                              className={`h-full rounded-full ${
                                isOverdue ? "bg-red-500" : "bg-teal-500"
                              }`}
                              style={{
                                width: `${Math.min(
                                  (safeNumber(fin.current_installment) / safeNumber(fin.total_installments)) * 100,
                                  100
                                )}%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )
      case 'budgets':
        if (budgets.length === 0) return null
        return (
          <div key="budgets" className="mb-5 relative">
            {!isFixed && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  handleHideCard("budgets", "Orçamentos")
                }}
                className="absolute bottom-3 right-3 z-10 p-1.5 rounded-full bg-white/80 dark:bg-slate-800/80 border border-gray-200/60 dark:border-slate-700/60 text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700 transition-all active:scale-95 shadow-sm"
                title="Ocultar seção"
              >
                <EyeOff size={13} />
              </button>
            )}

            <div className="overflow-hidden rounded-[24px] border border-gray-200/70 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm">
              <div
                className="flex items-center justify-between px-4 py-3.5 cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-slate-700/30 active:bg-gray-100 dark:active:bg-slate-700"
                onClick={() => router.push("/budgets")}
              >
                <h3 className="text-[15px] font-semibold text-gray-900 dark:text-gray-100">
                  Orçamentos Ativos
                </h3>
                <ChevronRight size={18} className="text-gray-300 dark:text-gray-600" />
              </div>

              <div className="flex flex-col">
                {budgets.map((budget: any, index: number) => {
                  const IconComp = getDynamicIcon(budget.icon || "wallet");
                  const isWarning = budget.percent >= 80 && budget.remaining > 0;
                  const isDanger = budget.remaining <= 0;

                  return (
                    <div
                      key={budget.id}
                      onClick={() => goToBudget(budget.id)}
                      className={`cursor-pointer px-4 py-3.5 transition-colors hover:bg-gray-50 dark:hover:bg-slate-700/50 active:bg-gray-100 ${
                        index !== budgets.length - 1 ? "border-b border-gray-100 dark:border-slate-700/50" : ""
                      }`}
                    >
                      <div className="mb-3 flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px]"
                            style={{ backgroundColor: `${budget.color}15`, color: budget.color }}
                          >
                            <IconComp size={18} />
                          </div>

                          <div className="min-w-0">
                            <p className="truncate text-[14px] font-semibold text-gray-900 dark:text-gray-100">
                              {budget.name}
                            </p>
                            <p className="mt-0.5 text-[12px] font-medium text-gray-400 dark:text-gray-500">
                              Usado {hideBalance ? "••••" : formatCurrency(budget.spent)}
                            </p>
                          </div>
                        </div>

                        <span
                          className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                            isDanger
                              ? "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400"
                              : isWarning
                              ? "bg-orange-50 text-orange-600 dark:bg-orange-500/10 dark:text-orange-400"
                              : "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400"
                          }`}
                        >
                          {isDanger && <AlertTriangle size={10} />}
                          {isDanger ? "Estourado" : isWarning ? "Atenção" : "Seguro"}
                        </span>
                      </div>

                      <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-slate-700">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            isDanger ? "bg-red-500" : isWarning ? "bg-orange-500" : "bg-teal-500"
                          }`}
                          style={{ width: `${Math.min(budget.percent, 100)}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-medium text-gray-400 dark:text-gray-500">
                        <span>Limite {hideBalance ? "••••" : formatCurrency(safeNumber(budget.amount))}</span>
                        <span>{budget.percent.toFixed(0)}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )
      case 'accounts':
        return (
          <div key="accounts" className="mb-5">
            <div className="overflow-hidden rounded-[24px] border border-gray-200/70 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm">
              <button
                type="button"
                aria-label="Abrir contas"
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-gray-50 active:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-500 dark:hover:bg-slate-700/30 dark:active:bg-slate-700 motion-reduce:transition-none"
                onClick={() => router.push("/accounts")}
              >
                <h3 className="text-[15px] font-semibold text-gray-900 dark:text-gray-100">
                  Contas
                </h3>
                <ChevronRight size={18} className="shrink-0 text-gray-400 dark:text-gray-500" />
              </button>

              <div className="flex flex-col">
                {accounts.length === 0 ? (
                  <div className="p-4">
                    <EmptyState
                      icon={Wallet}
                      title="Nenhuma conta"
                      message="Você ainda não registrou nenhuma conta bancária neste contexto."
                    />
                  </div>
                ) : (
                  accounts.slice(0, 4).map((acc: any, index: number) => (
                    <button
                      type="button"
                      key={acc.id}
                      onClick={() => goToAccount(acc.id)}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-500 dark:hover:bg-slate-700/50 active:bg-gray-100 motion-reduce:transition-none ${
                        index !== Math.min(accounts.length, 4) - 1 ? "border-b border-gray-100 dark:border-slate-700/50" : ""
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <BankLogo color={acc.color} name={acc.bank || acc.name} size="md" />
                        <div className="min-w-0">
                          <p className="truncate text-[14px] font-semibold text-gray-900 dark:text-gray-100">
                            {acc.name}
                          </p>
                          <p className="mt-0.5 text-[12px] font-medium text-gray-400 dark:text-gray-500">
                            Previsto com pendências até hoje
                          </p>
                        </div>
                      </div>

                      <div className="min-w-0 max-w-[55%] text-right">
                        <p className={`break-words text-[clamp(0.82rem,3.5vw,0.94rem)] tabular-nums ${getBalanceStyle(safeNumber(acc.balance))}`}>
                          {hideBalance ? "••••" : formatCurrency(safeNumber(acc.balance))}
                        </p>
                        <p
                          className={`mt-0.5 text-[12px] font-semibold ${
                            safeNumber(acc.previsto) >= 0 ? "text-gray-400 dark:text-gray-500" : "text-red-400"
                          }`}
                        >
                          {hideBalance ? "••••" : formatCurrency(safeNumber(acc.previsto))}
                        </p>
                      </div>
                    </button>
                  ))
                )}

                {accounts.length > 4 && (
                  <button
                    type="button"
                    onClick={() => router.push('/accounts')}
                    className="flex w-full items-center justify-center gap-1.5 border-t border-gray-100 px-4 py-3 text-[12px] font-semibold text-gray-500 transition-colors hover:bg-gray-50 active:bg-gray-100 dark:border-slate-700/60 dark:text-gray-400 dark:hover:bg-slate-700/40"
                  >
                    Ver todas as {accounts.length} contas
                    <ChevronRight size={14} />
                  </button>
                )}
              </div>
            </div>
          </div>
        )
      case 'cards':
        return (
          <div key="cards" className="mb-5">
            <div className="overflow-hidden rounded-[24px] border border-gray-200/70 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm">
              <button
                type="button"
                aria-label="Abrir cartões"
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-gray-50 active:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-500 dark:hover:bg-slate-700/30 dark:active:bg-slate-700 motion-reduce:transition-none"
                onClick={() => router.push("/cards")}
              >
                <h3 className="text-[15px] font-semibold text-gray-900 dark:text-gray-100">
                  Cartões de Crédito
                </h3>
                <ChevronRight size={18} className="shrink-0 text-gray-400 dark:text-gray-500" />
              </button>

              <div className="flex flex-col">
                {cards.length === 0 ? (
                  <div className="px-4 pb-4">
                    <EmptyState
                      icon={CreditCard}
                      title="Nenhum cartão"
                      message="Adicione seu primeiro cartão de crédito para acompanhar as faturas."
                      actionLabel="Adicionar cartão"
                      onAction={() => router.push("/cards/new")}
                    />
                  </div>
                ) : (
                  cards.map((card: any, index: number) => (
                    <button
                      type="button"
                      key={card.id}
                      onClick={() => goToCard(card.id)}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-500 dark:hover:bg-slate-700/50 active:bg-gray-100 motion-reduce:transition-none ${
                        index !== cards.length - 1 ? "border-b border-gray-100 dark:border-slate-700/50" : ""
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className="flex h-10 w-10 items-center justify-center rounded-[12px] text-white shadow-sm shrink-0"
                          style={{ backgroundColor: card.color || "#f97316" }}
                        >
                          <CreditCard size={18} />
                        </div>

                        <div className="min-w-0">
                          <p className="truncate text-[14px] font-semibold text-gray-900 dark:text-gray-100">
                            {card.name}
                          </p>
                          <p className="mt-0.5 text-[12px] font-medium text-gray-400 dark:text-gray-500">
                            Fatura atual
                          </p>
                        </div>
                      </div>

                      <div className="min-w-0 max-w-[55%] text-right">
                        <p
                          className={`break-words text-[clamp(0.82rem,3.5vw,0.94rem)] font-bold tabular-nums ${
                            safeNumber(card.faturaAtual) > 0 ? "text-orange-500" : "text-gray-400 dark:text-gray-500"
                          }`}
                        >
                          {hideBalance ? "••••" : formatCurrency(safeNumber(card.faturaAtual))}
                        </p>
                        <p className="mt-0.5 text-[12px] font-medium text-gray-400 dark:text-gray-500">
                          Vence dia {card.due_day}
                        </p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        )
      case 'recent':
        return (
          <div key="recent" className="mb-5">
            <div className="overflow-hidden rounded-[24px] border border-gray-200/70 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm">
              <button
                type="button"
                aria-label="Abrir transações"
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-gray-50 active:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-500 dark:hover:bg-slate-700/30 dark:active:bg-slate-700 motion-reduce:transition-none"
                onClick={() => router.push("/transactions")}
              >
                <h3 className="text-[15px] font-semibold text-gray-900 dark:text-gray-100">
                  Transações Recentes
                  <span className="mt-0.5 block text-xs font-normal text-gray-500 dark:text-gray-400">{monthMovementView.length} movimentações no mês · até 4 recentes</span>
                </h3>
                <ChevronRight size={18} className="shrink-0 text-gray-400 dark:text-gray-500" />
              </button>

              <div className="flex flex-col">
                {recentTransactions.length === 0 ? (
                  <div className="p-4">
                    <EmptyState
                      icon={SearchX}
                      title="Sem movimentações"
                      message="Você ainda não possui transações recentes registradas neste recorte."
                    />
                  </div>
                ) : (
                  recentTransactions.map((tx: any, index: number) => {
                    const isPending = getFinancialTransactionState(tx,{today:todayIso,paidInvoiceIds:new Set(localCreditInvoices.filter(i=>i.status==='paid').map(i=>i.id))}).pending;
                    const isVirtualReserve = Boolean(tx.goal_id);
                    const IconComp = tx.type === "transfer" ? ArrowRightLeft : getDynamicIcon(tx.categories?.icon);

                    const attachmentIcon = getAttachmentIcon(tx.receipt_url);
                    const isIncome = tx.type === "income";
                    const isExpense = tx.type === "expense" || tx.type === "sangria";
                    const isTransfer = tx.type === "transfer";

                    let amountColorClass = "text-gray-800 dark:text-gray-200";
                    let amountPrefix = "";
                    let defaultName = "Transação";

                    if (isVirtualReserve) {
                      amountColorClass = "text-[#0F766E] dark:text-[#50C9A0]";
                      amountPrefix = "";
                      defaultName = "Reserva de meta";
                    } else if (isIncome) {
                      amountColorClass = "text-emerald-600 dark:text-emerald-400";
                      amountPrefix = "+";
                      defaultName = "Receita";
                    } else if (isExpense) {
                      amountColorClass = "text-red-500 dark:text-red-400";
                      amountPrefix = "-";
                      defaultName = "Despesa";
                    } else if (isTransfer) {
                      const isIncoming =
                        tx.transfer_direction === "in" ||
                        (!tx.transfer_direction && /\b(entrada|recebida|de)\b/i.test(String(tx.description || "")));
                      amountColorClass = isIncoming
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-sky-600 dark:text-sky-400";
                      amountPrefix = isIncoming ? "+" : "-";
                      defaultName = "Transferência";
                    }

                    return (
                      <div
                        key={tx.id}
                        onClick={() => goToTransaction(tx.id)}
                        className={`flex items-center justify-between gap-3 px-4 py-3.5 cursor-pointer transition-colors active:bg-gray-100 hover:bg-gray-50 dark:hover:bg-slate-700/50 ${
                          isPending ? "bg-amber-50/50 dark:bg-amber-900/10" : isVirtualReserve ? "bg-[#0F766E]/[0.04] dark:bg-[#50C9A0]/[0.06]" : ""
                        } ${
                          index !== recentTransactions.length - 1 ? "border-b border-gray-100 dark:border-slate-700/50" : ""
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-[12px] shrink-0"
                            style={{
                              backgroundColor: isVirtualReserve ? "rgba(15, 118, 110, 0.12)" : tx.categories?.color ? `${tx.categories.color}15` : "#94a3b815",
                              color: isVirtualReserve ? "#0F766E" : tx.categories?.color || "#64748b",
                            }}
                          >
                            <IconComp size={18} />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="min-w-0 break-words text-[14px] font-semibold text-gray-900 dark:text-gray-100">
                                {tx.description || tx.categories?.name || defaultName}
                              </p>
                              {isPending && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">Pendente</span>}
                              {isVirtualReserve && (
                                <span className="shrink-0 rounded-full bg-teal-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.06em] text-[#0F766E] dark:bg-[#50C9A0]/15 dark:text-[#50C9A0]">
                                  Reserva
                                </span>
                              )}
                              {attachmentIcon && <span className="shrink-0">{attachmentIcon}</span>}
                            </div>

                            <p className="mt-0.5 break-words text-[12px] font-medium text-gray-400 dark:text-gray-500">
                              {safeFormatDate(tx.date, "dd 'de' MMM")} •{" "}
                              {isVirtualReserve ? "Reserva virtual" : tx.categories?.name || "Geral"}
                            </p>
                          </div>
                        </div>

                        <p className={`max-w-[46%] break-words text-right text-[15px] font-bold tabular-nums ${amountColorClass}`}>
                          {amountPrefix}{amountPrefix ? " " : ""}{hideBalance ? "••••" : formatCurrency(safeNumber(tx.amount))}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )
      default:
        return null
    }
  }

  if (isInitialLoad || (isDataLoading && !localTransactions.length && !localAccountsData.length)) {
    return <HomeLoadingSkeleton />
  }

  return (
    <div ref={containerRef} className="relative mx-auto min-h-[100dvh] w-full max-w-2xl bg-[#F7F6F2] px-3 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-3 font-sans transition-colors duration-300 sm:px-4 dark:bg-[#0E151B]">
      {undoToast && (
        <UndoToast
          message={undoToast.message}
          onUndo={undoToast.onUndo}
          onDismiss={() => setUndoToast(null)}
          duration={3000}
        />
      )}

      <header data-home-header className="mb-3.5 space-y-2.5">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <div data-home-header-greeting className="flex min-w-0 flex-1 items-center gap-2 text-gray-500 dark:text-gray-400">
            {greeting.icon}
            <p className="min-w-0 truncate text-sm font-semibold">
              {greeting.text}, <span className="text-gray-900 dark:text-gray-100">{firstName}</span>
            </p>
          </div>
          <div data-home-header-actions className="flex shrink-0 items-center gap-2">
            {isClient ? (
              <div className="relative shrink-0">
                <SyncButton
                  pendingCount={typeof pendingCount === 'number' ? pendingCount : 0}
                  isSyncing={!!isSyncing}
                  isOnline={!!isOnline}
                  hasFinancialOutbox={!!hasFinancialOutbox}
                  lastSuccessfulSyncAt={lastSuccessfulSyncAt}
                  lastSyncError={lastSyncError}
                  onSync={forceSync}
                  onClick={() => setIsSyncModalOpen(true)}
                />
                {isSyncing && (
                  <span aria-hidden="true" className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-3 w-3">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400/60 motion-reduce:animate-none" />
                    <span className="relative inline-flex h-3 w-3 rounded-full bg-teal-400" />
                  </span>
                )}
              </div>
            ) : (
              <div aria-hidden="true" className="w-10 h-10 animate-pulse motion-reduce:animate-none bg-gray-200 dark:bg-slate-700 rounded-full" />
            )}

            {notificationsEnabled && (
              <NotificationBell count={unreadNotifications} hasCritical={criticalCount > 0} onClick={() => setShowNotifications(true)} />
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {appMode !== 'personal_only' && <div data-home-header-context className="max-w-full shrink-0"><ContextToggle /></div>}
          <div role="group" aria-label="Selecionar mês da Home" className="flex min-w-[min(100%,9.5rem)] flex-1 items-center gap-0.5 rounded-full border border-gray-200/70 bg-white/90 px-0.5 py-0.5 shadow-sm backdrop-blur-sm dark:border-slate-700 dark:bg-slate-800/90">
            <button type="button" aria-label="Mês anterior" onClick={() => { setCurrentDate(previous => subMonths(previous, 1)); vibrate(10) }} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-500 active:scale-95 dark:text-gray-400 dark:hover:bg-slate-700 dark:hover:text-gray-200 motion-reduce:transition-none"><ChevronLeft size={16} aria-hidden="true" /></button>
            <span aria-live="polite" className="min-w-0 flex-1 break-words text-center text-[11px] font-bold uppercase leading-tight tracking-[0.04em] text-gray-700 dark:text-gray-200">{monthLabel}</span>
            <button type="button" aria-label="Próximo mês" onClick={() => { setCurrentDate(previous => addMonths(previous, 1)); vibrate(10) }} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-500 active:scale-95 dark:text-gray-400 dark:hover:bg-slate-700 dark:hover:text-gray-200 motion-reduce:transition-none"><ChevronRight size={16} aria-hidden="true" /></button>
          </div>
        </div>
        {!isCurrentMonth && (
          <div className="flex justify-end">
            <button type="button" onClick={() => { setCurrentDate(new Date()); vibrate(10) }}
              className="min-h-9 rounded-full border border-teal-200 bg-teal-50 px-3 text-[11px] font-bold text-teal-700 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300">
              Voltar ao mês atual
            </button>
          </div>
        )}
      </header>

      <section aria-label="Certim financeiro" className="mb-3.5">
        <ContextualCommandBar scope="home" />
      </section>

      <div className="mb-2.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-700 dark:text-[#50C9A0]">
            {isCurrentMonth ? 'Pulso do mês' : 'Resumo do período'}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#9DB4CA]">
            {isCurrentMonth ? 'Primeiro as decisões, depois os detalhes.' : 'Histórico completo durante a navegação mensal.'}
          </p>
        </div>
        {isCurrentMonth && (
          <button type="button" onClick={toggleHomeFocus} aria-pressed={!homeFocusMode}
            className="min-h-10 shrink-0 rounded-[14px] border border-slate-200 bg-white px-3 text-[11px] font-bold text-teal-700 transition active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-teal-400">
            {homeFocusMode ? 'Visão completa' : 'Focar no essencial'}
          </button>
        )}
      </div>

      <HomeDecisionPulse
        hideValues={hideBalance}
        userId={user?.id ?? null}
        context={effectiveContext}
        transactions={homeChangeRows}
        isDataReady={!isDataLoading}
        upcomingAlerts={homePriorityAlerts.filter(item => item.severity >= 2).length}
        isOnline={!!isOnline}
        isSyncing={!!isSyncing}
        hasSyncFailure={hasSyncFailure}
        pendingCount={typeof pendingCount === 'number' ? pendingCount : 0}
        hasFinancialOutbox={!!hasFinancialOutbox}
        isBalanceReconciling={!!isBalanceReconciling}
        balanceVerifiedAt={balanceVerifiedAt}
        lastSuccessfulSyncAt={lastSuccessfulSyncAt}
        onOpenAgenda={() => router.push('/agenda')}
        onOpenSync={() => setIsSyncModalOpen(true)}
      />

      {isCurrentMonth && !isDataLoading && intelligenceHighlights.length > 0 && (
        <button type="button" onClick={() => router.push('/intelligence-center/observations')}
          className="mb-3 flex min-h-12 w-full items-center gap-2.5 rounded-[17px] border border-teal-500/20 bg-teal-500/5 px-3.5 py-3 text-left transition active:scale-[0.99]">
          <Sparkles size={17} className="shrink-0 text-teal-600 dark:text-teal-400" />
          <span className="min-w-0 flex-1"><span className="block text-[12px] font-bold text-slate-800 dark:text-white">Observações do Finance</span>
            <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">Entenda os sinais com dados, explicação e próximos passos.</span></span>
          <ChevronRight size={16} className="shrink-0 text-teal-600 dark:text-teal-400" />
        </button>
      )}

      {!isDataLoading && syncAttempted && isOnline && !isSyncing && !hasSyncFailure && accounts.length === 0 && localTransactions.length === 0 && (
        <section aria-label="Primeiros passos no Finance" className="mb-4 rounded-[24px] border border-teal-500/20 bg-white p-4 shadow-sm dark:bg-slate-800/90">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-teal-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
            Primeiros passos
          </div>
          <h2 className="text-[17px] font-bold text-gray-900 dark:text-white">Comece pelo saldo real</h2>
          <p className="mt-1 text-[12px] leading-5 text-gray-500 dark:text-gray-400">
            Cadastre uma conta e confira o saldo inicial antes de lançar movimentações. Receitas pendentes não devem aumentar seu caixa.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => router.push('/accounts/new')} className="flex min-h-11 items-center justify-center gap-2 rounded-[14px] bg-teal-600 px-3 text-[12px] font-bold text-white transition active:scale-[0.98]">
              <Wallet size={16} /> Cadastrar conta
            </button>
            <button type="button" onClick={() => router.push('/transactions/new')} className="flex min-h-11 items-center justify-center gap-2 rounded-[14px] border border-gray-200 bg-gray-50 px-3 text-[12px] font-bold text-gray-700 transition active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:text-gray-100">
              <Plus size={16} /> Novo lançamento
            </button>
          </div>
        </section>
      )}

      {(() => {
        const order = [...enabledSections]
        const insightIndex = order.indexOf('intelligence')
        const attentionIndex = order.indexOf('pendings')
        if (insightIndex >= 0 && attentionIndex >= 0 && insightIndex < attentionIndex) {
          order.splice(insightIndex, 1)
          order.splice(order.indexOf('pendings') + 1, 0, 'intelligence')
        }
        // Modo essencial não apaga personalizações nem altera o motor financeiro.
        // Ao explorar meses históricos, o layout completo volta automaticamente.
        if (homeFocusMode && isCurrentMonth) {
          const focusOrder = ['pendings', 'balance', 'intelligence', 'recent']
          return focusOrder.filter(id => order.includes(id)).map(sectionId => renderSection(sectionId))
        }
        return order.map(sectionId => renderSection(sectionId))
      })()}

      <button
        type="button"
        onClick={openPersonalize}
        className="mt-1 flex min-h-12 w-full items-center justify-center gap-2 rounded-[18px] border border-gray-200/80 bg-white px-4 py-3 text-[13px] font-semibold text-gray-600 shadow-sm transition-colors hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-500 active:scale-[0.99] dark:border-slate-700 dark:bg-slate-800 dark:text-gray-300 dark:hover:bg-slate-700 motion-reduce:transition-none"
      >
        <Settings2 size={20} />
        <span>Personalizar início</span>
      </button>


      {showPersonalizeModal && (
        <Suspense fallback={null}>
          <PersonalizeModal
            isOpen={showPersonalizeModal}
            onClose={() => setShowPersonalizeModal(false)}
            sections={ALL_SECTIONS}
            enabled={personalizeEnabled}
            order={personalizeOrder}
            onToggle={toggleSection}
            onMove={moveSection}
            onSave={handleSavePersonalize}
          />
        </Suspense>
      )}

      {notificationsEnabled && showNotifications && (
        <Suspense fallback={null}>
          <NotificationCenter
            isOpen={showNotifications}
            onClose={() => setShowNotifications(false)}
            notifications={notificationsMap}
            onReadChange={() => reloadNotifs()}
          />
        </Suspense>
      )}

      {isClient && isSyncModalOpen && (
        <Suspense fallback={null}>
          <SyncStatusModal
            isOpen={isSyncModalOpen}
            onClose={() => setIsSyncModalOpen(false)}
          />
        </Suspense>
      )}
    </div>
  )
}

export default function HomePage() {
  const [isClient, setIsClient] = useState(false)
  useEffect(() => setIsClient(true), [])
  if (!isClient) return <div className="min-h-screen bg-[#F7F6F2] dark:bg-[#0E151B]" />
  return (
    <HomeContent />
  )
}
