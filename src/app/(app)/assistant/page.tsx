// src/app/(app)/assistant/page.tsx
'use client'
import PageHeader from '@/components/PageHeader'

import {
  useMemo,
} from 'react'
import {
  useRouter,
} from 'next/navigation'
import {
  Bot,
  FileText,
  MessageSquare,
  MessageCircle,
  Activity,
  Target,
  BarChart3,
  Settings,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
  AlertTriangle,
  CircleGauge,
  ChevronRight,
} from 'lucide-react'

import ContextToggle, {
  ContextProvider,
  useContext_,
} from '@/components/ContextToggle'
import {
  useLocalData,
} from '@/hooks/useLocalData'
import {
  useUserSettings,
} from '@/hooks/useUserSettings'
import { useLocalSync } from '@/hooks/useLocalSync'
import {
  buildFinancialIntelligence,
  buildFinancialSuggestedQuestions,
  selectFinancialInsights,
  type FinancialInsight,
} from '@/lib/financial-intelligence'
import {
  formatCurrency,
} from '@/lib/utils'

const AssistantSkeleton =
  () => (
    <div className="space-y-3 animate-pulse">
      <div className="h-44 rounded-[28px] bg-white dark:bg-slate-800" />
      <div className="h-40 rounded-[28px] bg-white dark:bg-slate-800" />
      <div className="grid grid-cols-2 gap-3">
        <div className="h-28 rounded-[24px] bg-white dark:bg-slate-800" />
        <div className="h-28 rounded-[24px] bg-white dark:bg-slate-800" />
      </div>
    </div>
  )

function insightTone(
  insight: FinancialInsight
) {
  switch (
    insight.severity
  ) {
    case 'critical':
      return {
        wrap:
          'border-red-200 bg-red-50/80 dark:border-red-900/50 dark:bg-red-950/20',
        icon:
          'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400',
      }

    case 'warning':
      return {
        wrap:
          'border-orange-200 bg-orange-50/80 dark:border-orange-900/50 dark:bg-orange-950/20',
        icon:
          'bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400',
      }

    case 'attention':
      return {
        wrap:
          'border-amber-200 bg-amber-50/80 dark:border-amber-900/50 dark:bg-amber-950/20',
        icon:
          'bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400',
      }

    case 'opportunity':
      return {
        wrap:
          'border-emerald-200 bg-emerald-50/80 dark:border-emerald-900/50 dark:bg-emerald-950/20',
        icon:
          'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400',
      }

    default:
      return {
        wrap:
          'border-blue-200 bg-blue-50/70 dark:border-blue-900/40 dark:bg-blue-950/20',
        icon:
          'bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400',
      }
  }
}

