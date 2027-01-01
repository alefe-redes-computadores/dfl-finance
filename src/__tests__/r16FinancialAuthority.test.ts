import { groupLedgerMovements } from '@/lib/ledgerMovementView'
import { getFinancialStateBreakdown } from '@/lib/financialMetrics'
import { solveCertimLocalFallback } from '@/lib/financialReadOnlyQuestions'

it('uses one movement view for both transfer legs without mutating the ledger or filtered scope',()=>{
  const out={id:'out',type:'transfer',transfer_group_id:'pair',transfer_direction:'out'}
  const incoming={id:'in',type:'transfer',transfer_group_id:'pair',transfer_direction:'in'}
  const expense={id:'e',type:'expense'}
  expect(groupLedgerMovements([incoming,out,expense]).map(x=>x.row.id)).toEqual(['out','e'])
  expect(groupLedgerMovements([incoming]).map(x=>x.row.id)).toEqual(['in'])
  expect(groupLedgerMovements([incoming,out,expense])[0].legs).toEqual([incoming,out])
})

it('distinguishes recognized card expense from settled invoice and excludes payment duplication',()=>{
  const common={context:'dfl',date:'2026-12-01',type:'expense'}
  const rows=[
    {...common,id:'a',status:'done',credit_card_id:'card',affects_balance:false,amount:100},
    {...common,id:'b',status:'pending',credit_card_id:'card',invoice_id:'paid',amount:200},
    {...common,id:'settle',status:'done',invoice_id:'paid',amount:200},
    {...common,id:'c',status:'pending',amount:50},
    {...common,id:'d',status:'done',amount:10},
    {...common,id:'e',context:'personal',status:'done',amount:999},
  ]
  const states=getFinancialStateBreakdown(rows,{context:'dfl',paidInvoiceIds:new Set(['paid'])})
  expect(states.competence.expense).toBe(310)
  expect(states.realized.expense).toBe(210)
  expect(states.pending.expense).toBe(150)
  expect(states.rows).toHaveLength(4)
})
it('reports pending-only categories without inventing recognized expenses',()=>{
  const result=solveCertimLocalFallback('quanto gastei com Fornecedores em dezembro?',{
    context:'dfl',reference:new Date(2026,11,20),categories:[{id:'c',name:'Fornecedores'}],
    transactions:[{id:'x',context:'dfl',type:'expense',status:'pending',amount:45,category_id:'c',date:'2026-12-01'}],
  })
  expect(result?.lines.join(' ')).toMatch(/Despesas realizadas: \*\*R\$ 0,00\*\* · pendentes: \*\*R\$ 45,00/)
})
