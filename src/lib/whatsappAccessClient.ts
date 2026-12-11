/** Strict boundary for the server-authoritative pilot. No guessed phone/availability. */
export type WhatsAppLinkState='legacy'|'verified'|'revoked'
export type WhatsAppLink={id:string;masked:string;state:WhatsAppLinkState;canBegin:boolean;canRevoke:boolean;verificationBlocked:boolean;proofMethod:'direct'|'self_delivery';verifiedAt:string|null;roundtripAt:string|null;canTest:boolean;permissions:WhatsAppPermissions|null}
export type WhatsAppPermissions={mask:number;revision:number;canManage:boolean;audioAvailable:boolean}
export const WA_PERMISSION_BITS={query:1,prepare:2,execute:4,receipts:8,audio:16} as const
export type WaPermission=keyof typeof WA_PERMISSION_BITS
export type WhatsAppTransport='connected'|'disconnected'|'mismatch'|'unverified'
export type WhatsAppStatus={pilot:boolean;links:WhatsAppLink[];officialUrl:string|null;transport:WhatsAppTransport}
export type WhatsAppChallenge={command:string;officialUrl:string;expiresAt:number}
export type SelfDeliveryChallenge={method:'self_delivery';officialUrl:string;expiresAt:number}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function record(value:unknown):Record<string,unknown>|null {
 return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null
}
export function validWhatsAppMask(value:unknown):value is number{
 return typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=31&&(!(value&14)||!!(value&1))&&(!(value&12)||!!(value&2))
}
export function parseWhatsAppPermissions(value:unknown):WhatsAppPermissions|null{
 const row=record(value)
 if(!row||!validWhatsAppMask(row.mask)||typeof row.revision!=='number'||!Number.isSafeInteger(row.revision)||row.revision<0||row.revision>2147483647||typeof row.canManage!=='boolean'||typeof row.audioAvailable!=='boolean')return null
 return {mask:row.mask,revision:row.revision,canManage:row.canManage,audioAvailable:row.audioAvailable}
}
export function changeWhatsAppPermission(mask:number,cap:WaPermission,enabled:boolean):number|null{
 if(!validWhatsAppMask(mask))return null
 const bit=WA_PERMISSION_BITS[cap]
 let next=enabled?mask|bit:mask&~bit
 if(!enabled&&cap==='query')next&=~14
 if(!enabled&&cap==='prepare')next&=~12
 return validWhatsAppMask(next)?next:null
}
export function parseWhatsAppPermissionAck(value:unknown,expectedMask:number,expectedRevision:number):boolean{
 const row=record(record(value)?.permissions)
 return !!row&&validWhatsAppMask(row.mask)&&row.mask===expectedMask&&typeof row.revision==='number'&&Number.isSafeInteger(row.revision)&&row.revision>=expectedRevision&&row.revision<=expectedRevision+1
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
  links.push({id:row.id,state,masked:typeof row.masked==='string'&&/^••••-\d{4}$/.test(row.masked)?row.masked:'Número protegido',canBegin:pilot&&state==='legacy'&&row.canBegin===true,canRevoke:state!=='revoked'&&row.canRevoke===true,roundtripAt:state==='verified'&&typeof row.roundtripAt==='string'&&Number.isFinite(Date.parse(row.roundtripAt))&&Date.parse(row.roundtripAt)<=Date.now()+60000?row.roundtripAt:null,canTest:pilot&&state==='verified'&&row.canTest===true,proofMethod:row.proofMethod==='self_delivery'?'self_delivery':'direct',permissions:state==='verified'?parseWhatsAppPermissions(row.permissions):null,verificationBlocked:row.verificationBlocked==='self_chat_requires_independent_proof',verifiedAt:state==='verified'&&typeof row.verifiedAt==='string'&&Number.isFinite(Date.parse(row.verifiedAt))?row.verifiedAt:null})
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

export function parseRoundtripAck(value:unknown):boolean{
 const row=record(value)
 return !!row&&row.state==='awaiting_reply'&&row.expiresInSeconds===600&&!('code' in row)&&!('command' in row)&&!('token' in row)
}
