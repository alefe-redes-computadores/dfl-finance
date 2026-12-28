import {solveCertimLocalFallback,replayCertimContinuation} from '@/lib/financialReadOnlyQuestions'
const reference=new Date(2026,11,28,12),context='dfl' as const
const categories=[{id:'a',name:'Mercadorias atacado'},{id:'b',name:'Combustível frota'},{id:'c',name:'Serviços digitais'},{id:'d',name:'Vendas balcão'}]
const accounts=[{id:'x',name:'Banco Horizonte',context},{id:'y',name:'Caixa Central',context}]
const transactions=[
{id:'m',type:'expense',context,status:'done',category_id:'a',account_id:'x',date:'2026-12-10',amount:300,description:'Compra estoque'},
{id:'f',type:'expense',context,status:'done',category_id:'b',account_id:'y',date:'2026-12-11',amount:120,description:'Abastecimento'},
{id:'s',type:'expense',context,status:'done',category_id:'c',account_id:'x',date:'2026-12-12',amount:80,description:'Hospedagem'},
{id:'p',type:'expense',context,status:'pending',category_id:'c',account_id:'y',date:'2026-12-13',amount:50,description:'Servidor pendente'},
{id:'v',type:'income',context,status:'done',category_id:'d',account_id:'x',date:'2026-12-14',amount:600,description:'Venda cartão'},
{id:'w',type:'income',context,status:'done',category_id:'d',account_id:'y',date:'2026-12-15',amount:400,description:'Venda dinheiro'},
{id:'o',type:'expense',context:'personal',status:'done',category_id:'a',account_id:'x',date:'2026-12-12',amount:9999},
]
const params={context,reference,categories,transactions,accounts}
const result=(q:string)=>solveCertimLocalFallback(q,params)!
const message=(q:string)=>{const r=result(q);return [r?.title,...(r?.lines||[])].join(' ')}
it('exclusão antes do maior: restam 120 e 80',()=>{
 const r=result('qual categoria teve maior despesa em dezembro excluindo Mercadorias?')
 expect(r.lines.join(' ')).toMatch(/Maior categoria.*Combustível frota.*120,00/)
 expect(r.sourceItems?.map(x=>x.id)).not.toContain('m')
})
it('dupla exclusão antes de agregação e ranking',()=>{
 const r=result('qual maior categoria de gastos em dezembro sem Mercadorias e Combustível?')
 expect(r.lines.join(' ')).toMatch(/Maior categoria.*Serviços digitais.*80,00/)
 expect(r.sourceItems?.map(x=>x.id)).not.toEqual(expect.arrayContaining(['m','f']))
})
it('correção preserva exclusão e altera operador',()=>{
 const q=replayCertimContinuation('na verdade, a menor categoria de despesas',['qual maior categoria de despesas em dezembro sem Mercadorias'],reference)
 expect(message(q)).toMatch(/Menor categoria.*Serviços digitais.*80,00/)
 expect(result(q).sourceItems?.map(x=>x.id)).not.toContain('m')
})
it('composta com filtro por conta e resultado por métrica',()=>{
 const r=message('quanto recebi na conta Banco Horizonte e quanto gastei na conta Caixa Central em dezembro?')
 expect(r).toContain('600,00');expect(r).toContain('120,00');expect(r).not.toContain('1.000,00');expect(r).not.toContain('500,00')
})
it('participação sobre total não equivale a variação entre entidades',()=>{
 const r=message('compare a participação percentual de Mercadorias no total de despesas de dezembro')
 expect(r).toContain('60%');expect(r).toContain('500,00');expect(r).not.toContain('Variação')
})
it('origem de receitas por conta não inclui despesas',()=>{
 const r=result('qual a origem das receitas realizadas por conta em dezembro?')
 expect(r.lines.join(' ')).toMatch(/Banco Horizonte.*600,00/)
 expect(r.lines.join(' ')).toMatch(/Caixa Central.*400,00/)
 expect(r.sourceItems?.map(x=>x.id).sort()).toEqual(['v','w'])
})
it('compara contas na mesma base isolada',()=>{
 const r=message('compare despesas de Banco Horizonte com Caixa Central em dezembro')
 expect(r).toContain('380,00');expect(r).toContain('120,00');expect(r).toContain('-260,00')
})
it('correção sucessiva adiciona exclusão sem reincluir a anterior',()=>{
 const q=replayCertimContinuation('na verdade, a maior categoria de despesas sem Combustível',['qual maior categoria de despesas em dezembro sem Mercadorias'],reference)
 expect(message(q)).toMatch(/Maior categoria.*Serviços digitais.*80,00/)
 expect(result(q).sourceItems?.map(x=>x.id)).not.toContain('m')
 expect(result(q).sourceItems?.map(x=>x.id)).not.toContain('f')
})
it('exclusão incompleta e conta desconhecida não viram consulta irrestrita',()=>{
 expect(message('qual maior categoria de gastos em dezembro sem Mercadorias e Desconhecida')).toMatch(/critérios|excluídas/)
 expect(message('quanto gastei na conta Desconhecida em dezembro')).toMatch(/Não identifiquei a conta/)
})
it('participação de conta tem por denominador as despesas de todas as contas',()=>{
 const r=message('qual a participação percentual da conta Banco Horizonte no total de despesas em dezembro?')
 expect(r).toContain('380,00');expect(r).toContain('500,00');expect(r).toContain('76%')
})
it('composta com verbos sem repetir quanto mantém as duas métricas',()=>{
 const r=message('quanto recebi na conta Banco Horizonte e gastei na conta Caixa Central em dezembro')
 expect(r).toContain('600,00');expect(r).toContain('120,00');expect(r).not.toContain('1.000,00')
})
it('não perde entidade desconhecida em lista separada por vírgulas',()=>{
 expect(message('qual maior categoria de gastos em dezembro sem Mercadorias, Desconhecida')).toMatch(/critérios|excluídas/)
})
