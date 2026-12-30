// src/app/(app)/analysis/page.tsx
'use client'

import SelectField from '@/components/SelectField'

import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { useAuth } from '@/lib/hooks/useAuth'
import ContextualCommandBar from '@/components/ContextualCommandBar'
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Loader2,
  TrendingUp,
  TrendingDown,
  Sparkles,
  ArrowUp,
  ArrowDown,
  Wallet,
  Tag,
  SlidersHorizontal,
  X,
  Download,
  RefreshCw,
  Filter,
  Gauge,
  Flame,
  Clock,
  Percent,
  CheckCircle,
  AlertTriangle,
} from 'lucide-react'
import { getDynamicIcon } from '@/lib/iconUtils'
import { format, addMonths, subMonths, startOfMonth, endOfMonth } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as ReTooltip,
  AreaChart,
  Area,
} from 'recharts'
import dynamic from 'next/dynamic'
import ContextToggle, { useContext_ } from '@/components/ContextToggle'
import { useLocalData } from '@/hooks/useLocalData'
import { useDashboardMetrics } from '@/hooks/useDashboardMetrics'
import KPICard from '@/components/dashboard/KPICard'

const DetailedProjectionChart = dynamic(() => import('@/components/DetailedProjectionChart'), { ssr: false })
const ComparisonChart = dynamic(() => import('@/components/dashboard/ComparisonChart'), { ssr: false })
const ProjectionChart = dynamic(() => import('@/components/dashboard/ProjectionChart'), { ssr: false })
const CategoryPie = dynamic(() => import('@/components/dashboard/CategoryPie'), { ssr: false })
const FinancialHealthCenter = dynamic(() => import('@/components/financial/FinancialHealthCenter'), { ssr: false })

import { useToast } from '@/contexts/ToastContext'

import { exportAnalysisToCSV, downloadCSV } from '@/lib/services/exportService'
import {
  filterRealizedFinancialTransactions,
  getFinancialFlowForRange,
  getFinancialFlowSummary,
  getFinancialStateBreakdown,
  getAccountBalanceEvidence,
  getFinancialTransactionState,
  isExpenseTransaction,
} from '@/lib/financialMetrics'
import {
  buildFinancialIntelligence,
  selectFinancialInsights,
  type FinancialInsight,
} from '@/lib/financial-intelligence'
import { createPortal } from 'react-dom' // IMPORT ADICIONADO

// SKELETON ATUALIZADO
const AnalysisSkeleton = () => (
  <div className="mx-auto min-h-full max-w-2xl space-y-5 animate-pulse bg-[#F7F6F2] px-4 pb-8 pt-2 dark:bg-[#0E151B]">
    <div className="grid grid-cols-2 gap-3">
      {[1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className="bg-white dark:bg-slate-800 rounded-[18px] p-4 shadow-sm border border-gray-200/70 dark:border-slate-700"
        >
          <div className="flex flex-col items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-gray-200 dark:bg-slate-700" />
            <div className="h-3 w-14 bg-gray-200 dark:bg-slate-700 rounded" />
            <div className="h-5 w-20 bg-gray-100 dark:bg-slate-700/50 rounded" />
          </div>
        </div>
      ))}
    </div>

    <div className="bg-white dark:bg-slate-800 rounded-[18px] p-5 shadow-sm border border-gray-200/70 dark:border-slate-700">
      <div className="h-5 w-40 bg-gray-200 dark:bg-slate-700 rounded mb-4" />
      <div className="flex justify-center">
        <div className="w-44 h-44 rounded-full bg-gray-100 dark:bg-slate-700" />
      </div>
      <div className="flex justify-center gap-3 mt-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-1.5">
            <div className="w-3 h-3 rounded-full bg-gray-200 dark:bg-slate-700" />
            <div className="h-3 w-12 bg-gray-100 dark:bg-slate-700/50 rounded" />
          </div>
        ))}
      </div>
    </div>

    <div className="bg-white dark:bg-slate-800 rounded-[18px] p-5 shadow-sm border border-gray-200/70 dark:border-slate-700">
      <div className="h-5 w-36 bg-gray-200 dark:bg-slate-700 rounded mb-4" />
      <div className="h-48 bg-gray-100 dark:bg-slate-700/50 rounded-[16px]" />
    </div>
  </div>
)

// EXPORT FEEDBACK OVERLAY
function ExportFeedbackOverlay({ status, onClose }: { status: 'idle' | 'exporting' | 'success', onClose: () => void }) {
  if (status === 'idle') return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={status === 'exporting' ? undefined : onClose}>
      <div className="bg-white dark:bg-slate-800 w-11/12 max-w-sm rounded-3xl p-6 animate-in zoom-in-95 duration-300 shadow-2xl flex flex-col items-center" onClick={e => e.stopPropagation()}>
        {status === 'exporting' ? (
          <div className="flex flex-col items-center py-6">
            <Loader2 size={48} className="text-teal-500 animate-spin mb-4" />
            <h3 className="font-bold text-lg text-gray-800 dark:text-gray-100">Gerando Relatório...</h3>
            <p className="text-sm text-gray-500 mt-2 text-center">Processando seus dados localmente.</p>
          </div>
        ) : (
          <div className="flex flex-col items-center py-6 animate-in zoom-in duration-500">
            <div className="w-20 h-20 bg-emerald-50 dark:bg-emerald-900/30 rounded-full flex items-center justify-center mb-5 shadow-lg shadow-emerald-500/20">
              <CheckCircle size={40} className="text-emerald-500 animate-bounce" />
            </div>
            <h3 className="font-bold text-xl text-gray-800 dark:text-gray-100 mb-2 text-center">Relatório Gerado!</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 text-center max-w-[250px] mb-6 font-medium">
              O download foi iniciado. Acesse a <strong className="text-emerald-600 dark:text-emerald-400">pasta de downloads</strong> do seu dispositivo para abrir o arquivo.
            </p>
            <button type="button" onClick={onClose} className="w-full bg-gray-100 dark:bg-slate-700 text-gray-800 dark:text-gray-200 py-3.5 rounded-xl font-bold hover:bg-gray-200 dark:hover:bg-slate-600 transition-colors">
              Concluir
            </button>
          </div>
        )}
      </div>
    </div>
  )
}


