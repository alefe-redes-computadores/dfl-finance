import { buildMonthlyCashProjection, buildAnalysisCashSeries, buildUnifiedCashProjection } from '@/lib/financialProjection'
import { solveCertimLocalFallback } from '@/lib/financialReadOnlyQuestions'

const now = new Date(2026, 11, 27, 12)
const context = 'dfl' as const
const accounts = [{context, balance: 1000, id: 'a'}, {context: 'personal', balance: 9000, id: 'other'}]
const transactions = [
  {id:'late', context, status:'pending', type:'expense', amount:100, date:'2026-12-20'},
  {id:'future', context,status:'pending', type:'expense', amount:200,date:'2027-01-05'},
  {id:'paid',context,status:'done',type:'income',amount:500,date:'2026-12-12'},
  {id:'other',context:'personal',status:'pending',type:'expense',amount:800,date:'2027-01-05'},
]
const data = {context, now, categories:[], accounts, transactions}
it('starts at real balance, includes overdue once, and keeps scopes isolated', () => {
  const result = buildMonthlyCashProjection(data, 2)
  expect(result.points.map(p=>p.balance)).toEqual([1000,900,700,700])
  expect(result.points.map(p=>p.knownExpense)).toEqual([0,100,200,0])
  expect(result.accountCount).toBe(1)
})
it('Certim and monthly projection agree on future cash rather than adding realized income again', () => {
  const result = solveCertimLocalFallback('qual a projeção para janeiro de 2027?', {...data, reference:now})
  const text = result?.lines.join(' ')
  expect(text).toContain('700,00')
  expect(text).toContain('1.000,00')
  expect(text).not.toContain('9.000,00')
})

it('uses the same monthly scenarios and daily cash authority in Analysis', () => {
  const analysis = buildAnalysisCashSeries(data, 2)
  expect(analysis.projections.map(p=>p.realista)).toEqual([1000,900,700,700])
  expect(analysis.projections.map(p=>[p.knownIncome,p.knownExpense,p.estimatedIncome,p.estimatedExpense])).toEqual([[0,0,0,0],[0,100,0,0],[0,200,0,0],[0,0,0,0]])
  expect(analysis.projections.map(p=>p.otimista)).toEqual(buildMonthlyCashProjection(data,2,'optimistic').points.map(p=>p.balance))
  expect(analysis.projections.map(p=>p.pessimista)).toEqual(buildMonthlyCashProjection(data,2,'pessimistic').points.map(p=>p.balance))
  expect(analysis.dailyProjection.map(p=>p.projected_balance)).toEqual(buildUnifiedCashProjection(data).dailyProjection.map(p=>p.balance))
  expect(buildAnalysisCashSeries({...data, accounts:accounts.filter(a=>a.context==='personal'), transactions:transactions.filter(t=>t.context==='personal')}).projections).toEqual([])
})

it('shows a future invoice once even when the context has no registered cash account', () => {
  const input = {
    context: 'personal' as const,
    now, accounts: [], categories: [],
    transactions: [{id:'purchase',context:'personal',type:'expense',status:'pending',amount:640,date:'2026-12-27',credit_card_id:'card',invoice_id:'invoice',affects_balance:false}],
    creditCards: [{id:'card',context:'personal',closing_day:10,due_day:17}],
    creditInvoices: [{id:'invoice',context:'personal',credit_card_id:'card',due_date:'2027-01-17',total_amount:640,paid_amount:0,status:'open'}],
  }
  const monthly = buildMonthlyCashProjection(input, 2)
  expect(monthly.accountCount).toBe(0)
  expect(monthly.points.map(p=>p.balance)).toEqual([0,0,-640,-640])
  expect(buildAnalysisCashSeries(input,2).projections.map(p=>p.realista)).toEqual([0,0,-640,-640])
  expect(buildAnalysisCashSeries(input,2).projections.reduce((sum,p)=>sum+p.knownExpense,0)).toBe(640)
})
