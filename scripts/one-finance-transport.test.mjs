import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHmac} from 'node:crypto'
import {verifySignedProjection,PROJECTION_AUDIENCE,PROJECTION_MAX_BYTES} from '../src/lib/one/financeTransport.ts'
import {isFinanceFact} from '../src/lib/one/financeProjection.ts'
const key=Buffer.alloc(32,23),now=1797770000
const fact={tenant:'demo',source:'dfl_site',event_id:'e1',aggregate_id:'sale1',sale_ref:'s1',schema_version:1,context:'dfl',kind:'sale',currency:'BRL',amount_cents:5099,revision:1,occurred_at:'2026-12-20T12:00:00Z',business_date:'2026-12-20'}
const make=(data=fact,overrides={},signingKey=key)=>{
 const body=Buffer.isBuffer(data)?data:Buffer.from(JSON.stringify(data))
 const h={tenant:'demo',source:'dfl_site',keyId:'primary',audience:PROJECTION_AUDIENCE,issuedAt:String(now),...overrides}
 return {body,headers:{...h,signature:'sha256='+createHmac('sha256',signingKey).update(['ONE-FINANCE-V1','POST',h.audience,h.tenant,h.source,h.keyId,h.issuedAt,''].join('\n')).update(body).digest('hex')}}
}
const options={nowEpochSeconds:now,validate:isFinanceFact,resolveKey:(tenant,source,keyId)=>tenant==='demo'&&source==='dfl_site'&&keyId==='primary'?{secret:key,active:true}:undefined}
const check=(r,o=options)=>verifySignedProjection(r.body,r.headers,o)
test('valid original bytes accepted, exact fact returned',()=>{
 const r=make();assert.deepEqual(check(r),{ok:true,fact})
})
test('tampered raw body or signature rejected',()=>{
 const r=make();assert.equal(check({...r,body:Buffer.from(JSON.stringify({...fact,amount_cents:0}))}).ok,false)
 assert.equal(check({...r,headers:{...r.headers,signature:'sha256='+'0'.repeat(64)}}).ok,false)
})
test('wrong audience, rotated/revoked key, scope and short key rejected',()=>{
 for(const r of [make(fact,{audience:'other'}),make(fact,{keyId:'unknown'}),make(fact,{tenant:'other'}),make(fact,{source:'dfl_entregas'}),make(fact,{},Buffer.alloc(32,24))])assert.equal(check(r).ok,false)
 assert.equal(check(make(),{...options,resolveKey:()=>({secret:key,active:false})}).ok,false)
 const k=Buffer.alloc(10);assert.equal(check(make(fact,{},k),{...options,resolveKey:()=>({secret:k,active:true})}).ok,false)
})
test('timestamp windows deny stale and future envelopes',()=>{
 for(const issuedAt of [String(now-301),String(now+61),'invalid'])assert.equal(check(make(fact,{issuedAt})).ok,false)
})
test('signed PII, cross-tenant or cross-source payload fails schema/scope',()=>{
 for(const f of [{...fact,phone:'synthetic'},{...fact,tenant:'other'},{...fact,source:'dfl_entregas'},{...fact,context:'personal'}])assert.deepEqual(check(make(f)),{ok:false,reason:'invalid_fact'})
})
test('malformed UTF-8, malformed JSON and oversized body rejected',()=>{
 for(const body of [Buffer.from([0xff]),Buffer.from('{bad'),Buffer.alloc(PROJECTION_MAX_BYTES+1)])assert.deepEqual(check(make(body)),{ok:false,reason:'malformed'})
})
