import { solveCertimLocalFallback, replayCertimContinuation } from '@/lib/financialReadOnlyQuestions'
const reference=new Date(2026,11,28,12)
const context='dfl' as const
const categories=[{id:'food',name:'Alimentação'},{id:'fuel',name:'Combustível'}]
const transactions=[
 {id:'a',context,type:'expense',status:'done',category_id:'food',amount:125,date:'2026-12-10',description:'Compra A'},
 {id:'b',context,type:'expense',status:'done',category_id:'fuel',amount:40,date:'2026-12-10',description:'Compra B'},
 {id:'c',context,type:'expense',status:'done',category_id:'food',amount:30,date:'2026-11-10',description:'Compra C'},
 {id:'d',context,type:'income',status:'done',amount:200,date:'2026-12-10',description:'Venda'},
 {id:'e',context:'personal',type:'expense',status:'done',category_id:'food',amount:999,date:'2026-12-10'},
]
const params={reference,context,categories,transactions}
const answer=(q:string)=>{const a=solveCertimLocalFallback(q,params);return [a?.title,...(a?.lines||[])].join(' ')}
it('compara a mesma base em períodos diferentes sem colapsar',()=>{
 const result=answer('Compare despesas de novembro de 2026 com dezembro de 2026')
 expect(result).toMatch(/Comparação/i);expect(result).toContain('30,00');expect(result).toContain('165,00');expect(result).not.toContain('999,00')
})
it('distingue dia explícito e intervalo civil',()=>{
 const result=answer('quanto gastei entre 10/11/2026 e 10/12/2026?')
 expect(result).toContain('195,00');expect(result).toContain('10/11/2026');expect(result).toContain('10/12/2026')
 expect(answer('quanto gastei no dia 10/11/2026?')).toContain('30,00')
})
it('preserva menor categoria e o período ao corrigir intenção',()=>{
 const q=replayCertimContinuation('na verdade, a menor categoria de despesas',['qual categoria teve mais gastos em dezembro de 2026?'],reference)
 const result=answer(q);expect(result).toMatch(/Menor categoria.*Combustível/i)
})
it('compara categorias nomeadas usando nomes canônicos e a mesma base',()=>{
 const result=answer('Compare gastos com Alimentação e Combustível em dezembro de 2026')
 expect(result).toMatch(/Comparação/i);expect(result).toContain('Alimentação');expect(result).toContain('Combustível');expect(result).toContain('125,00');expect(result).toContain('40,00')
})
it('não descarta a segunda métrica de uma composta com ranking',()=>{
 const result=answer('qual foi a maior despesa e quanto gastei em dezembro de 2026?')
 expect(result).toContain('Compra A');expect(result).toContain('165,00')
})

it('preserva ordem textual da comparação, independente da ordem do cadastro',()=>{
 const result=answer('Compare gastos com Combustível e Alimentação em dezembro de 2026')
 expect(result.indexOf('Combustível')).toBeLessThan(result.indexOf('Alimentação'))
 expect(result).toContain('85,00')
})
it('não mistura bases de estado numa comparação',()=>{
 expect(answer('compare despesas realizadas de novembro de 2026 com despesas pendentes de dezembro de 2026')).toMatch(/precisa de critérios/)
})

it('reconcilia competência reconhecida, realizado e pendente sem dupla contagem',()=>{
 const rows=[...transactions,
  {id:'f',context,type:'expense',status:'pending',category_id:'food',amount:80,date:'2026-12-10'},
  {id:'g',context,type:'expense',status:'pending',category_id:'fuel',amount:25,date:'2026-12-10',credit_card_id:'card'},
 ]
 const query=(q:string)=>{const r=solveCertimLocalFallback(q,{...params,transactions:rows});return [r?.title,...(r?.lines||[])].join(' ')}
 const result=query('compare despesas de novembro de 2026 com dezembro de 2026')
 expect(result).toContain('competência reconhecida')
 expect(result).toContain('190,00')
 expect(result).toContain('Realizado: R$ 165,00 · pendente: R$ 105,00')
 expect(result).toMatch(/Diferença.*160,00/)
 expect(result).not.toContain('270,00')
 expect(query('compare despesas pendentes de novembro de 2026 com dezembro de 2026')).toMatch(/Diferença.*105,00/)
})