function AnalysisContent() {
  const { user } = useAuth()
  const { context, effectiveContext } = useContext_()
  const { showToast } = useToast()
  
  const [currentDate, setCurrentDate] = useState(new Date())
  const [summary, setSummary] = useState({ income: 0, expense: 0, balance: 0 })
  const [previousSummary, setPreviousSummary] = useState({ income: 0, expense: 0, balance: 0 })
  const [byCategory, setByCategory] = useState<any[]>([])
  const [monthlyFlow, setMonthlyFlow] = useState<any[]>([])
  const [patrimony, setPatrimony] = useState<any[]>([])
  const [patrimonyGrowth, setPatrimonyGrowth] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingPulse, setLoadingPulse] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [activeTab, setActiveTab] = useState<'month' | 'new' | 'dashboard'>('dashboard')
  const [comparisonScope, setComparisonScope] = useState<string | null>(null)
  const comparisonKey = `${user?.id}:${effectiveContext}:${format(currentDate, 'yyyy-MM')}`
  const compareContexts = comparisonScope === comparisonKey
  useEffect(() => setComparisonScope(null), [comparisonKey])
  const [showFilterDrawer, setShowFilterDrawer] = useState(false)
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [expandedInsightId, setExpandedInsightId] = useState<string | null>(null)
  
  const [exportStatus, setExportStatus] = useState<'idle' | 'exporting' | 'success'>('idle')

  const [newGastos, setNewGastos] = useState<any[]>([])
  const [newGastosSummary, setNewGastosSummary] = useState({
    total: 0,
    count: 0,
    average: 0,
    maiorPeso: { name: '', percent: '0' },
  })

  const [filterAccount, setFilterAccount] = useState('')
  const [filterCategory, setFilterCategory] = useState('')

  const monthLabel = format(currentDate, 'MMMM yyyy', { locale: ptBR })
  const hasActiveFilters = filterAccount || filterCategory

  const { data: localTransactions, loading: txLoading } = useLocalData({ 
    table: 'transactions' as any, 
    filters: { context: effectiveContext },
  })
  const { data: localCategories, loading: catLoading } = useLocalData({ 
    table: 'categories' as any, 
    filters: { context: effectiveContext }
  })
  const { data: localAccounts, loading: accLoading } = useLocalData({ 
    table: 'accounts' as any, 
    filters: { context: effectiveContext }
  })

  const { data: localDebts } = useLocalData({
    table: 'debts' as any,
    filters: { context: effectiveContext },
  })

  const { data: localSubscriptions } = useLocalData({
    table: 'subscriptions' as any,
    filters: { context: effectiveContext },
  })

  const { data: localBudgets } = useLocalData({
    table: 'budgets' as any,
    filters: { context: effectiveContext },
  })

  const { data: localGoals } = useLocalData({
    table: 'goals' as any,
    filters: { context: effectiveContext },
  })

  const { data: localLoans } = useLocalData({
    table: 'loans' as any,
    filters: { context: effectiveContext },
  })

  const { data: localFinancings } = useLocalData({
    table: 'financings' as any,
    filters: { context: effectiveContext },
  })

  const { data: localCreditCards } = useLocalData({
    table: 'credit_cards' as any,
    filters: { context: effectiveContext },
  })

  const { data: localCreditInvoices } = useLocalData({
    table: 'credit_invoices' as any,
    filters: { context: effectiveContext },
  })

  const financialStates = useMemo(() => getFinancialStateBreakdown(
    (localTransactions || []).filter((tx: any) => (!filterAccount || tx.account_id === filterAccount) && (!filterCategory || tx.category_id === filterCategory)),
    { context: effectiveContext, start: format(startOfMonth(currentDate), 'yyyy-MM-dd'), end: format(endOfMonth(currentDate), 'yyyy-MM-dd'), invoices:localCreditInvoices||[], paidInvoiceIds: new Set((localCreditInvoices || []).filter((invoice: any) => invoice.status === 'paid').map((invoice: any) => String(invoice.id))) },
  ), [localTransactions, localCreditInvoices, effectiveContext, currentDate, filterAccount, filterCategory])
  const balanceEvidence=useMemo(()=>getAccountBalanceEvidence(localAccounts||[],localTransactions||[],effectiveContext),[localAccounts,localTransactions,effectiveContext])
  const { metrics, loading: metricsLoading, reload: reloadMetrics } = useDashboardMetrics(currentDate, effectiveContext)

  const financialIntelligence = useMemo(
    () =>
      buildFinancialIntelligence({
        context: effectiveContext,
        transactions: (localTransactions || []) as any[],
        accounts: (localAccounts || []) as any[],
        categories: (localCategories || []) as any[],
        debts: (localDebts || []) as any[],
        subscriptions: (localSubscriptions || []) as any[],
        budgets: (localBudgets || []) as any[],
        goals: (localGoals || []) as any[],
        loans: (localLoans || []) as any[],
        financings: (localFinancings || []) as any[],
        creditCards: (localCreditCards || []) as any[],
        creditInvoices: (localCreditInvoices || []) as any[],
      }),
    [
      effectiveContext,
      localTransactions,
      localAccounts,
      localCategories,
      localDebts,
      localSubscriptions,
      localBudgets,
      localGoals,
      localLoans,
      localFinancings,
      localCreditCards,
      localCreditInvoices,
    ]
  )

  const commitmentSources = useMemo(() => ({creditCards:localCreditCards, creditInvoices:localCreditInvoices, debts:localDebts, loans:localLoans, financings:localFinancings, subscriptions:localSubscriptions}), [localCreditCards,localCreditInvoices,localDebts,localLoans,localFinancings,localSubscriptions])

  const intelligenceInsights = useMemo(
    () =>
      selectFinancialInsights(
        financialIntelligence,
        { limit: 8 }
      ),
    [financialIntelligence]
  )

  const formatInsightValue = useCallback(
    (value?: number | null) => {
      if (value === null || value === undefined || !Number.isFinite(value)) {
        return null
      }

      return value.toLocaleString('pt-BR', {
        maximumFractionDigits: 2,
      })
    },
    []
  )

  const loadData = useCallback(async () => {
    if (!user?.id) return
    setLoading(true)
    setLoadingPulse(true)

    try {
      /*
       * Join visual indexado.
       *
       * A análise pode trabalhar com até 12 meses de dados;
       * evitar `.find()` para cada transação reduz bastante o
       * custo quando o histórico cresce.
       */
      const categoryById = new Map(
        (localCategories || [])
          .filter((category: any) => category?.context === effectiveContext)
          .map(
            (category: any) => [
              category.id,
              category,
            ]
          )
      )

      const accountById = new Map(
        (localAccounts || [])
          .filter((account: any) => account?.context === effectiveContext)
          .map(
            (account: any) => [
              account.id,
              account,
            ]
          )
      )

      const transactionsWithJoin =
        (localTransactions || [])
          .filter((tx: any) => tx?.context === effectiveContext)
          .map(
          (tx: any) => {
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
          }
        )

      const start12 = format(startOfMonth(subMonths(currentDate, 11)), 'yyyy-MM-dd')
      const endNow = format(endOfMonth(currentDate), 'yyyy-MM-dd')
      const txs = transactionsWithJoin.filter((t: any) => t.date >= start12 && t.date <= endNow)

      const currentStart = format(startOfMonth(currentDate), 'yyyy-MM-dd')
      const currentEnd = format(endOfMonth(currentDate), 'yyyy-MM-dd')
      let currentTxs = txs.filter((t: any) => t.date >= currentStart && t.date <= currentEnd)

      if (filterAccount) currentTxs = currentTxs.filter((t: any) => t.account_id === filterAccount)
      if (filterCategory) currentTxs = currentTxs.filter((t: any) => t.category_id === filterCategory)

      currentTxs = filterRealizedFinancialTransactions(
        currentTxs,
        {
          context: effectiveContext,
          accountId: filterAccount || null,
          categoryId: filterCategory || null,
        }
      )

      const currentFlow =
        getFinancialFlowSummary(currentTxs)
      const income = currentFlow.income
      const expense = currentFlow.expense

      setSummary({
        income,
        expense,
        balance: currentFlow.balance,
      })

      const prevStart = format(startOfMonth(subMonths(currentDate, 1)), 'yyyy-MM-dd')
      const prevEnd = format(endOfMonth(subMonths(currentDate, 1)), 'yyyy-MM-dd')
      let prevTxs = txs.filter((t: any) => t.date >= prevStart && t.date <= prevEnd)
      if (filterAccount) prevTxs = prevTxs.filter((t: any) => t.account_id === filterAccount)
      if (filterCategory) prevTxs = prevTxs.filter((t: any) => t.category_id === filterCategory)
      prevTxs = filterRealizedFinancialTransactions(
        prevTxs,
        {
          context: effectiveContext,
          accountId: filterAccount || null,
          categoryId: filterCategory || null,
        }
      )

      const previousFlow =
        getFinancialFlowSummary(prevTxs)

      setPreviousSummary({
        income: previousFlow.income,
        expense: previousFlow.expense,
        balance: previousFlow.balance,
      })

      const catMap: Record<string, { name: string; color: string; icon: string; total: number }> = {}
      currentTxs
        .filter((t: any) =>
          isExpenseTransaction(t)
        )
        .forEach((t: any) => {
        const key = t.category_id ?? 'sem'
        if (!catMap[key]) {
          catMap[key] = { name: t.categories?.name ?? 'Sem categoria', color: t.categories?.color ?? '#64748b', icon: t.categories?.icon ?? 'other', total: 0 }
        }
        catMap[key].total += Number(t.amount || 0)
      })

      const categoriesArray = Object.values(catMap).map((cat) => ({ ...cat, percent: expense > 0 ? (cat.total / expense) * 100 : 0 })).sort((a, b) => b.total - a.total)
      setByCategory(categoriesArray)

      const flowData: any[] = []
      for (let i = 5; i >= 0; i--) {
        const d = subMonths(currentDate, i)
        const s = format(startOfMonth(d), 'yyyy-MM-dd')
        const e = format(endOfMonth(d), 'yyyy-MM-dd')
        const monthFlow =
          getFinancialFlowForRange(
            txs,
            { start: s, end: e },
            {
              context: effectiveContext,
              accountId:
                filterAccount || null,
              categoryId:
                filterCategory || null,
            }
          )

        flowData.push({
          name: format(d, 'MMM', {
            locale: ptBR,
          }).toUpperCase(),
          Receitas: monthFlow.income,
          Despesas: monthFlow.expense,
        })
      }
      setMonthlyFlow(flowData)

      const activeAccounts = (localAccounts || []).filter((account: any) => !account.is_archived && (!filterAccount || account.id === filterAccount))
      const currentBalance = activeAccounts.reduce((a: number, account: any) => a + (Number(account.balance) || 0), 0)
      const todayISO = format(new Date(), 'yyyy-MM-dd')

      const balanceEffect = (t: any) => {
        /*
         * V55 — a transferência precisa ser interpretada antes do
         * filtro genérico de affects_balance.
         *
         * affects_balance=false significa que a operação não deve
         * alterar novamente o saldo/economia: transferBetweenAccounts
         * já atualiza as duas contas atomicamente. Mesmo assim, a
         * trilha precisa participar da reconstrução histórica quando
         * uma conta específica está sendo analisada.
         */
        if (!getFinancialTransactionState(t).cashEffect || !t.account_id) return 0

        const amount = Number(t.amount || 0)

        if (t.type === 'transfer') {
          if (filterAccount && t.account_id !== filterAccount) return 0
          if (t.transfer_direction === 'out') return -amount
          if (t.transfer_direction === 'in') return amount
          if (!filterAccount || t.account_id !== filterAccount) return 0

          /*
           * Formato canônico V55.
           */
          const transferIdentity =
            String(t.idempotency_key || '')

          if (transferIdentity.endsWith(':out')) {
            return -amount
          }

          if (transferIdentity.endsWith(':in')) {
            return amount
          }

          /*
           * Compatibilidade histórica.
           *
           * Antes da identidade V55 as duas pernas já eram gravadas
           * com account_id + to_account_id + transfer_group_id.
           * A direção era expressa pela descrição padrão criada por
           * accountOperations:
           *
           *   Transferência para <conta>  -> saída
           *   Transferência de <conta>    -> entrada
           *
           * Não usamos transfer_to/transfer_from porque esses campos
           * nunca fizeram parte do contrato persistido real.
           */
          const description =
            String(t.description || '').trim()

          if (/^Transferência para\b/i.test(description)) {
            return -amount
          }

          if (/^Transferência de\b/i.test(description)) {
            return amount
          }

          return 0
        }

        /*
         * Demais trilhas com affects_balance=false continuam fora da
         * reconstrução para impedir dupla aplicação de saldo.
         */
        if (t.affects_balance === false) return 0
        if (t.goal_id) return 0

        if (t.type === 'income') return amount
        if (t.type === 'expense' || t.type === 'sangria') return -amount

        return 0
      }

      const patrimData: any[] = []
      for (let i = 11; i >= 0; i--) {
        const d = subMonths(currentDate, i)
        const monthEnd = format(endOfMonth(d), 'yyyy-MM-dd')
        const effectsAfterMonth = transactionsWithJoin
          .filter((t: any) => {
            if (filterAccount && t.account_id !== filterAccount) return false
            return t.date > monthEnd && t.date <= todayISO
          })
          .reduce((sum: number, t: any) => sum + balanceEffect(t), 0)

        patrimData.push({
          name: format(d, 'MMM', { locale: ptBR }).toUpperCase(),
          Patrimônio: currentBalance - effectsAfterMonth,
        })
      }
      setPatrimony(patrimData)

      const first = patrimData[0]?.Patrimônio || 0
      const last = patrimData[patrimData.length - 1]?.Patrimônio || 0
      setPatrimonyGrowth(first !== 0 ? ((last - first) / Math.abs(first)) * 100 : 0)

      const prevCatIds = new Set(
        prevTxs
          .filter((t: any) =>
            isExpenseTransaction(t)
          )
          .map((t: any) => t.category_id)
          .filter(Boolean)
      )

      const newOnes = currentTxs.filter(
        (t: any) =>
          isExpenseTransaction(t) &&
          t.category_id &&
          !prevCatIds.has(t.category_id)
      )

      const newCatMap: Record<string, { name: string; color: string; icon: string; total: number }> = {}
      newOnes.forEach((t: any) => {
        const key = t.category_id ?? 'sem'
        if (!newCatMap[key]) {
          newCatMap[key] = { name: t.categories?.name ?? 'Sem categoria', color: t.categories?.color ?? '#64748b', icon: t.categories?.icon ?? 'other', total: 0 }
        }
        newCatMap[key].total += Number(t.amount || 0)
      })

      const newCatArray = Object.values(newCatMap).map(cat => ({ ...cat, percent: expense > 0 ? (cat.total / expense) * 100 : 0 })).sort((a, b) => b.total - a.total)
      setNewGastos(newCatArray)

      const newTotal = newCatArray.reduce((a, c) => a + c.total, 0)
      const newCount = newCatArray.length
      const newAverage = newCount > 0 ? newTotal / newCount : 0
      const maiorPesoName = newCatArray.length > 0 ? newCatArray[0].name : '-'
      const maiorPesoPercent = newCatArray.length > 0 && newTotal > 0 ? ((newCatArray[0].total / newTotal) * 100).toFixed(0) : '0'
      setNewGastosSummary({ total: newTotal, count: newCount, average: newAverage, maiorPeso: { name: maiorPesoName, percent: maiorPesoPercent } })

      setLoading(false)
      setLoadingPulse(false)
    } catch (err) {
      console.error('Erro ao carregar análise:', err)
      setLoading(false)
      setLoadingPulse(false)
    }
  }, [user?.id, effectiveContext, currentDate, filterAccount, filterCategory, localTransactions, localCategories, localAccounts])

  useEffect(() => {
    if (user?.id && effectiveContext) {
      loadData()
    }
  }, [user?.id, effectiveContext, currentDate, filterAccount, filterCategory, loadData])

  const containerRef = useRef<HTMLDivElement>(null)
  const pullStartY = useRef(0)
  const isPulling = useRef(false)

  const handleTouchStart = useCallback((e: TouchEvent) => {
    if (window.scrollY > 10 || loading) return
    pullStartY.current = e.touches[0].clientY
    isPulling.current = true
  }, [loading])

  const handleTouchMove = useCallback((e: TouchEvent) => {
    if (!isPulling.current || refreshing) return
    const pullDistance = e.touches[0].clientY - pullStartY.current
    if (pullDistance > 60) {
      setRefreshing(true)
      isPulling.current = false
      Promise.all([loadData(), reloadMetrics()]).finally(() => setRefreshing(false))
    }
  }, [refreshing, loadData, reloadMetrics])

  const handleTouchEnd = useCallback(() => {
    isPulling.current = false
  }, [])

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

  const formatCurrency = (val: number) => `R$ ${(val || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const calcVariation = (current: number, previous: number) => { if (previous === 0) return current > 0 ? 100 : current < 0 ? -100 : 0; return ((current - previous) / Math.abs(previous)) * 100 }
  const incomeVariation = calcVariation(summary.income, previousSummary.income)
  const expenseVariation = calcVariation(summary.expense, previousSummary.expense)
  const balanceVariation = calcVariation(summary.balance, previousSummary.balance)

  const handleExport = async (range: string, format: 'csv') => {
    setShowExportMenu(false)
    if (!user?.id) return

    setExportStatus('exporting')
    
    try {
      const { csv, filename } = await exportAnalysisToCSV(user.id, effectiveContext, currentDate, range as '7' | '14' | '30' | 'total')
      downloadCSV(csv, filename)
      setExportStatus('success')
      setTimeout(() => {
        setExportStatus('idle')
      }, 5000)
    } catch (err: any) {
      console.error(err)
      showToast(err.message || 'Erro ao exportar análise.', 'error')
      setExportStatus('idle')
    }
  }

  const handleApplyFilters = () => { setShowFilterDrawer(false); loadData() }
  const handleClearFilters = () => { setFilterAccount(''); setFilterCategory(''); setShowFilterDrawer(false) }

  const dashboardContent = useMemo(() => {
    if (metricsLoading || !metrics) {
      return (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="bg-white dark:bg-slate-800 rounded-[18px] p-4 shadow-sm border border-gray-200/70 dark:border-slate-700 animate-pulse"
              >
                <div className="h-4 w-20 bg-gray-200 dark:bg-slate-700 rounded mx-auto mb-2" />
                <div className="h-6 w-16 bg-gray-200 dark:bg-slate-700 rounded mx-auto" />
              </div>
            ))}
          </div>

          <div className="bg-white dark:bg-slate-800 rounded-[18px] p-5 shadow-sm border border-gray-200/70 dark:border-slate-700 animate-pulse">
            <div className="h-5 w-32 bg-gray-200 dark:bg-slate-700 rounded mb-4" />
            <div className="h-[200px] bg-gray-100 dark:bg-slate-700 rounded-[16px]" />
          </div>
        </div>
      )
    }

    return (
      <div data-r463-analysis="compact" className="space-y-3 animate-in fade-in duration-300">
        <div className="grid grid-cols-2 gap-3">
          <KPICard title="Gasto mensal médio" subtitle="Por competência" value={metrics.kpis.burnRate} icon="fire" prefix="R$ " color="red" />
          <KPICard title="Cobertura estimada" subtitle="Saldo registrado ÷ gasto por competência" value={metrics.kpis.runway} icon="gauge" formatter={value => metrics.kpis.burnRate > 0 && metrics.projectionAccountCount > 0 ? value.toLocaleString('pt-BR') + ' meses' : 'Não estimável'} color="teal" />
          <KPICard title="Taxa de Economia" value={metrics.kpis.savingsRate} icon="percent" suffix="%" color="emerald" />
          <KPICard title="Gasto Médio Diário" value={metrics.kpis.averageDailyExpense} icon="clock" prefix="R$ " color="orange" />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white dark:bg-slate-800 rounded-[18px] p-4 shadow-sm border border-gray-200/70 dark:border-slate-700">
            <p className="text-[12px] text-gray-400 dark:text-gray-500 mb-1">Saldo total registrado</p>
            <p className="text-[22px] font-semibold text-gray-900 dark:text-gray-100">
              {formatCurrency(metrics.consolidated.totalBalance)}
            </p>{!balanceEvidence.reconciled && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">Revisão de caixa necessária: {balanceEvidence.ambiguous.length} pendência(s) ambígua(s).</p>}
          </div>

          <div className="bg-white dark:bg-slate-800 rounded-[18px] p-4 shadow-sm border border-gray-200/70 dark:border-slate-700">
            <p className="text-[12px] text-gray-400 dark:text-gray-500 mb-1">Evolução</p>
            <p
              className={`text-[22px] font-semibold ${
                metrics.consolidated.monthlyEvolutionPercent >= 0
                  ? 'text-emerald-600'
                  : 'text-red-500'
              }`}
            >
              {metrics.consolidated.monthlyEvolutionPercent >= 0 ? '+' : ''}
              {metrics.consolidated.monthlyEvolutionPercent.toFixed(1)}%
            </p>
          </div>
        </div>

        <button type="button" aria-expanded={compareContexts} onClick={() => setComparisonScope(compareContexts ? null : comparisonKey)} className="w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-300">
          {compareContexts ? 'Ocultar comparativo PF e PJ' : 'Comparar pessoal e empresa'}
        </button>
        {compareContexts && <ComparisonChart data={metrics.comparisonChart} />}

        <div className="bg-white dark:bg-slate-800 rounded-[18px] border border-gray-200/70 dark:border-slate-700 shadow-sm overflow-hidden">
          <ProjectionChart data={metrics.projections} accountCount={metrics.projectionAccountCount} />
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-[18px] border border-gray-200/70 dark:border-slate-700 shadow-sm overflow-hidden">
          <CategoryPie title="Distribuição de gastos por competência" pfData={metrics.categoryPie.pf} pjData={metrics.categoryPie.pj} scope={compareContexts ? undefined : effectiveContext} />
        </div>
      </div>
    )
  }, [metrics, metricsLoading, compareContexts, comparisonKey, effectiveContext, balanceEvidence.reconciled, balanceEvidence.ambiguous.length])

  if (loading) return <AnalysisSkeleton />

  return (
    <div
      ref={containerRef}
      className="mx-auto min-h-full max-w-2xl bg-[#F7F6F2] px-4 pb-32 pt-2 font-sans dark:bg-[#0E151B]"
    >
      {loadingPulse && (
        <div className="fixed top-6 right-5 z-50">
          <div className="w-2.5 h-2.5 bg-teal-500 rounded-full animate-pulse shadow-[0_0_10px_rgba(20,184,166,0.8)]" />
        </div>
      )}

      <ExportFeedbackOverlay
        status={exportStatus}
        onClose={() => setExportStatus('idle')}
      />

      {/* HEADER UNIFICADO COM STICKY */}
      <div className="-mx-4 mb-3 border-b border-black/5 bg-[#F7F6F2] px-4 pb-3 pt-1 dark:border-white/10 dark:bg-[#0E151B]">
        <div className="mx-auto w-full max-w-2xl">
          <div className="flex items-start justify-between gap-3 mb-2">
            <div className="min-w-0">
              <h1 className="app-page-title">
                Análises
              </h1>
              <p className="text-[12px] text-gray-500 dark:text-gray-400 mt-0.5">
                Competência do período · compras no cartão incluídas; baixas de fatura, transferências e reservas excluídas.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowExportMenu(!showExportMenu)}
                  className="h-10 w-10 rounded-[16px] border border-gray-200/70 dark:border-slate-700 bg-gray-50 dark:bg-slate-900/40 shadow-sm flex items-center justify-center text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700/50 transition-colors"
                >
                  <Download size={17} />
                </button>

                {showExportMenu && (
                  <div className="absolute right-0 top-[46px] w-44 bg-white dark:bg-slate-800 rounded-[18px] shadow-sm border border-gray-200/70 dark:border-slate-700 p-2 z-30 animate-in fade-in zoom-in-95 duration-200">
                    <p className="text-[11px] font-medium text-gray-400 dark:text-gray-500 px-3 py-2">
                      Exportar análise
                    </p>

                    {[
                      { key: '7', label: '7 dias' },
                      { key: '14', label: '14 dias' },
                      { key: '30', label: '30 dias' },
                      { key: 'total', label: 'Todo período' },
                    ].map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => handleExport(opt.key, 'csv')}
                        className="w-full text-left px-3 py-2.5 rounded-[16px] text-[13px] font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700/50 transition-colors"
                      >
                        CSV {opt.label}
                      </button>
                    ))}

                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowFilterDrawer(true)}
                className={`h-10 w-10 rounded-[16px] border shadow-sm flex items-center justify-center relative transition-colors hover:bg-gray-100 dark:hover:bg-slate-700/50 ${
                  hasActiveFilters
                    ? 'bg-teal-50 dark:bg-teal-900/20 border-teal-300 dark:border-teal-700 text-teal-600 dark:text-teal-400'
                    : 'bg-gray-50 dark:bg-slate-900/40 border-gray-200/70 dark:border-slate-700 text-gray-700 dark:text-gray-300'
                }`}
              >
                <SlidersHorizontal size={17} />
                {hasActiveFilters && (
                  <span className="absolute -top-1 -right-1 w-3 h-3 bg-teal-500 rounded-full border-2 border-white dark:border-slate-800" />
                )}
              </button>
            </div>
          </div>

          <ContextualCommandBar scope="analysis" />

          <div className="grid grid-cols-1 gap-2 mb-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-3">
            <div className="min-w-0 w-full rounded-[16px] border border-gray-200/70 dark:border-slate-700 bg-gray-50/70 dark:bg-slate-900/30 px-2 py-2 overflow-hidden">
              <ContextToggle />
            </div>

            <div className="flex w-full items-center justify-between gap-1.5 rounded-[16px] border border-gray-200/70 dark:border-slate-700 bg-gray-50 dark:bg-slate-900/40 px-1.5 py-1 sm:w-auto sm:justify-start">
              <button
                type="button"
                onClick={() => setCurrentDate(subMonths(currentDate, 1))}
                className="h-9 w-9 rounded-[14px] flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-white dark:hover:bg-slate-800 transition-colors"
              >
                <ChevronLeft size={17} />
              </button>

              <span className="min-w-0 flex-1 text-center text-[13px] font-semibold text-gray-800 dark:text-gray-200 capitalize sm:min-w-[92px] sm:flex-none">
                {monthLabel}
              </span>

              <button
                type="button"
                onClick={() => setCurrentDate(addMonths(currentDate, 1))}
                className="h-9 w-9 rounded-[14px] flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-white dark:hover:bg-slate-800 transition-colors"
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>

          {/* TABS DENTRO DO HEADER */}
          <div className="flex bg-gray-50 dark:bg-slate-900/40 border border-gray-200/70 dark:border-slate-700 p-1 rounded-[16px]">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={`flex-1 py-2 rounded-[14px] text-[13px] font-semibold transition-all ${
                activeTab === 'dashboard'
                  ? 'bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 shadow-sm'
                  : 'text-gray-400 dark:text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              Visão geral
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('month')}
              className={`flex-1 py-2 rounded-[14px] text-[13px] font-semibold transition-all ${
                activeTab === 'month'
                  ? 'bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 shadow-sm'
                  : 'text-gray-400 dark:text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              No mês
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('new')}
              className={`flex-1 py-2 rounded-[14px] text-[13px] font-semibold transition-all ${
                activeTab === 'new'
                  ? 'bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 shadow-sm'
                  : 'text-gray-400 dark:text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              Novos gastos
            </button>
          </div>
        </div>
      </div>

      {/* R409: planejamento completo acessivel sem alongar o resumo */}
      <section aria-label="Estados financeiros do período" className="mb-3 rounded-2xl border border-gray-200/70 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
        <h2 className="mb-2 text-sm font-semibold">Realizado e pendente · {format(currentDate, 'MMMM yyyy', { locale: ptBR })}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {([['Realizado', financialStates.realized], ['Pendente', financialStates.pending]] as const).map(([label,state]) =>
            <div key={label} className="rounded-xl bg-gray-50 p-3 dark:bg-slate-900/50">
              <p className="text-xs font-semibold">{label} · {state.count} lançamentos</p>
              <dl className="mt-2 space-y-1 text-xs">
                <div className="flex flex-wrap justify-between gap-1"><dt>Entradas</dt><dd className="font-semibold break-all">{formatCurrency(state.income)}</dd></div>
                <div className="flex flex-wrap justify-between gap-1"><dt>Despesas</dt><dd className="font-semibold break-all">{formatCurrency(state.expense)}</dd></div>
              </dl>
            </div>
          )}
        </div>
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">Pendências vencidas: {financialStates.overdue.count} · a pagar {formatCurrency(financialStates.overdue.expense)} · a receber {formatCurrency(financialStates.overdue.income)}. Vencimento não liquida.</p>
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">O gráfico por categoria usa competência, que inclui compras no cartão pendentes; não representa apenas valores quitados.</p>
      </section>
      <details className="group mb-4 rounded-[18px] border border-gray-200/70 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 [&::-webkit-details-marker]:hidden">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-gray-900 dark:text-gray-100">
              Saúde e planejamento completo
            </p>
            <p className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
              Simulações, descobertas e previsão detalhada
            </p>
          </div>
          <ChevronDown size={17} className="shrink-0 text-gray-400 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="px-2 pb-1">
          <FinancialHealthCenter
            sources={commitmentSources}
            intelligence={financialIntelligence}
            transactions={(localTransactions || []) as any[]}
          />
        </div>
      </details>

      <section
        id="intelligence"
        className="mb-4 scroll-mt-4 overflow-hidden rounded-[18px] border border-teal-200/70 bg-white shadow-sm dark:border-teal-900/50 dark:bg-slate-800"
      >
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-4 py-3.5 dark:border-slate-700/60">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[13px] bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-400">
                <Sparkles size={17} />
              </div>

              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-teal-600 dark:text-teal-400">
                  Inteligência financeira
                </p>
                <h2 className="mt-0.5 text-[15px] font-semibold text-gray-900 dark:text-gray-100">
                  Sinais do contexto atual
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">Sinais do mês atual até hoje; independentes do filtro de período desta tela.</p>
              </div>
            </div>
          </div>

          {intelligenceInsights.length > 0 && (
            <span className="shrink-0 rounded-full bg-teal-50 px-2.5 py-1 text-[10px] font-semibold text-teal-700 dark:bg-teal-500/10 dark:text-teal-400">
              {intelligenceInsights.length}
            </span>
          )}
        </div>

        {intelligenceInsights.length === 0 ? (
          <div className="px-4 py-4">
            <div className="rounded-[15px] bg-emerald-50/70 px-3.5 py-3 dark:bg-emerald-500/5">
              <p className="text-[12px] font-semibold text-emerald-700 dark:text-emerald-400">
                Nenhum sinal relevante agora
              </p>
              <p className="mt-1 text-[11px] leading-4 text-gray-500 dark:text-gray-400">
                A inteligência não encontrou desvios ou alertas que precisem de destaque neste contexto.
              </p>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-slate-700/60">
            {intelligenceInsights.map((insight: FinancialInsight) => {
              const expanded = expandedInsightId === insight.id

              const severityLabel =
                insight.severity === 'critical'
                  ? 'Crítico'
                  : insight.severity === 'warning'
                    ? 'Atenção'
                    : insight.severity === 'opportunity'
                      ? 'Oportunidade'
                      : 'Informativo'

              const severityClass =
                insight.severity === 'critical'
                  ? 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400'
                  : insight.severity === 'warning'
                    ? 'bg-orange-50 text-orange-600 dark:bg-orange-500/10 dark:text-orange-400'
                    : insight.severity === 'opportunity'
                      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400'
                      : 'bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-400'

              return (
                <div key={insight.id}>
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedInsightId(
                        expanded ? null : insight.id
                      )
                    }
                    className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-gray-50 active:bg-gray-100 dark:hover:bg-slate-700/40"
                  >
                    <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] ${severityClass}`}>
                      {insight.severity === 'critical' || insight.severity === 'warning'
                        ? <AlertTriangle size={16} />
                        : <Sparkles size={16} />
                      }
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-[13px] font-semibold text-gray-900 dark:text-gray-100">
                          {insight.title}
                        </p>
                        <span className={`rounded-full px-2 py-0.5 text-[9px] font-semibold ${severityClass}`}>
                          {severityLabel}
                        </span>
                      </div>

                      <p className="mt-1 text-[11px] leading-4 text-gray-500 dark:text-gray-400">
                        {insight.message}
                      </p>
                    </div>

                    <ChevronDown
                      size={16}
                      className={`mt-1 shrink-0 text-gray-400 transition-transform ${
                        expanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {expanded && (
                    <div className="bg-gray-50/70 px-4 pb-4 pt-3 dark:bg-slate-900/30">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-[13px] bg-white px-3 py-2.5 dark:bg-slate-800">
                          <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-gray-400">
                            Confiança
                          </p>
                          <p className="mt-1 text-[12px] font-semibold text-gray-800 dark:text-gray-200">
                            {insight.confidence === 'high' ? 'Alta' : insight.confidence === 'medium' ? 'Média' : 'Baixa'}
                          </p>
                        </div>

                        <div className="rounded-[13px] bg-white px-3 py-2.5 dark:bg-slate-800">
                          <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-gray-400">
                            Amostra
                          </p>
                          <p className="mt-1 text-[12px] font-semibold text-gray-800 dark:text-gray-200">
                            {insight.sampleSize}
                          </p>
                        </div>

                        {insight.currentValue !== undefined && (
                          <div className="rounded-[13px] bg-white px-3 py-2.5 dark:bg-slate-800">
                            <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-gray-400">
                              Valor atual
                            </p>
                            <p className="mt-1 text-[12px] font-semibold text-gray-800 dark:text-gray-200">
                              {formatInsightValue(insight.currentValue)}
                            </p>
                          </div>
                        )}

                        {insight.baselineValue !== undefined && (
                          <div className="rounded-[13px] bg-white px-3 py-2.5 dark:bg-slate-800">
                            <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-gray-400">
                              Referência
                            </p>
                            <p className="mt-1 text-[12px] font-semibold text-gray-800 dark:text-gray-200">
                              {formatInsightValue(insight.baselineValue)}
                            </p>
                          </div>
                        )}

                        {insight.deltaPercent !== undefined && (
                          <div className="col-span-2 rounded-[13px] bg-white px-3 py-2.5 dark:bg-slate-800">
                            <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-gray-400">
                              Variação
                            </p>
                            <p className={`mt-1 text-[12px] font-semibold ${
                              insight.deltaPercent > 0
                                ? 'text-red-500'
                                : insight.deltaPercent < 0
                                  ? 'text-emerald-600'
                                  : 'text-gray-700 dark:text-gray-300'
                            }`}>
                              {insight.deltaPercent > 0 ? '+' : ''}
                              {formatInsightValue(insight.deltaPercent)}%
                            </p>
                          </div>
                        )}
                      </div>

                      {insight.explanation && (
                        <div className="mt-2.5 rounded-[13px] border border-indigo-100 bg-indigo-50/60 px-3 py-2.5 dark:border-indigo-900/50 dark:bg-indigo-500/5">
                          <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-indigo-600 dark:text-indigo-400">Por que o Finance mostrou isso?</p>
                          <p className="mt-1 text-[11px] leading-4 text-gray-600 dark:text-gray-300">{insight.explanation.why}</p>
                          <p className="mt-1.5 text-[9px] text-gray-400">Período: {insight.explanation.period}</p>
                        </div>
                      )}

                      {insight.evidence && Object.keys(insight.evidence).length > 0 && (
                        <details className="mt-2.5 rounded-[13px] border border-gray-200/70 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800">
                          <summary className="cursor-pointer text-[10px] font-semibold text-gray-500 dark:text-gray-400">
                            Evidências técnicas
                          </summary>
                          <div className="mt-2 space-y-1">
                            {Object.entries(insight.evidence)
                              .slice(0, 8)
                              .map(([key, value]) => (
                                <div
                                  key={key}
                                  className="flex items-start justify-between gap-3 text-[10px]"
                                >
                                  <span className="text-gray-400">
                                    {key}
                                  </span>
                                  <span className="max-w-[60%] text-right font-semibold text-gray-700 dark:text-gray-300">
                                    {String(value)}
                                  </span>
                                </div>
                              ))}
                          </div>
                        </details>
                      )}

                      {insight.suggestedQuestion && (
                        <div className="mt-2.5 rounded-[13px] border border-teal-100 bg-teal-50/70 px-3 py-2.5 dark:border-teal-900/50 dark:bg-teal-500/5">
                          <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-teal-600 dark:text-teal-400">
                            Pergunta sugerida
                          </p>
                          <p className="mt-1 text-[11px] leading-4 text-gray-600 dark:text-gray-300">
                            {insight.suggestedQuestion}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* FAIXA DE FILTROS ATIVOS */}
      {hasActiveFilters && (
        <div className="flex items-center gap-2 mb-4 mt-1 px-1">
          <Filter size={14} className="text-teal-600 dark:text-teal-400" />
          <span className="text-[12px] font-medium text-teal-600 dark:text-teal-400">
            Filtros ativos
          </span>
          <button
            type="button"
            onClick={handleClearFilters}
            className="ml-auto text-[12px] font-semibold text-red-500 hover:text-red-600 transition-colors"
          >
            Limpar filtros
          </button>
        </div>
      )}

      {/* CONTEÚDO DAS TABS */}
      {activeTab === 'dashboard' && dashboardContent}

      {/* ABA "MÊS" ATUALIZADA */}
      {activeTab === 'month' && (
        <div className="space-y-4 animate-in fade-in duration-300">
          {/* KPIs */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-white dark:bg-slate-800 rounded-[18px] border border-gray-200/70 dark:border-slate-700 shadow-sm p-3">
              <div className="w-9 h-9 rounded-[14px] bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center mb-3">
                <ArrowUp size={16} className="text-emerald-600" />
              </div>
              <p className="text-[12px] text-gray-400 dark:text-gray-500 font-medium mb-1">Receitas</p>
              <p className="text-[14px] font-semibold text-emerald-600 leading-tight">{formatCurrency(summary.income)}</p>
              {previousSummary.income > 0 && (
                <div
                  className={`inline-flex items-center gap-1 mt-1.5 text-[11px] font-semibold ${
                    incomeVariation >= 0 ? 'text-emerald-500' : 'text-red-500'
                  }`}
                >
                  {incomeVariation >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                  {incomeVariation >= 0 ? '+' : ''}
                  {incomeVariation.toFixed(1)}%
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-800 rounded-[18px] border border-gray-200/70 dark:border-slate-700 shadow-sm p-3">
              <div className="w-9 h-9 rounded-[14px] bg-red-50 dark:bg-red-900/30 flex items-center justify-center mb-3">
                <ArrowDown size={16} className="text-red-500" />
              </div>
              <p className="text-[12px] text-gray-400 dark:text-gray-500 font-medium mb-1">Despesas</p>
              <p className="text-[14px] font-semibold text-red-500 leading-tight">{formatCurrency(summary.expense)}</p>
              {previousSummary.expense > 0 && (
                <div
                  className={`inline-flex items-center gap-1 mt-1.5 text-[11px] font-semibold ${
                    expenseVariation <= 0 ? 'text-emerald-500' : 'text-red-500'
                  }`}
                >
                  {expenseVariation <= 0 ? <TrendingDown size={11} /> : <TrendingUp size={11} />}
                  {expenseVariation > 0 ? '+' : ''}
                  {expenseVariation.toFixed(1)}%
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-800 rounded-[18px] border border-gray-200/70 dark:border-slate-700 shadow-sm p-3">
              <div className="w-9 h-9 rounded-[14px] bg-teal-50 dark:bg-teal-900/30 flex items-center justify-center mb-3">
                <Wallet size={16} className="text-teal-700 dark:text-teal-400" />
              </div>
              <p className="text-[12px] text-gray-400 dark:text-gray-500 font-medium mb-1">Saldo</p>
              <p className={`text-[14px] font-semibold leading-tight ${summary.balance >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                {formatCurrency(summary.balance)}
              </p>
              {previousSummary.balance !== 0 && (
                <div
                  className={`inline-flex items-center gap-1 mt-1.5 text-[11px] font-semibold ${
                    balanceVariation >= 0 ? 'text-emerald-500' : 'text-red-500'
                  }`}
                >
                  {balanceVariation >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                  {balanceVariation >= 0 ? '+' : ''}
                  {balanceVariation.toFixed(1)}%
                </div>
              )}
            </div>
          </div>

          {/* Distribuição de Gastos (Pizza) */}
          <div className="bg-white dark:bg-slate-800 rounded-[18px] p-4 shadow-sm border border-gray-200/70 dark:border-slate-700">
            <div className="mb-3">
              <h3 className="font-semibold text-[15px] text-gray-900 dark:text-gray-100">
                Distribuição de Gastos
              </h3>
              <p className="text-[12px] text-gray-400 dark:text-gray-500 mt-0.5">
                Participação das categorias no mês
              </p>
            </div>

            {byCategory.length === 0 ? (
              <p className="text-center text-gray-400 dark:text-gray-500 text-sm py-10">
                Nenhuma despesa neste mês.
              </p>
            ) : (
              <div className="h-56 relative flex items-center justify-center">
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-10">
                  <p className="text-[11px] font-medium text-gray-400 dark:text-gray-500 mb-1">
                    Total gasto
                  </p>
                  <p className="text-[20px] font-semibold text-gray-900 dark:text-gray-100">
                    {formatCurrency(summary.expense)}
                  </p>
                </div>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={byCategory}
                      dataKey="total"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={70}
                      outerRadius={90}
                      paddingAngle={2}
                      stroke="none"
                    >
                      {byCategory.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Gastos por Categoria */}
          <div className="bg-white dark:bg-slate-800 rounded-[18px] p-4 shadow-sm border border-gray-200/70 dark:border-slate-700">
            <div className="mb-3">
              <h3 className="font-semibold text-[15px] text-gray-900 dark:text-gray-100">
                Gastos por Categoria
              </h3>
              <p className="text-[12px] text-gray-400 dark:text-gray-500 mt-0.5">
                Maiores gastos do período
              </p>
            </div>

            {byCategory.length === 0 ? (
              <p className="text-center text-gray-400 dark:text-gray-500 text-sm py-4">
                Nenhuma despesa neste mês.
              </p>
            ) : (
              <div className="space-y-2.5">
                {byCategory.map((c) => {
                  const IconComp = getDynamicIcon(c.icon)
                  return (
                    <div
                      key={c.name}
                      className="rounded-[16px] p-3 bg-gray-50/70 dark:bg-slate-900/40"
                    >
                      <div className="flex justify-between items-start gap-3 mb-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-9 h-9 rounded-[14px] flex items-center justify-center shrink-0"
                            style={{ backgroundColor: `${c.color}20`, color: c.color }}
                          >
                            <IconComp size={18} />
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-[14px] text-gray-900 dark:text-gray-100 break-words">
                              {c.name}
                            </p>
                            <p className="text-[12px] text-gray-400 dark:text-gray-500">
                              {c.percent.toFixed(1)}%
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="font-semibold text-[14px] text-gray-900 dark:text-gray-100">
                            {formatCurrency(c.total)}
                          </span>
                        </div>
                      </div>

                      <div className="w-full bg-gray-100 dark:bg-slate-700 rounded-full h-2 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-1000 ease-out"
                          style={{ width: `${c.percent}%`, backgroundColor: c.color }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Fluxo Mensal */}
          <div className="bg-white dark:bg-slate-800 rounded-[18px] p-4 shadow-sm border border-gray-200/70 dark:border-slate-700">
            <div className="mb-3">
              <h3 className="font-semibold text-[15px] text-gray-900 dark:text-gray-100">
                Fluxo Mensal
              </h3>
              <p className="text-[12px] text-gray-400 dark:text-gray-500 mt-0.5">
                Comparativo entre receitas e despesas
              </p>
            </div>

            {monthlyFlow.length === 0 ? (
              <p className="text-center text-gray-400 dark:text-gray-500 text-sm py-10">
                Sem dados para exibir.
              </p>
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={monthlyFlow}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" className="dark:opacity-20" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#9ca3af' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#9ca3af' }} />
                  <ReTooltip formatter={(value: number) => formatCurrency(value)} />
                  <Bar dataKey="Receitas" fill="#22c55e" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Despesas" fill="#ef4444" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Patrimônio */}
          <div className="bg-white dark:bg-slate-800 rounded-[18px] p-4 shadow-sm border border-gray-200/70 dark:border-slate-700 mb-6">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3 className="font-semibold text-[15px] text-gray-900 dark:text-gray-100">
                  Patrimônio
                </h3>
                <p className="text-[12px] text-gray-400 dark:text-gray-500 mt-0.5">
                  Evolução acumulada no período
                </p>
              </div>

              <span
                className={`text-[13px] font-semibold ${
                  patrimonyGrowth >= 0 ? 'text-emerald-600' : 'text-red-500'
                }`}
              >
                {patrimonyGrowth >= 0 ? '+' : ''}
                {patrimonyGrowth.toFixed(1)}%
              </span>
            </div>

            {patrimony.length === 0 ? (
              <p className="text-center text-gray-400 dark:text-gray-500 text-sm py-10">
                Sem dados para exibir.
              </p>
            ) : (
              <ResponsiveContainer width="100%" height={180}>
                <AreaChart data={patrimony}>
                  <defs>
                    <linearGradient id="colorPat" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#14b8a6" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#14b8a6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" className="dark:opacity-20" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#9ca3af' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#9ca3af' }} />
                  <ReTooltip formatter={(value: number) => formatCurrency(value)} />
                  <Area type="monotone" dataKey="Patrimônio" stroke="#14b8a6" fill="url(#colorPat)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>

          <DetailedProjectionChart data={metrics?.dailyProjection || []} />
        </div>
      )}

      {/* ABA "NOVOS GASTOS" ATUALIZADA */}
      {activeTab === 'new' && (
        <div className="space-y-4 animate-in fade-in duration-300">
          <div className="bg-white dark:bg-slate-800 rounded-[18px] p-5 shadow-sm border border-gray-200/70 dark:border-slate-700">
            <div className="flex items-center gap-3 mb-5 pb-5 border-b border-gray-100 dark:border-slate-700">
              <div className="w-10 h-10 rounded-[16px] bg-teal-50 dark:bg-teal-900/30 flex items-center justify-center">
                <Sparkles size={18} className="text-teal-700 dark:text-teal-400" />
              </div>
              <div>
                <p className="text-[12px] text-gray-400 dark:text-gray-500">
                  Novos gastos do mês
                </p>
                <p className="text-[22px] font-semibold text-gray-900 dark:text-gray-100">
                  {formatCurrency(newGastosSummary.total)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <p className="text-[12px] text-gray-400 dark:text-gray-500 mb-1">Categorias</p>
                <p className="text-[14px] font-semibold text-gray-900 dark:text-gray-100">
                  {newGastosSummary.count}
                </p>
              </div>
              <div>
                <p className="text-[12px] text-gray-400 dark:text-gray-500 mb-1">Média</p>
                <p className="text-[14px] font-semibold text-red-500">
                  {formatCurrency(newGastosSummary.average)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[12px] text-gray-400 dark:text-gray-500 mb-1">Maior peso</p>
                <p className="text-[13px] font-semibold text-gray-900 dark:text-gray-100 break-words">
                  {newGastosSummary.maiorPeso.name}
                </p>
                <span className="text-[12px] text-red-500 font-semibold">
                  {newGastosSummary.maiorPeso.percent}%
                </span>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-800 rounded-[18px] p-5 shadow-sm border border-gray-200/70 dark:border-slate-700">
            {newGastos.length === 0 ? (
              <p className="text-center text-gray-400 dark:text-gray-500 text-sm py-10">
                Nenhum novo gasto neste mês.
              </p>
            ) : (
              <>
                <div className="h-48 relative flex items-center justify-center mb-5">
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-10">
                    <p className="text-[12px] text-gray-400 dark:text-gray-500 mb-1">Total</p>
                    <p className="text-[18px] font-semibold text-gray-900 dark:text-gray-100">
                      {formatCurrency(newGastosSummary.total)}
                    </p>
                  </div>

                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={newGastos}
                        dataKey="total"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={55}
                        outerRadius={75}
                        paddingAngle={2}
                        stroke="none"
                      >
                        {newGastos.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="space-y-2">
                  {newGastos.map((c) => {
                    const IconComp = getDynamicIcon(c.icon)
                    return (
                      <div key={c.name} className="rounded-[16px] p-3 bg-gray-50/70 dark:bg-slate-900/40">
                        <div className="flex justify-between items-center mb-2">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="w-9 h-9 rounded-[14px] flex items-center justify-center shrink-0"
                              style={{ backgroundColor: `${c.color}20`, color: c.color }}
                            >
                              <IconComp size={18} />
                            </div>
                            <span className="font-semibold text-[13px] text-gray-900 dark:text-gray-100 break-words">
                              {c.name}
                            </span>
                          </div>

                          <div className="text-right shrink-0 pl-3">
                            <span className="font-semibold text-[13px] text-gray-900 dark:text-gray-100">
                              {formatCurrency(c.total)}
                            </span>
                            <p className="text-[12px] text-gray-400 dark:text-gray-500">
                              {c.percent.toFixed(1)}%
                            </p>
                          </div>
                        </div>

                        <div className="w-full bg-gray-100 dark:bg-slate-700 rounded-full h-2 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-1000 ease-out"
                            style={{ width: `${c.percent}%`, backgroundColor: c.color }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* DRAWER DE FILTROS AVANÇADOS - USANDO PORTAL */}
      {showFilterDrawer && createPortal(
        <div className="fixed inset-0 z-[99999] flex items-end justify-center bg-black/40 backdrop-blur-sm transition-opacity duration-300">
          {/* Fundo que fecha ao clicar */}
          <div className="absolute inset-0" onClick={() => setShowFilterDrawer(false)} />

          {/* Container do Modal */}
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-t-[24px] flex flex-col animate-in slide-in-from-bottom-full duration-300 shadow-2xl max-h-[82dvh]">
            
            {/* Handle & Header Fixos no Topo */}
            <div className="shrink-0 px-5 pt-4 pb-3 border-b border-gray-100 dark:border-slate-800/60 bg-white dark:bg-slate-900 rounded-t-[24px]">
              <div className="w-12 h-1.5 bg-gray-200 dark:bg-slate-700 rounded-full mx-auto mb-6" />
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-[20px] font-bold text-gray-900 dark:text-white">Filtros</h2>
                  <p className="text-[13px] text-gray-500 dark:text-gray-400 mt-1">Refine a análise exibida</p>
                </div>
                <button onClick={() => setShowFilterDrawer(false)} className="p-2 -mr-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors">
                  <X size={22} />
                </button>
              </div>
            </div>

            {/* Conteúdo com Scroll Independente */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 pb-6 custom-scrollbar">
              <div>
                <label className="text-[14px] font-bold text-gray-800 dark:text-gray-200 mb-3 block">Conta</label>
                <div className="relative">
                  <SelectField value={filterAccount} onChange={setFilterAccount} title="Filtrar por conta" placeholder="Todas as contas" options={[{ value: '', label: 'Todas as contas' }, ...(localAccounts || []).map((acc: any) => ({ value: acc.id, label: acc.name }))]} className="h-[54px] rounded-[18px] border-gray-100 bg-gray-50 dark:border-slate-700 dark:bg-slate-800" />
                  <ChevronDown size={18} className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                </div>
              </div>

              <div>
                <label className="text-[14px] font-bold text-gray-800 dark:text-gray-200 mb-3 block">Categoria</label>
                <div className="relative">
                  <SelectField value={filterCategory} onChange={setFilterCategory} title="Filtrar por categoria" placeholder="Todas as categorias" options={[{ value: '', label: 'Todas as categorias' }, ...(localCategories || []).map((cat: any) => ({ value: cat.id, label: cat.name }))]} className="h-[54px] rounded-[18px] border-gray-100 bg-gray-50 dark:border-slate-700 dark:bg-slate-800" />
                  <ChevronDown size={18} className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* Footer Fixo com Botões */}
            <div className="shrink-0 px-5 pt-3 pb-6 bg-white dark:bg-slate-900 border-t border-gray-100 dark:border-slate-800/60">
              <div className="flex gap-3">
                <button 
                  type="button" 
                  onClick={handleClearFilters} 
                  className="w-1/3 py-4 bg-gray-50 dark:bg-slate-800 text-gray-700 dark:text-gray-300 rounded-[18px] font-bold active:scale-[0.98] transition-all text-[15px]"
                >
                  Limpar
                </button>
                <button 
                  type="button" 
                  onClick={handleApplyFilters} 
                  className="w-2/3 py-4 bg-teal-700 text-white rounded-[18px] font-bold shadow-lg shadow-teal-700/20 active:scale-[0.98] transition-all text-[15px]"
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

export default function AnalysisPage() {
  const [isClient, setIsClient] = useState(false)
  useEffect(() => setIsClient(true), [])

  if (!isClient) return <div className="min-h-full bg-[#F7F6F2] dark:bg-[#0E151B]" aria-busy="true" />

  return (
    <AnalysisContent />
  )
}