'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDownLeft, CalendarClock, ChevronDown, ChevronRight, CircleAlert, CreditCard, ListChecks, Search } from 'lucide-react'
import { useContext_ } from '@/components/ContextToggle'
import { useAuth } from '@/lib/hooks/useAuth'
import { useLocalData } from '@/hooks/useLocalData'
import { useUserSettings } from '@/hooks/useUserSettings'
import { buildFinanceAgenda } from '@/lib/financeAgenda'
import { matchesFinancialSearch } from '@/lib/financialSearchNormalization'
import { addCivilDays } from '@/lib/financialForecast'

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function NotificationCommitmentsPanel({ compact = false, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  const router = useRouter()
  const { effectiveContext, appMode } = useContext_()
  const { user } = useAuth()
  const { settings,loading,unverified } = useUserSettings()
  const hideValues=unverified||(loading||!settings||settings.preferences.hide_overview_values)
  const [expanded, setExpanded] = useState(!compact)
  const [term, setTerm] = useState('')
  const tx = useLocalData({ table: 'transactions', filters: { context: effectiveContext } })
  const debts = useLocalData({ table: 'debts', filters: { context: effectiveContext } })
  const loans = useLocalData({ table: 'loans', filters: { context: effectiveContext } })
  const financing = useLocalData({ table: 'financings', filters: { context: effectiveContext } })
  const cards = useLocalData({ table: 'credit_cards', filters: { context: effectiveContext } })
  const invoices = useLocalData({ table: 'credit_invoices', filters: { context: effectiveContext } })
  const ready = !!user?.id && settings?.user_id === user.id && appMode !== null &&
    (effectiveContext !== 'dfl' || settings?.app_mode === 'full') &&
    ![tx, debts, loans, financing, cards, invoices].some(source => source.loading)
  const agenda = useMemo(() => ready ? buildFinanceAgenda({
    context: effectiveContext,
    transactions: tx.data,
    sources: { debts: debts.data, loans: loans.data, financings: financing.data, creditCards: cards.data, creditInvoices: invoices.data },
    horizonDays: 7,
  }) : null, [ready, effectiveContext, tx.data, debts.data, loans.data, financing.data, cards.data, invoices.data])
  const known = useMemo(() => agenda?.items.filter(item => item.scope === 'known') || [], [agenda])
  const overdue = known.filter(item => item.overdue)
  const upcoming = known.length - overdue.length
  const filtered = known.filter(item => !term.trim() || matchesFinancialSearch([item.label, item.detail, item.date].join(' '), term.trim()))
  const shown = compact ? filtered.slice(0, 3) : filtered
  const navigate = (href: string) => { onNavigate?.(); router.push(href) }

  return <section className="space-y-3 text-slate-900 dark:text-slate-100" aria-busy={!ready}>
    <button type="button" className="flex min-h-11 w-full items-center gap-2 text-left" onClick={() => setExpanded(value => !value)} aria-expanded={expanded}>
      <ListChecks size={19} className="text-amber-500" />
      <span className="flex-1 text-sm font-bold">Compromissos financeiros</span>
      <span className="shrink-0 text-right text-xs font-semibold text-amber-600 dark:text-amber-400" aria-label={agenda ? `${known.length} compromissos, ${overdue.length} vencidos` : 'Contagem não aferida'}>{agenda ? overdue.length > 0 ? <><span className="text-rose-600 dark:text-rose-400">{overdue.length} vencido{overdue.length === 1 ? '' : 's'}</span>{upcoming > 0 && <span className="block text-[10px] text-slate-500">{upcoming} próximo{upcoming === 1 ? '' : 's'}</span>}</> : `${known.length} próximo${known.length === 1 ? '' : 's'}` : '—'}</span>
      <ChevronDown size={17} className={expanded ? 'rotate-180' : ''} />
    </button>
    {expanded && <>
      <p className="text-xs text-slate-500 dark:text-slate-400">{effectiveContext === 'dfl' ? 'Empresarial' : 'Pessoal'} · Vencidos e próximos 7 dias</p>
      {!agenda ? <p role="status" className="rounded-2xl bg-slate-100 p-4 text-sm text-slate-500 dark:bg-slate-800">Consultando compromissos locais…</p> : <>
        {!compact && <><div className="grid grid-cols-2 gap-3">
          <div className="rounded-[20px] bg-rose-500/10 p-4 text-rose-600 dark:text-rose-400"><CircleAlert size={19}/><p className="mt-2 text-2xl font-bold">{overdue.length}</p><p className="text-xs font-semibold">Vencidos</p></div>
          <div className="rounded-[20px] bg-amber-500/10 p-4 text-amber-600 dark:text-amber-400"><CalendarClock size={19}/><p className="mt-2 text-2xl font-bold">{upcoming}</p><p className="text-xs font-semibold">Próximos</p></div>
        </div>
        <label className="flex min-h-12 items-center gap-3 rounded-2xl bg-slate-100 px-4 focus-within:outline focus-within:outline-2 focus-within:outline-slate-500 dark:bg-slate-800"><Search size={19} className="text-slate-500"/><input aria-label="Buscar compromisso" placeholder="Buscar compromisso" value={term} onChange={event => setTerm(event.target.value)} className="min-w-0 flex-1 bg-transparent text-sm outline-none"/></label></>}
        {shown.length === 0 && <p className="rounded-2xl bg-slate-100 p-4 text-sm text-slate-500 dark:bg-slate-800">{term.trim() ? 'Nenhum compromisso encontrado.' : 'Nenhum compromisso identificado nesse período.'}</p>}
        {shown.map((item,index) => {
          const Icon = item.overdue ? CircleAlert : item.kind === 'invoice' ? CreditCard : item.direction === 'income' ? ArrowDownLeft : CalendarClock
          const tone = item.overdue ? 'text-rose-600 dark:text-rose-400' : item.direction === 'income' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
          const surface = item.overdue ? 'bg-rose-500/5 border-rose-500/25' : item.direction === 'income' ? 'bg-emerald-500/5 border-emerald-500/25' : 'bg-amber-500/5 border-amber-500/25'
          const dateLabel = item.overdue ? 'Vencido' : item.today ? 'Hoje' : item.date === addCivilDays(agenda.today, 1) ? 'Amanhã' : item.date.split('-').reverse().join('/')
          const groupStart = !compact && (index === 0 || shown[index-1].overdue !== item.overdue || (!item.overdue && shown[index-1].date !== item.date))
          return <div key={item.id} className="space-y-2">{groupStart && <h3 className="mt-4 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{item.overdue ? 'Vencidos' : dateLabel}</h3>}<button data-finance-list-row type="button" onClick={() => navigate(item.href)} className={`w-full rounded-[20px] border p-4 text-left ${surface}`}>
            <div className="flex items-center gap-3"><Icon size={20} className={`shrink-0 ${tone}`}/><div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{item.label}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{dateLabel} · {item.direction === 'income' ? 'Recebimento previsto' : 'A pagar'}</p></div><ChevronRight size={17} className="shrink-0 text-slate-500"/></div>
            <div className="mt-3 flex items-center justify-between gap-2"><span className={`text-lg font-bold ${tone}`}>{hideValues?'••••':money(item.amount)}</span><span className={`text-xs ${tone}`}>Consultar registro</span></div>
          </button></div>
        })}
        {agenda.warnings.length > 0 && <details className="text-xs text-slate-500 dark:text-slate-400"><summary>Sobre as informações disponíveis</summary>{agenda.warnings.map(warning => <p key={warning} className="mt-1">{warning}</p>)}</details>}
        <button type="button" onClick={() => navigate('/agenda')} className="min-h-11 w-full rounded-xl bg-teal-500/10 text-sm font-semibold text-teal-700 dark:text-teal-300">Consultar agenda financeira{compact && known.length > shown.length ? ` (+${known.length - shown.length})` : ''}</button>
      </>}
    </>}
  </section>
}
