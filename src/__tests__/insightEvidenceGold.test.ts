import {buildFinancialIntelligence} from '@/lib/financial-intelligence'
import {selectInsightComparison, selectInsightRecordRefs, insightRecordHref} from '@/lib/insightEvidencePresentation'
import type {FinancialInsight, InsightRecordRef} from '@/lib/financial-intelligence/types'

const insight:FinancialInsight={id:'expense-month-spike',type:'expense_trend',severity:'attention',confidence:'medium',title:'Synthetic',message:'Synthetic',sampleSize:5,currentValue:500,baselineValue:400,deltaPercent:25}
test('comparison preserves source values and labels; no inferred delta or fake baseline',()=>{
  expect(selectInsightComparison(insight)).toMatchObject({current:500,baseline:400,deltaPercent:25,unit:'money',estimated:false})
  expect(selectInsightComparison({...insight,baselineValue:undefined})).toBeUndefined()
  expect(selectInsightComparison({...insight,baselineValue:NaN})).toBeUndefined()
  expect(selectInsightComparison({...insight,deltaPercent:undefined})).not.toHaveProperty('deltaPercent')
  expect(selectInsightComparison({...insight,type:'budget_pace'})).toMatchObject({unit:'percent'})
  expect(selectInsightComparison({...insight,type:'expense_pace'})).toMatchObject({estimated:true})
})
test('references are context-bound, deduplicated, and never accepted from a name',()=>{
  const row:InsightRecordRef={kind:'transaction',id:'real-1',context:'personal'}
  expect(selectInsightRecordRefs([row,row,{...row,context:'dfl'},{...row,id:'a name'},{...row,kind:'evil' as any}], 'personal')).toEqual([row])
  expect(insightRecordHref(row)).toBe('/transactions/details?id=real-1')
})
test('canonical engine emits only scoped realized expense ids in expense comparison',()=>{
  const tx=(id:string,context:'personal'|'dfl',date:string,amount:number,status='done',type='expense')=>({id,context,date,amount,status,type,affects_balance:true})
  const result=buildFinancialIntelligence({context:'personal',now:new Date(2026,11,9,12),accounts:[],categories:[],transactions:[
    tx('old','personal','2026-11-05',400),tx('current','personal','2026-12-05',500),tx('foreign','dfl','2026-12-06',999),tx('pending','personal','2026-12-06',100,'pending'),tx('income','personal','2026-12-06',200,'done','income'),
  ]})
  const signal=result.insights.find(row=>row.id==='expense-month-spike')
  expect(signal).toBeDefined()
  expect(selectInsightComparison(signal!)).toMatchObject({current:500,baseline:400,deltaPercent:25})
  expect(signal?.relatedRecords).toEqual([{kind:'transaction',id:'current',context:'personal'}])
})
