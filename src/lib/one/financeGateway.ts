import type {FinanceFact, FinanceProjection} from './financeProjection'
import type {ProjectionHeaders} from './financeTransport'
import type {Reconciliation} from './financeReconciliation'

// Trusted server composition only. No browser or API routes, no production credentials.
// Ports must be composed from the validated modules and a transactionally durable store.
type Verification={ok:true;fact:FinanceFact}|{ok:false;reason:string}
type Receipt={status:'accepted'|'replay'|'conflict';event_id:string;received_at:string}
type ReadGrant={tenant:string;context:'dfl';permission:'finance:projection:read'}
type Snapshot={tenant:string;complete:boolean;facts:readonly unknown[]}
export interface FinancePorts {
  enabled:boolean
  verify:(body:Uint8Array,headers:ProjectionHeaders)=>Verification
  // Resolves only after successful commit; no transient acknowledgement.
  accept:(fact:FinanceFact)=>Promise<unknown>
  authorizeReader:()=>Promise<ReadGrant|null>
  // Must return original receipts AND conflict variants from one consistent snapshot.
  readSnapshot:(tenant:string)=>Promise<Snapshot>
  project:(facts:readonly unknown[],opts:{tenant:string;enabled:true})=>FinanceProjection
  reconcile:(projection:FinanceProjection)=>Reconciliation
}
type IngestResult=Receipt|{status:'disabled'|'rejected'|'unavailable'}
type ReadResult=Reconciliation|{status:'rejected';rows:[]}
const scopedId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9:_-]{1,100}$/.test(v)
function validReceipt(value:unknown,eventId:string):value is Receipt {
  if(!value||typeof value!=='object')return false
  const r=value as Record<string,unknown>
  return (r.status==='accepted'||r.status==='replay'||r.status==='conflict')&&r.event_id===eventId&&
    typeof r.received_at==='string'&&Number.isFinite(Date.parse(r.received_at))
}
export function createFinanceGateway(ports:FinancePorts) {
  return {
    async ingest(body:Uint8Array,headers:ProjectionHeaders):Promise<IngestResult>{
      if(!ports.enabled)return {status:'disabled'}
      try {
        const verified=ports.verify(body,headers)
        if(!verified.ok)return {status:'rejected'}
        const fact=verified.fact
        // Authority of manual Entregas sales is deliberately unratified in v1.
        if(fact.tenant!==headers.tenant||fact.source!==headers.source||
          (fact.source==='dfl_entregas'&&fact.kind==='sale'))return {status:'rejected'}
        const receipt=await ports.accept(fact)
        if(!validReceipt(receipt,fact.event_id))return {status:'unavailable'}
        return {status:receipt.status,event_id:receipt.event_id,received_at:receipt.received_at}
      } catch { return {status:'unavailable'} }
    },
    // No caller-selected tenant: authorization derives from trusted session resolver.
    async read():Promise<ReadResult>{
      if(!ports.enabled)return {status:'disabled',rows:[]}
      try {
        const grant=await ports.authorizeReader()
        if(!grant||grant.context!=='dfl'||grant.permission!=='finance:projection:read'||!scopedId(grant.tenant))
          return {status:'rejected',rows:[]}
        const snapshot=await ports.readSnapshot(grant.tenant)
        if(snapshot.tenant!==grant.tenant||snapshot.complete!==true||!Array.isArray(snapshot.facts))
          return {status:'unavailable',rows:[]}
        // Fail closed even if storage accidentally gives access to another tenant.
        if(snapshot.facts.some(f=>!f||typeof f!=='object'||(f as Record<string,unknown>).tenant!==grant.tenant))
          return {status:'review',rows:[]}
        return ports.reconcile(ports.project(snapshot.facts,{tenant:grant.tenant,enabled:true}))
      } catch {return {status:'unavailable',rows:[]}}
    }
  }
}
