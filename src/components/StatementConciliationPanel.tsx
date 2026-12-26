'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, AlertTriangle, HelpCircle, FileSpreadsheet, ArrowUpRight } from 'lucide-react'
import { matchStatementToLedger, parseStatementText, type ConciliationMatchKind } from '@/lib/bankConciliationMatcher'
import { useLocalData } from '@/hooks/useLocalData'
import { useContext_ } from '@/components/ContextToggle'
import { formatCurrency } from '@/lib/utils'

const BADGE_MAP: Record<ConciliationMatchKind, { label: string; className: string; Icon: typeof CheckCircle2 }> = {
  exact: {
    label: 'Correspondência exata',
    className: 'bg-emerald-500/10 text-emerald-700 dark:bg-[#50C9A0]/15 dark:text-[#50C9A0]',
    Icon: CheckCircle2,
  },
  same_amount_near_date: {
    label: 'Mesmo valor · revisar',
    className: 'bg-amber-500/10 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300',
    Icon: AlertTriangle,
  },
  ambiguous: {
    label: 'Ambíguo · escolher',
    className: 'bg-violet-500/10 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300',
    Icon: AlertTriangle,
  },
  unmatched: {
    label: 'Sem correspondência',
    className: 'bg-rose-500/10 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300',
    Icon: HelpCircle,
  },
}

export function StatementConciliationPanel() {
  const { context } = useContext_()
  const { data: localTransactions } = useLocalData({
    table: 'transactions' as any,
    filters: { context },
  })
  const [rawText, setRawText] = useState('')

  const matches = useMemo(() => {
    const statement = parseStatementText(rawText)
    if (!statement.length) return []
    const ledger = ((localTransactions || []) as any[]).filter(
      (tx) => !tx.transfer_group_id && tx.type !== 'transfer'
    )
    return matchStatementToLedger(statement, ledger, 3)
  }, [rawText, localTransactions])

  const summary = useMemo(() => {
    return matches.reduce(
      (acc, m) => {
        if (m.kind === 'exact') acc.exact++
        else if (m.kind === 'unmatched') acc.unmatched++
        else acc.review++
        return acc
      },
      { exact: 0, review: 0, unmatched: 0 }
    )
  }, [matches])

  return (
    <section aria-label="Conciliação de extrato bancário" className="space-y-3">
      <div className="rounded-2xl border border-black/5 bg-white p-4 dark:border-white/10 dark:bg-[#131C24]">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-emerald-500/10 text-emerald-700 dark:bg-[#50C9A0]/15 dark:text-[#50C9A0]">
            <FileSpreadsheet size={19} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-[#F3F5F7]">
              Comparar extrato × lançamentos
            </h2>
            <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500 dark:text-[#9DB4CA]">
              Cole linhas no formato <span className="font-semibold">AAAA-MM-DD;descrição;valor</span> (ou DD/MM/AAAA). Nada é alterado automaticamente.
            </p>
          </div>
        </div>

        <label htmlFor="conciliation-paste-input" className="sr-only">
          Linhas do extrato bancário para comparação
        </label>
        <textarea
          id="conciliation-paste-input"
          rows={4}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={'2026-12-24;Fornecedor Teste;-123,45\n2026-12-25;Venda PIX;500,11'}
          className="mt-3 w-full rounded-[14px] border border-black/10 bg-[#F7F6F2] p-3 font-mono text-[12px] text-slate-900 outline-none focus:border-emerald-500 dark:border-white/10 dark:bg-[#0E151B] dark:text-[#F3F5F7]"
        />

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-500 dark:text-[#9DB4CA]">
            {matches.length > 0
              ? `${matches.length} linha(s) analisada(s) · janela ±3 dias`
              : 'Para arquivos CSV/OFX/QIF completos, use Importar.'}
          </span>
          <Link
            href="/import-csv"
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline dark:text-[#50C9A0]"
          >
            Importar arquivo
            <ArrowUpRight size={13} aria-hidden="true" />
          </Link>
        </div>
      </div>

      {matches.length > 0 && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-[16px] bg-white p-3 text-center dark:bg-[#131C24]">
              <p className="text-[18px] font-semibold tabular-nums text-emerald-700 dark:text-[#50C9A0]">{summary.exact}</p>
              <p className="text-[10px] font-medium text-slate-500 dark:text-[#9DB4CA]">Exatas</p>
            </div>
            <div className="rounded-[16px] bg-white p-3 text-center dark:bg-[#131C24]">
              <p className="text-[18px] font-semibold tabular-nums text-amber-700 dark:text-amber-300">{summary.review}</p>
              <p className="text-[10px] font-medium text-slate-500 dark:text-[#9DB4CA]">Revisar</p>
            </div>
            <div className="rounded-[16px] bg-white p-3 text-center dark:bg-[#131C24]">
              <p className="text-[18px] font-semibold tabular-nums text-rose-700 dark:text-rose-300">{summary.unmatched}</p>
              <p className="text-[10px] font-medium text-slate-500 dark:text-[#9DB4CA]">Sem par</p>
            </div>
          </div>

          <div className="space-y-2">
            {matches.map((item) => {
              const meta = BADGE_MAP[item.kind]
              const Icon = meta.Icon
              return (
                <div
                  key={item.statement.id}
                  className="rounded-[18px] border border-black/5 bg-white p-3.5 dark:border-white/10 dark:bg-[#131C24]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-slate-900 dark:text-[#F3F5F7]">
                        {item.statement.description}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#9DB4CA]">
                        {item.statement.date.split('-').reverse().join('/')}
                      </p>
                    </div>
                    <span className={`shrink-0 text-[13px] font-semibold tabular-nums ${item.statement.type === 'income' ? 'text-emerald-700 dark:text-[#50C9A0]' : 'text-rose-600 dark:text-rose-400'}`}>
                      {item.statement.type === 'income' ? '+' : '-'} {formatCurrency(item.statement.amount)}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.className}`}>
                      <Icon size={11} aria-hidden="true" />
                      {meta.label}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-[#9DB4CA]">{item.reason}</span>
                  </div>

                  {item.candidates.length > 0 && (
                    <div className="mt-2 space-y-1.5">
                      {item.candidates.map((cand) => (
                        <div key={cand.id} className="flex items-center justify-between rounded-[12px] bg-[#F7F6F2] px-3 py-2 text-[11px] dark:bg-[#0E151B]">
                          <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                            {item.kind === 'ambiguous' ? 'Opção: ' : 'Par local: '}
                            {cand.description || 'Sem descrição'} ({String(cand.date).slice(0, 10).split('-').reverse().join('/')})
                          </span>
                          <Link
                            href={`/transactions/details?id=${encodeURIComponent(cand.id)}`}
                            className="ml-2 shrink-0 font-semibold text-emerald-700 hover:underline dark:text-[#50C9A0]"
                          >
                            Abrir
                          </Link>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}
