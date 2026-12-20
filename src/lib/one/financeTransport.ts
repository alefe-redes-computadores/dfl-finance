import { createHmac, timingSafeEqual } from 'node:crypto'
/**
 * ONE Finance transport v1 (server only). No endpoint is mounted and no
 * production keys are read. Body must be the original authenticated bytes.
 * Persistent idempotency remains a separate required gateway.
 */
export const PROJECTION_AUDIENCE='dfl-finance:projection:v1'
export const PROJECTION_MAX_BYTES=16_384
export type SignedSource='dfl_site'|'dfl_entregas'
export interface ProjectionHeaders {
  tenant:string;source:SignedSource;keyId:string;audience:string;issuedAt:string;signature:string
}
export interface ProjectionKey {
  secret:Uint8Array; active:boolean
}
type ScopedFact={tenant:string;source:SignedSource}
type Verification<T>={ok:true;fact:T}|{ok:false;reason:'unauthorized'|'malformed'|'invalid_fact'}
const id=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9:_-]{1,100}$/.test(s)
const origin=(s:unknown):s is SignedSource=>s==='dfl_site'||s==='dfl_entregas'
const prefix=(h:Omit<ProjectionHeaders,'signature'>)=>[
  'ONE-FINANCE-V1','POST',h.audience,h.tenant,h.source,h.keyId,h.issuedAt,''
].join('\n')
export function verifySignedProjection<T extends ScopedFact>(
  body:Uint8Array,headers:ProjectionHeaders,
  options:{nowEpochSeconds:number;resolveKey:(tenant:string,source:SignedSource,keyId:string)=>ProjectionKey|undefined;
    validate:(input:unknown)=>input is T}
):Verification<T> {
  const unauthorized={ok:false,reason:'unauthorized'} as const
  if(!(body instanceof Uint8Array)||body.byteLength===0||body.byteLength>PROJECTION_MAX_BYTES)return {ok:false,reason:'malformed'}
  if(headers.audience!==PROJECTION_AUDIENCE||!id(headers.tenant)||!id(headers.keyId)||!origin(headers.source)||
      typeof headers.issuedAt!=='string'||!/^\d{10,12}$/.test(headers.issuedAt)||
      typeof headers.signature!=='string'||!/^sha256=[a-f0-9]{64}$/.test(headers.signature)||
      !Number.isSafeInteger(options.nowEpochSeconds))return unauthorized
  const issued=Number(headers.issuedAt)
  if(!Number.isSafeInteger(issued)||issued<options.nowEpochSeconds-300||issued>options.nowEpochSeconds+60)return unauthorized
  // Key selection is scoped to tenant, producer and explicit rotation ID.
  // Caller must not use a global fallback key or an untrusted secret source.
  const key=options.resolveKey(headers.tenant,headers.source,headers.keyId)
  if(!key?.active||!(key.secret instanceof Uint8Array)||key.secret.byteLength<32)return unauthorized
  const expected=createHmac('sha256',key.secret).update(prefix(headers),'utf8').update(body).digest()
  const actual=Buffer.from(headers.signature.slice(7),'hex')
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return unauthorized
  let raw:unknown
  try { raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body)) }
  catch { return {ok:false,reason:'malformed'} }
  if(!options.validate(raw)||raw.tenant!==headers.tenant||raw.source!==headers.source)
    return {ok:false,reason:'invalid_fact'}
  return {ok:true,fact:raw}
}
