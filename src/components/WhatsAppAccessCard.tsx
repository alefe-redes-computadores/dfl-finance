'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { MessageCircle, ShieldCheck, ChevronRight, CircleAlert, RefreshCw, Check, Copy, ExternalLink } from 'lucide-react'
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'
import { useAuth } from '@/lib/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import { parseWhatsAppStatus,parseWhatsAppChallenge,parseSelfDeliveryChallenge,parseSelfProofInput,safeWhatsAppUrl,changeWhatsAppPermission,parseWhatsAppPermissionAck,parseRoundtripAck,normalizeEnrollmentPhone,parseEnrollmentChallenge,parseWaHistory,type WaHistoryEntry,WA_PERMISSION_BITS,type WaPermission,type WhatsAppStatus,type WhatsAppChallenge,type SelfDeliveryChallenge } from '@/lib/whatsappAccessClient'
type Snapshot={kind:'server';status:WhatsAppStatus}|{kind:'fallback';masked:string[]}|{kind:'unavailable'}
const actionClass='flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50 dark:border-slate-600'
const permissionRows:{key:WaPermission;label:string;detail:string}[]=[{key:'query',label:'Consultas financeiras',detail:'Saldos, relatórios e informações'},{key:'prepare',label:'Preparar lançamentos',detail:'Rascunhos e pendências, sem efetivar saldo'},{key:'execute',label:'Efetivar operações',detail:'Mantém confirmações e controles financeiros'},{key:'receipts',label:'Receber comprovantes',detail:'Vincular documentos ao lançamento autorizado'},{key:'audio',label:'Áudio',detail:'Transcrição prévia, quando o serviço estiver liberado'}]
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
 const [testFor,setTestFor]=useState<string|null>(null)
 const [enrollment,setEnrollment]=useState<{replaceLinkId:string|null;phone:string;consent:boolean}|null>(null)
 const [newProof,setNewProof]=useState<WhatsAppChallenge|null>(null)
 const [history,setHistory]=useState<WaHistoryEntry[]|null>(null)
 const [historyOpen,setHistoryOpen]=useState(false)
 const [permissionDraft,setPermissionDraft]=useState<{linkId:string;mask:number;revision:number}|null>(null)
 const generation=useRef(0),inFlight=useRef(false)
 const enrollmentReplacement=useRef<string|null>(null),enrollmentBaseline=useRef<string|null>(null)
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
    const snapshot=result.status
    setPermissionDraft(current=>current&&snapshot.links.some(link=>link.id===current.linkId&&link.permissions?.canManage&&link.permissions.revision===current.revision)?current:null)
    const linkIds=new Set(result.status.links.filter(link=>link.state==='legacy'&&link.canBegin).map(link=>link.id))
    setChallenge(current=>current&&linkIds.has(current.linkId)?current:null)
    if(!snapshot.pendingEnrollment)setNewProof(null)
    if(!snapshot.canEnroll||snapshot.links.some(link=>link.state==='verified'&&link.id!==enrollmentReplacement.current&&link.id!==enrollmentBaseline.current)){setNewProof(null);setEnrollment(null)}
   }else{setChallenge(null);setPermissionDraft(null);setNewProof(null);setEnrollment(null)}
  }catch{if(ticket===generation.current){setSnapshot({kind:'unavailable'});setChallenge(null);setPermissionDraft(null);setNewProof(null);setEnrollment(null)}}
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
 function openEnrollment(replaceLinkId:string|null){
  enrollmentReplacement.current=replaceLinkId
  enrollmentBaseline.current=snapshot?.kind==='server'?snapshot.status.links.find(link=>link.state==='verified')?.id??null:null
  setEnrollment({replaceLinkId,phone:'',consent:false});setNewProof(null)
 }
 useEffect(()=>{
  if(!newProof)return
  const timer=window.setTimeout(()=>{setNewProof(null);setMessage('Solicitação expirada. Atualize o vínculo antes de gerar uma nova verificação.');void refresh()},Math.max(0,newProof.expiresAt-Date.now()))
  return()=>window.clearTimeout(timer)
 },[newProof,refresh])
 async function beginEnrollment(){
  if(!owner||inFlight.current||!enrollment?.consent||snapshot?.kind!=='server'||!snapshot.status.canEnroll)return
  const phone=normalizeEnrollmentPhone(enrollment.phone);if(!phone)return
  const replaceLinkId=enrollment.replaceLinkId
  inFlight.current=true;const ticket=++generation.current;setBusy(true);setMessage('')
  try{
   const data=await requestAccess(owner,{action:'begin_enrollment',phone,replaceLinkId,consent:true})
   if(ticket!==generation.current)return
   const proof=parseEnrollmentChallenge(data);if(!proof)throw Error('invalid_enrollment_proof')
   setNewProof(proof);setEnrollment(null);setMessage('Solicitação criada. Envie o comando exclusivamente do novo número para a conversa oficial.')
  }catch{if(ticket===generation.current)setMessage('Não foi possível confirmar a solicitação. Verifique a elegibilidade e aguarde um minuto antes de tentar novamente.')}
  finally{if(ticket===generation.current){inFlight.current=false;setBusy(false)}}
 }
 async function cancelEnrollment(){
  if(!owner||inFlight.current)return
  inFlight.current=true;const ticket=++generation.current;setBusy(true);setMessage('')
  try{
   const data=await requestAccess(owner,{action:'cancel_enrollment',confirm:true})
   if(ticket!==generation.current)return
   if(!data||typeof data!=='object'||!('state' in data)||data.state!=='cancelled')throw Error('invalid_cancel_ack')
   setNewProof(null);setEnrollment(null);setMessage('Solicitação de troca ou ativação encerrada. Consulte o estado atual.')
  }catch{if(ticket===generation.current)setMessage('Não foi possível confirmar o cancelamento. A solicitação pode continuar válida até expirar.')}
  finally{if(ticket===generation.current){inFlight.current=false;setBusy(false);void refresh()}}
 }
 async function loadHistory(){
  if(!owner||inFlight.current)return
  inFlight.current=true;const ticket=++generation.current;setBusy(true);setHistoryOpen(true);setHistory(null);setMessage('')
  try{
   const entries=parseWaHistory(await requestAccess(owner,{action:'history'}))
   if(ticket!==generation.current)return
   if(!entries)throw Error('invalid_history')
   setHistory(entries)
  }catch{if(ticket===generation.current)setMessage('Não foi possível consultar o histórico de interações.')}
  finally{if(ticket===generation.current){inFlight.current=false;setBusy(false)}}
 }
 async function copyEnrollment(){
  if(!newProof||newProof.expiresAt<=Date.now())return
  try{await navigator.clipboard.writeText(newProof.command);setMessage('Comando copiado. Envie somente do número a vincular.')}
  catch{setMessage('Selecione e copie o comando exibido.')}
 }
 async function testCommunication(linkId:string){
  if(!owner||inFlight.current||testFor!==linkId||snapshot?.kind!=='server'||!snapshot.status.links.some(link=>link.id===linkId&&link.canTest))return
  inFlight.current=true;const ticket=++generation.current;setBusy(true);setMessage('')
  try{
   const data=await requestAccess(owner,{action:'test_roundtrip',linkId,consent:true})
   if(ticket!==generation.current)return
   if(!parseRoundtripAck(data))throw new Error('invalid_probe_ack')
   setMessage('Solicitação aceita pelo provedor. Confira a mensagem no WhatsApp, responda somente na conversa oficial e atualize o vínculo. O teste não cria lançamentos.')
   setTestFor(null)
  }catch{if(ticket===generation.current)setMessage('Não foi possível confirmar a solicitação de teste. Aguarde ao menos um minuto antes de tentar novamente.')}
  finally{if(ticket===generation.current){inFlight.current=false;setBusy(false)}}
 }
 async function savePermissions(){
  if(!owner||inFlight.current||!permissionDraft||snapshot?.kind!=='server')return
  const proposed=permissionDraft,link=snapshot.status.links.find(row=>row.id===proposed.linkId),authority=link?.permissions
  if(!authority?.canManage||authority.revision!==proposed.revision||authority.mask===proposed.mask)return
  inFlight.current=true;const ticket=++generation.current;setBusy(true);setMessage('')
  try{
   const data=await requestAccess(owner,{action:'set_permissions',linkId:proposed.linkId,mask:proposed.mask,expectedRevision:proposed.revision,confirm:true})
   if(ticket!==generation.current)return
   if(!parseWhatsAppPermissionAck(data,proposed.mask,proposed.revision))throw new Error('invalid_permission_ack')
   setMessage('Permissões confirmadas pelo servidor. Atualizando o estado.')
  }catch{if(ticket===generation.current)setMessage('Não foi possível confirmar as permissões. Consulte o estado atual antes de tentar novamente.')}
  finally{if(ticket===generation.current){setPermissionDraft(null);setSnapshot(null);inFlight.current=false;setBusy(false);void refresh()}}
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
 const subtitle=newProof||status?.pendingEnrollment?'Aguardando verificação':!snapshot?'Consultando vínculo…':snapshot.kind==='unavailable'?'Vínculo não aferido':snapshot.kind==='fallback'?(snapshot.masked.length?'Cadastro existente · verificação indisponível':'Ainda não ativado'):challenge?'Aguardando verificação':verified?'Titularidade verificada':status?.links.some(link=>link.state==='legacy')?'Cadastro existente':'Ainda não ativado'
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
    {link.state==='verified'&&<div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><p className="text-xs font-semibold">Comunicação de ida e volta</p><p className="text-xs leading-5 text-slate-500">{link.roundtripAt?'Última resposta verificada: '+new Date(link.roundtripAt).toLocaleString('pt-BR')+'. Não garante disponibilidade contínua.':'Entrega e resposta ainda não verificadas.'}</p>{link.canTest&&testFor!==link.id&&<button type="button" disabled={busy} className={actionClass} onClick={()=>setTestFor(link.id)}><MessageCircle size={16}/> Testar comunicação</button>}{link.canTest&&testFor===link.id&&<><p className="text-xs leading-5">Será enviada uma única mensagem ao número vinculado. Responda apenas na conversa oficial. Nenhum lançamento será criado.</p><button type="button" disabled={busy} className={primaryClass} onClick={()=>void testCommunication(link.id)}>Enviar teste</button><button type="button" className={actionClass} disabled={busy} onClick={()=>setTestFor(null)}>Cancelar</button></>}</div>}
    {status.canEnroll&&link.state!=='revoked'&&!status.pendingEnrollment&&!enrollment&&!newProof&&!challenge&&<button type="button" className={actionClass} disabled={busy} onClick={()=>openEnrollment(link.id)}>Alterar número vinculado</button>}
    {link.canRevoke&&confirmRevoke!==link.id&&<button type="button" className={actionClass} disabled={busy} onClick={()=>setConfirmRevoke(link.id)}>Gerenciar vinculação</button>}
    {link.canRevoke&&confirmRevoke===link.id&&<div className="space-y-2"><p className="text-xs leading-5">Revogar o vínculo bloqueia novas interações. Seus registros financeiros serão preservados. A alteração do número exige uma nova verificação segura.</p><button type="button" className={actionClass+' text-red-600 dark:text-red-400'} disabled={busy} onClick={()=>void mutate('revoke',link.id)}>Confirmar revogação</button><button type="button" className={actionClass} onClick={()=>setConfirmRevoke(null)}>Cancelar</button></div>}
  </div>)}
  {status&&!status.links.some(link=>link.state!=='revoked')&&(!status.canEnroll?<p className="mt-3 rounded-2xl bg-slate-100 p-3 text-xs text-slate-500 dark:bg-slate-900">A vinculação exige elegibilidade e verificação de titularidade.</p>:!status.pendingEnrollment&&!enrollment&&!newProof&&<button type="button" className={'mt-3 '+primaryClass} disabled={busy} onClick={()=>openEnrollment(null)}>Vincular novo número</button>)}
  {enrollment&&status?.canEnroll&&<div className="mt-3 space-y-3 rounded-2xl border border-emerald-500/30 p-3"><h4 className="text-sm font-semibold">{enrollment.replaceLinkId?'Alterar número':'Ativar WhatsApp'}</h4><label className="block text-xs font-semibold">Seu número de WhatsApp · BR +55<input type="tel" inputMode="tel" autoComplete="tel" value={enrollment.phone} onChange={event=>setEnrollment(current=>current?{...current,phone:event.target.value.slice(0,32)}:null)} placeholder="(00) 00000-0000" className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-transparent px-3 dark:border-slate-600"/></label><p className="text-xs leading-5 text-slate-500">{enrollment.replaceLinkId?'O vínculo atual será preservado até a confirmação do novo número.':'O acesso só será liberado após a prova de titularidade.'} O número oficial e números já vinculados não podem ser reutilizados por este fluxo.</p><label className="flex items-start gap-2 text-xs leading-5"><input type="checkbox" checked={enrollment.consent} onChange={event=>setEnrollment(current=>current?{...current,consent:event.target.checked}:null)} className="mt-1 accent-emerald-600"/>Autorizo a vinculação e o tratamento de informações pelo canal.</label><button type="button" className={primaryClass} disabled={busy||!enrollment.consent||!normalizeEnrollmentPhone(enrollment.phone)} onClick={()=>void beginEnrollment()}>Solicitar vinculação</button><button type="button" className={actionClass} disabled={busy} onClick={()=>setEnrollment(null)}>Cancelar</button></div>}
  {status?.pendingEnrollment&&!newProof&&<div className="mt-3 space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><p className="text-xs font-semibold">Solicitação pendente · {status.pendingEnrollment.masked}</p><p className="text-xs text-slate-500">Válida até {new Date(status.pendingEnrollment.expiresAt).toLocaleString('pt-BR')}. Se perdeu o comando, cancele antes de solicitar outro.</p><button type="button" className={actionClass} disabled={busy} onClick={()=>void cancelEnrollment()}>Cancelar solicitação</button></div>}
  {newProof&&<div className="mt-3 space-y-3 rounded-2xl border border-emerald-500/30 p-3"><h4 className="text-sm font-semibold">Aguardando prova do novo número</h4><p className="text-xs leading-5">Envie o comando abaixo do novo número, na conversa oficial, em até 10 minutos. Nenhuma permissão nova foi liberada até a confirmação do servidor.</p><p className="select-all break-all rounded-xl bg-slate-100 p-2 text-xs dark:bg-slate-900">{newProof.command}</p><button type="button" className={actionClass} onClick={()=>void copyEnrollment()}><Copy size={16}/>Copiar comando</button><button type="button" className={actionClass} onClick={()=>void openOfficial(newProof.officialUrl)}><ExternalLink size={16}/>Abrir conversa oficial</button><button type="button" className={actionClass} disabled={busy} onClick={()=>void cancelEnrollment()}>Cancelar solicitação</button></div>}
  {challenge&&seconds>0&&<div className="mt-3 space-y-3 rounded-2xl border border-emerald-500/30 p-3"><p className="text-sm font-semibold">Aguardando verificação</p><p className="text-xs leading-5">Expira em {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}.</p>{'method' in challenge?<><p className="text-xs leading-5">Confira a mensagem recebida no seu WhatsApp e cole o código de uso único aqui. Nunca envie esse código para outra pessoa.</p><label className="block text-xs font-semibold">Código recebido<input aria-label="Código recebido no WhatsApp" type="password" autoComplete="off" spellCheck={false} value={receivedCode} onChange={event=>setReceivedCode(event.target.value.slice(0,512))} className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-transparent px-3 dark:border-slate-600"/></label><button type="button" className={primaryClass} disabled={busy||!parseSelfProofInput(receivedCode)} onClick={()=>void mutate('confirm_self',challenge.linkId)}>Confirmar titularidade</button></>:<><p className="text-xs leading-5">O comando é de uso único. Copie e envie apenas na conversa oficial.</p><p className="select-all break-all rounded-xl bg-slate-100 p-2 text-xs dark:bg-slate-900">{challenge.command}</p><button type="button" className={actionClass} onClick={()=>void copyCommand()}><Copy size={16}/> Copiar comando</button></>}<button type="button" className={actionClass} onClick={()=>void openOfficial(challenge.officialUrl)}><ExternalLink size={16}/> Abrir conversa oficial</button></div>}
  <div className="mt-3 flex gap-2 rounded-2xl bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300"><CircleAlert size={17} className="shrink-0"/> {status?.transport==='connected'?(status.links.some(link=>link.roundtripAt)?'Conexão com a instância oficial confirmada. Consulte acima a última resposta verificada.':'Conexão com a instância oficial confirmada. Entrega de mensagens ainda não aferida.'):status?.transport==='disconnected'?'Instância oficial temporariamente desconectada. Utilize o chat no aplicativo.':status?.transport==='mismatch'?'Identidade da instância não corresponde à configuração oficial. Ativação bloqueada.':'Disponibilidade do canal não aferida. Utilize o chat no aplicativo enquanto isso.'}</div>
  <button type="button" disabled={!owner||busy} onClick={()=>void refresh()} className={'mt-3 '+actionClass}><RefreshCw size={16} className={busy?'animate-spin':''}/>{busy?'Consultando serviço…':'Atualizar vínculo'}</button>
  <details className="group mt-3 rounded-2xl border border-slate-200 bg-slate-100 p-3 dark:border-slate-700 dark:bg-slate-900">
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl text-sm font-semibold [&::-webkit-details-marker]:hidden"><ShieldCheck size={18} className="shrink-0 text-teal-600 dark:text-teal-300"/><span className="flex-1">Autorizações do canal{permissionDraft&&<span className="block text-[11px] font-normal text-amber-700 dark:text-amber-300">Alterações não salvas</span>}</span><ChevronRight size={16} className="transition-transform group-open:rotate-90"/></summary>
    <div className="mt-2 space-y-3">
  {status?.links.some(link=>link.state==='verified'&&link.permissions)?status.links.filter(link=>link.state==='verified'&&link.permissions).map(link=>{
    const authority=link.permissions!
    const edit=permissionDraft?.linkId===link.id&&permissionDraft.revision===authority.revision?permissionDraft:null
    const mask=edit?.mask??authority.mask
    return <div key={link.id} className="space-y-2"><p className="text-xs font-semibold">{link.masked} · {edit?'Proposta não salva':'Permissões do servidor'}</p>
    {permissionRows.map(row=>{
     const checked=!!(mask&WA_PERMISSION_BITS[row.key]),next=changeWhatsAppPermission(mask,row.key,!checked)
     return <div key={row.key} className="flex min-h-12 items-center justify-between gap-3 border-b border-slate-200/70 pb-2 last:border-0 dark:border-slate-700/70"><div className="min-w-0 flex-1"><p className="text-xs font-semibold">{row.label}</p><p className="mt-0.5 text-[11px] leading-4 text-slate-500">{row.detail}</p>{row.key==='audio'&&checked&&!authority.audioAvailable&&<p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">Autorizado · serviço ainda indisponível</p>}</div><button type="button" role="switch" aria-label={row.label+' '+link.masked} aria-checked={checked} disabled={busy||!authority.canManage||next===null||(!checked&&!(WA_PERMISSION_BITS[row.key]&(authority.ceiling??31)))||!!(permissionDraft&&permissionDraft.linkId!==link.id)} onClick={()=>{if(next!==null)setPermissionDraft(next===authority.mask?null:{linkId:link.id,mask:next,revision:authority.revision})}} className={'relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-45 '+(checked?'bg-emerald-600':'bg-slate-300 dark:bg-slate-600')}><span className={'absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform '+(checked?'translate-x-6':'translate-x-1')} style={{left:0}}/></button></div>
    })}
    <p className="text-[11px] leading-5 text-slate-500">Preparar exige consultas; efetivar e anexar comprovantes exigem preparação. Desativar uma autorização também desativa as dependentes. Áudio depende da disponibilidade do serviço. {authority.ceiling===3?'Esta conta está na etapa de consultas e preparação; as demais operações exigem liberação assistida.':''}</p>
    {edit&&<div className="space-y-2"><p role="status" className="text-xs text-amber-700 dark:text-amber-300">As alterações ainda não foram aplicadas ao servidor.</p><button type="button" className={primaryClass} disabled={busy} onClick={()=>void savePermissions()}>Salvar permissões</button><button type="button" className={actionClass} disabled={busy} onClick={()=>setPermissionDraft(null)}>Descartar proposta</button></div>}
    </div>
  }):<>{permissionRows.map(row=><div key={row.key} className="flex min-h-9 flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs"><span>{row.label}</span><span className="text-slate-500 dark:text-slate-400">Não aferida</span></div>)}<p className="text-[11px] leading-5 text-slate-500">As permissões só podem ser gerenciadas após a verificação do vínculo e a confirmação da autoridade pelo servidor.</p></>}
    </div>
  </details>
  <button type="button" disabled={busy||!owner} onClick={()=>historyOpen?setHistoryOpen(false):void loadHistory()} className={'mt-3 '+actionClass}>{historyOpen?'Ocultar histórico':'Histórico de interações'}</button>
  {historyOpen&&<div className="mt-3 space-y-2 rounded-2xl bg-slate-100 p-3 dark:bg-slate-900"><h4 className="text-xs font-semibold">Últimas 30 interações</h4>{history===null?<p className="text-xs text-slate-500">{busy?'Consultando…':'Histórico não confirmado'}</p>:history.length===0?<p className="text-xs text-slate-500">Nenhuma interação registrada.</p>:history.map(entry=><div key={entry.id} className="flex items-center justify-between gap-2 border-b border-slate-200 py-2 text-xs last:border-0 dark:border-slate-700"><div><p className="font-semibold">{{text:'Mensagem',image:'Imagem',document:'Documento',audio:'Áudio',other:'Interação'}[entry.type]}</p><p className="text-slate-500">{new Date(entry.createdAt).toLocaleString('pt-BR')}</p></div><span className="text-slate-500">{{processing:'Processando',extracted:'Processada',inserted:'Registrada',ignored:'Ignorada',error:'Falha',other:'Não classificada'}[entry.status]}</span></div>)}<button type="button" className={actionClass} disabled={busy} onClick={()=>void loadHistory()}>Atualizar histórico</button><p className="text-[11px] text-slate-500">Histórico da sua conta, sem exibir números completos ou conteúdo de mensagens.</p></div>}
  {message&&<p role="status" className="mt-3 flex items-start gap-2 text-xs leading-5 text-slate-600 dark:text-slate-300"><Check size={16} className="shrink-0"/>{message}</p>}
  <Link href="/data-safety" className="mt-3 flex min-h-11 items-center gap-2 text-sm font-semibold text-teal-700 dark:text-teal-300"><ShieldCheck size={17}/> Saúde da comunicação <ChevronRight size={16} className="ml-auto"/></Link>
 </section>
}
