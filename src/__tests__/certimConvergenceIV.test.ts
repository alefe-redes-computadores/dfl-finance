import {solveCertimLocalFallback,replayCertimContinuation} from '@/lib/financialReadOnlyQuestions'
const reference=new Date(2026,11,28,12),context='dfl' as const
const categories=[{id:'a',name:'Alimentação e mercado'},{id:'b',name:'Combustível frota'},{id:'c',name:'Vendas balcão'}]
const transactions=[
 {id:'a1',type:'expense',context,status:'done',category_id:'a',date:'2026-11-10',amount:100,description:'Mercado novembro'},
 {id:'a2',type:'expense',context,status:'done',category_id:'a',date:'2026-12-10',amount:200,description:'Mercado dezembro'},
 {id:'b1',type:'expense',context,status:'done',category_id:'b',date:'2026-12-11',amount:50,description:'Combustível pago'},
 {id:'b2',type:'expense',context,status:'pending',category_id:'b',date:'2026-12-12',amount:80,description:'Combustível pendente'},
 {id:'c1',type:'income',context,status:'done',category_id:'c',date:'2026-11-10',amount:300,description:'Venda novembro'},
 {id:'c2',type:'income',context,status:'done',category_id:'c',date:'2026-12-10',amount:500,description:'Venda dezembro'},
 {id:'x',type:'expense',context:'personal',status:'done',category_id:'a',date:'2026-12-10',amount:9999},
]
const params={context,reference,categories,transactions}
const answer=(q:string)=>{const result=solveCertimLocalFallback(q,params);return [result?.title,...(result?.lines||[])].join(' ')}
it('compõe métricas independentes com datas, sem comparar uma delas consigo mesma',()=>{
 const r=answer('quanto recebi em novembro e quanto gastei em dezembro?')
 expect(r).toMatch(/múltiplos temas/);expect(r).toContain('300,00');expect(r).toContain('250,00');expect(r).not.toContain('Comparação')
})
it('intervalo civil a equivale a até e não comparação',()=>{
 const r=answer('quanto gastei de novembro a dezembro de 2026?')
 expect(r).toContain('350,00');expect(r).not.toContain('Comparação')
})
it('compara categoria distinta em cada período',()=>{
 const r=answer('compare Alimentação de novembro com Combustível de dezembro em despesas')
 expect(r).toContain('100,00');expect(r).toContain('50,00');expect(r).toContain('-50%');expect(r).not.toContain('9.999')
})
it('seleciona menor por estado e não destaca a categoria de competência diferente',()=>{
 const r=answer('qual categoria teve menor gasto pendente em dezembro?')
 expect(r).toMatch(/Menor categoria.*Combustível frota/);expect(r).toContain('80,00')
})
it('percentual de categoria usa o total da mesma base',()=>{
 const r=answer('qual percentual das despesas foi de Alimentação em dezembro?')
 expect(r).toMatch(/80%/);expect(r).toContain('200,00');expect(r).toContain('250,00')
})
it('correção exclui receita e não herda comparação de dois períodos',()=>{
 const q=replayCertimContinuation('não quero receitas, apenas despesas em dezembro',['compare receitas de novembro e dezembro'],reference)
 const r=answer(q);expect(r).toContain('250,00');expect(r).not.toContain('500,00');expect(r).not.toContain('Comparação')
})
it('reconhece nome curto, usando rótulo cadastrado',()=>{
 const r=answer('quanto gastei com combustível em dezembro?')
 expect(r).toContain('Combustível frota');expect(r).toContain('50,00');expect(r).toContain('80,00')
})
it('origem inclui evidência realizada e pendente para consulta por categoria',()=>{
 const r=solveCertimLocalFallback('quanto gastei com Combustível frota em dezembro?',params)
 expect(r?.sourceItems?.map(i=>i.id)).toEqual(expect.arrayContaining(['b1','b2']))
})
it('mantém ano final explícito em todo o intervalo civil',()=>{
 const earlier=solveCertimLocalFallback('quanto gastei de novembro a dezembro de 2025?',params)
 expect(earlier?.title).toContain('2025')
 expect(earlier?.lines.join(' ')).not.toContain('350,00')
})
it('não descarta origem pendente ao consultar categoria exata reconhecida',()=>{
 const r=solveCertimLocalFallback('quanto gastei com Combustível frota em dezembro de 2026',params)
 expect(r?.sourceItems?.map(x=>x.id)).toEqual(expect.arrayContaining(['b1','b2']))
})
