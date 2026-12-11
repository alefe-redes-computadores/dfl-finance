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
 if(!Array.isArray(payload)||payload.length!==1)return false
 const row=asRecord(payload[0]);if(!row)return false
 // Evolution v2 uses name/ownerJid; the explicit instanceName variant is accepted
 // only if there is no conflicting identity. Aliases/LIDs are not phone proof.
 if((row.name??row.instanceName)!==instance||(row.name!==undefined&&row.name!==instance)||(row.instanceName!==undefined&&row.instanceName!==instance))return false
 return row.ownerJid===official+'@s.whatsapp.net'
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
export async function sendSelfProof(config:ProviderConfig,token:string,fetcher:typeof fetch=fetch):Promise<boolean>{
 const {url,key,instance}=config,official=canonicalPilotPhone(config.official)
 if(typeof url!=='string'||typeof key!=='string'||!key||typeof instance!=='string'||!instance||instance.length>128||!official||!proofToken('/vincular '+token))return false
 let base:URL
 try{base=new URL(url)}catch{return false}
 if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash)return false
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000)
 try{
  // Reserved prefix intercepts all echoes before audit and finance dispatch.
  const response=await fetcher(base.href.replace(/\/+$/,'')+'/message/sendText/'+encodeURIComponent(instance),{
   method:'POST',headers:{apikey:key,'Content-Type':'application/json',Accept:'application/json'},redirect:'error',signal:controller.signal,cache:'no-store',
   body:JSON.stringify({number:official,text:'/vincular '+token+'\n\nDFL Finance: copie somente o código para a tela de vinculação no aplicativo. Não compartilhe. Expira em 10 minutos.'})
  })
  const payload=asRecord(await limitedProviderJson(response)),message=asRecord(payload?.key)
  // Acceptance alone is not delivery. User must return the independent secret in the app.
  return !!message&&message.fromMe===true&&message.remoteJid===official+'@s.whatsapp.net'&&typeof message.id==='string'&&message.id.length>0&&message.id.length<=256&&payload?.status!=='ERROR'
 }catch{return false}finally{clearTimeout(timer)}
}
