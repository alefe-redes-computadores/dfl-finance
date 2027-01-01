import type { KnownCashCommitment } from '@/lib/financialCommitments'
import { getDueDateState } from '@/lib/debtOperations'

type Named = {id?:string; name?:string|null; description?:string|null; person_name?:string|null}
type PriorityOwners = {
  transactions: readonly Named[]; debts: readonly Named[]; cards: readonly Named[];
  invoices: readonly {id?:string; credit_card_id?:string|null}[];
  loans: readonly Named[]; financings: readonly Named[];
}
type AlertKind = 'debt'|'card'|'transaction'|'loan'|'financing'
/** Presentation only: amounts, due dates and deduplication come from the cash authority. */
export function buildHomePriorityAlerts(entries: readonly KnownCashCommitment[], owners: PriorityOwners, now: Date) {
  const alerts: {id:string; kind:AlertKind; direction:'receivable'|'payable'|'invoice'; title:string; subtitle:string; amount:number; severity:number; targetId:string}[] = []
  for (const entry of entries) {
    const [prefix, identifier] = entry.id.split(':')
    if (!identifier) continue
    const kind:AlertKind = prefix==='tx'?'transaction':prefix==='invoice'||prefix==='cycle'?'card':prefix==='debt'?'debt':prefix==='loan'?'loan':'financing'
    const limit = kind==='card'?5:kind==='debt'?7:3
    const days = getDueDateState(entry.date, now).daysUntilDue
    if (days===null || days>limit) continue
    const targetId = prefix==='invoice'?owners.invoices.find(i=>i.id===identifier)?.credit_card_id:prefix==='cycle'?identifier.split('/')[0]:identifier
    if (!targetId) continue
    const owner = (kind==='card'?owners.cards:kind==='debt'?owners.debts:kind==='loan'?owners.loans:kind==='financing'?owners.financings:owners.transactions).find(o=>o.id===targetId)
    const direction = kind==='card'?'invoice':entry.direction==='income'?'receivable':'payable'
    const label = direction==='invoice'?'Fatura':direction==='receivable'?'A receber':'A pagar'
    const dueLabel = days===0?'Vence hoje':days<0?`Atrasado há ${-days} dia${days===-1?'':'s'}`:days===1?'Vence amanhã':`Vence em ${days} dias`
    alerts.push({id:entry.id,kind,direction,title:owner?.person_name||owner?.description||owner?.name||label,
      subtitle:`${label} · ${dueLabel}`,amount:entry.amount,severity:days<0?0:days===0?1:kind==='card'&&days>2?3:2,targetId})
  }
  return alerts.sort((a,b)=>a.severity-b.severity||b.amount-a.amount||a.id.localeCompare(b.id))
}
