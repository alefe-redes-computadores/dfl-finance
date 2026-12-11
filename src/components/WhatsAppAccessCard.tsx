'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { MessageCircle, ShieldCheck, ChevronRight, CircleAlert, RefreshCw, Check, Copy, ExternalLink } from 'lucide-react'
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'
import { useAuth } from '@/lib/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import { parseWhatsAppStatus,parseWhatsAppChallenge,parseSelfDeliveryChallenge,parseSelfProofInput,safeWhatsAppUrl,type WhatsAppStatus,type WhatsAppChallenge,type SelfDeliveryChallenge } from '@/lib/whatsappAccessClient'
type Snapshot={kind:'server';status:WhatsAppStatus}|{kind:'fallback';masked:string[]}|{kind:'unavailable'}
const actionClass='flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50 dark:border-slate-600'
const primaryClass='flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-50'
function maskPhone(value:unknown){
 const digits=typeof value==='string'&&/^\+?[\d\s()-]+$/.test(value)?value.replace(/\D/g,''):''
 return digits.length>=10&&digits.length<=15?'••••-'+digits.slice(-4):'Número protegido'
}
async function requestAccess(owner:string,body:Record<string,unknown>){
 const {data:{session}}=await supabase.auth.getSession()
 if(!session?.access_token||session.user.id!==owner)throw new Error('session_changed')
 const {data,error}=await supabase.functions.invoke('whatsapp-access',{body,headers:{Authorization:'Bearer '+session.access_token}})
 if(error)throw new Error('service_unavailable')
 return data as unknown
}
export default function WhatsAppAccessCard(){
 const {user}=useAuth()
 return <ScopedWhatsAppAccessCard key={user?.id||'anonymous'}/>
}
function ScopedWhatsAppAccessCard(){
 const {user}=useAuth(),owner=user?.id
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null)
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('')
 const [consentFor,setConsentFor]=useState<string|null>(null),[consent,setConsent]=useState(false)
 const [confirmRevoke,setConfirmRevoke]=useState<string|null>(null)
 const [challenge,setChallenge]=useState<((WhatsAppChallenge|SelfDeliveryChallenge)&{linkId:string})|null>(null)
 const [receivedCode,setReceivedCode]=useState('')
 const [seconds,setSeconds]=useState(0)
 const generation=useRef(0),inFlight=useRef(false)
 const refresh=useCallback(async()=>{
  if(!owner||inFlight.current)return
  inFlight.current=true;const ticket=++generation.current;setBusy(true)
  try{
   let result:Snapshot
   try{
    const status=parseWhatsAppStatus(await requestAccess(owner,{action:'status'}))
    if(!status)throw new Error('invalid_status')
    result={kind:'server',status}
   }catch{
    const {data,error}=await supabase.from('user_phones').select('phone').eq('user_id',owner)
    result=error||!Array.isArray(data)?{kind:'unavailable'}:{kind:'fallback',masked:data.map(row=>maskPhone(row.phone))}
   }
   if(ticket!==generation.current)return
   setSnapshot(result)
   if(result.kind==='server'){
    const linkIds=new Set(result.status.links.filter(link=>link.state==='legacy'&&link.canBegin).map(link=>link.id))
    setChallenge(current=>current&&linkIds.has(current.linkId)?current:null)
   }else setChallenge(null)
  }catch{if(ticket===generation.current){setSnapshot({kind:'unavailable'});setChallenge(null)}}
  finally{if(ticket===generation.current){inFlight.current=false;setBusy(false)}}
 },[owner])
 const invalidateRequests=useCallback(()=>{generation.current++;inFlight.current=false},[])
 useEffect(()=>{void refresh();return invalidateRequests},[refresh,invalidateRequests])
 useEffect(()=>{
  if(!challenge)return
  const tick=()=>{const remaining=Math.max(0,Math.ceil((challenge.expiresAt-Date.now())/1000));setSeconds(remaining);if(!remaining){setChallenge(null);setReceivedCode('')}}
  tick();const timer=window.setInterval(tick,1000);return()=>window.clearInterval(timer)
 },[challenge])
 async function mutate(action:'begin'|'revoke'|'confirm_self',linkId:string){
  if(!owner||inFlight.current)return
  const code=action==='confirm_self'?parseSelfProofInput(receivedCode):null
  if(action==='confirm_self'&&(!code||!challenge||!('method' in challenge)||challenge.linkId!==linkId||challenge.expiresAt<=Date.now()))return
  inFlight.current=true;const ticket=++generation.current;setBusy(true);setMessage('')
  try{
   const data=await requestAccess(owner,action==='begin'?{action,linkId,consent:true}:action==='confirm_self'?{action,linkId,code}:{action,linkId,confirm:true})
   if(ticket!==generation.current)return
   if(action==='begin'){
    const proof=parseSelfDeliveryChallenge(data)??parseWhatsAppChallenge(data)
    if(!proof)throw new Error('invalid_proof')
    setReceivedCode('');setChallenge({...proof,linkId});setSeconds(Math.ceil((proof.expiresAt-Date.now())/1000));setConsentFor(null);setConsent(false)
    setMessage('method' in proof?'Solicitação aceita pelo provedor. Confira a mensagem recebida no seu WhatsApp e cole o código aqui.':'Solicitação criada. Envie o comando somente na conversa oficial e depois atualize o vínculo.')
   }else if(action==='confirm_self'){
    if(!data||typeof data!=='object'||!('state' in data)||data.state!=='verified')throw new Error('invalid_ack')
    setChallenge(null);setReceivedCode('');setSnapshot(null);setMessage('Titularidade confirmada pelo servidor. Atualizando o vínculo.')
   }else{
    if(!data||typeof data!=='object'||!('state' in data)||data.state!=='revoked')throw new Error('invalid_ack')
    setChallenge(null);setReceivedCode('');setConfirmRevoke(null);setSnapshot(null);setMessage('Revogação confirmada pelo servidor. Atualizando o vínculo.')
   }
  }catch{if(ticket===generation.current)setMessage('Não foi possível confirmar a solicitação. Consulte novamente o vínculo antes de tentar.')}
  finally{if(ticket===generation.current){inFlight.current=false;setBusy(false);if(action==='revoke'||action==='confirm_self')void refresh()}}
 }
 async function openOfficial(url:unknown){
  const safe=safeWhatsAppUrl(url);if(!safe)return
  try{if(Capacitor.isNativePlatform())await Browser.open({url:safe});else window.open(safe,'_blank','noopener,noreferrer')}
  catch{setMessage('Não foi possível abrir a conversa oficial.')}
 }
 async function copyCommand(){
  if(!challenge||!('command' in challenge)||challenge.expiresAt<=Date.now())return
  try{await navigator.clipboard.writeText(challenge.command);setMessage('Comando copiado. Cole apenas na conversa oficial.')}
  catch{setMessage('Selecione e copie o comando exibido.')}
 }
 const status=snapshot?.kind==='server'?snapshot.status:null
 const verified=status?.links.some(link=>link.state==='verified')
 const subtitle=!snapshot?'Consultando vínculo…':snapshot.kind==='unavailable'?'Vínculo não aferido':snapshot.kind==='fallback'?(snapshot.masked.length?'Cadastro existente · verificação indisponível':'Ainda não ativado'):challenge?'Aguardando verificação':verified?'Titularidade verificada':status?.links.some(link=>link.state==='legacy')?'Cadastro existente':'Ainda não ativado'
 return <section aria-label="Acesso ao assistente WhatsApp" aria-busy={busy} className="rounded-[24px] border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800">
  <div className="flex items-start gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] bg-emerald-500/10 text-emerald-600"><MessageCircle size={24}/></span><div className="min-w-0 flex-1"><h3 className="text-base font-bold text-slate-900 dark:text-white">Finance no WhatsApp</h3><p role="status" className="mt-1 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p></div></div>
  <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">Leve o Assistente Financeiro para o WhatsApp, mantendo sua conta e suas autorizações. Vínculo, disponibilidade e permissões são verificados separadamente.</p>
  {snapshot?.kind==='fallback'&&snapshot.masked.length>0&&<div className="mt-3 rounded-2xl bg-slate-100 p-3 dark:bg-slate-900"><p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Números cadastrados</p>{snapshot.masked.map((number,index)=><p key={index} className="mt-1 text-sm font-semibold">{number}</p>)}<p className="mt-2 text-xs text-slate-500">O serviço de gerenciamento ainda não foi confirmado. O cadastro não comprova titularidade.</p></div>}
  {status?.links.map(link=><div key={link.id} className="mt-3 space-y-3 rounded-2xl bg-slate-100 p-3 dark:bg-slate-900">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{link.masked}</p><span className={'text-xs font-semibold '+(link.state==='verified'?'text-emerald-700 dark:text-emerald-300':'text-slate-500 dark:text-slate-400')}>{link.state==='verified'?'Identidade verificada':link.state==='revoked'?'Vínculo revogado':'Verificação necessária'}</span></div>
    {link.verificationBlocked&&<p className="text-xs leading-5 text-amber-700 dark:text-amber-300">Este número coincide com a linha oficial. A conversa consigo mesmo exige uma prova independente; a ativação não está disponível por este método.</p>}
    {link.canBegin&&!challenge&&consentFor!==link.id&&<button type="button" disabled={busy} className={primaryClass} onClick={()=>{setConsentFor(link.id);setConsent(false)}}><ShieldCheck size={17}/> Ativar assistente</button>}
    {link.canBegin&&consentFor===link.id&&<div className="space-y-3"><p className="text-sm font-semibold">Vinculação protegida</p><p className="text-xs leading-5 text-slate-500 dark:text-slate-400">{link.proofMethod==='self_delivery'?'Enviaremos uma prova de uso único ao WhatsApp cadastrado. Você deverá confirmá-la aqui no aplicativo.':'Confirme que você controla o número cadastrado.'} A verificação não concede novas permissões financeiras.</p><label className="flex items-start gap-3 text-xs leading-5"><input type="checkbox" checked={consent} onChange={event=>setConsent(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-emerald-600"/> Autorizo a vinculação deste WhatsApp à minha conta Finance e estou ciente do tratamento das informações nesse canal.</label><button type="button" className={primaryClass} disabled={busy||!consent} onClick={()=>void mutate('begin',link.id)}>Solicitar vinculação</button><button type="button" className={actionClass} onClick={()=>{setConsentFor(null);setConsent(false)}}>Cancelar</button></div>}
    {link.state==='verified'&&status.officialUrl&&<button type="button" className={primaryClass} disabled={busy} onClick={()=>void openOfficial(status.officialUrl)}><ExternalLink size={16}/> Abrir conversa no WhatsApp</button>}
    {link.canRevoke&&confirmRevoke!==link.id&&<button type="button" className={actionClass} disabled={busy} onClick={()=>setConfirmRevoke(link.id)}>Gerenciar vinculação</button>}
    {link.canRevoke&&confirmRevoke===link.id&&<div className="space-y-2"><p className="text-xs leading-5">Revogar o vínculo bloqueia novas interações. Seus registros financeiros serão preservados. A alteração do número exige uma nova verificação segura.</p><button type="button" className={actionClass+' text-red-600 dark:text-red-400'} disabled={busy} onClick={()=>void mutate('revoke',link.id)}>Confirmar revogação</button><button type="button" className={actionClass} onClick={()=>setConfirmRevoke(null)}>Cancelar</button></div>}
  </div>)}
  {status&&status.links.length===0&&<p className="mt-3 rounded-2xl bg-slate-100 p-3 text-xs text-slate-500 dark:bg-slate-900">Novos números ainda não estão liberados. A vinculação exige verificação de titularidade.</p>}
  {challenge&&seconds>0&&<div className="mt-3 space-y-3 rounded-2xl border border-emerald-500/30 p-3"><p className="text-sm font-semibold">Aguardando verificação</p><p className="text-xs leading-5">Expira em {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}.</p>{'method' in challenge?<><p className="text-xs leading-5">Confira a mensagem recebida no seu WhatsApp e cole o código de uso único aqui. Nunca envie esse código para outra pessoa.</p><label className="block text-xs font-semibold">Código recebido<input aria-label="Código recebido no WhatsApp" type="password" autoComplete="off" spellCheck={false} value={receivedCode} onChange={event=>setReceivedCode(event.target.value.slice(0,512))} className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-transparent px-3 dark:border-slate-600"/></label><button type="button" className={primaryClass} disabled={busy||!parseSelfProofInput(receivedCode)} onClick={()=>void mutate('confirm_self',challenge.linkId)}>Confirmar titularidade</button></>:<><p className="text-xs leading-5">O comando é de uso único. Copie e envie apenas na conversa oficial.</p><p className="select-all break-all rounded-xl bg-slate-100 p-2 text-xs dark:bg-slate-900">{challenge.command}</p><button type="button" className={actionClass} onClick={()=>void copyCommand()}><Copy size={16}/> Copiar comando</button></>}<button type="button" className={actionClass} onClick={()=>void openOfficial(challenge.officialUrl)}><ExternalLink size={16}/> Abrir conversa oficial</button></div>}
  <div className="mt-3 space-y-2 rounded-2xl bg-slate-100 p-3 dark:bg-slate-900"><h4 className="text-xs font-bold">Autorizações do canal</h4>{['Consultas financeiras','Preparar lançamentos','Efetivar operações','Receber comprovantes','Áudio'].map(label=><div key={label} className="flex min-h-9 flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs"><span>{label}</span><span className="text-slate-500 dark:text-slate-400">Não aferida</span></div>)}<p className="text-[11px] leading-5 text-slate-500">Nenhuma permissão adicional é concedida pela confirmação do vínculo. As autorizações ainda não podem ser alteradas por este painel.</p></div>
  {message&&<p role="status" className="mt-3 flex items-start gap-2 text-xs leading-5 text-slate-600 dark:text-slate-300"><Check size={16} className="shrink-0"/>{message}</p>}
  <button type="button" disabled={!owner||busy} onClick={()=>void refresh()} className={'mt-3 '+actionClass}><RefreshCw size={16} className={busy?'animate-spin':''}/>{busy?'Consultando serviço…':'Atualizar vínculo'}</button>
  <div className="mt-3 flex gap-2 rounded-2xl bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300"><CircleAlert size={17} className="shrink-0"/> {status?.transport==='connected'?'Conexão com a instância oficial confirmada. Entrega de mensagens ainda não aferida.':status?.transport==='disconnected'?'Instância oficial temporariamente desconectada. Utilize o chat no aplicativo.':status?.transport==='mismatch'?'Identidade da instância não corresponde à configuração oficial. Ativação bloqueada.':'Disponibilidade do canal não aferida. Utilize o chat no aplicativo enquanto isso.'}</div>
  <Link href="/data-safety" className="mt-3 flex min-h-11 items-center gap-2 text-sm font-semibold text-teal-700 dark:text-teal-300"><ShieldCheck size={17}/> Saúde da comunicação <ChevronRight size={16} className="ml-auto"/></Link>
 </section>
}
