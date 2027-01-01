import { buildFinancialIntelligence } from '@/lib/financial-intelligence'
import { buildForecastBasis, civilISO } from '@/lib/financialForecast'
import { resolveKnownCommitments } from '@/lib/financialCommitments'
import { projectKnownAndEstimatedCash } from '@/lib/financialPlanning'
import type { BuildFinancialIntelligenceInput } from '@/lib/financial-intelligence/types'
import type { ProjectionData } from '@/hooks/useProjection'

/** The chart and financial center share cash facts and the same estimator. */
export function buildUnifiedCashProjection(input: BuildFinancialIntelligenceInput):ProjectionData {
  const now=input.now||new Date(),today=civilISO(now)
  const intelligence=buildFinancialIntelligence(input),basis=buildForecastBasis(input.transactions,input.context,now,true)
  const known=resolveKnownCommitments(input.context,input.transactions,input,now)
  const p=projectKnownAndEstimatedCash(intelligence.snapshot.accountBalance,known.entries,basis.dailyIncome,basis.dailyExpense,30,now)
  const lowest=Math.min(intelligence.snapshot.accountBalance,...p.points.map(x=>x.balance))
  const first=p.points.findIndex(x=>x.balance<0),isAtRisk=lowest<0
  const riskLevel=isAtRisk?(first<=6?'critical':'high'):intelligence.snapshot.accountBalance>0&&lowest<intelligence.snapshot.accountBalance*0.2?'medium':'low'
  const sampleNote=basis.confidence==='low'?'Amostra limitada; estimativa comportamental conservadora. ':''
  const recommendation=sampleNote+(isAtRisk?`O caixa projetado fica negativo em ${p.points[first]?.day||today}. Recebimentos futuros dependem de confirmação.`:'Projeção combina compromissos datados e tendência residual; não é garantia de saldo.')+(known.warnings.length?' Há dados fora da projeção.':'')
  const pendingDebts=(input.debts||[]).filter(d=>d.context===input.context&&!['paid','cancelled'].includes(String(d.status))).reduce((sum,d)=>sum+Math.max(0,Number(d.total_amount||0)-Number(d.paid_amount||0)),0)
  return {dailyProjection:p.points,currentBalance:intelligence.snapshot.accountBalance,projectedEndBalance:p.points[29].balance,
    dailyAverage:basis.dailyExpense,estimatedDailyExpense:p.estimatedExpense/30,
    knownPayables30:p.knownExpense,knownReceivables30:p.knownIncome,pendingDebts,isAtRisk,riskLevel,
    dayZero:first>=0?first+1:null,recommendation,sampleSize:basis.sampleSize,sampleDays:basis.sampleDays,
    confidence:basis.confidence,outlierCap:basis.cap,cappedDays:basis.cappedDays}
}

export type CashScenario = 'realistic' | 'optimistic' | 'pessimistic'

/** Calendar extension of the same cash authority: model residuals are not
 * additional obligations and each dated commitment enters exactly one window. */
export function buildMonthlyCashProjection(input: BuildFinancialIntelligenceInput, months: number, scenario: CashScenario = 'realistic') {
  const now = input.now || new Date()
  const today = civilISO(now)
  const basis = buildForecastBasis(input.transactions, input.context, now, true)
  const commitments = resolveKnownCommitments(input.context, input.transactions, input, now)
  const accounts = input.accounts.filter(a => a.context === input.context && !a.is_archived)
  let balance = accounts.reduce((sum, a) => sum + Math.round((Number(a.balance) || 0) * 100), 0) / 100
  const incomeFactor = scenario === 'optimistic' ? 1.1 : scenario === 'pessimistic' ? .9 : 1
  const expenseFactor = scenario === 'optimistic' ? .9 : scenario === 'pessimistic' ? 1.1 : 1
  const points = [{month: today, label: 'Hoje', openingBalance: balance, income: 0, expense: 0, balance, knownIncome: 0, knownExpense: 0, estimatedIncome: 0, estimatedExpense: 0}]
  for (let offset = 0; offset <= Math.max(0, Math.min(12, months)); offset++) {
    const start = offset === 0 ? now : new Date(now.getFullYear(), now.getMonth() + offset, 1, 12)
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 0, 12)
    const days = end.getDate() - start.getDate() + 1
    const startIso = civilISO(start), endIso = civilISO(end)
    const entries = commitments.entries.filter(e => e.date <= endIso && (offset === 0 || e.date >= startIso))
    // Today is already represented in the saved account balances; estimate only its remaining days.
    const share = offset === 0 ? (days - 1) / days : 1
    const result = projectKnownAndEstimatedCash(balance, entries, basis.dailyIncome * incomeFactor * share, basis.dailyExpense * expenseFactor * share, days, start)
    const openingCents = Math.round(balance * 100)
    const knownIncomeCents = Math.round(result.knownIncome * 100)
    const knownExpenseCents = Math.round(result.knownExpense * 100)
    const estIncomeCents = Math.round(result.estimatedIncome * 100)
    const estExpenseCents = Math.round(result.estimatedExpense * 100)
    const incomeCents = knownIncomeCents + estIncomeCents
    const expenseCents = knownExpenseCents + estExpenseCents
    const closingCents = openingCents + incomeCents - expenseCents
    balance = closingCents / 100
    points.push({
      month: endIso.slice(0, 7),
      label: offset === 0 ? 'Fim do mês' : end.toLocaleDateString('pt-BR', {month:'short', year:'2-digit'}),
      openingBalance: openingCents / 100,
      income: incomeCents / 100,
      expense: expenseCents / 100,
      balance,
      knownIncome: knownIncomeCents / 100,
      knownExpense: knownExpenseCents / 100,
      estimatedIncome: estIncomeCents / 100,
      estimatedExpense: estExpenseCents / 100,
    })
  }
  return {points, hasFinancialBasis: accounts.length > 0 || points.some(p => p.knownIncome > 0 || p.knownExpense > 0 || p.estimatedIncome > 0 || p.estimatedExpense > 0), confidence: basis.confidence, sampleSize: basis.sampleSize, accountCount: accounts.length, scenarioHasResidual: basis.dailyIncome > 0 || basis.dailyExpense > 0, warnings: commitments.warnings}
}

/** Analysis is a presentation of the very same scenarios as Projections. */
export function buildAnalysisCashSeries(input: BuildFinancialIntelligenceInput, months = 12) {
  const realistic = buildMonthlyCashProjection(input, months, 'realistic')
  if (!realistic.hasFinancialBasis) return {projections: [], dailyProjection: [], accountCount: realistic.accountCount}
  const optimistic = buildMonthlyCashProjection(input, months, 'optimistic')
  const pessimistic = buildMonthlyCashProjection(input, months, 'pessimistic')
  return {
    accountCount: realistic.accountCount,
    projections: realistic.points.map((point, index) => ({
      name: point.label,
      knownIncome: point.knownIncome,
      knownExpense: point.knownExpense,
      estimatedIncome: point.estimatedIncome,
      estimatedExpense: point.estimatedExpense,
      realista: point.balance,
      otimista: optimistic.points[index].balance,
      pessimista: pessimistic.points[index].balance,
    })),
    dailyProjection: buildUnifiedCashProjection(input).dailyProjection.map(point => ({
      projection_date: point.day, projected_balance: point.balance,
    })),
  }
}
