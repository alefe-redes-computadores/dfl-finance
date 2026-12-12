/** FIN-W02: proof for an existing enrollment, not permission to move money.
 * No fallback from a failed authority lookup. No inference from provider alias. */
export function canonicalPilotPhone(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const phone = value.trim().replace(/^\+/, '')
  return /^[1-9][0-9]{9,14}$/.test(phone) ? phone : null
}
export function proofSender(jid: unknown, fromMe: unknown): string | null {
  if (fromMe !== false || typeof jid !== 'string') return null
  const match = /^([1-9][0-9]{9,14})@s\.whatsapp\.net$/.exec(jid)
  return match?.[1] ?? null
}
export function isPilotProof(text: string): boolean {
  return /^\/?vincular(?:\s|$)/i.test(text.trim())
}
export function proofToken(text: string): string | null {
  return /^\/vincular ([0-9a-f]{64})$/.exec(text.trim())?.[1] ?? null
}
export function pilotEnabled(value: unknown): boolean {
  return value === 'owner-pilot-v1'
}
export function canEnterExistingBot(state: unknown): boolean {
  return state === 'legacy' || state === 'verified'
}
export function newProofToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('')
}
export async function proofDigest(token: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

/** Only the configured pilot owner and distinct direct PN can request proof. */
export function pilotOwner(value:unknown):string|null {
  return typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)?value.toLowerCase():null
}
export function proofInstanceMatches(actual:unknown,expected:unknown):boolean {
  return typeof expected==='string'&&expected.length>0&&typeof actual==='string'&&actual===expected
}
export function directProofEligible(owner:unknown,configuredOwner:unknown,phone:unknown,official:unknown):boolean {
  const wanted=pilotOwner(configuredOwner), actual=pilotOwner(owner), source=canonicalPilotPhone(phone), target=canonicalPilotPhone(official)
  return !!wanted&&actual===wanted&&!!source&&!!target&&source!==target
}


// Read-only provider evidence. Connection is not proof of message delivery or user consent.
// Do not return provider payload, account identifiers, tokens, or arbitrary error text.
export type ProviderTransport = 'connected'|'disconnected'|'mismatch'|'unverified'
type ProviderConfig={url:unknown;key:unknown;instance:unknown;official:unknown}
function asRecord(value:unknown):Record<string,unknown>|null {
 return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null
}
export function providerIdentity(payload:unknown,instance:string,official:string):boolean {
 const jid=official+'@s.whatsapp.net'
 if(!canonicalPilotPhone(official)||canonicalPilotPhone(official)!==official||!instance)return false
 // v2: a unique row with the exact configured instance and owner JID.
 if(Array.isArray(payload)){
  if(payload.length!==1)return false
  const row=asRecord(payload[0]);if(!row||row.instance!==undefined)return false
  if((row.name??row.instanceName)!==instance||(row.name!==undefined&&row.name!==instance)||(row.instanceName!==undefined&&row.instanceName!==instance))return false
  return row.ownerJid===jid&&(row.owner===undefined||row.owner===jid)
 }
 // v1.7: fetchInstances(instanceName=...) returns {instance:{instanceName,owner,status,...}}.
 // Accept only the observed envelope. Reject mixed/conflicting identities, LIDs and aliases.
 const envelope=asRecord(payload),row=asRecord(envelope?.instance)
 if(!envelope||!row||envelope.name!==undefined||envelope.instanceName!==undefined||envelope.owner!==undefined||envelope.ownerJid!==undefined)return false
 return row.instanceName===instance&&row.owner===jid&&
  (row.name===undefined||row.name===instance)&&(row.ownerJid===undefined||row.ownerJid===jid)
}
async function limitedProviderJson(response:Response):Promise<unknown>{
 if(!response.ok||!response.body)throw Error('provider_response')
 const reader=response.body.getReader();const chunks:Uint8Array[]=[];let total=0
 try{for(;;){const part=await reader.read();if(part.done)break;total+=part.value.length;if(total>65536)throw Error('provider_size');chunks.push(part.value)}}
 finally{await reader.cancel().catch(()=>{})}
 const bytes=new Uint8Array(total);let offset=0
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
 return JSON.parse(new TextDecoder().decode(bytes))
}
export async function readProviderTransport(config:ProviderConfig,fetcher:typeof fetch=fetch):Promise<ProviderTransport>{
 const {url,key,instance}=config,official=canonicalPilotPhone(config.official)
 if(typeof url!=='string'||typeof key!=='string'||!key||typeof instance!=='string'||!instance||instance.length>128||!official)return 'unverified'
 let base:URL
 try{base=new URL(url)}catch{return 'unverified'}
 if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash)return 'unverified'
 const root=base.href.replace(/\/+$/,'')
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4500)
 try{
  const init:RequestInit={method:'GET',headers:{apikey:key,Accept:'application/json'},redirect:'error',signal:controller.signal,cache:'no-store'}
  const identity=await limitedProviderJson(await fetcher(root+'/instance/fetchInstances?instanceName='+encodeURIComponent(instance),init))
  if(!providerIdentity(identity,instance,official))return 'mismatch'
  const payload=asRecord(await limitedProviderJson(await fetcher(root+'/instance/connectionState/'+encodeURIComponent(instance),init)))
  const state=asRecord(payload?.instance)
  if(!state||state.instanceName!==instance)return 'mismatch'
  if(state.state==='open')return 'connected'
  return state.state==='close'||state.state==='connecting'?'disconnected':'unverified'
 }catch{return 'unverified'}finally{clearTimeout(timer)}
}


