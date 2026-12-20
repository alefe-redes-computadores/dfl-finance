import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHmac} from 'node:crypto'
import {createFinanceGateway} from '../src/lib/one/financeGateway.ts'
import {verifySignedProjection,PROJECTION_AUDIENCE} from '../src/lib/one/financeTransport.ts'
import {isFinanceFact,projectFinanceFacts} from '../src/lib/one/financeProjection.ts'
import {reconcileFinanceProjection} from '../src/lib/one/financeReconciliation.ts'
const secret=Buffer.alloc(32,8),now=1797770000
const fact={tenant:'demo',source:'dfl_site',event_id:'e1',aggregate_id:'a',sale_ref:'s',schema_version:1,context:'dfl',kind:'sale',currency:'BRL',amount_cents:5099,revision:1,occurred_at:'2026-12-20T12:00:00Z',business_date:'2026-12-20'}
const grant={tenant:'demo',context:'dfl',permission:'finance:projection:read'}
const signed=(data=fact)=>{
 const body=Buffer.from(JSON.stringify(data)),h={tenant:data.tenant,source:data.source,keyId:'primary',audience:PROJECTION_AUDIENCE,issuedAt:String(now)}
 return [body,{...h,signature:'sha256='+createHmac('sha256',secret).update(['ONE-FINANCE-V1','POST',h.audience,h.tenant,h.source,h.keyId,h.issuedAt,''].join('\n')).update(body).digest('hex')}]
}
const make=(overrides={})=>{
 let writes=0,reads=0,auth=0;const records=[]
 const svc=createFinanceGateway({enabled:true,
 verify:(body,headers)=>verifySignedProjection(body,headers,{nowEpochSeconds:now,validate:isFinanceFact,resolveKey:(t,s,k)=>t==='demo'&&k==='primary'?{secret,active:true}:undefined}),
 accept:async f=>{writes++;records.push(f);return {status:'accepted',event_id:f.event_id,received_at:f.occurred_at}},
 authorizeReader:async()=>{auth++;return grant},
 readSnapshot:async tenant=>{reads++;return {tenant,complete:true,facts:records}},
 project:projectFinanceFacts,reconcile:reconcileFinanceProjection,...overrides})
 return {svc,counts:()=>[writes,reads,auth],records}
}
test('disabled does not touch verification, auth, or persistence',async()=>{
 const {svc,counts}=make({enabled:false,verify:()=>{throw Error('unexpected')}})
 assert.deepEqual(await svc.ingest(...signed()),{status:'disabled'})
 assert.deepEqual(await svc.read(),{status:'disabled',rows:[]});assert.deepEqual(counts(),[0,0,0])
})
test('signed ingest returns receipt; read uses trusted grant and never fills missing payment',async()=>{
 const {svc,counts}=make();assert.equal((await svc.ingest(...signed())).status,'accepted')
 const r=await svc.read();assert.equal(r.status,'ready');assert.equal(r.rows[0].saleCents,5099);assert.equal(r.rows[0].paymentCents,null);assert.deepEqual(counts(),[1,1,1])
})
test('invalid signature, cross scope and unratified manual sale do not write',async()=>{
 const {svc,counts}=make()
 const [body,h]=signed()
 for(const req of [[body,{...h,signature:'sha256='+'0'.repeat(64)}],signed({...fact,tenant:'other'}),signed({...fact,source:'dfl_entregas'})])assert.deepEqual(await svc.ingest(...req),{status:'rejected'})
 assert.deepEqual(counts(),[0,0,0])
})
test('receipt not confirmed until persistence resolves; failures and malformed receipt unavailable',async()=>{
 let release;const pending=new Promise(r=>{release=r})
 const {svc}=make({accept:()=>pending});let resolved=false
 const run=svc.ingest(...signed()).then(x=>{resolved=true;return x})
 await Promise.resolve();assert.equal(resolved,false)
 release({status:'accepted',event_id:'wrong',received_at:fact.occurred_at});assert.deepEqual(await run,{status:'unavailable'})
 assert.deepEqual(await make({accept:async()=>{throw Error('database')}}).svc.ingest(...signed()),{status:'unavailable'})
})
test('no grant, personal and wrong permission do not read storage',async()=>{
 for(const g of [null,{...grant,context:'personal'},{...grant,permission:'other'}]){
  const {svc,counts}=make({authorizeReader:async()=>g})
  assert.deepEqual(await svc.read(),{status:'rejected',rows:[]});assert.equal(counts()[1],0)
 }
})
test('incomplete or wrong snapshot, cross tenant data never exposes totals',async()=>{
 for(const s of [{tenant:'demo',complete:false,facts:[fact]},{tenant:'other',complete:true,facts:[fact]}])assert.deepEqual(await make({readSnapshot:async()=>s}).svc.read(),{status:'unavailable',rows:[]})
 assert.deepEqual(await make({readSnapshot:async()=>({tenant:'demo',complete:true,facts:[fact,{...fact,tenant:'other'}]})}).svc.read(),{status:'review',rows:[]})
})
