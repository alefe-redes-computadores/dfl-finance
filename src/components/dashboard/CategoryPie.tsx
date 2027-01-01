'use client'

import React from 'react'
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts'
import { PieChart as PieChartIcon } from 'lucide-react'

interface CategoryData {
  name: string
  value: number
  color: string
}

interface CategoryPieProps {
  pfData: CategoryData[]
  pjData: CategoryData[]
  title?: string
  scope?: 'personal' | 'dfl'
}

const COLORS = ['#14b8a6', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316', '#10b981', '#6366f1']

function CategoryPieComponent({ pfData, pjData, title = 'Distribuição de Gastos', scope }: CategoryPieProps) {
  const distinct = (items: CategoryData[]) => {
    const used = new Set<string>()
    return items.map((item,index) => {
      const requested = item.color?.toLowerCase()
      const color = requested && !used.has(requested) ? requested : COLORS.find(c => !used.has(c)) || `hsl(${Math.round(index * 137.508)%360} 65% 48%)`
      used.add(color)
      return {...item,color}
    })
  }
  const visiblePF = scope === 'dfl' ? [] : distinct(pfData)
  const visiblePJ = scope === 'personal' ? [] : distinct(pjData)
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(val)
  }

  const createTooltip = (scopeData: CategoryData[]) => function CategoryTooltip({ active, payload }: any) {
    if (active && payload && payload.length) {
      const data = payload[0].payload
      const total = (scopeData || []).reduce((sum, item) => sum + item.value, 0)
      const percent = total > 0 ? ((data.value / total) * 100).toFixed(1) : '0.0'

      return (
        <div className="bg-white/95 dark:bg-slate-800/95 backdrop-blur-md p-4 rounded-[20px] shadow-[0_8px_30px_rgba(0,0,0,0.12)] border border-gray-50 dark:border-slate-700/50 flex flex-col gap-1 z-50">
          <div className="flex items-center gap-2 mb-1">
            <span className="w-3 h-3 shrink-0 rounded-full" style={{ backgroundColor: data.color || COLORS[0] }} />
            <p className="font-bold text-gray-800 dark:text-gray-100 text-[13px] break-words max-w-[160px] min-w-0">{data.name}</p>
          </div>
          <p className="text-[15px] font-bold text-gray-600 dark:text-gray-300 ml-5">{formatCurrency(data.value)}</p>
          <p className="text-[11px] font-bold text-gray-400 dark:text-gray-500 ml-5">{percent}% do total</p>
        </div>
      )
    }
    return null
  }

  const PfTooltip = createTooltip(visiblePF)
  const PjTooltip = createTooltip(visiblePJ)

  const hasData = (visiblePF?.length > 0) || (visiblePJ?.length > 0)

  if (!hasData) {
    return (
      <div className="bg-white dark:bg-slate-800 rounded-[24px] p-4 shadow-sm border border-gray-50 dark:border-slate-700/50 text-center py-7 flex flex-col items-center justify-center transition-colors duration-300">
        <div className="w-12 h-12 bg-gray-50 dark:bg-slate-700/50 rounded-full flex items-center justify-center mb-3">
          <PieChartIcon size={24} className="text-gray-400 dark:text-gray-500" />
        </div>
        <p className="text-gray-500 dark:text-gray-400 text-sm font-medium">Nenhuma distribuição registrada.</p>
      </div>
    )
  }

  return (
    <div className="bg-white dark:bg-slate-800 rounded-[28px] p-6 shadow-sm border border-gray-50 dark:border-slate-700/50 transition-colors duration-300">
      <h3 className="font-bold text-[16px] text-gray-800 dark:text-gray-100 mb-6">{title}</h3>
      
      <div className={`grid ${scope ? 'grid-cols-1' : 'grid-cols-2'} gap-4 mb-4`}>
        {/* PF */}
        {scope !== 'dfl' && (
        <div className="bg-gray-50/50 dark:bg-slate-700/20 p-4 rounded-[24px]">
          <p className="text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest text-center mb-4">Pessoal (PF)</p>
          <div className="h-[140px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={visiblePF}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={35}
                  outerRadius={65}
                  paddingAngle={4}
                  stroke="none" // Remove a borda branca ao redor das fatias
                >
                  {visiblePF.map((entry, index) => (
                    <Cell key={`pf-${index}`} fill={entry.color || COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip content={<PfTooltip />} cursor={{ fill: 'transparent' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        )}
        {/* PJ */}
        {scope !== 'personal' && (
        <div className="bg-gray-50/50 dark:bg-slate-700/20 p-4 rounded-[24px]">
          <p className="text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest text-center mb-4">Empresa (PJ)</p>
          <div className="h-[140px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={visiblePJ}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={35}
                  outerRadius={65}
                  paddingAngle={4}
                  stroke="none"
                >
                  {visiblePJ.map((entry, index) => (
                    <Cell key={`pj-${index}`} fill={entry.color || COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip content={<PjTooltip />} cursor={{ fill: 'transparent' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
        )}
      </div>

      <div className="space-y-3">
        {([{label:'Pessoal',data:visiblePF},{label:'Empresa',data:visiblePJ}]).filter(group=>group.data.length).map(group=>
          <div key={group.label} className="min-w-0">
            {!scope && <p className="mb-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">{group.label}</p>}
            <ul className="divide-y divide-gray-100 dark:divide-slate-700/50">
              {group.data.map((item,index)=><li key={index} className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 py-2 text-xs">
                <span className="flex min-w-0 flex-1 items-baseline gap-2 break-words"><span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{backgroundColor:item.color}}/><span className="min-w-0 break-words">{item.name}</span></span>
                <strong className="font-semibold tabular-nums">{formatCurrency(item.value)}</strong>
              </li>)}
            </ul>
          </div>)}
      </div>
    </div>
  )
}

// MEMOIZADO: só re-renderiza se as props mudarem
export default React.memo(CategoryPieComponent)
