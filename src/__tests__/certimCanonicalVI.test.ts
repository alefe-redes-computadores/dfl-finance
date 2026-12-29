import {solveCertimLocalFallback} from '@/lib/financialReadOnlyQuestions'
import { getFinancialStateBreakdown } from '@/lib/financialMetrics'
const context='dfl' as const, reference=new Date(2026,11,28,12)
const categories=[{id:'a',name:'Compras da Empresa'},{id:'b',name:'Serviços de Maio'},{id:'c',name:'Manutenção / Oficina'}]
const accounts=[{id:'x',name:'Banco Aurora',context},{id:'y',name:'Caixa Praça',context}]
const tx=(id:string,category_id:string,account_id:string,amount:number,description:string,status='done',type='expense')=>({id,context,category_id,account_id,amount,description,status,type,date:'2026-12-03',affects_balance:status==='done'})
const transactions=[tx('a','a','x',470,'Estoque anual'),tx('b','b','x',190,'Mensalidade'),tx('c','c','y',71,'Reparo motor'),tx('d','c','y',29,'Reparo pneu'),tx('p','c','y',101,'Reparo pendente','pending'),tx('i','a','x',950,'Venda Aurora','done','income'),tx('j','a','y',250,'Venda praça','done','income')]
const params={context,reference,categories,accounts,transactions}
const result=(q:string)=>solveCertimLocalFallback(q,params)!
it('preserves complete entity names carrying contextual and calendar words while excluding before ranking',()=>{
 const r=result('qual maior categoria de despesas em dezembro exceto Compras da Empresa e Serviços de Maio?')
 expect(r.lines.join(' ')).toMatch(/Maior categoria.*Manutenção \/ Oficina.*100,00/)
 expect(r.sourceItems?.map(x=>x.id).sort()).toEqual(['c','d','p'])
})
it('applies text criteria before aggregation and never includes a different description',()=>{
 const r=result('quanto gastei em dezembro com descrição "Reparo motor"?')
 expect(r.lines.join(' ')).toContain('71,00')
 expect(r.sourceItems?.map(x=>x.id)).toEqual(['c'])
})
it('decomposes comparison and origin into separate results',()=>{
 const r=result('compare receitas e despesas realizadas em dezembro e mostre a origem das receitas por conta')
 expect(r.lines.join(' ')).toMatch(/1\.200,00.*760,00.*Banco Aurora.*950,00.*Caixa Praça.*250,00/)
})
it('overdue ordinary pending even with legacy balance flag is never settled',()=>{
 const rows=[...transactions,{...transactions[4],id:'legacy',affects_balance:true,amount:123}]
 const states=getFinancialStateBreakdown(rows,{context,start:'2026-12-01',end:'2026-12-31'})
 expect(states.realized.expense).toBe(760)
 expect(states.pending.expense).toBe(224)
})
it('preserves paid selection independently from past and future dates',()=>{
 const {settlementAfterDateChange}=require('@/lib/financialMetrics')
 expect(settlementAfterDateChange(false,'2026-12-01','2026-12-28')).toBe(false)
 expect(settlementAfterDateChange(true,'2026-12-01','2026-12-28')).toBe(true)
 expect(settlementAfterDateChange(true,'2027-01-01','2026-12-28')).toBe(false)
})
it('overdue ambiguous flags are disclosed without applying to cash or recognized competence',()=>{
 const {getFinancialTransactionState}=require('@/lib/financialMetrics')
 const legacy={...transactions[4],affects_balance:true}
 expect(getFinancialTransactionState(legacy,{today:'2026-12-28'})).toMatchObject({pending:true,overdue:true,settled:false,recognized:false,cashEffect:false,ambiguousCash:true})
})
it('keeps named calendar and context entities excluded on a correction',()=>{
 const {replayCertimContinuation}=require('@/lib/financialReadOnlyQuestions')
 const query=replayCertimContinuation('na verdade, a menor categoria de despesas',['qual maior categoria de despesas em dezembro exceto Compras da Empresa e Serviços de Maio'],reference,[...categories,...accounts])
 expect(result(query).lines.join(' ')).toMatch(/Menor categoria.*Manutenção \/ Oficina.*100,00/)
})
it('keeps description in its own operand of a compound question',()=>{
 const r=result('quanto gastei com descrição "Reparo motor" em dezembro e quanto recebi em dezembro?')
 expect(r.lines.join(' ')).toMatch(/71,00.*1\.200,00/)
 expect(r.sourceItems?.map(x=>x.id).sort()).toEqual(['c','i','j'])
})
it('reports registered balance with a legacy ambiguity instead of asserting settlement',()=>{
 const r=solveCertimLocalFallback('qual meu saldo?',{...params,accounts:accounts.map(a=>({...a,balance:1000})),transactions:[...transactions,{...transactions[4],id:'legacy',affects_balance:true}]})
 expect(r?.lines.join(' ')).toMatch(/2\.000,00.*efeito de saldo ambíguo/)
})
it('groups comparisons by account without dropping either operand',()=>{
 const r=result('compare receitas e despesas realizadas por conta em dezembro')
 expect(r.lines.join(' ')).toMatch(/Banco Aurora.*950,00.*660,00.*Caixa Praça.*250,00.*100,00/)
})
it('requires every named exclusion, including when a known alias is adjacent to an unknown term',()=>{
 expect(result('qual maior categoria de despesas em dezembro exceto Compras desconhecidas').title).toBe('Consulta precisa de critérios')
})
