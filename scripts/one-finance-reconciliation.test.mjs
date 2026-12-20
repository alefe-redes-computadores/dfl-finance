import {test} from 'node:test'
import assert from 'node:assert/strict'
import {projectFinanceFacts} from '../src/lib/one/financeProjection.ts'
import {reconcileFinanceProjection} from '../src/lib/one/financeReconciliation.ts'
const fact=(p={})=>({tenant:'synthetic',event_id:'sale',aggregate_id:'sale',sale_ref:'s',schema_version:1,context:'dfl',source:'dfl_site',kind:'sale',currency:'BRL',amount_cents:5000,revision:1,occurred_at:'2026-12-20T12:00:00Z',business_date:'2026-12-20',...p})
const project=(events)=>reconcileFinanceProjection(projectFinanceFacts(events,{enabled:true,tenant:'synthetic'}))
const payment=(p={})=>fact({event_id:'p',aggregate_id:'p',kind:'payment',...p})
test('never infer a payment or settlement from a sale, missing is null',()=>{
 const {rows,status}=project([fact()]);assert.equal(status,'ready');assert.deepEqual(rows[0],{saleRef:'s',businessDate:'2026-12-20',saleCents:5000,paymentCents:null,settlementCents:null,state:'no-payment-fact',issues:[]})
})
test('partial, full and excess payment distinct from settlement',()=>{
 assert.equal(project([fact(),payment({amount_cents:1000})]).rows[0].state,'payment-partial')
 assert.equal(project([fact(),payment()]).rows[0].state,'payment-matched')
 assert.equal(project([fact(),payment({amount_cents:6000})]).status,'review')
 const r=project([fact(),payment(),fact({event_id:'l',aggregate_id:'l',kind:'settlement',amount_cents:4900})]).rows[0]
 assert.equal(r.paymentCents,5000);assert.equal(r.settlementCents,4900)
})
test('reversal adjusts target only, never deletes or doubles revenue',()=>{
 const r=fact({event_id:'r',aggregate_id:'r',kind:'reversal',source_ref:'p',amount_cents:1000})
 const result=project([fact(),payment(),r,r]);assert.equal(result.rows[0].paymentCents,4000);assert.equal(result.rows[0].saleCents,5000)
 assert.equal(project([fact(),payment(),{...r,amount_cents:6000}]).status,'review')
})
test('settlement without payment not promoted to payment',()=>{
 const r=project([fact(),fact({event_id:'l',aggregate_id:'l',kind:'settlement'})]);assert.equal(r.status,'review');assert.equal(r.rows[0].paymentCents,null)
})
test('ambiguous revisions and overflow never summed',()=>{
 assert.equal(project([fact(),fact({event_id:'s2',revision:2})]).rows[0].saleCents,null)
 assert.equal(project([fact(),payment(),payment({event_id:'p2',revision:2})]).rows[0].paymentCents,null)
 assert.equal(project([fact(),payment({amount_cents:Number.MAX_SAFE_INTEGER}),payment({event_id:'p2',aggregate_id:'p2',amount_cents:1})]).rows[0].paymentCents,null)
})
test('conflicting or unavailable projection does not expose plausible partial totals',()=>{
 assert.deepEqual(project([fact(),fact({amount_cents:2})]),{status:'review',rows:[]})
 assert.deepEqual(project(undefined),{status:'unavailable',rows:[]})
})
