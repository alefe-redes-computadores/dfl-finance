import type { InsightComparison } from '@/lib/insightEvidencePresentation'
const format=(n:number,unit:InsightComparison['unit'])=>unit==='money'?n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):n.toLocaleString('pt-BR',{maximumFractionDigits:1})+'%'
export default function InsightComparisonPanel({comparison}: {comparison:InsightComparison}) {
  const {current,baseline,unit}=comparison
  // Bars are a display scale only; never alter or recompute financial values.
  const bars=current>=0&&baseline>=0&&Math.max(current,baseline)>0
  const max=Math.max(current,baseline)
  return <figure className="rounded-2xl bg-slate-100/80 p-3 dark:bg-slate-800">
    <figcaption className="mb-3 text-[10px] font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300">{comparison.estimated?'Comparação · projeção':'Comparação · evidência financeira'}</figcaption>
    {([{label:comparison.baselineLabel,value:baseline,tone:'bg-slate-400'},{label:comparison.currentLabel,value:current,tone:'bg-violet-500'}]).map(row=><div key={row.label} className="mb-3 last:mb-0"><div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1"><span className="text-xs text-slate-600 dark:text-slate-300">{row.label}</span><span className="text-sm font-bold tabular-nums">{format(row.value,unit)}</span></div>{bars&&<div aria-hidden="true" className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><div className={`h-full rounded-full ${row.tone}`} style={{width:(row.value/max*100)+'%'}}/></div>}</div>)}
    {comparison.deltaPercent!==undefined&&<p className="mt-3 text-xs font-medium text-violet-700 dark:text-violet-300">Variação informada pelo motor: {comparison.deltaPercent>0?'+':''}{comparison.deltaPercent.toLocaleString('pt-BR',{maximumFractionDigits:1})}%</p>}
  </figure>
}
