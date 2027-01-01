// src/app/(app)/loans/page.tsx
"use client"

import PageHeader from '@/components/PageHeader'
import CertimContextualCard from '@/components/CertimContextualCard'
import { useState, useRef } from "react"
import { useRouter } from "next/navigation"
import { createPortal } from "react-dom"
import {
  ArrowUpDown, Search, Plus, X, Landmark, Trash2, CheckCircle2, AlertTriangle, Clock, HandCoins, ArrowLeftRight, TrendingDown, CircleDollarSign
} from "lucide-react"
import { useToast } from "@/contexts/ToastContext"
import { useHapticFeedback } from "@/hooks/useHapticFeedback"
import { useLoansList } from "@/hooks/useLoansList"
import { useLocalSync } from "@/hooks/useLocalSync"
import { useContext_ } from '@/components/ContextToggle'
import ContextToggle from '@/components/ContextToggle'
import Skeleton from '@/components/Skeleton'
import { useAuth } from "@/lib/hooks/useAuth"
import { useLocalData } from '@/hooks/useLocalData'
import { deleteLoanWithLedger } from '@/lib/creditContractOperations'

type Payment = { id: string, loan_id: string, amount: number, date: string }

export default function LoansPage() {
  const router = useRouter()
  const { showToast } = useToast()
  const { vibrate, success, error: errorHaptic } = useHapticFeedback()
  const { pendingCount } = useLocalSync()
  const { user } = useAuth()
  
  const { context, appMode } = useContext_()
  const effectiveContext = appMode === 'personal_only' ? 'personal' : context

  const [search, setSearch] = useState("")
  const [showSearch, setShowSearch] = useState(false)
  const [sortBy, setSortBy] = useState("updated_at")
  const [sortOrder, setSortOrder] = useState("desc")
  const [loadingPulse, setLoadingPulse] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [deleteModal, setDeleteModal] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const touchStartY = useRef(0)
  const scrollRef = useRef<HTMLDivElement>(null)

  const { data: loans, loading } = useLoansList(effectiveContext)
  
  const { data: allPayments } = useLocalData({ 
    table: 'transactions' as any, 
    filters: { context: effectiveContext, type: 'loan_payment' } 
  })

  const paymentsByLoan = (allPayments || []).reduce((acc: Record<string, Payment[]>, p: any) => {
    if (p.loan_id) {
      if (!acc[p.loan_id]) acc[p.loan_id] = []
      acc[p.loan_id].push(p)
    }
    return acc
  }, {})

  const handleDelete = async () => {
    if (!deleteModal || !user) return
    vibrate([10, 50])

    try {
      await deleteLoanWithLedger({
        userId: user.id,
        loanId: deleteModal,
      })

      success()
      showToast("Empréstimo excluído e efeitos financeiros revertidos.", "success")
      setDeleteModal(null)
    } catch (err: any) {
      errorHaptic()
      showToast(`Não foi possível excluir o empréstimo: ${err.message}`, "error")
    }
  }

  const loanLedger = (loan: any) => {
    const payments = paymentsByLoan[loan.id] || []
    const paid = payments
      .filter((payment: any) => !payment.status || payment.status === 'done')
      .reduce((sum: number, payment: Payment) => sum + Number(payment.amount || 0), 0)
    const principal = Number(loan.amount || 0)
    const remaining = Math.max(0, principal - paid)
    const status =
      remaining <= 0
        ? 'paid'
        : loan.status === 'overdue'
          ? 'overdue'
          : 'active'

    return { paid, principal, remaining, status }
  }

  const filteredLoans = (loans || []).filter((loan: any) => {
    if (!search) return true
    const s = search.toLowerCase()
    return ((loan.description && loan.description.toLowerCase().includes(s)) || (loan.lender && loan.lender.toLowerCase().includes(s)) || (loan.borrower && loan.borrower.toLowerCase().includes(s)) || (loan.notes && loan.notes.toLowerCase().includes(s)))
  })

  const sortedLoans = [...filteredLoans].sort((a: any, b: any) => {
    if (sortBy === "remaining_amount") {
      const valA = loanLedger(a).remaining
      const valB = loanLedger(b).remaining
      return sortOrder === "desc" ? valB - valA : valA - valB
    }

    let valA = a[sortBy] || ""
    let valB = b[sortBy] || ""

    if (sortBy === "amount") {
      return sortOrder === "desc"
        ? Number(valB) - Number(valA)
        : Number(valA) - Number(valB)
    }

    return sortOrder === "desc"
      ? String(valB).localeCompare(String(valA))
      : String(valA).localeCompare(String(valB))
  })

  const formatCurrency = (val: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val)
  const formatDate = (date: string | null) => {
    if (!date) return ""
    return new Date(date + 'T12:00:00').toLocaleDateString("pt-BR", { day: '2-digit', month: 'short', year: 'numeric' })
  }


  const summary = (loans || []).reduce(
    (acc: { active: number; principal: number; paid: number; open: number }, loan: any) => {
      const ledger = loanLedger(loan)
      acc.principal += ledger.principal
      acc.paid += ledger.paid
      acc.open += ledger.remaining
      if (ledger.status === 'active' || ledger.status === 'overdue') acc.active += 1
      return acc
    },
    { active: 0, principal: 0, paid: 0, open: 0 }
  )

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "active": return <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 px-2.5 py-1 rounded-full"><Clock size={12} /> Ativo</span>
      case "paid": return <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30 px-2.5 py-1 rounded-full"><CheckCircle2 size={12} /> Pago</span>
      case "overdue": return <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/30 px-2.5 py-1 rounded-full"><AlertTriangle size={12} /> Atrasado</span>
      default: return <span className="text-[10px] font-bold uppercase tracking-widest text-gray-500 bg-gray-100 dark:bg-slate-800 px-2.5 py-1 rounded-full">{status}</span>
    }
  }

  return (
    <div className="flex flex-col h-[100dvh] bg-gray-50 dark:bg-slate-900 transition-colors duration-300">
      {(loading || pendingCount > 0) && (
        <div className="fixed top-20 right-4 z-50">
          <div className="w-3 h-3 bg-teal-500 rounded-full animate-pulse shadow-[0_0_8px_rgba(20,184,166,0.8)]" />
        </div>
      )}

      <PageHeader
        variant="internal"
        title="Empréstimos"
        subtitle={appMode === 'personal_only' ? 'Visão pessoal' : 'Visão global'}
        onBack={() => { vibrate([5]); router.push('/more') }}
        certimHref="/search"
        rightSlot={
          <>
            <button type="button" aria-label="Buscar empréstimos" onClick={() => { vibrate([5]); setShowSearch(!showSearch) }} className="flex h-10 w-10 items-center justify-center rounded-[14px] border border-black/5 bg-white text-slate-600 transition active:scale-95 dark:border-white/10 dark:bg-[#131C24] dark:text-slate-300">
              {showSearch ? <X size={18} /> : <Search size={18} />}
            </button>
            <button type="button" aria-label="Novo empréstimo" onClick={() => { vibrate([10]); router.push('/loans/new') }} className="flex h-10 w-10 items-center justify-center rounded-[14px] bg-[#0F766E] text-white transition active:scale-95 dark:bg-[#50C9A0] dark:text-[#0E151B]">
              <Plus size={19} />
            </button>
          </>
        }
      />

      <div className="px-4 pt-3">

        <div className="flex items-center justify-between mb-4">
          <ContextToggle />
          <button 
            onClick={() => { vibrate([5]); setSortOrder(sortOrder === "desc" ? "asc" : "desc"); }} 
            className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-50 dark:bg-slate-800 text-gray-500 dark:text-gray-400 rounded-full font-bold text-[11px] active:scale-95 transition-transform"
          >
            <ArrowUpDown size={12} />
            {sortOrder === 'desc' ? 'Decrescente' : 'Crescente'}
          </button>
        </div>

        {(() => {
          const overdueCount = (loans || []).filter((l: any) => loanLedger(l).status === 'overdue').length
          if (overdueCount > 0) {
            return (
              <CertimContextualCard
                className="mb-3"
                form="priority"
                title={`${overdueCount} ${overdueCount === 1 ? 'empréstimo em atraso' : 'empréstimos em atraso'}`}
                evidence={`Saldo total em aberto: ${formatCurrency(summary.open)}.`}
                actionLabel="Ver agenda"
                onAction={() => router.push('/agenda')}
              />
            )
          }
          if (pendingCount > 0) {
            return (
              <CertimContextualCard
                className="mb-3"
                form="compact"
                title={`${pendingCount} ${pendingCount === 1 ? 'alteração aguardando sincronização' : 'alterações aguardando sincronização'}`}
              />
            )
          }
          if (summary.open > 0) {
            return (
              <CertimContextualCard
                className="mb-3"
                form="contextual"
                title={`${formatCurrency(summary.open)} em saldo de empréstimos`}
                evidence={`${summary.active} ${summary.active === 1 ? 'contrato ativo' : 'contratos ativos'} neste contexto.`}
                actionLabel="Ver projeções"
                onAction={() => router.push('/projections')}
              />
            )
          }
          return null
        })()}

        {showSearch && (
          <div className="mb-4 animate-in slide-in-from-top-2 duration-200">
            <div className="flex items-center gap-2 bg-gray-50 dark:bg-slate-800/80 border border-gray-100 dark:border-slate-700/50 rounded-[18px] px-4 py-3 shadow-sm focus-within:ring-2 focus-within:ring-teal-500/20 transition-all">
              <Search size={18} className="text-gray-400" />
              <input type="text" placeholder="Buscar empréstimo..." value={search} onChange={(e) => setSearch(e.target.value)} className="flex-1 bg-transparent text-[14px] outline-none text-gray-800 dark:text-gray-200 placeholder-gray-400 font-medium" autoFocus />
              {search && <button onClick={() => setSearch('')} className="p-1 text-gray-400 hover:text-gray-600"><X size={14}/></button>}
            </div>
          </div>
        )}

        {!loading && sortedLoans.length > 0 && (

            <details className="group rounded-[16px] border border-gray-200/70 bg-white/90 p-1 dark:border-slate-700 dark:bg-slate-800/90">
              <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3 text-[12px] font-semibold text-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 dark:text-gray-200 [&::-webkit-details-marker]:hidden">
                <span>Ordenar: {sortBy === 'amount' ? 'Valor' : sortBy === 'due_date' ? 'Vencimento' : 'Mais recentes'}</span>
                <span aria-hidden="true" className="text-gray-400 transition-transform group-open:rotate-180">⌄</span>
              </summary>
          <div className="flex gap-2 overflow-x-auto pb-4 scrollbar-hide -mx-4 px-4 snap-x mb-2">
            {[
              { key: 'updated_at', label: 'Mais Recentes' },
              { key: 'amount', label: 'Valor' },
              { key: 'due_date', label: 'Vencimento' },
            ].map(f => (
              <button 
                type="button" 
                key={f.key} 
                onClick={() => { vibrate([5]); setSortBy(f.key); }}
                className={`px-4 py-2 rounded-full text-[13px] font-bold whitespace-nowrap transition-all border snap-start shrink-0 ${sortBy === f.key ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 border-transparent shadow-md scale-105' : 'bg-white dark:bg-slate-800 text-gray-600 dark:text-gray-300 border-gray-100 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700'}`}
              >
                {f.label}
              </button>
            ))}
          </div>            </details>

        )}
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 pt-4 pb-24 custom-scrollbar">
        {!loading && (loans || []).length > 0 && (
          <section className="mb-4 overflow-hidden rounded-[28px] border border-teal-100/80 bg-gradient-to-br from-teal-600 to-teal-700 p-4 text-white shadow-[0_16px_40px_rgba(13,148,136,0.20)] dark:border-teal-800/50">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-teal-100">Carteira de empréstimos</p>
                <p className="mt-1 text-[23px] font-bold tracking-tight">{formatCurrency(summary.open)}</p>
                <p className="mt-0.5 text-[12px] font-medium text-teal-100/90">Saldo ainda em aberto</p>
              </div>
              <div className="flex h-11 w-11 items-center justify-center rounded-[16px] bg-white/15 ring-1 ring-white/15">
                <CircleDollarSign size={21} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-[18px] bg-white/10 px-3 py-3 ring-1 ring-white/10">
                <p className="text-[10px] font-bold uppercase tracking-wider text-teal-100">Ativos</p>
                <p className="mt-1 text-[17px] font-bold">{summary.active}</p>
              </div>
              <div className="rounded-[18px] bg-white/10 px-3 py-3 ring-1 ring-white/10">
                <p className="text-[10px] font-bold uppercase tracking-wider text-teal-100">Principal</p>
                <p className="mt-1 truncate text-[13px] font-bold">{formatCurrency(summary.principal)}</p>
              </div>
              <div className="rounded-[18px] bg-white/10 px-3 py-3 ring-1 ring-white/10">
                <p className="text-[10px] font-bold uppercase tracking-wider text-teal-100">Pago</p>
                <p className="mt-1 truncate text-[13px] font-bold">{formatCurrency(summary.paid)}</p>
              </div>
            </div>
          </section>
        )}

        {loading ? (
          <div className="space-y-4">
             <Skeleton count={3} height="130px" borderRadius="28px" />
          </div>
        ) : sortedLoans.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 animate-in fade-in duration-300">
            <div className="w-20 h-20 bg-gray-50 dark:bg-slate-800 rounded-full flex items-center justify-center mb-6 shadow-inner">
               <HandCoins size={32} className="opacity-30 text-gray-500" />
            </div>
            <p className="text-[16px] font-bold text-gray-800 dark:text-gray-200 tracking-tight">Nenhum empréstimo por aqui</p>
            <p className="mt-2 max-w-[260px] text-center text-[13px] leading-relaxed text-gray-500 dark:text-gray-400">Registre valores que você emprestou ou pegou emprestado e acompanhe o saldo em aberto.</p>
            <button onClick={() => { vibrate([10]); router.push('/loans/new') }} className="mt-5 flex items-center gap-2 rounded-[18px] bg-teal-600 px-5 py-3 text-[13px] font-bold text-white shadow-lg shadow-teal-600/20 active:scale-[0.98]">
              <Plus size={16} /> Novo empréstimo
            </button>
          </div>
        ) : (
          <div className="space-y-4 animate-in fade-in duration-500">
            {sortedLoans.map((loan: any) => {
              const payments = (paymentsByLoan[loan.id] || [])
              const ledger = loanLedger(loan)
              const totalPaid = ledger.paid
              const remaining = ledger.remaining
              const visualStatus = ledger.status
              const isExpanded = expandedId === loan.id

              return (
                <div key={loan.id} className="bg-white dark:bg-slate-800 rounded-[28px] border border-gray-100 dark:border-slate-700/50 overflow-hidden shadow-sm hover:shadow-md transition-all active:scale-[0.98] group">
                  <button onClick={() => { vibrate([5]); router.push(`/loans/details?id=${loan.id}`); }} className="w-full p-5 text-left hover:bg-gray-50 dark:hover:bg-slate-700/30 transition-colors">
                    <div className="flex items-start justify-between">
                      <div className="flex-1 min-w-0 pr-3">
                        <div className="flex items-center gap-3 mb-2">
                          <div className={`w-10 h-10 rounded-[14px] flex items-center justify-center ${loan.direction === "lent" ? 'bg-emerald-50 dark:bg-emerald-900/30' : 'bg-orange-50 dark:bg-orange-900/30'}`}>
                            <Landmark size={18} className={loan.direction === "lent" ? 'text-emerald-600 dark:text-emerald-400' : 'text-orange-600 dark:text-orange-400'} />
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-bold text-[16px] text-gray-800 dark:text-gray-100 truncate tracking-tight leading-tight mb-0.5">{loan.description || "Empréstimo"}</h3>
                            <span className={`text-[10px] font-bold uppercase tracking-widest ${loan.direction === "lent" ? "text-emerald-600 dark:text-emerald-500" : "text-orange-600 dark:text-orange-500"}`}>
                              {loan.direction === "lent" ? "Eu Emprestei" : "Eu Peguei"}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 mt-3">
                          {getStatusBadge(visualStatus)}
                          <span className="text-[11px] font-bold text-gray-400 dark:text-gray-500">{formatDate(loan.date)}</span>
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="font-bold text-[18px] text-gray-800 dark:text-gray-100">{formatCurrency(loan.amount || 0)}</p>
                        {visualStatus !== "paid" && <p className="text-[11px] font-bold text-gray-400 dark:text-gray-500 mt-1">Resta: {formatCurrency(remaining)}</p>}
                      </div>
                    </div>
                    {loan.lender && <p className="text-[12px] font-medium text-gray-500 dark:text-gray-400 mt-3">{loan.direction === "lent" ? "Devedor" : "Credor"}: <span className="font-bold text-gray-700 dark:text-gray-300">{loan.lender}</span></p>}

                    {loan.amount > 0 && (
                      <div className="mt-4">
                        <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-gray-400 dark:text-gray-500">
                          <span>Progresso</span>
                          <span>{Math.min(100, Math.max(0, Math.round((totalPaid / Number(loan.amount || 1)) * 100)))}%</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-slate-700/70">
                          <div className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-all" style={{ width: `${Math.min(100, Math.max(0, (totalPaid / Number(loan.amount || 1)) * 100))}%` }} />
                        </div>
                      </div>
                    )}
                    
                    {payments.length > 0 && (
                      <div className="mt-4 pt-4 border-t border-gray-50 dark:border-slate-700/50">
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-[11px] font-bold uppercase tracking-widest text-gray-400">Pagamentos ({payments.length})</span>
                          <span className="text-[13px] font-bold text-teal-600 dark:text-teal-400">{formatCurrency(totalPaid)}</span>
                        </div>
                        <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
                          {payments.slice(0, isExpanded ? undefined : 2).map((p: Payment) => (
                            <div key={p.id} className="flex items-center justify-between text-[12px] bg-gray-50 dark:bg-slate-700/40 rounded-[12px] px-3 py-2">
                              <span className="font-medium text-gray-600 dark:text-gray-400">{formatDate(p.date)}</span>
                              <span className="font-bold text-teal-600 dark:text-teal-400">{formatCurrency(p.amount)}</span>
                            </div>
                          ))}
                        </div>
                        {payments.length > 2 && (
                          <button onClick={(e) => { e.stopPropagation(); vibrate([5]); setExpandedId(isExpanded ? null : loan.id); }} className="w-full text-center text-[11px] uppercase tracking-widest font-bold text-teal-600 dark:text-teal-400 mt-2 py-2 bg-teal-50 dark:bg-teal-900/10 rounded-full active:scale-95 transition-transform">
                            {isExpanded ? "Recolher pagamentos" : `Ver mais ${payments.length - 2} pagamentos`}
                          </button>
                        )}
                      </div>
                    )}
                  </button>

                  <div className="px-5 pb-5 pt-0 flex gap-2">
                    {visualStatus !== "paid" && (
                      <button onClick={() => { vibrate([5]); router.push(`/loans/details?id=${loan.id}`); }} className="flex-1 flex items-center justify-center gap-1.5 py-3 rounded-[16px] bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-400 font-bold text-[13px] active:scale-95 transition-transform">
                        <ArrowLeftRight size={16} /> Ver Detalhes
                      </button>
                    )}
                    <button onClick={() => { vibrate([10]); setDeleteModal(loan.id); }} className="w-14 flex items-center justify-center bg-gray-50 dark:bg-slate-700 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-[16px] transition-colors active:scale-95" aria-label="Excluir">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* MODAL DE EXCLUSÃO COM PORTAL */}
      {deleteModal && createPortal(
        <div className="fixed inset-0 z-[99999] flex items-end sm:items-center justify-center p-0 sm:p-6 bg-black/50 backdrop-blur-sm" onClick={() => setDeleteModal(null)}>
          <div className="bg-white dark:bg-slate-800 p-6 rounded-t-[32px] sm:rounded-[32px] w-full max-w-sm shadow-2xl animate-in slide-in-from-bottom-10 sm:zoom-in-95 duration-300" onClick={(e) => e.stopPropagation()}>
            <div className="w-16 h-16 bg-red-50 dark:bg-red-900/30 rounded-full flex items-center justify-center mx-auto mb-4 shadow-inner">
              <Trash2 size={28} className="text-red-500" />
            </div>
            <h3 className="text-[20px] font-bold text-gray-800 dark:text-gray-100 mb-2 text-center tracking-tight">Excluir Empréstimo</h3>
            <p className="text-[14px] text-gray-500 dark:text-gray-400 mb-8 text-center font-medium px-4">Tem certeza que deseja excluir este empréstimo e todos os seus pagamentos?</p>
            <div className="flex gap-3">
              <button type="button" onClick={() => setDeleteModal(null)} className="flex-1 py-4 rounded-[20px] bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-gray-300 font-bold text-[15px] hover:bg-gray-200 dark:hover:bg-slate-600 transition-colors active:scale-[0.98]">
                Cancelar
              </button>
              <button type="button" onClick={() => { vibrate([50]); handleDelete(); }} className="flex-1 py-4 rounded-[20px] bg-red-500 hover:bg-red-600 text-white font-bold text-[15px] shadow-lg shadow-red-500/20 transition-all active:scale-[0.98]">
                Excluir empréstimo
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}