/**
 * ONE DFL — isolated, read-only candidate for commercial reconciliation.
 * No transport, storage, ledger mutation, credentials or personal context.
 * Caller must supply authenticated, tenant-scoped events after transport validation.
 */
export type ProjectionSource = 'dfl_site' | 'dfl_entregas'
export type ProjectionKind = 'sale' | 'payment' | 'settlement' | 'reversal' | 'freight'
export interface FinanceFact {
  tenant: string
  event_id: string
  aggregate_id: string
  sale_ref?: string
  source_ref?: string
  schema_version: 1
  context: 'dfl'
  source: ProjectionSource
  kind: ProjectionKind
  currency: 'BRL'
  amount_cents: number
  revision: number
  occurred_at: string
  business_date: string
}
const required = ['tenant','event_id','aggregate_id','schema_version','context','source','kind','currency','amount_cents','revision','occurred_at','business_date'] as const
const allowed = new Set<string>([...required, 'sale_ref','source_ref'])
const id = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9:_-]{1,100}$/.test(v)
const date = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const time = Date.parse(v + 'T00:00:00Z')
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === v
}
const instant = (v: unknown): v is string => typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(v) &&
  date(v.slice(0,10)) && Number.isFinite(Date.parse(v))
export function isFinanceFact(v: unknown): v is FinanceFact {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const r = v as Record<string, unknown>
  if (!required.every(k=>Object.prototype.hasOwnProperty.call(r,k)) ||
      Object.keys(r).some(k=>!allowed.has(k))) return false
  return id(r.tenant) && id(r.event_id) && id(r.aggregate_id) &&
    (!Object.prototype.hasOwnProperty.call(r,'sale_ref') || id(r.sale_ref)) &&
    (!Object.prototype.hasOwnProperty.call(r,'source_ref') || id(r.source_ref)) &&
    r.schema_version===1 && r.context==='dfl' && r.currency==='BRL' &&
    (r.source==='dfl_site'||r.source==='dfl_entregas') &&
    (r.kind==='sale'||r.kind==='payment'||r.kind==='settlement'||r.kind==='reversal'||r.kind==='freight') &&
    typeof r.amount_cents==='number' && Number.isSafeInteger(r.amount_cents) && r.amount_cents>=0 &&
    typeof r.revision==='number' && Number.isSafeInteger(r.revision) && r.revision>=1 &&
    instant(r.occurred_at) && date(r.business_date) &&
    (r.kind!=='reversal'||id(r.source_ref)) &&
    (!['sale','payment','settlement'].includes(r.kind) || id(r.sale_ref))
}
export type ProjectionIssueCode = 'invalid'|'tenant'|'event_conflict'|'revision_conflict'|'gap'|'authority'|'duplicate_sale'|'missing_reference'
export interface ProjectionIssue { code: ProjectionIssueCode; ref?: string }
export interface FinanceProjection {
  status: 'disabled'|'unavailable'|'review'|'ready'
  facts: FinanceFact[]
  issues: ProjectionIssue[]
  replayCount: number
}
const eventKey = (e: FinanceFact) => [e.tenant,e.source,e.event_id].join('|')
const aggregateKey = (e: FinanceFact) => [e.tenant,e.source,e.aggregate_id].join('|')
const canonical = (e: FinanceFact) => JSON.stringify([...required,'sale_ref','source_ref'].map(k=>e[k as keyof FinanceFact]??null))
/** Only contiguous, non-conflicting facts from a complete snapshot. No inferred zero or writes. */
export function projectFinanceFacts(input: readonly unknown[] | undefined, options: {enabled?: boolean; tenant: string}): FinanceProjection {
  const base: FinanceProjection = {status:'disabled',facts:[],issues:[],replayCount:0}
  if (!options.enabled) return base
  if (!input || !id(options.tenant)) return {...base,status:'unavailable'}
  const groups = new Map<string,Map<string,FinanceFact>>()
  const blocked = new Set<string>()
  const issues: ProjectionIssue[] = []
  let replayCount=0
  for (const raw of input) {
    if (!isFinanceFact(raw)) { issues.push({code:'invalid'}); continue }
    if (raw.tenant!==options.tenant) { issues.push({code:'tenant'}); continue }
    if (raw.source==='dfl_entregas' && raw.kind==='sale') {
      issues.push({code:'authority',ref:raw.event_id}); blocked.add(aggregateKey(raw))
    }
    const key=eventKey(raw), body=canonical(raw)
    const versions=groups.get(key)??new Map<string,FinanceFact>()
    if (versions.has(body)) replayCount++
    else versions.set(body,{...raw})
    groups.set(key,versions)
  }
  const byAggregate=new Map<string,FinanceFact[]>()
  for (const versions of Array.from(groups.values())) {
    const events=Array.from(versions.values())
    if (events.length>1) {
      issues.push({code:'event_conflict',ref:events[0].event_id})
      for(const fact of events) blocked.add(aggregateKey(fact))
      continue
    }
    const fact=events[0], key=aggregateKey(fact)
    const current=byAggregate.get(key)??[]
    current.push(fact); byAggregate.set(key,current)
  }
  let facts: FinanceFact[]=[]
  for (const [key,events] of Array.from(byAggregate.entries())) {
    if (blocked.has(key)) continue
    events.sort((a,b)=>a.revision-b.revision||a.event_id.localeCompare(b.event_id))
    if (events.some((e,i)=>i>0&&events[i-1].revision===e.revision)) {
      issues.push({code:'revision_conflict',ref:events[0].aggregate_id}); continue
    }
    if (events.some((e,i)=>e.revision!==i+1)) {
      issues.push({code:'gap',ref:events[0].aggregate_id}); continue
    }
    facts.push(...events)
  }
  const sales=new Map<string,Set<string>>()
  for(const fact of facts) if(fact.kind==='sale'&&fact.sale_ref) {
    const owners=sales.get(fact.sale_ref)??new Set<string>()
    owners.add(aggregateKey(fact));sales.set(fact.sale_ref,owners)
  }
  const duplicate=new Set<string>()
  for(const [ref,owners] of Array.from(sales.entries())) if(owners.size>1) {
    issues.push({code:'duplicate_sale',ref});duplicate.add(ref)
  }
  for(const fact of facts) if(fact.sale_ref&&duplicate.has(fact.sale_ref)) blocked.add(aggregateKey(fact))
  facts=facts.filter(f=>!blocked.has(aggregateKey(f)))
  // Dependencies must resolve after quarantine; cross-source reversal is unspecified.
  for (;;) {
    const saleRefs=new Set(facts.filter(f=>f.kind==='sale').map(f=>f.sale_ref))
    const byKey=new Map(facts.map(f=>[eventKey(f),f]))
    const before=blocked.size
    for(const f of facts) {
      if (blocked.has(aggregateKey(f))) continue
      const previous=f.kind==='reversal'?byKey.get([f.tenant,f.source,f.source_ref].join('|')):undefined
      if (((f.kind==='payment'||f.kind==='settlement')&&!saleRefs.has(f.sale_ref)) ||
          (f.kind==='reversal'&&(!previous||previous.kind==='reversal'||Date.parse(previous.occurred_at)>Date.parse(f.occurred_at)))) {
        issues.push({code:'missing_reference',ref:f.event_id});blocked.add(aggregateKey(f))
      }
    }
    if(blocked.size===before) break
    facts=facts.filter(f=>!blocked.has(aggregateKey(f)))
  }
  facts.sort((a,b)=>aggregateKey(a).localeCompare(aggregateKey(b))||a.revision-b.revision)
  issues.sort((a,b)=>a.code.localeCompare(b.code)||(a.ref??'').localeCompare(b.ref??''))
  return {status:issues.length?'review':'ready',facts,issues,replayCount}
}
