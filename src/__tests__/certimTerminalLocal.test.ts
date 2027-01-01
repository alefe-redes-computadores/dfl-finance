import { answerFinancialReadOnlyQuestion, expandCertimContinuation, replayCertimContinuation, interpretFinancialReadOnlyQuestion, solveCertimLocalFallback } from '@/lib/financialReadOnlyQuestions'

const reference = new Date(2026, 11, 27, 12)
const context = 'dfl' as const
const categories = [{ id: 'c', name: 'Fornecedores' }]
const transactions = [
  { id: 'a', context, type: 'expense', credit_card_id: 'card', status: 'pending', category_id: 'c', amount: 150, date: '2026-12-10' },
  { id: 'b', context, type: 'expense', status: 'done', category_id: 'c', amount: 70, date: '2026-11-10' },
  { id: 'c', context: 'personal', type: 'expense', status: 'done', category_id: 'c', amount: 1000, date: '2026-12-10' },
]
const params = { context, categories, transactions, reference, accounts: [{ context, balance: 250, name: 'Conta' }] }

it('labels pending-card category totals by competence, not payment', () => {
  const answer = solveCertimLocalFallback('quanto gastei com Fornecedores em dezembro?', params)
  expect(answer?.lines.join(' ')).toContain('Total por competência')
  expect(answer?.lines.join(' ')).toContain('150,00')
  expect(answer?.lines.join(' ')).not.toContain('1.000,00')
  const ranking = answerFinancialReadOnlyQuestion(interpretFinancialReadOnlyQuestion('gastos por categoria', reference)!, transactions, categories, context, reference)
  expect(ranking.pendingCardCount).toBe(1)
  expect(ranking.detail).toContain('competência')
})

it('answers distinct clauses and preserves explicitly different periods', () => {
  const answer = solveCertimLocalFallback('quanto gastei com Fornecedores em novembro e qual meu saldo?', params)
  expect(answer?.lines.join(' ')).toContain('70,00')
  expect(answer?.lines.join(' ')).toContain('250,00')
})

it('inherits a metric, not prior values, for a follow-up in the same conversation', () => {
  const query = expandCertimContinuation('e em novembro?', 'quanto gastei com Fornecedores em dezembro?', reference)
  const result = solveCertimLocalFallback(query, params)
  expect(result?.lines.join(' ')).toContain('70,00')
  expect(result?.lines.join(' ')).not.toContain('150,00')
})

it('does not crash for unknown named categories in free-form questions', () => {
  expect(solveCertimLocalFallback('me diga quanto gastei com categoria inexistente em dezembro', params)?.title).toMatch(/não encontrada/)
})

it('replays successive followups from the scoped conversation instead of losing their metric', () => {
  const query = replayCertimContinuation('e as receitas?', ['quanto gastei com Fornecedores em dezembro?', 'e em novembro?'], reference)
  expect(query).toBe('quanto recebi em 11/2026')
})

it('R17 resolves full civil dates before month shorthand and does not turn 01/12/2026 into January 2012', () => {
  const row = { ...transactions[0], id:'day', status:'done', credit_card_id:undefined, amount:42, date:'2026-12-01' }
  const result = solveCertimLocalFallback('qual foi a maior despesa na Empresa em 01/12/2026?', {...params,transactions:[...transactions,row]})
  expect(result?.title).toContain('01/12/2026')
  expect(result?.lines.join(' ')).toContain('42,00')
  expect(result?.lines.join(' ')).not.toContain('150,00')
  expect(result?.lines.join(' ')).not.toContain('2012')
})

it('R17 handles a list of three independent metrics and corrections without retaining balance', () => {
  const result = solveCertimLocalFallback('quero saldo, receitas e despesas em dezembro 2026', params)
  expect(result?.title).toMatch(/múltiplos temas/)
  expect(result?.lines.join(' ')).toContain('250,00')
  expect(result?.lines.join(' ')).toContain('150,00')
  expect(result?.lines.join(' ')).toMatch(/Receitas do período/)
  const corrected = replayCertimContinuation('Na verdade, quero as despesas', ['quero saldo, receitas e despesas em novembro'], reference)
  const answer = solveCertimLocalFallback(corrected, params)
  expect(answer?.lines.join(' ')).toContain('70,00')
  expect(answer?.lines.join(' ')).not.toContain('250,00')
})

it('R17 distinguishes company qualifier from a named category and refuses a different scope', () => {
  expect(solveCertimLocalFallback('qual categoria teve mais gastos na empresa?',params)?.lines.join(' ')).toContain('Fornecedores')
  expect(solveCertimLocalFallback('quanto gastei no pessoal?',params)?.title).toBe('Contexto diferente')
})

it('R17 same scoped authority answers a named account without mixing other accounts or payment states',()=>{
 const result=solveCertimLocalFallback('quanto gastei na conta Principal em dezembro de 2026?',{...params,
  accounts:[{id:'principal',context,name:'Principal'},{id:'outra',context,name:'Outra'}],
  transactions:[
   {...transactions[0],id:'paid',credit_card_id:undefined,account_id:'principal',status:'done',amount:60},
   {...transactions[0],id:'pending',account_id:'principal',amount:40},
   {...transactions[0],id:'other-account',account_id:'outra',amount:900}
  ]})
 expect(result?.lines.join(' ')).toContain('Conta: Principal')
 expect(result?.lines.join(' ')).toContain('60,00')
 expect(result?.lines.join(' ')).toContain('40,00')
 expect(result?.lines.join(' ')).not.toContain('900,00')
})

it('R17 receivables are not account balance: a partly settled debtor remains open only for the remainder',()=>{
 const answer=solveCertimLocalFallback('quanto tenho para receber?',{...params,commitments:{debts:[{id:'debtor',context,total_amount:100,paid_amount:30,status:'partial'}]}})
 expect(answer?.lines.join(' ')).toContain('70,00')
 expect(answer?.lines.join(' ')).not.toContain('250,00')
})

it('resolves named civil days, ISO dates and state-only followups using the original period',()=>{
  for(const question of ['quanto gastei no dia 10 de dezembro de 2026','quanto gastei em 2026-12-10']){
    const answer=solveCertimLocalFallback(question,params)
    expect(answer?.title).toContain('10/12/2026')
    expect(answer?.lines.join(' ')).toContain('150,00')
    expect(answer?.lines.join(' ')).not.toContain('70,00')
  }
  const query=replayCertimContinuation('e os pendentes?',['quanto gastei em dezembro'],reference)
  const answer=solveCertimLocalFallback(query,params)
  expect(answer?.lines.join(' ')).toContain('Filtro pendente: **R$ 150,00**')
  expect(answer?.sourceItems?.map(row=>row.id)).toEqual(['a'])
})

it('explicit date account filters do not fall back to all accounts',()=>{
  const rows=[{...transactions[0],id:'scoped',account_id:'a'},{...transactions[0],id:'other',account_id:'b',amount:999}]
  const answer=solveCertimLocalFallback('quanto gastei na conta Principal em 10/12/2026',{...params,transactions:rows,accounts:[{id:'a',name:'Principal',context,balance:5},{id:'b',name:'Outra',context,balance:99}]})
  expect(answer?.lines.join(' ')).toContain('150,00')
  expect(answer?.lines.join(' ')).not.toContain('999,00')
})

it('explains capabilities without pretending to mutate data or requiring an external AI',()=>{
  const answer=solveCertimLocalFallback('o que você consegue fazer?',params)
  expect(answer?.lines.join(' ')).toContain('modo de leitura')
  expect(answer?.lines.join(' ')).not.toContain('Gemini')
})