/** Independent proof from a server-originated secret delivered only to the enrolled PN. */
export function selfProofEligible(owner:unknown,configuredOwner:unknown,phone:unknown,official:unknown,flag:unknown):boolean {
 const a=pilotOwner(owner),b=pilotOwner(configuredOwner),n=canonicalPilotPhone(phone),o=canonicalPilotPhone(official)
 return flag==='delivery-v1'&&!!a&&a===b&&!!n&&n===o
}
export async function selfProofDigest(token:string):Promise<string>{
 return proofDigest('self-delivery-v1:'+token)
}
/** Single proof transport contract: preserve the deployed sender's nested body by default.
 * Explicit v2 selection is allowed only after provider verification. Never retry another format
 * automatically: an ambiguous HTTP result can mean the original message was already delivered. */
export function proofSendFormat(format:unknown):'v1'|'v2'|null {
 return format===undefined||format==='v1'?'v1':format==='v2'?'v2':null
}
async function sendProofText(config:ProviderConfig,recipient:unknown,text:string,format:unknown,fetcher:typeof fetch):Promise<boolean>{
 const {url,key,instance}=config,phone=canonicalPilotPhone(recipient),official=canonicalPilotPhone(config.official),selected=proofSendFormat(format)
 if(typeof url!=='string'||typeof key!=='string'||!key||typeof instance!=='string'||!instance||instance.length>128||!phone||!official||!selected)return false
 let base:URL
 try{base=new URL(url)}catch{return false}
 if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash)return false
 const body=selected==='v2'?{number:phone,text}:{number:phone,textMessage:{text}}
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000)
 try{
  const response=await fetcher(base.href.replace(/\/+$/,'')+'/message/sendText/'+encodeURIComponent(instance),{
   method:'POST',headers:{apikey:key,'Content-Type':'application/json',Accept:'application/json'},redirect:'error',signal:controller.signal,cache:'no-store',body:JSON.stringify(body)
  })
  const payload=asRecord(await limitedProviderJson(response)),message=asRecord(payload?.key)
  return !!message&&message.fromMe===true&&message.remoteJid===phone+'@s.whatsapp.net'&&typeof message.id==='string'&&message.id.length>0&&message.id.length<=256&&payload?.status!=='ERROR'
 }catch{return false}finally{clearTimeout(timer)}
}
export async function sendSelfProof(config:ProviderConfig,token:string,format:unknown,fetcher:typeof fetch=fetch):Promise<boolean>{
 const official=canonicalPilotPhone(config.official)
 if(!official||!proofToken('/vincular '+token))return false
 // Reserved prefix intercepts all echoes before audit and finance dispatch.
 return sendProofText(config,official,'/vincular '+token+'\n\nDFL Finance: copie somente o código para a tela de vinculação no aplicativo. Não compartilhe. Expira em 10 minutos.',format,fetcher)
}


/** FIN-W03: stored capability policy. Existing legacy access is unchanged; verified
 * enrollments fail closed when the authoritative mask is absent or malformed. */
export const WA_CAPABILITY={query:1,prepare:2,execute:4,receipts:8,audio:16} as const
export type WaCapability=keyof typeof WA_CAPABILITY
export function validWaMask(value:unknown):value is number {
 return typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=31&&
  (!(value&14)||!!(value&1))&&(!(value&12)||!!(value&2))
}
export function waAllows(link:{wa_access_state?:unknown;wa_capability_mask?:unknown},cap:WaCapability):boolean{
 if(link.wa_access_state==='legacy')return true
 return link.wa_access_state==='verified'&&validWaMask(link.wa_capability_mask)&&!!(link.wa_capability_mask&WA_CAPABILITY[cap])
}
export function waFullText(link:{wa_access_state?:unknown;wa_capability_mask?:unknown}):boolean{
 return waAllows(link,'query')&&waAllows(link,'prepare')&&waAllows(link,'execute')
}
// Explicit conversational-state classification. Unknown states fail closed in a restricted profile.
// Execution means finalization or mutation of records other than a pending income/expense proposal.
const WA_QUERY_STEPS=new Set(['HELP_MENU','SALDO_CTX','RESUMO_CTX','PENDING_PICK','PENDING_CONFIRM','TX_SETTLE','DEBT_PAY_PICK','SUB_PICK'])
const WA_PREPARE_STEPS=new Set(['TX_AMOUNT','TX_CONFIRM','TX_CORRECT','TX_CTX','TX_ACC','TX_CAT','TX_CAT_ALL','PENDING_EDIT','TR_CTX','TR_FROM','TR_TO','DEBT_DUE_PICK','DEBT_ACTION','DEBT_PAY_AMOUNT','DEBT_PAY_ACC','SUB_NAME','SUB_AMOUNT','SUB_DAY','SUB_CTX','DEBT_NAME','DEBT_AMOUNT','DEBT_DUE','DEBT_CTX','CAT_NAME','CAT_TYPE'])
const WA_EXECUTE_STEPS=new Set(['TR_CONFIRM','DEBT_DUE_CONFIRM','DEBT_EDIT_NAME','DEBT_EDIT_TOTAL','DEBT_EDIT_DUE','DEBT_PAY_CONFIRM','SUB_ACTION','SUB_EDIT_AMOUNT','SUB_EDIT_DAY','SUB_CANCEL','SUB_ACC','DEBT_CONFIRM','CAT_CTX'])
export function waSessionCapability(step:unknown):WaCapability|null{
 if(typeof step!=='string')return null
 return WA_QUERY_STEPS.has(step)?'query':WA_PREPARE_STEPS.has(step)?'prepare':WA_EXECUTE_STEPS.has(step)?'execute':null
}


