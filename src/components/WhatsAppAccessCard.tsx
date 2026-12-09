'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { MessageCircle, ShieldCheck, ChevronRight, CircleAlert } from 'lucide-react'
import { useAuth } from '@/lib/hooks/useAuth'
import { supabase } from '@/lib/supabase'
type LinkSnapshot = { owner:string; state:'registered'|'not-registered'|'unavailable'; masked:string[] }
function maskPhone(value:unknown) {
  const digits=String(value||'').replace(/\D/g,'')
  return digits.length>=10 && digits.length<=15 ? '+•• (••) •••••-' + digits.slice(-4) : 'Número protegido'
}
export default function WhatsAppAccessCard() {
  const {user}=useAuth()
  return <ScopedWhatsAppAccessCard key={user?.id||'anonymous'}/>
}
function ScopedWhatsAppAccessCard(){
  const {user}=useAuth()
  const [snapshot,setSnapshot]=useState<LinkSnapshot|null>(null)
  const [attempt,setAttempt]=useState(0)
  useEffect(()=>{
    const owner=user?.id
    if(!owner)return
    let active=true
    void Promise.resolve(supabase.from('user_phones').select('phone').eq('user_id',owner)).then(({data,error})=>{
      if(!active)return
      if(error||!Array.isArray(data)){setSnapshot({owner,state:'unavailable',masked:[]});return}
      setSnapshot({owner,state:data.length?'registered':'not-registered',masked:data.map(row=>maskPhone(row.phone))})
    }).catch(()=>{if(active)setSnapshot({owner,state:'unavailable',masked:[]})})
    return ()=>{active=false}
  },[user?.id,attempt])
  const current=snapshot?.owner===user?.id?snapshot:null
  return <section className="rounded-[24px] border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800">
    <div className="flex items-start gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] bg-emerald-500/10 text-emerald-600"><MessageCircle size={24}/></span><div className="flex-1"><h3 className="text-base font-bold text-slate-900 dark:text-white">Finance no WhatsApp</h3><p className="mt-1 text-xs text-slate-500">{!current?'Consultando cadastro…':current.state==='registered'?'Cadastro existente':current.state==='not-registered'?'Ainda não ativado':'Vínculo não aferido'}</p></div></div>
    <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">O Assistente Financeiro pelo WhatsApp utiliza a mesma conta Finance. O acesso depende de vinculação e autorização no serviço.</p>
    {current?.state==='registered' && <div className="mt-3 rounded-2xl bg-slate-100 p-3 dark:bg-slate-900"><p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Números cadastrados</p>{current.masked.map((number,index)=><p key={index} className="mt-1 text-sm font-semibold">{number}</p>)}<p className="mt-2 text-xs text-slate-500">Titularidade, disponibilidade e permissões não foram confirmadas por esta consulta.</p></div>}
    {current?.state==='not-registered' && <p className="mt-3 rounded-2xl bg-slate-100 p-3 text-xs text-slate-500 dark:bg-slate-900">A ativação assistida ainda não está liberada por esta interface. Nenhuma vinculação será criada sem verificação.</p>}
    {current?.state==='unavailable' && <button type="button" onClick={()=>{setSnapshot(null);setAttempt(n=>n+1)}} className="mt-3 min-h-11 w-full rounded-xl border border-slate-300 text-sm font-semibold dark:border-slate-600">Consultar cadastro novamente</button>}
    <div className="mt-3 flex gap-2 rounded-2xl bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300"><CircleAlert size={17} className="shrink-0"/> Disponibilidade do canal não aferida. Utilize o chat no aplicativo enquanto isso.</div>
    <Link href="/data-safety" className="mt-3 flex min-h-11 items-center gap-2 text-sm font-semibold text-teal-700 dark:text-teal-300"> <ShieldCheck size={17}/> Saúde da comunicação <ChevronRight size={16} className="ml-auto"/></Link>
  </section>
}
