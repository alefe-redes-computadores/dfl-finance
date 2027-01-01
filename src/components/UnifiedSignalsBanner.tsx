'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { AlertTriangle, ChevronRight, Info, ShieldCheck } from 'lucide-react'
import { useContext_ } from '@/components/ContextToggle'
import { useLocalData } from '@/hooks/useLocalData'
import { useLocalSync } from '@/hooks/useLocalSync'
import { collectUnifiedSignals } from '@/lib/unifiedIntelligenceSignals'

export function UnifiedSignalsBanner({ className = '' }: { className?: string }) {
  const { context } = useContext_()
  const sync = useLocalSync()
  const { data: invoices } = useLocalData({
    table: 'credit_invoices' as any,
    filters: { context },
  })
  const { data: cards } = useLocalData({
    table: 'credit_cards' as any,
    filters: { context },
  })
  const { data: debts } = useLocalData({
    table: 'debts' as any,
    filters: { context },
  })
  const { data: transactions } = useLocalData({
    table: 'transactions' as any,
    filters: { context },
  })

  const signals = useMemo(() => {
    const pendingReviewCount = ((transactions || []) as any[]).filter(
      (tx) => tx.status === 'pending' && !tx.credit_card_id && !tx.invoice_id && !tx.transfer_group_id
    ).length
    return collectUnifiedSignals({
      context: context as 'dfl' | 'personal',
      sync: {
        pendingCount: sync.pendingCount,
        hasFinancialOutbox: sync.hasFinancialOutbox,
        lastSyncError: sync.lastSyncError,
      },
      invoices: (invoices || []) as any[],
      cards: (cards || []) as any[],
      debts: (debts || []) as any[],
      pendingReviewCount,
    })
  }, [context, sync.pendingCount, sync.hasFinancialOutbox, sync.lastSyncError, invoices, cards, debts, transactions])

  if (signals.length === 0) {
    return (
      <div className={`flex items-center gap-2.5 rounded-[20px] border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-[12px] font-medium text-emerald-800 dark:text-[#50C9A0] ${className}`}>
        <ShieldCheck size={17} aria-hidden="true" className="shrink-0" />
        <span>Nenhum sinal crítico aberto neste contexto (sync, faturas e recebíveis verificados).</span>
      </div>
    )
  }

  return (
    <section aria-label="Sinais ativos verificados" className={`space-y-2 ${className}`}>
      <div className="flex items-center justify-between px-1">
        <h2 className="text-[12px] font-semibold uppercase tracking-wide text-slate-600 dark:text-[#9DB4CA]">
          Sinais ativos ({signals.length})
        </h2>
      </div>
      {signals.slice(0, 5).map((signal) => {
        const isCritical = signal.severity === 'critical'
        const isWarning = signal.severity === 'warning'
        const tone = isCritical
          ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
          : isWarning
            ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
            : 'border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-300'
        const Icon = isCritical || isWarning ? AlertTriangle : Info
        return (
          <Link
            key={signal.id}
            href={signal.href}
            className={`flex min-h-14 items-center gap-3 rounded-[18px] border px-3.5 py-2.5 transition active:scale-[0.99] ${tone}`}
          >
            <Icon size={18} aria-hidden="true" className="shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-slate-900 dark:text-[#F3F5F7]">
                {signal.title}
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                {signal.evidence}
              </p>
            </div>
            <ChevronRight size={16} aria-hidden="true" className="shrink-0 opacity-70" />
          </Link>
        )
      })}
    </section>
  )
}
