'use client'
import { useLiveQuery } from 'dexie-react-hooks'
import { useRouter } from 'next/navigation'
import { BellRing, ChevronRight, ShieldCheck, X } from 'lucide-react'
import { db } from '@/lib/db'
import { useAuth } from '@/lib/hooks/useAuth'
import { useContext_ } from '@/components/ContextToggle'
import { useUserSettings } from '@/hooks/useUserSettings'
import type { NotificationContext, ReminderMember } from '@/lib/nativeNotificationScope'

const TABLES = { invoice:'credit_invoices', debt:'debts', financing:'financings', loan:'loans', subscription:'subscriptions', goal:'goals', transaction:'transactions' } as const
const LABELS = { invoice:'Fatura', debt:'Recebível', financing:'Financiamento', loan:'Empréstimo', subscription:'Assinatura', goal:'Meta', transaction:'Lançamento', 'mei-das':'DAS MEI' } as const
const ROUTES = { invoice:'/cards/details', debt:'/debts/details', financing:'/financings/details', loan:'/loans/details', subscription:'/subscriptions/details', goal:'/goals/details', transaction:'/transactions/details' } as const
type Row = { key: string; label: string; detail: string; href: string | null }

export default function NotificationGroupPanel({ group, onClose }: { group: { context: NotificationContext; members: ReminderMember[] }; onClose: () => void }) {
  const router = useRouter()
  const { user } = useAuth()
  const { appMode, effectiveContext, setContext } = useContext_()
  const { settings } = useUserSettings()
  const authorized = !!user?.id && settings?.user_id === user.id && appMode !== null && (group.context !== 'dfl' || (appMode === 'full' && settings?.app_mode === 'full'))
  const scope = JSON.stringify([user?.id, group.context, group.members.map(m => m.key)])
  const snapshot = useLiveQuery(async () => {
    if (!authorized || !user?.id || effectiveContext !== group.context) return null
    const rows = await Promise.all(group.members.map(async (member): Promise<Row> => {
      const label = LABELS[member.kind]
      if (member.kind === 'mei-das') return { key: member.key, label, detail:'Consulte a competência e a organização no controle fiscal.', href:'/commercial/mei?' + new URLSearchParams({organizationId:member.id, competence:member.competence!}).toString() }
      const row = await db.table(TABLES[member.kind]).get(member.id)
      if (!row || row.user_id !== user.id || row.context !== group.context) return { key: member.key, label, detail:'Registro não disponível neste contexto.', href:null }
      const id = member.kind === 'invoice' ? row.credit_card_id : row.id
      if (member.kind === 'invoice') {
        const card = await db.credit_cards.get(id)
        if (!card || card.user_id !== user.id || card.context !== group.context) return {key:member.key,label,detail:'Cartão não disponível neste contexto.',href:null}
      }
      const title = row.description || row.name || row.person_name || label
      const date = row.due_date || row.next_due_date || row.deadline || row.date
      const month = member.kind === 'invoice' && typeof row.closing_date === 'string' && /^20\d{2}-(0[1-9]|1[0-2])-\d{2}$/.test(row.closing_date) ? '&month='+row.closing_date.slice(0,7) : ''
      return { key: member.key, label: String(title), detail: [label, typeof date === 'string' ? date.slice(0,10).split('-').reverse().join('/') : '', row.status === 'paid' || row.status === 'done' ? 'Registro atualizado' : 'Consultar situação atual'].filter(Boolean).join(' · '), href: id ? ROUTES[member.kind] + '?id=' + encodeURIComponent(id) + month : null }
    }))
    return { scope, rows }
  }, [scope, authorized, effectiveContext])
  const rows = snapshot?.scope === scope ? snapshot.rows : null
  return <section className="mb-4 rounded-[24px] border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800">
    <div className="flex items-center gap-3"><BellRing size={22} className="text-teal-600"/><div className="min-w-0 flex-1"><h2 className="font-bold text-slate-900 dark:text-white">Compromissos deste aviso</h2><p className="text-xs text-slate-500">{group.members.length} referências · {group.context === 'dfl' ? 'Empresa' : 'Pessoal'}</p></div><button type="button" aria-label="Fechar aviso coletivo" onClick={onClose} className="h-11 w-11 rounded-xl"><X size={18}/></button></div>
    {!authorized ? <p role="status" className="mt-3 text-sm text-slate-500">O contexto indicado não está autorizado nesta sessão.</p> : effectiveContext !== group.context ? <button type="button" className="mt-3 min-h-11 w-full rounded-xl bg-teal-600 text-sm font-bold text-white" onClick={() => setContext(group.context)}>Abrir contexto do aviso</button> : !rows ? <p role="status" className="mt-3 text-sm text-slate-500">Conferindo registros vinculados…</p> : <div className="mt-3 space-y-2">{rows.map(row => <button key={row.key} type="button" disabled={!row.href} onClick={() => row.href && router.push(row.href)} className="flex min-h-14 w-full items-center gap-2 rounded-2xl bg-slate-50 p-3 text-left disabled:opacity-70 dark:bg-slate-900"><span className="min-w-0 flex-1"><span className="block break-words text-sm font-bold">{row.label}</span><span className="mt-1 block text-xs text-slate-500">{row.detail}</span></span>{row.href && <ChevronRight size={18}/>}</button>)}</div>}
    <p className="mt-3 flex gap-2 text-xs text-slate-500"><ShieldCheck size={16} className="shrink-0"/> A leitura do aviso não confirma pagamento nem altera o saldo.</p>
  </section>
}