/** FIN-W01 real bidirectional proof, independent of financial authorization. */
export function roundtripToken(text:string):string|null {
 return /^\/teste-finance ([0-9a-f]{64})$/.exec(text.trim())?.[1]??null
}
export function isRoundtripProof(text:string):boolean{
 return /^\/?teste-finance(?:\s|$)/i.test(text.trim())
}
export async function roundtripDigest(token:string):Promise<string>{
 return proofDigest('wa-roundtrip-v1:'+token)
}
export function roundtripSender(jid:unknown,fromMe:unknown,official:unknown):string|null{
 const target=canonicalPilotPhone(official)
 if(!target||typeof jid!=='string')return null
 const matched=/^([1-9][0-9]{9,14})@s\.whatsapp\.net$/.exec(jid)?.[1]
 if(!matched)return null
 return matched===target?(fromMe===true?matched:null):(fromMe===false?matched:null)
}
export async function sendRoundtripProof(config:ProviderConfig,recipient:unknown,token:string,format:unknown,fetcher:typeof fetch=fetch):Promise<boolean>{
 if(!roundtripToken('/teste-finance '+token))return false
 // The outbound message is NOT a proof command. Only a deliberate reply can consume it.
 const message='DFL Finance — teste de comunicação sem movimentação financeira.\nResponda nesta conversa com /teste-finance '+token+'\nCódigo de uso único, válido por 10 minutos.'
 return sendProofText(config,recipient,message,format,fetcher)
}


/** FIN-W04 explicitly authorized stage; no public rollout or automatic enrollment. */
export function enrollmentOwners(stage:unknown,primary:unknown,allowlist:unknown):string[]{
 const owner=pilotOwner(primary)
 if((stage!=='authorized-v1'&&stage!=='assisted-v1')||!owner)return []
 if(allowlist===undefined||allowlist==='')return [owner]
 if(typeof allowlist!=='string'||allowlist.length>800)return []
 const entries=allowlist.split(',').map(x=>pilotOwner(x.trim()))
 if(entries.length>20||entries.some(x=>!x))return []
 return [...new Set([owner,...entries as string[]])]
}
export function enrollmentPhone(value:unknown):string|null{
 if(typeof value!=='string'||value.length>32||!/^\+?[\d ()-]+$/.test(value))return null
 const digits=value.replace(/\D/g,'')
 if(value.startsWith('+')&&(!digits.startsWith('55')||digits.length<12))return null
 const full=digits.length===10||digits.length===11?'55'+digits:digits
 return /^55[1-9][0-9][0-9]{8,9}$/.test(full)?full:null
}
export function enrollmentToken(text:string):string|null{
 return /^\/ativar-finance ([0-9a-f]{64})$/.exec(text.trim())?.[1]??null
}
export function isEnrollmentProof(text:string):boolean{
 return /^\/?ativar-finance(?:\s|$)/i.test(text.trim())
}
export async function enrollmentDigest(token:string):Promise<string>{
 return proofDigest('wa-enrollment-v1:'+token)
}

/** Stage 2 limits new users to query/prepare; Stage 3 explicitly permits the full
 * permission panel for the same bounded, authorized allowlist, never a public rollout. */
export function enrollmentCeiling(stage:unknown,owner:unknown,primary:unknown):3|31{
 return pilotOwner(owner)===pilotOwner(primary)&&!!pilotOwner(primary)||stage==='assisted-v1'?31:3
}

/** Prefer the dedicated Finance ingress; never retry a failed request on the legacy origin. */
export function financeEvolutionUrl(dedicated: string | undefined, legacy: string | undefined): string | undefined {
 return dedicated === undefined ? legacy : dedicated
}

/** Keep dedicated URL and key paired. Partial configuration fails closed; no legacy retry. */
export function financeEvolutionKey(dedicatedUrl: string | undefined, dedicatedKey: string | undefined, legacyKey: string | undefined): string | undefined {
 if(dedicatedUrl===undefined&&dedicatedKey===undefined)return legacyKey
 if(!dedicatedUrl||!dedicatedKey)return undefined
 try{const url=new URL(dedicatedUrl);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)return undefined}catch{return undefined}
 return dedicatedKey
}
