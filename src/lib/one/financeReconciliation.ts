import type { FinanceFact, FinanceProjection } from './financeProjection'

/** Read model only. Never a ledger entry or proof of receipt outside the source contract. */
export type ReconciliationState = 'no-payment-fact'|'payment-partial'|'payment-matched'|'payment-exceeds-sale'|'review'
export interface ReconciliationRow {
  saleRef: string
  businessDate: string | null
  saleCents: number | null
  paymentCents: number | null
  settlementCents: number | null
  state: ReconciliationState
  issues: string[]
}
export interface Reconciliation {
  status: 'disabled'|'unavailable'|'review'|'ready'
  rows: ReconciliationRow[]
}
const key = (f: FinanceFact) => [f.tenant,f.source,f.event_id].join('|')
const safeSum = (values: readonly number[]): number | null => {
  let sum=0
  for (const n of values) { sum+=n; if(!Number.isSafeInteger(sum)) return null }
  return sum
}

/**
 * Inputs must come from projectFinanceFacts on a complete authenticated snapshot.
 * Do not add multiple sale revisions or infer a sale from settlement.
 * A review projection may have quarantined unknown facts; expose no totals from it.
 */
export function reconcileFinanceProjection(projection: FinanceProjection): Reconciliation {
  if (projection.status !== 'ready') return {status:projection.status, rows:[]}
  const byRef=new Map<string,FinanceFact[]>()
  const originals=new Map(projection.facts.map(f=>[key(f),f]))
  const reversals=new Map<string,FinanceFact[]>()
  for (const f of projection.facts) {
    if(f.kind==='reversal') {
      const target=[f.tenant,f.source,f.source_ref].join('|')
      const original=originals.get(target)
      if(!original) return {status:'review',rows:[]}
      const existing=reversals.get(target)??[]
      existing.push(f);reversals.set(target,existing)
    } else if(f.sale_ref && f.kind!=='freight') {
      const existing=byRef.get(f.sale_ref)??[]
      existing.push(f);byRef.set(f.sale_ref,existing)
    }
  }
  const net = (f: FinanceFact): number|null => {
    const reversed=safeSum((reversals.get(key(f))??[]).map(r=>r.amount_cents))
    return reversed===null||reversed>f.amount_cents ? null : f.amount_cents-reversed
  }
  const rows: ReconciliationRow[]=[]
  for (const [saleRef,facts] of Array.from(byRef.entries())) {
    const sales=facts.filter(f=>f.kind==='sale')
    const issues: string[]=[]
    // Snapshot vs delta semantics of multiple revisions are unspecified; never sum them.
    if(sales.length!==1) issues.push('sale-revision-ambiguous')
    const sale=sales.length===1?sales[0]:undefined
    const saleCents=sale?net(sale):null
    if(sale&&saleCents===null) issues.push('invalid-sale-reversal')
    const total=(kind:'payment'|'settlement'):number|null=>{
      const events=facts.filter(f=>f.kind===kind)
      if(!events.length) return null
      // One event per aggregate until payment/settlement revision semantics are ratified.
      const aggregateKeys=new Set(events.map(f=>[f.source,f.aggregate_id].join('|')))
      if(aggregateKeys.size!==events.length){issues.push(kind+'-revision-ambiguous');return null}
      const values=events.map(net)
      if(values.some(v=>v===null)){issues.push('invalid-'+kind+'-reversal');return null}
      const result=safeSum(values as number[])
      if(result===null) issues.push(kind+'-overflow')
      return result
    }
    const paymentCents=total('payment'),settlementCents=total('settlement')
    if(settlementCents!==null&&(paymentCents===null||settlementCents>paymentCents)) issues.push('settlement-without-matching-payment')
    const state: ReconciliationState=issues.length||saleCents===null?'review':paymentCents===null?'no-payment-fact':paymentCents===saleCents?'payment-matched':paymentCents<saleCents?'payment-partial':'payment-exceeds-sale'
    rows.push({saleRef,businessDate:sale?.business_date??null,saleCents,paymentCents,settlementCents,state,issues})
  }
  rows.sort((a,b)=>a.saleRef.localeCompare(b.saleRef))
  return {status:rows.some(r=>r.state==='review'||r.state==='payment-exceeds-sale')?'review':'ready',rows}
}
