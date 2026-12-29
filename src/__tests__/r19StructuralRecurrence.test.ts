import { replayCertimContinuation, solveCertimLocalFallback } from '@/lib/financialReadOnlyQuestions'
import { getFinancialTransactionState } from '@/lib/financialMetrics'
import { resolveKnownCommitments } from '@/lib/financialCommitments'
const reference = new Date(2026, 11, 29, 12)
const categories = [{id:'a',name:'Insumos e Ingredientes',type:'expense',context:'dfl'}, {id:'b',name:'Transporte e Logística',type:'expense',context:'dfl'}, {id:'c',name:'Serviços digitais',type:'expense',context:'dfl'}, {id:'p',name:'Insumos',type:'expense',context:'personal'}]
const transactions = [{id:'a1',category_id:'a',description:'Compra de estoque',amount:500},{id:'b1',category_id:'b',description:'Frete fornecedor',amount:200},{id:'c1',category_id:'c',description:'Frete sistema',amount:80}].map(t=>({...t,context:'dfl',type:'expense',date:'2026-12-12',status:'done',affects_balance:true}))
const params={context:'dfl' as const,categories,transactions,reference}
const answer=(q:string)=>solveCertimLocalFallback(q,params)
const ids=(q:string)=>answer(q)?.sourceItems?.map(i=>i.id) || []
describe('R19 – invariantes reproduzidos em massa independente',()=>{
  test.each(['Qual a maior categoria de despesas deixando Insumos de fora?', 'Qual a maior categoria de despesas, deixe Insumos de fora?', 'Qual a maior categoria de despesas sem a categoria Insumos?'])('exclusão não vira inclusão: %s',q=>{expect(ids(q)).not.toContain('a1');expect(ids(q)).toContain('b1')})
  test('polaridade também vale sem categoria homônima de outro contexto',()=>{
    const result=solveCertimLocalFallback('Qual maior categoria de despesas deixando Insumos de fora?', {...params,categories:categories.filter(c=>c.context==='dfl')})
    expect(result?.sourceItems?.map(i=>i.id)).toEqual(['b1','c1'])
    expect(result?.lines.join(' ')).toContain('200,00')
  })
  test('prefixo não confunde trecho intermediário',()=>{
    const extra={...transactions[0],id:'interior',description:'Compra Frete',amount:900}
    const result=solveCertimLocalFallback('quanto gastei com descrição começando com Frete em dezembro de 2026',{...params,transactions:[...transactions,extra]})
    expect(result?.sourceItems?.map(i=>i.id)).toEqual(['b1','c1'])
  })
  test('nome completo com conjunção não é outra intenção',()=>{expect(ids('Quanto gastei com Insumos e Ingredientes e quanto gastei com Transporte e Logística?')).toEqual(expect.arrayContaining(['a1','b1']));expect(ids('Quanto gastei com Insumos e Ingredientes e quanto gastei com Transporte e Logística?')).not.toContain('c1')})
  test('prefixo de descrição sobrevive à continuação com período novo',()=>{const q=replayCertimContinuation('e em dezembro de 2026',['quanto gastei com descrição começando com Frete em novembro de 2026'],reference,categories);expect(ids(q)).toEqual(expect.arrayContaining(['b1','c1']));expect(ids(q)).not.toContain('a1')})
  test('fatura vinculada tem autoridade sobre a data legada da compra, não a data da competência',()=>{const tx={id:'t',context:'personal',type:'expense',status:'pending',amount:640,credit_card_id:'card',invoice_id:'inv',affects_balance:true,date:'2026-12-15',due_date:'2026-12-15'};const invoice={id:'inv',credit_card_id:'card',context:'personal',status:'open',due_date:'2027-01-17',closing_date:'2027-01-10',total_amount:1150,paid_amount:0};const state=getFinancialTransactionState(tx,{today:'2026-12-29',invoices:[invoice]});expect(state).toMatchObject({pending:true,overdue:false,scheduled:true});expect(resolveKnownCommitments('personal',[tx],{creditCards:[{id:'card',context:'personal',closing_day:10,due_day:17}],creditInvoices:[invoice]} as any,reference).entries.map(e=>[e.id,e.amount,e.overdue])).toEqual([['invoice:inv',1150,false]])})
})

test('faturas com vínculos explícitos diferentes não compartilham o mesmo ciclo calculado',()=>{
 const card={id:'card',context:'personal',closing_day:10,due_day:17}
 const january={id:'jan',credit_card_id:'card',context:'personal',status:'open',closing_date:'2027-01-10',due_date:'2027-01-17',total_amount:100,paid_amount:0}
 const february={...january,id:'feb',closing_date:'2027-02-10',due_date:'2027-02-17',total_amount:640}
 const purchase={id:'a',context:'personal',type:'expense',status:'pending',amount:640,credit_card_id:'card',invoice_id:'feb',date:'2026-12-15'}
 const unlinked={...purchase,id:'b',invoice_id:undefined,amount:100,date:'2026-12-16'}
 const result=resolveKnownCommitments('personal',[purchase,unlinked],{creditCards:[card],creditInvoices:[january,february]} as any,reference)
 expect(result.entries.map(e=>[e.id,e.amount])).toEqual([['invoice:jan',100],['invoice:feb',640]])
})

test('um identificador pago fora do cartão/contexto não liquida a compra',()=>{
 const tx={id:'x',context:'personal',type:'expense',status:'pending',amount:90,credit_card_id:'personal-card',invoice_id:'wrong',date:'2026-12-15',due_date:'2026-12-20'}
 const foreign={id:'wrong',context:'dfl',credit_card_id:'company-card',status:'paid',due_date:'2026-12-17'}
 expect(getFinancialTransactionState(tx,{today:'2026-12-29',invoices:[foreign],paidInvoiceIds:new Set(['wrong'])})).toMatchObject({settled:false,pending:true,overdue:true})
})
