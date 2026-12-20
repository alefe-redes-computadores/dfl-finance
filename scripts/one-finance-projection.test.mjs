import {test} from 'node:test'
import assert from 'node:assert/strict'
import {projectFinanceFacts,isFinanceFact} from '../src/lib/one/financeProjection.ts'
const event=(p={})=>({tenant:'dfl-demo',event_id:'sale-1',aggregate_id:'sale-a',sale_ref:'ref-a',schema_version:1,context:'dfl',source:'dfl_site',kind:'sale',currency:'BRL',amount_cents:5099,revision:1,occurred_at:'2026-12-20T12:30:00Z',business_date:'2026-12-20',...p})
const options={tenant:'dfl-demo',enabled:true}
test('disabled by default; missing data is unavailable',()=>{
 assert.equal(projectFinanceFacts([event()],{tenant:'dfl-demo'}).status,'disabled')
 assert.equal(projectFinanceFacts(undefined,options).status,'unavailable')
})
test('reject PII, personal context, invalid date and amount',()=>{
 assert.equal(isFinanceFact(event()),true)
 for(const invalid of [{...event(),phone:'synthetic'},{...event(),context:'personal'},event({business_date:'2026-02-30'}),event({amount_cents:1.5}),event({amount_cents:Infinity}),event({occurred_at:'2026-02-30T12:00:00Z'}),event({kind:'reversal'})]) assert.equal(isFinanceFact(invalid),false)
})
test('replay, no mutations',()=>{
 const e=Object.freeze(event());const result=projectFinanceFacts(Object.freeze([e,e]),options)
 assert.equal(result.status,'ready');assert.equal(result.facts.length,1);assert.equal(result.replayCount,1);assert.notEqual(result.facts[0],e)
})
test('conflicts quarantine irrespective of order',()=>{
 const a=event(),b=event({amount_cents:6000});const result=projectFinanceFacts([a,b],options)
 assert.equal(result.status,'review');assert.deepEqual(result.facts,[]);assert.deepEqual(result,projectFinanceFacts([b,a],options))
})
test('gap, revision collision and late arrival',()=>{
 const a=event(),b=event({event_id:'sale-2',revision:2}),c=event({event_id:'sale-3',revision:3})
 assert.equal(projectFinanceFacts([a,c],options).issues[0].code,'gap')
 assert.equal(projectFinanceFacts([a,event({event_id:'clone'})],options).issues[0].code,'revision_conflict')
 assert.deepEqual(projectFinanceFacts([c,a,b],options).facts,[a,b,c])
})
test('tenant and sale authority',()=>{
 const r=projectFinanceFacts([event({tenant:'another'}),event({source:'dfl_entregas'})],options)
 assert.equal(r.status,'review');assert.deepEqual(r.facts,[]);assert.deepEqual(r.issues.map(x=>x.code),['authority','tenant'])
})
test('payment, settlement, reversal, freight distinct',()=>{
 const a=event(),p=event({kind:'payment',event_id:'p',aggregate_id:'pay'}),s=event({kind:'settlement',event_id:'s',aggregate_id:'settle'}),r=event({kind:'reversal',event_id:'r',aggregate_id:'reverse',source_ref:'p',amount_cents:199}),f=event({kind:'freight',event_id:'f',aggregate_id:'freight',source:'dfl_entregas'})
 const result=projectFinanceFacts([a,p,s,r,f],options)
 assert.equal(result.status,'ready');assert.deepEqual(new Set(result.facts.map(f=>f.kind)),new Set(['sale','payment','settlement','reversal','freight']))
})
test('duplicate sale and orphan payment quarantined',()=>{
 const result=projectFinanceFacts([event(),event({event_id:'duplicate',aggregate_id:'other'}),event({event_id:'p',aggregate_id:'pay',kind:'payment',sale_ref:'missing'})],options)
 assert.equal(result.status,'review');assert.deepEqual(result.facts,[]);assert.deepEqual(result.issues.map(i=>i.code),['duplicate_sale','missing_reference'])
})
test('orphan reversal cannot refer to itself or quarantined fact',()=>{
 const p=event({kind:'payment',event_id:'p',aggregate_id:'pay',sale_ref:'missing'}),r=event({kind:'reversal',event_id:'r',aggregate_id:'reverse',source_ref:'p'}),self=event({kind:'reversal',event_id:'self',aggregate_id:'self',source_ref:'self'})
 const result=projectFinanceFacts([p,r,self],options)
 assert.deepEqual(result.facts,[]);assert.equal(result.issues.length,3)
})