function AssistantContent() {
  const router =
    useRouter()

  const {
    context,
    appMode,
  } =
    useContext_()

  const effectiveContext =
    appMode ===
    'personal_only'
      ? 'personal'
      : context

  const {
    settings,
    loading:
      settingsLoading,
  } =
    useUserSettings()
  const sync = useLocalSync()

  const aiEnabled =
    settings
      ?.preferences
      .ai_enabled ??
    false

  const tx =
    useLocalData({
      table:
        'transactions',
      filters: {
        context:
          effectiveContext,
      },
    })

  const accounts =
    useLocalData({
      table:
        'accounts',
      filters: {
        context:
          effectiveContext,
      },
    })

  const categories =
    useLocalData({
      table:
        'categories',
      filters: {
        context:
          effectiveContext,
      },
    })

  const debts =
    useLocalData({
      table:
        'debts',
      filters: {
        context:
          effectiveContext,
      },
    })

  const subscriptions =
    useLocalData({
      table:
        'subscriptions',
      filters: {
        context:
          effectiveContext,
      },
    })

  const budgets =
    useLocalData({
      table:
        'budgets',
      filters: {
        context:
          effectiveContext,
      },
    })

  const goals =
    useLocalData({
      table:
        'goals',
      filters: {
        context:
          effectiveContext,
      },
    })

  const loans =
    useLocalData({
      table:
        'loans',
      filters: {
        context:
          effectiveContext,
      },
    })

  const financings =
    useLocalData({
      table:
        'financings',
      filters: {
        context:
          effectiveContext,
      },
    })

  const creditCards =
    useLocalData({
      table:
        'credit_cards',
      filters: {
        context:
          effectiveContext,
      },
    })

  const creditInvoices =
    useLocalData({
      table:
        'credit_invoices',
      filters: {
        context:
          effectiveContext,
      },
    })

  const intelligence =
    useMemo(
      () =>
        buildFinancialIntelligence({
          context:
            effectiveContext,
          transactions:
            tx.data as any[],
          accounts:
            accounts.data as any[],
          categories:
            categories.data as any[],
          debts:
            debts.data as any[],
          subscriptions:
            subscriptions.data as any[],
          budgets:
            budgets.data as any[],
          goals:
            goals.data as any[],
          loans:
            loans.data as any[],
          financings:
            financings.data as any[],
          creditCards:
            creditCards.data as any[],
          creditInvoices:
            creditInvoices.data as any[],
        }),
      [
        effectiveContext,
        tx.data,
        accounts.data,
        categories.data,
        debts.data,
        subscriptions.data,
        budgets.data,
        goals.data,
        loans.data,
        financings.data,
        creditCards.data,
        creditInvoices.data,
      ]
    )

  const highlights =
    useMemo(
      () =>
        selectFinancialInsights(
          intelligence,
          {
            limit: 3,
          }
        ),
      [intelligence]
    )

  const questions =
    useMemo(
      () =>
        buildFinancialSuggestedQuestions(
          intelligence,
          3
        ),
      [intelligence]
    )

  const snapshot =
    intelligence.snapshot

  const loading =
    settingsLoading ||
    tx.loading ||
    accounts.loading ||
    categories.loading ||
    debts.loading ||
    subscriptions.loading ||
    budgets.loading ||
    goals.loading ||
    loans.loading ||
    financings.loading ||
    creditCards.loading ||
    creditInvoices.loading

  const net = snapshot.currentMonthNet
  const monthState = net > 0 ? 'Mês positivo' : net < 0 ? 'Mês negativo' : 'Mês equilibrado'
  const netTone = net > 0 ? 'text-emerald-700 dark:text-emerald-400' : net < 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-600 dark:text-slate-300'
  const panel = 'rounded-[24px] border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900'
  const modules = [
    { title: 'Agenda Financeira 360', detail: 'Faturas, pendências, cobranças e planejamento separados', href: '/agenda', open: () => router.push('/agenda'), Icon: FileText, tone: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300' },
    { title: 'Central de Revisão Inteligente', detail: 'Duplicações, recorrências, importações e gastos fora do padrão', href: '/review', open: () => router.push('/review'), Icon: Bot, tone: 'bg-teal-500/10 text-teal-700 dark:text-teal-300' },
    { title: 'Radar de Fôlego', detail: 'Caixa, vencimentos, cenários e prioridades', href: '/cash-pressure', open: () => router.push('/cash-pressure'), Icon: Activity, tone: 'bg-rose-500/10 text-rose-700 dark:text-rose-300' },
    { title: 'Meu plano financeiro', detail: 'Fixos, flexíveis, reservas e orçamento não mensal', href: '/planning', open: () => router.push('/planning'), Icon: Target, tone: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
    { title: 'Ritmo Financeiro', detail: 'Comparar meses, configurar limite e identificar gastos', href: '/spending-pulse', open: () => router.push('/spending-pulse'), Icon: TrendingUp, tone: 'bg-teal-500/10 text-teal-700 dark:text-teal-300' },
  ]
  const assistants = [
    { title: 'Chat IA', detail: aiEnabled ? 'Converse com a IA' : 'Desativado · preferências', href: aiEnabled ? '/assistant/chat' : '/assistant/settings', Icon: MessageSquare, tone: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
    { title: 'Relatório', detail: 'Análise e evolução', href: '/assistant/report', Icon: BarChart3, tone: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300' },
    { title: 'WhatsApp', detail: 'Vínculo e acesso', href: '/assistant/settings', Icon: MessageCircle, tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  ]

  return (
    <div className="mx-auto min-h-screen max-w-md bg-[#F7F6F2] pb-28 font-sans dark:bg-[#0E151B]">
      <PageHeader
        variant="internal"
        title="Certim"
        subtitle="Análise local + inteligência contextual"
        onBack={() => router.push('/more')}
        backLabel="Voltar para Mais"
        rightSlot={
          <button
            type="button"
            aria-label="Configurações do Certim"
            onClick={() => router.push('/assistant/settings')}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] border border-emerald-600/20 bg-emerald-50 text-emerald-700 transition active:scale-95 dark:border-[#50C9A0]/25 dark:bg-[#50C9A0]/[0.12] dark:text-[#50C9A0]"
          >
            <Settings size={18} />
          </button>
        }
      />
      <div className="px-3 pt-3">
        <ContextToggle />
      </div>
      <main className="space-y-3 px-3 pt-3">
        {loading ? <AssistantSkeleton /> : (
          <>
            <section aria-label="Resumo financeiro" className={panel}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Saldo atual</p>
                  <p className={'mt-1 break-words text-[28px] font-semibold leading-tight tracking-tight tabular-nums ' + (snapshot.accountBalance < 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-950 dark:text-white')}>{formatCurrency(snapshot.accountBalance)}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                    <span className={'font-semibold ' + netTone}>{monthState}</span>
                    <span className="text-slate-500 dark:text-slate-400">· confiança {snapshot.confidence === 'high' ? 'alta' : snapshot.confidence === 'medium' ? 'média' : 'baixa'}</span>
                  </div>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-teal-500/10 text-teal-700 dark:text-teal-300"><Wallet size={21}/></div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="min-w-0 rounded-2xl bg-slate-50 p-2.5 dark:bg-slate-800/80">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400"><TrendingUp size={14} className="shrink-0 text-emerald-500"/>Receitas</div>
                  <p className="mt-1 break-words text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{formatCurrency(snapshot.currentMonthIncome)}</p>
                </div>
                <div className="min-w-0 rounded-2xl bg-slate-50 p-2.5 dark:bg-slate-800/80">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400"><TrendingDown size={14} className="shrink-0 text-red-500"/>Despesas</div>
                  <p className="mt-1 break-words text-sm font-bold tabular-nums text-red-600 dark:text-red-400">{formatCurrency(snapshot.currentMonthExpense)}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">Resultado do mês</span>
                <span className={'max-w-full break-words text-sm font-bold tabular-nums '+netTone}>{formatCurrency(net)}</span>
              </div>
            </section>

            <section aria-label="Prioridades financeiras" className={panel}>
              <div className="mb-3 flex items-center gap-2">
                <CircleGauge size={18} className="shrink-0 text-indigo-600 dark:text-indigo-400"/>
                <h2 className="min-w-0 flex-1 text-[15px] font-bold text-slate-900 dark:text-white">O que merece atenção</h2>
                {(highlights.length + (sync.pendingCount > 0 || sync.hasFinancialOutbox || sync.lastSyncError ? 1 : 0)) > 0 && <span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{highlights.length + (sync.pendingCount > 0 || sync.hasFinancialOutbox || sync.lastSyncError ? 1 : 0)}</span>}
              </div>
              {(sync.pendingCount > 0 || sync.hasFinancialOutbox || sync.lastSyncError) && (
                <button
                  type="button"
                  onClick={() => router.push('/diagnostic')}
                  className="mb-2 flex min-h-14 w-full items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-left active:scale-[0.99] dark:border-amber-900/50 dark:bg-amber-950/30"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300"><AlertTriangle size={17}/></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-bold leading-snug text-slate-900 dark:text-white">
                      {sync.lastSyncError ? 'Sincronização requer atenção' : `${sync.pendingCount} alteração(ões) aguardando confirmação`}
                    </span>
                    <span className="mt-1 block text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      {sync.lastSyncError || 'Os registros estão salvos neste dispositivo e serão confirmados no servidor.'}
                    </span>
                  </span>
                  <ChevronRight size={16} className="shrink-0 text-slate-400"/>
                </button>
              )}
              {highlights.length === 0 && !(sync.pendingCount > 0 || sync.hasFinancialOutbox || sync.lastSyncError) ? (
                <div className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/70">
                  <p className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">Nenhum sinal forte agora</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-slate-500 dark:text-slate-400">O histórico ainda pode estar ganhando amostra ou não há desvios relevantes.</p>
                </div>
              ) : highlights.length > 0 ? <div className="space-y-2">
                {highlights.map(insight => {
                  const tone = insightTone(insight)
                  const Icon = insight.severity === 'critical' || insight.severity === 'warning' ? AlertTriangle : insight.type.includes('income') || insight.severity === 'opportunity' ? TrendingUp : TrendingDown
                  return <button key={insight.id} type="button" onClick={() => router.push(insight.suggestedQuestion ? '/assistant/chat?q='+encodeURIComponent(insight.suggestedQuestion) : '/assistant/chat')} className={'flex min-h-14 w-full items-center gap-2.5 rounded-2xl border p-3 text-left active:scale-[0.99] '+tone.wrap}>
                    <span className={'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl '+tone.icon}><Icon size={17}/></span>
                    <span className="min-w-0 flex-1"><span className="block text-[13px] font-bold leading-snug text-slate-900 dark:text-white">{insight.title}</span><span className="mt-1 block text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">{insight.message}</span>{typeof insight.deltaPercent === 'number' && <span className="mt-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">{insight.deltaPercent > 0 ? '+' : ''}{insight.deltaPercent.toFixed(1)}% na comparação</span>}</span>
                    <ChevronRight size={16} className="shrink-0 text-slate-400"/>
                  </button>
                })}
              </div> : null}
            </section>

            <section aria-label="Assistentes e relatório" className={panel}>
              <div className="mb-3 flex items-center gap-2"><Sparkles size={18} className="text-teal-600 dark:text-teal-300"/><h2 className="text-[15px] font-bold text-slate-900 dark:text-white">Assistentes</h2></div>
              <div className="grid grid-cols-3 gap-2">
                {assistants.map(({title,detail,href,Icon,tone}) => <button type="button" key={title} onClick={()=>router.push(href)} className="flex min-w-0 flex-col items-start gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-2.5 text-left active:scale-[0.98] dark:border-slate-700/70 dark:bg-slate-800/70">
                  <span className={'flex h-9 w-9 items-center justify-center rounded-xl '+tone}><Icon size={18}/></span>
                  <span className="max-w-full break-words text-[12px] font-bold leading-tight text-slate-900 dark:text-white">{title}</span>
                  <span className="max-w-full break-words text-[10px] leading-snug text-slate-500 dark:text-slate-400">{detail}</span>
                </button>)}
              </div>
              {!aiEnabled && <p className="mt-2 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">Chat inteligente desativado. O cérebro financeiro local continua funcionando normalmente.</p>}
              <details className="group mt-3 rounded-2xl border border-slate-200/80 px-3 dark:border-slate-800">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 [&::-webkit-details-marker]:hidden"><MessageCircle size={16} className="shrink-0 text-teal-600 dark:text-teal-300"/><span className="flex-1">Como usar o Bot Finance no WhatsApp</span><ChevronRight size={16} className="shrink-0 transition-transform group-open:rotate-90"/></summary>
                <div className="space-y-2 pb-3 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  <p>Diferente do chat Gemini integrado ao aplicativo, o Bot Finance funciona pelo WhatsApp. O vínculo, a disponibilidade e as permissões são verificados separadamente. Um cadastro existente não comprova que o assistente esteja ativo.</p>
                  <p className="font-semibold text-slate-700 dark:text-slate-200">Exemplos de mensagens (quando autorizado)</p>
                  <ul className="list-disc space-y-1 pl-4">
                    <li>gastei 45 no posto pela Nubank</li><li>pendências novembro empresa</li><li>João me deve 150 vence 29/02/2028</li><li>assinatura streaming 45 dia 31</li><li>comparar setembro e outubro empresa</li><li>evolução últimos 6 meses pessoal</li><li>ajuda ou cancelar</li>
                  </ul>
                  <p>Revise as confirmações. Um valor a receber não vira saldo disponível só por ter sido cadastrado.</p>
                  <button type="button" onClick={()=>router.push('/assistant/settings')} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-teal-500/10 px-3 text-left font-semibold text-teal-700 dark:text-teal-300">Consultar vínculo e disponibilidade<ChevronRight size={16}/></button>
                </div>
              </details>
            </section>

            <section aria-label="Perguntas sugeridas" className={panel}>
              <div className="mb-2 flex items-center gap-2"><Bot size={18} className="text-teal-600 dark:text-teal-300"/><h2 className="text-[15px] font-bold text-slate-900 dark:text-white">Pergunte ao Assistente</h2></div>
              <div className="space-y-1.5">{questions.map(question => <button type="button" key={question} onClick={()=>router.push(aiEnabled ? '/assistant/chat?q='+encodeURIComponent(question) : '/assistant/settings')} className="flex min-h-11 w-full items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-left active:scale-[0.99] dark:bg-slate-800/70"><span className="min-w-0 flex-1 text-xs font-medium leading-relaxed text-slate-700 dark:text-slate-300">{question}</span><ChevronRight size={15} className="shrink-0 text-slate-400"/></button>)}</div>
            </section>

            <section aria-label="Ferramentas financeiras" className={panel}>
              <div className="mb-2 flex items-center gap-2"><Target size={18} className="text-teal-600 dark:text-teal-300"/><h2 className="text-[15px] font-bold text-slate-900 dark:text-white">Ferramentas financeiras</h2></div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {modules.map(({title,detail,href,open,Icon,tone}) => <button type="button" key={href} onClick={open} className="flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left active:scale-[0.99]"><span className={'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl '+tone}><Icon size={19}/></span><span className="min-w-0 flex-1"><span className="block text-[13px] font-bold leading-snug text-slate-900 dark:text-white">{title}</span><span className="mt-1 block text-[11px] leading-snug text-slate-500 dark:text-slate-400">{detail}</span></span><ChevronRight size={16} className="shrink-0 text-slate-400"/></button>)}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  )
}

export default function AssistantPage() {
  return (
    <ContextProvider>
      <AssistantContent />
    </ContextProvider>
  )
}
