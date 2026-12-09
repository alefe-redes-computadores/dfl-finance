/** FIN-B01 — projection of V85 outputs, never a second calculation engine. */
import type { FinancialInsight, InsightRecordRef, FinancialIntelligenceContext } from '@/lib/financial-intelligence/types'

export type InsightComparison = {
  unit: 'money' | 'percent'
  current: number
  baseline: number
  currentLabel: string
  baselineLabel: string
  deltaPercent?: number
  estimated: boolean
}
const comparisonLabels: Record<string, readonly [InsightComparison['unit'], string, string, boolean]> = {
  expense_trend: ['money','Despesas no intervalo atual','Mesmo intervalo do mês anterior',false],
  income_trend: ['money','Receitas no intervalo atual','Mesmo intervalo do mês anterior',false],
  category_spike: ['money','Categoria no intervalo atual','Mesmo intervalo do mês anterior',false],
  weekly_expense: ['money','Semana atual até hoje','Semana anterior',false],
  expense_pace: ['money','Projeção do mês','Média mensal histórica',true],
  budget_risk: ['money','Gasto realizado no ciclo','Valor disponível no ciclo',false],
  budget_pace: ['percent','Orçamento consumido','Tempo decorrido no ciclo',false],
  credit_card: ['money','Exposição aberta','Limite total',false],
  future_commitments: ['money','Compromissos em aberto','Saldo atual',false],
}
export function selectInsightComparison(insight: FinancialInsight): InsightComparison | undefined {
  const labels = comparisonLabels[insight.type] || (insight.id === 'low-cash-buffer' ? ['money','Saldo atual','Média mensal de despesas',false] as const : undefined)
  const {currentValue,baselineValue,deltaPercent} = insight
  if (!labels || typeof currentValue !== 'number' || typeof baselineValue !== 'number' ||
      !Number.isFinite(currentValue) || !Number.isFinite(baselineValue)) return undefined
  return {unit:labels[0],currentLabel:labels[1],baselineLabel:labels[2],estimated:labels[3],
    current:currentValue,baseline:baselineValue,
    ...(typeof deltaPercent === 'number' && Number.isFinite(deltaPercent) ? {deltaPercent} : {})}
}

const routes = {transaction:'/transactions/details',budget:'/budgets/details',goal:'/goals/details'} as const
export function selectInsightRecordRefs(value: readonly InsightRecordRef[] | undefined, context: FinancialIntelligenceContext): InsightRecordRef[] {
  const seen=new Set<string>(), result:InsightRecordRef[]=[]
  for (const row of value || []) {
    if (!row || row.context!==context || !Object.prototype.hasOwnProperty.call(routes,row.kind) ||
        typeof row.id!=='string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(row.id)) continue
    const key=row.kind+':'+row.id
    if(seen.has(key))continue
    seen.add(key);result.push(row)
    if(result.length>=9)break
  }
  return result
}
export function insightRecordHref(row: InsightRecordRef): string {
  return routes[row.kind]+'?id='+encodeURIComponent(row.id)
}
