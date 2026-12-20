import {PGlite} from '@electric-sql/pglite'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createHmac} from 'node:crypto'
import {verifySignedProjection,PROJECTION_AUDIENCE} from '../src/lib/one/financeTransport.ts'
import {isFinanceFact,projectFinanceFacts} from '../src/lib/one/financeProjection.ts'
import {createFinanceGateway} from '../src/lib/one/financeGateway.ts'
import {reconcileFinanceProjection} from '../src/lib/one/financeReconciliation.ts'
const sql=readFileSync(new URL('../docs/one/finance-projection-lab.sql',import.meta.url),'utf8')
const event=(o={})=>({tenant:'demo',source:'dfl_site',event_id:'e1',aggregate_id:'order1',sale_ref:'s1',schema_version:1,context:'dfl',kind:'sale',currency:'BRL',amount_cents:5099,revision:1,occurred_at:'2026-12-20T12:00:00Z',business_date:'2026-12-20',...o})
const accept=async(db,f)=>(await db.query('select one_projection_lab.accept_fact($1::jsonb) as receipt',[JSON.stringify(f)])).rows[0].receipt
const count=async(db,table)=>Number((await db.query('select count(*) as n from one_projection_lab.'+table)).rows[0].n)
test('durable receipt, conflict quarantine, scope and rollback in private PG lab',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'one-projection-'));let db=new PGlite(dir)
 try{
  await db.exec(sql)
  const a=await accept(db,event());assert.equal(a.status,'accepted')
  const b=await accept(db,event());assert.equal(b.status,'replay');assert.equal(b.received_at,a.received_at)
  assert.equal(await count(db,'receipts'),1)
  assert.equal((await accept(db,event({amount_cents:99}))).status,'conflict')
  assert.equal((await accept(db,event({amount_cents:99}))).status,'conflict')
  assert.equal(await count(db,'conflicts'),1)
  const original=await db.query('select fact from one_projection_lab.receipts')
  assert.equal(original.rows[0].fact.amount_cents,5099)
  for(const bad of [event({phone:'synthetic'}),event({context:'personal'}),event({source:'dfl_entregas'}),event({business_date:'2026-02-30'}),event({revision:0}),event({amount_cents:1.1}),event({event_id:null})])assert.equal((await accept(db,bad)).status,'invalid')
  assert.equal(await count(db,'receipts'),1)
  await db.exec('begin');assert.equal((await accept(db,event({event_id:'rollback'}))).status,'accepted');await db.exec('rollback')
  assert.equal(await count(db,'receipts'),1)
  // Separate source/tenant/event keys; no cross-tenant collision.
  assert.equal((await accept(db,event({tenant:'another'}))).status,'accepted')
  assert.equal(await count(db,'receipts'),2)
  // Public execute and RLS are separate. No client policy is granted.
  await db.exec('create role one_untrusted; grant usage on schema one_projection_lab to one_untrusted; grant select on one_projection_lab.receipts to one_untrusted; set role one_untrusted;')
  assert.equal(await count(db,'receipts'),0)
  await assert.rejects(()=>accept(db,event({event_id:'unauthorized'})))
  await db.exec('reset role')
  await db.close();db=new PGlite(dir)
  const persisted=await accept(db,event());assert.equal(persisted.status,'replay');assert.equal(persisted.received_at,a.received_at)
  assert.equal(await count(db,'receipts'),2);assert.equal(await count(db,'conflicts'),1)
 }finally{await db.close();rmSync(dir,{recursive:true,force:true})}
})

test('signed producer -> durable ACK -> consistent tenant snapshot -> quarantine projection',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'one-projection-e2e-'));const db=new PGlite(dir)
 const key=Buffer.alloc(32,41),now=1797770000
 const headers={tenant:'demo',source:'dfl_site',keyId:'primary',audience:PROJECTION_AUDIENCE,issuedAt:String(now)}
 const options={nowEpochSeconds:now,validate:isFinanceFact,resolveKey:(tenant,source,keyId)=>tenant==='demo'&&source==='dfl_site'&&keyId==='primary'?{secret:key,active:true}:undefined}
 const sign=(fact)=>{
  const body=Buffer.from(JSON.stringify(fact))
  const signature='sha256='+createHmac('sha256',key).update(['ONE-FINANCE-V1','POST',headers.audience,headers.tenant,headers.source,headers.keyId,headers.issuedAt,''].join('\n')).update(body).digest('hex')
  return {body,headers:{...headers,signature}}
 }
 const readFacts=async tenant=>{
  // Original and conflicts are read in one consistent statement, under the trusted scope.
  const r=await db.query('select fact from one_projection_lab.receipts where tenant=$1 union all select fact from one_projection_lab.conflicts where tenant=$1',[tenant])
  return {tenant,complete:true,facts:r.rows.map(row=>row.fact)}
 }
 const gateway=createFinanceGateway({
  enabled:true,verify:(body,headers)=>verifySignedProjection(body,headers,options),
  accept:fact=>accept(db,fact),
  authorizeReader:async()=>({tenant:'demo',context:'dfl',permission:'finance:projection:read'}),
  readSnapshot:readFacts,project:projectFinanceFacts,reconcile:reconcileFinanceProjection
 })
 const ingest=request=>gateway.ingest(request.body,request.headers)
 const snapshot=async()=>projectFinanceFacts((await readFacts('demo')).facts,{enabled:true,tenant:'demo'})
 try{
  await db.exec(sql)
  const valid=sign(event())
  assert.equal((await ingest({...valid,body:Buffer.from(JSON.stringify(event({amount_cents:0})))})).status,'rejected')
  assert.equal((await ingest(sign(event({tenant:'another'})))).status,'rejected')
  assert.equal(await count(db,'receipts'),0)
  const first=await ingest(valid),replay=await ingest(valid)
  assert.equal(first.status,'accepted');assert.equal(replay.status,'replay');assert.equal(first.received_at,replay.received_at)
  assert.equal((await snapshot()).facts.length,1)
  const saleOnly=await gateway.read();assert.equal(saleOnly.rows[0].paymentCents,null)
  const payment=event({event_id:'p',aggregate_id:'p',kind:'payment',amount_cents:3000})
  assert.equal((await ingest(sign(payment))).status,'accepted')
  const partial=await gateway.read();assert.equal(partial.rows[0].state,'payment-partial');assert.equal(partial.rows[0].paymentCents,3000)
  assert.equal((await ingest(sign(event({amount_cents:99})))).status,'conflict')
  const reviewed=await snapshot()
  assert.equal(reviewed.status,'review');assert.deepEqual(reviewed.facts,[]);assert.equal(reviewed.issues[0].code,'event_conflict')
  assert.equal(await count(db,'receipts'),2);assert.equal(await count(db,'conflicts'),1)
  assert.deepEqual(await gateway.read(),{status:'review',rows:[]})
 }finally{await db.close();rmSync(dir,{recursive:true,force:true})}
})
