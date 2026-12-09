'use client'
import { useEffect,useState } from 'react'
import Link from 'next/link'
import { useLiveQuery } from 'dexie-react-hooks'
import { Activity, Brain, ChevronRight, Cloud, Database, HardDrive, History, MessageCircle, RefreshCw, ShieldCheck, Wallet } from 'lucide-react'
import { db } from '@/lib/db'
import { useAuth } from '@/lib/hooks/useAuth'
import { useLocalSync } from '@/hooks/useLocalSync'
import { syncFailurePresentation } from '@/lib/syncSafetyPresentation'
import { evaluateServiceEvidence, summarizeServiceEvidence, sessionSyncEvidence, nextEvidenceExpiry, SERVICE_KEYS, HEALTH_LABELS, type HealthEvidence } from '@/lib/serviceHealthEvidence'

const services = {
  database:{label:'Banco de dados',icon:Database}, sync:{label:'Sincronização financeira',icon:RefreshCw},
  infrastructure:{label:'Infraestrutura',icon:Cloud}, whatsapp:{label:'Assistente WhatsApp',icon:MessageCircle},
  ai:{label:'Serviços de IA',icon:Brain}, backup:{label:'Proteção e backup',icon:ShieldCheck}
}
const panel = 'rounded-[24px] border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900'
export default function IntegratedHealthPanel() {
  const {user}=useAuth()
  return <ScopedIntegratedHealthPanel key={user?.id||'anonymous'}/>
}
function ScopedIntegratedHealthPanel(){
  const { user } = useAuth()
  const sync = useLocalSync()
  const [tab,setTab] = useState<'services'|'data'|'history'>('services')
  // Existing local queue/outbox authority only. No new network monitor or polling.
  const snapshot = useLiveQuery(async () => {
    if (!user?.id) return null
    try {
      const [queue,outbox] = await Promise.all([db.syncQueue.where('user_id').equals(user.id).toArray(),db.financialOutbox.get(user.id)])
      return { owner:user.id, observedAt:new Date().toISOString(), pending:queue.length, outbox:!!outbox, errors:queue.filter(row=>!!row.last_error).map(row=>({id:row.id,at:row.last_attempt_at,message:syncFailurePresentation(row.last_error)?.message})) }
    } catch { return null }
  },[user?.id])
  const data = user?.id && snapshot?.owner===user.id ? snapshot : null
  // A user preference is not evidence of global service health.
  const now=Date.now()
  const evidence: Partial<Record<typeof SERVICE_KEYS[number], HealthEvidence>> = {sync:sessionSyncEvidence(sync,user?.id,now)}
  const rows = SERVICE_KEYS.map(key=>evaluateServiceEvidence(key,evidence[key],now))
  const syncEvidence=rows.find(row=>row.service==='sync')
  // Expire existing observations locally. Never poll or create another health authority.
  const expiry=nextEvidenceExpiry(rows,now)
  const [,setClock]=useState(0)
  useEffect(()=>{
    const tick=()=>setClock(value=>value+1)
    const timeout=expiry===null?undefined:window.setTimeout(tick,Math.max(0,expiry-Date.now())+1)
    window.addEventListener('focus',tick)
    document.addEventListener('visibilitychange',tick)
    return()=>{window.clearTimeout(timeout);window.removeEventListener('focus',tick);document.removeEventListener('visibilitychange',tick)}
  },[expiry])
  const ack=sync.ownerId===user?.id?sync.lastSuccessfulSyncAt:null
  const tone=(state:string)=>state==='operational'?'text-teal-600 dark:text-teal-400':state==='unavailable'?'text-rose-600 dark:text-rose-400':state==='degraded'||state==='recovering'?'text-amber-600 dark:text-amber-400':'text-slate-500'
  const summary = summarizeServiceEvidence(rows)
  return <section className="space-y-3">
    <div role="group" aria-label="Seções do diagnóstico" className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-200/70 p-1 dark:bg-slate-800">{([['services','Serviços'],['data','Dados'],['history','Histórico']] as const).map(([key,label])=><button key={key} type="button" aria-pressed={tab===key} onClick={()=>setTab(key)} className={`min-h-11 rounded-xl text-sm font-semibold ${tab===key?'bg-white shadow-sm text-slate-900 dark:bg-slate-700 dark:text-white':'text-slate-500 dark:text-slate-400'}`}>{label}</button>)}</div>
    {tab==='services' && <>
      <div className={panel}><div className="flex items-start gap-3"><Activity size={23} className="shrink-0 text-amber-500"/><div><h2 className="text-sm font-bold text-slate-900 dark:text-white">{summary.title}</h2><p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{summary.detail}</p></div></div></div>
      <div className={panel}>{rows.map(row=>{const item=services[row.service];const Icon=item.icon;return <div key={row.service} className="flex min-h-16 items-center gap-3 border-b border-slate-100 py-2 last:border-0 dark:border-slate-800"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-slate-100 text-slate-500 dark:bg-slate-800"><Icon size={19}/></span><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-900 dark:text-white">{item.label}</p><p className="text-[10px] text-slate-500">{row.source}</p>{row.observedAt&&<p className="mt-1 text-[10px] text-slate-500">{new Date(row.observedAt).toLocaleString('pt-BR')}</p>}</div><span className={`text-right text-xs font-semibold ${tone(row.state)}`}>{HEALTH_LABELS[row.state]}</span></div>})}<p className="mt-2 text-xs text-slate-500">Infraestrutura compartilhada: fonte ainda não aferida.</p></div>
      <Link href="/assistant/settings" className="flex min-h-12 items-center gap-3 rounded-2xl border border-slate-200 p-3 text-sm font-semibold dark:border-slate-700"><MessageCircle size={18} className="text-teal-600"/> Assistente Financeiro <ChevronRight size={16} className="ml-auto"/></Link>
    </>}
    {tab==='data' && <div className={panel}><h2 className="flex items-center gap-2 text-sm font-bold"><ShieldCheck size={20} className="text-teal-600"/> Integridade dos registros</h2><div className="mt-3 space-y-3">
      <div className="flex items-center gap-3"><HardDrive size={19} className="text-slate-500"/><div className="flex-1 text-sm">Persistência local<p className="text-xs text-slate-500">{data?'Leitura da fila local concluída':'Leitura ainda não confirmada'}</p></div></div>
      <div className="flex items-center gap-3"><Cloud size={19} className="text-slate-500"/><div className="flex-1 text-sm">Confirmação remota<p className="text-xs text-slate-500">{data?.outbox?'Lote preservado aguardando confirmação':ack?`Último ciclo confirmado: ${new Date(ack).toLocaleString('pt-BR')}${syncEvidence?.state==='operational'?'':' · não comprova o estado atual'}`:'Fila vazia não prova ACK'}</p></div></div>
      <div className="flex items-center gap-3"><RefreshCw size={19} className="text-slate-500"/><div className="flex-1 text-sm">Operações pendentes<p className="text-xs text-slate-500">{data ? `${data.pending} na fila local${data.outbox?' · lote financeiro preservado':''}`:'Não aferido'}</p></div></div>
      <div className="rounded-2xl bg-slate-100 p-3 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">{sync.ownerId===user?.id&&sync.balanceVerifiedAt?`Saldos reconciliados: ${new Date(sync.balanceVerifiedAt).toLocaleString('pt-BR')}`:'Reconciliação de saldos ainda não confirmada nesta sessão.'}</div>
      <Link href="/conciliation" className="flex min-h-11 items-center gap-3 text-sm font-semibold"><Wallet size={19} className="text-teal-600"/>Conciliação financeira<ChevronRight size={16} className="ml-auto"/></Link>
      <button type="button" disabled={!data||!sync.isOnline||sync.isSyncing} onClick={()=>void sync.forceSync()} className="min-h-12 w-full rounded-2xl bg-teal-700 text-sm font-bold text-white disabled:opacity-50">{sync.isSyncing?'Sincronizando…':'Consultar e sincronizar'}</button>
      {data && <p className="text-xs text-slate-500">Leitura local: {new Date(data.observedAt).toLocaleString('pt-BR')}</p>}
    </div></div>}
    {tab==='history' && <div className={panel}><h2 className="flex items-center gap-2 text-sm font-bold"><History size={19} className="text-slate-500"/> Eventos disponíveis nesta conta</h2>{data?.errors.length ? <div className="mt-3 space-y-2">{data.errors.map(error=><div key={error.id} className="rounded-2xl bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300"><p className="font-bold">Operação local requer atenção</p><p className="mt-1">{error.message}</p><p className="mt-1 text-slate-500">{error.at?new Date(error.at).toLocaleString('pt-BR'):'Horário não disponível'}</p></div>)}</div>:<p className="mt-3 text-sm text-slate-500">{data?'Nenhum erro registrado na fila atual.':'Histórico local ainda não aferido.'} O histórico de incidentes da infraestrutura não está disponível nesta fonte.</p>}</div>}
  </section>
}
