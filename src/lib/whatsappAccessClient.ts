/** Strict boundary for the server-authoritative pilot. No guessed phone/availability. */
export type WhatsAppLinkState='legacy'|'verified'|'revoked'
export type WhatsAppLink={id:string;masked:string;state:WhatsAppLinkState;canBegin:boolean;canRevoke:boolean;verificationBlocked:boolean;proofMethod:'direct'|'self_delivery';verifiedAt:string|null}
export type WhatsAppTransport='connected'|'disconnected'|'mismatch'|'unverified'
export type WhatsAppStatus={pilot:boolean;links:WhatsAppLink[];officialUrl:string|null;transport:WhatsAppTransport}
export type WhatsAppChallenge={command:string;officialUrl:string;expiresAt:number}
export type SelfDeliveryChallenge={method:'self_delivery';officialUrl:string;expiresAt:number}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function record(value:unknown):Record<string,unknown>|null {
 return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null
}
export function safeWhatsAppUrl(value:unknown):string|null {
 return typeof value==='string'&&/^https:\/\/wa\.me\/[1-9][0-9]{9,14}$/.test(value)?value:null
}
export function parseWhatsAppStatus(value:unknown):WhatsAppStatus|null {
 const data=record(value)
 if(!data||typeof data.pilot!=='boolean'||data.availability!=='not_verified'||!Array.isArray(data.links)||data.links.length>100)return null
 const transport:WhatsAppTransport=data.transport==='connected'||data.transport==='disconnected'||data.transport==='mismatch'?data.transport:'unverified'
 const pilot=data.pilot&&transport==='connected'
 const links:WhatsAppLink[]=[]
 const ids=new Set<string>()
 for(const raw of data.links){
  const row=record(raw)
  if(!row||typeof row.id!=='string'||!uuid.test(row.id)||ids.has(row.id)||!['legacy','verified','revoked'].includes(String(row.state)))return null
  ids.add(row.id)
  const state=row.state as WhatsAppLinkState
  links.push({id:row.id,state,masked:typeof row.masked==='string'&&/^••••-\d{4}$/.test(row.masked)?row.masked:'Número protegido',canBegin:pilot&&state==='legacy'&&row.canBegin===true,canRevoke:state!=='revoked'&&row.canRevoke===true,proofMethod:row.proofMethod==='self_delivery'?'self_delivery':'direct',verificationBlocked:row.verificationBlocked==='self_chat_requires_independent_proof',verifiedAt:state==='verified'&&typeof row.verifiedAt==='string'&&Number.isFinite(Date.parse(row.verifiedAt))?row.verifiedAt:null})
 }
 const officialUrl=transport==='connected'&&links.some(link=>link.state==='verified')?safeWhatsAppUrl(data.officialUrl):null
 return {pilot,links,officialUrl,transport}
}
export function parseWhatsAppChallenge(value:unknown,now=Date.now()):WhatsAppChallenge|null {
 const data=record(value),url=safeWhatsAppUrl(data?.officialUrl)
 if(!data||!url||typeof data.command!=='string'||!/^\/vincular [0-9a-f]{64}$/.test(data.command)||typeof data.expiresInSeconds!=='number'||!Number.isInteger(data.expiresInSeconds)||data.expiresInSeconds<1||data.expiresInSeconds>600)return null
 return {command:data.command,officialUrl:url,expiresAt:now+data.expiresInSeconds*1000}
}

export function parseSelfDeliveryChallenge(value:unknown,now=Date.now()):SelfDeliveryChallenge|null{
 const data=record(value),url=safeWhatsAppUrl(data?.officialUrl)
 if(!data||data.method!=='self_delivery'||'command' in data||'code' in data||!url||typeof data.expiresInSeconds!=='number'||!Number.isInteger(data.expiresInSeconds)||data.expiresInSeconds<1||data.expiresInSeconds>600)return null
 return {method:'self_delivery',officialUrl:url,expiresAt:now+data.expiresInSeconds*1000}
}
export function parseSelfProofInput(value:string):string|null{
 return /^(?:\/vincular )?([0-9a-f]{64})(?:\n[\s\S]*)?$/.exec(value.trim())?.[1]??null
}
