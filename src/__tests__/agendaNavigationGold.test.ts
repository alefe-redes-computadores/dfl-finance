import { composeFinanceAgenda } from '@/lib/financeAgenda'
import type { KnownCashCommitment } from '@/lib/financialCommitments'
import { resolveNativeNotificationAction } from '@/lib/nativeNotificationScope'
const now=new Date(2026,11,9,12)
const due=(id:string,source:KnownCashCommitment['source']):KnownCashCommitment=>({id,source,date:'2026-12-10',amount:50,direction:'expense',economic:false,overdue:false})
test('installments retain the transaction identity, not a fabricated financing id',()=>{
 const result=composeFinanceAgenda([due('tx:installment','financing')],[{id:'installment',context:'personal',financing_id:'contract'}],{financings:[{id:'contract',context:'personal',name:'Synthetic'}]},'personal',7,now)
 expect(result.items[0]).toMatchObject({href:'/transactions/details?id=installment',label:'Synthetic',amount:50})
})
test('invoice cycles select the exact closing month; missing entities do not create detail routes',()=>{
 const result=composeFinanceAgenda([due('cycle:card-a/2026-11-28','invoice'),due('invoice:invoice-a','invoice'),due('tx:missing','transaction')],[],{creditCards:[{id:'card-a',context:'personal',name:'Synthetic'}],creditInvoices:[{id:'invoice-a',context:'personal',credit_card_id:'card-a',closing_date:'2026-12-02'}]},'personal',7,now)
 expect(result.items.find(i=>i.id.startsWith('cycle:'))?.href).toBe('/cards/details?id=card-a&month=2026-11')
 expect(result.items.find(i=>i.id==='invoice:invoice-a')?.href).toBe('/cards/details?id=card-a&month=2026-12')
 expect(result.items.find(i=>i.id==='tx:missing')?.href).toBe('/transactions')
})
test('native navigation accepts only a valid closing month in the authorized card route',()=>{
 const extra={managedBy:'dfl-finance',ownerId:'synthetic',context:'personal'}
 expect(resolveNativeNotificationAction(extra,'synthetic','/cards/details?id=card-a&month=2026-12')?.route).toContain('month=2026-12')
 expect(resolveNativeNotificationAction(extra,'synthetic','/cards/details?id=card-a&month=2026-13')).toBeNull()
 expect(resolveNativeNotificationAction(extra,'other','/cards/details?id=card-a&month=2026-12')).toBeNull()
})
