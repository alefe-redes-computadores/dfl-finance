'use client'

import { useEffect, useMemo, useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowUpRight, BarChart3, LoaderCircle, MessageSquareText, Sparkles } from 'lucide-react'
import { db } from '@/lib/db'
import { resolveCertimSemanticTurn, type ReadOnlyFinancialQuestion } from '@/lib/financialReadOnlyQuestions'
import AssistantMessageContent from '@/components/assistant/AssistantMessageContent'

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

type Props = {
  question: ReadOnlyFinancialQuestion | null
  query: string
  userId: string | null
  context: 'dfl' | 'personal'
  queryId?: string
  reference?: Date
  priorTurns?: readonly string[]
  onResolved?: (queryId: string, accepted: boolean) => void
  onTalk: () => void
  onView: () => void
}

/** Same local Certim engine as chat; scoped indexed reads only, no network or writes. */
export default function FinancialReadOnlyAnswer({ question, query, userId, context, queryId, reference, priorTurns, onResolved, onTalk, onView }: Props) {
  const extended = !question || question.kind === 'projection'
  const queryRefKey = `${queryId || ''}|${query}|${context}`
  const queryRef = useMemo(() => reference || new Date(queryRefKey.length >= 0 ? Date.now() : 0), [reference, queryRefKey])
  const queryKey = JSON.stringify([queryId || '', userId, context, query, question?.start, question?.end])
  const activeKeyRef = useRef(queryKey)
  activeKeyRef.current = queryKey
  const rows = useLiveQuery(async () => {
    const requestKey = queryKey
    if (!userId) return null
    try {
      const [transactions, categories, invoices] = await Promise.all([
        question && !extended
          ? db.transactions.where('[user_id+context+date]')
            .between([userId, context, question.start], [userId, context, question.end], true, true).toArray()
          : db.transactions.where('[user_id+context]').equals([userId, context]).toArray(),
        db.categories.where('[user_id+context]').equals([userId, context]).toArray(),
        db.credit_invoices.where('user_id').equals(userId).and(item => item.context === context).toArray(),
      ])
      const [accounts, creditCards, debts, loans, financings, subscriptions] = extended ? await Promise.all([
        db.accounts.where('[user_id+context]').equals([userId, context]).toArray(),
        db.credit_cards.where('[user_id+context]').equals([userId, context]).toArray(),
        db.debts.where('[user_id+context]').equals([userId, context]).toArray(),
        db.loans.where('[user_id+context]').equals([userId, context]).toArray(),
        db.financings.where('[user_id+context]').equals([userId, context]).toArray(),
        db.subscriptions.where('[user_id+context]').equals([userId, context]).toArray(),
      ]) : [[], [], [], [], [], []]
      if (activeKeyRef.current !== requestKey) return null
      return { key: requestKey, failed: false as const, transactions, categories, accounts, creditCards,
        creditInvoices: invoices, commitments: { debts, loans, financings, subscriptions } }
    } catch {
      if (activeKeyRef.current !== requestKey) return null
      return { key: requestKey, failed: true as const }
    }
  }, [queryKey])

  const answer = useMemo(() => {
    if (!rows || rows.key !== queryKey || rows.failed || !userId) return null
    const params = {
      context,
      transactions: rows.transactions,
      categories: rows.categories,
      accounts: rows.accounts,
      creditCards: rows.creditCards,
      creditInvoices: rows.creditInvoices,
      commitments: rows.commitments,
      reference: queryRef,
    }
    const turn = resolveCertimSemanticTurn(query, priorTurns ? [...priorTurns] : [], params)
    return turn.localFallback
  }, [rows, queryKey, userId, query, context, queryRef, priorTurns])
  const failed = rows?.key === queryKey && rows.failed
  const ready = rows?.key === queryKey && !rows.failed

  useEffect(() => {
    if (!ready || failed || !queryId || !onResolved) return
    const accepted = Boolean(
      answer &&
      answer.title !== 'Consulta precisa de critérios' &&
      answer.title !== 'Consulta composta incompleta' &&
      answer.title !== 'Contexto diferente' &&
      answer.title !== 'Contextos misturados'
    )
    onResolved(queryId, accepted)
  }, [ready, failed, queryId, answer, onResolved])

  return (
    <section aria-label="Resposta financeira local" className="mb-4 rounded-[23px] border border-teal-500/20 bg-white/95 p-4 shadow-sm dark:border-teal-400/15 dark:bg-slate-900/95">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles size={17} className="shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
        <span className="text-xs font-semibold text-teal-700 dark:text-teal-300">Certim · Resposta local</span>
        <span className="ml-auto rounded-full bg-teal-50 px-2 py-1 text-xs text-teal-700 dark:bg-teal-950/35 dark:text-teal-300">Somente leitura</span>
      </div>
      {failed ? (
        <p role="alert" className="mt-3 text-sm text-amber-700 dark:text-amber-300">Não foi possível conferir os registros locais. Nenhum valor foi presumido.</p>
      ) : !ready ? (
        <p role="status" className="mt-4 flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400"><LoaderCircle size={15} className="animate-spin" /> Conferindo lançamentos neste dispositivo…</p>
      ) : !answer ? (
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">Não consegui identificar uma consulta financeira segura. Abra o Certim ou especifique o período e a métrica.</p>
      ) : (
        <>
          <h2 className="mt-3 break-words text-base font-semibold text-slate-900 dark:text-slate-100">{answer.title}</h2>
          <div className="mt-3 min-w-0 break-words"><AssistantMessageContent content={answer.lines.join('\n')} /></div>
          {Boolean(answer.sourceItems?.length) && (
            <details className="mt-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <summary className="cursor-pointer text-xs font-semibold text-teal-700 dark:text-teal-300">Origem dos valores · primeiros registros</summary>
              <ul className="mt-2 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                {answer.sourceItems?.slice(0,8).map((item,i)=><li key={`${item.id || i}-${i}`} className="flex flex-wrap justify-between gap-x-2 break-words"><span>{item.description || 'Lançamento'} · {item.date?.slice(0,10).split('-').reverse().join('/') || 'Sem data'} · {item.status === 'pending' ? 'Pendente' : 'Realizado'}</span><strong className="tabular-nums">{money.format(item.amount)}</strong></li>)}
              </ul>
            </details>
          )}
        </>
      )}
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button type="button" onClick={onView} className="flex min-h-11 items-center justify-center gap-2 rounded-[14px] border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"><BarChart3 size={15} aria-hidden="true" /> Ver extrato <ArrowUpRight size={13} aria-hidden="true" /></button>
        <button type="button" onClick={onTalk} className="flex min-h-11 items-center justify-center gap-2 rounded-[14px] bg-teal-700 px-3 text-xs font-semibold text-white dark:bg-teal-600"><MessageSquareText size={15} aria-hidden="true" /> Continuar no Certim</button>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Registros locais do contexto selecionado. Fluxo não é saldo bancário. A abertura do chat não envia a pergunta.</p>
    </section>
  )
}
