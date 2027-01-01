// src/components/dashboard/ProjectionChart.tsx
// Projeção de cenários (12 meses: otimista/realista/pessimista) usada em Análises.
// Distinto de `src/components/ProjectionChart.tsx`, que exibe projeção diária de caixa na Home.
'use client'

import React, { useMemo } from 'react'
import {
  LineChart,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  type TooltipProps,
} from 'recharts'
import { TrendingUp } from 'lucide-react'

interface ProjectionData {
  name: string
  otimista: number
  realista: number
  pessimista: number
  knownIncome: number
  knownExpense: number
  estimatedIncome: number
  estimatedExpense: number
}

interface ProjectionChartProps {
  data?: ProjectionData[]
  title?: string
  accountCount?: number
}

function formatCurrency(val: number) {
  if (!Number.isFinite(val)) return '—'

  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val === 0 ? 0 : val)
}

function formatAxisCurrency(value: number): string {
  if (!Number.isFinite(value)) return '—'
  const absolute = Math.abs(value)
  if (absolute >= 1_000_000) return `${(value / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`
  if (absolute >= 1000) return `${(value / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`
  return `R$ ${value.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`
}

function ProjectionChartComponent({
  data = [],
  title = 'Projeção de Saldo (12 meses)',
  accountCount,
}: ProjectionChartProps) {
  const safeData = useMemo(
    () => data.filter((item) => item && typeof item.name === 'string'),
    [data]
  )

  if (safeData.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-800 rounded-[28px] p-6 shadow-sm border border-gray-50 dark:border-slate-700/50 text-center py-10 transition-colors duration-300">
        <div className="w-12 h-12 bg-gray-50 dark:bg-slate-700/50 rounded-full flex items-center justify-center mx-auto mb-3">
          <TrendingUp size={24} className="text-gray-400" />
        </div>
        <p className="text-gray-400 dark:text-gray-500 text-sm font-medium">
          Nenhum dado de projeção disponível
        </p>
      </div>
    )
  }

  const initial = safeData[0].realista
  const final = safeData[safeData.length - 1].realista
  const bridge = safeData.reduce((total, point) => ({
    knownIncome: total.knownIncome + Math.round(point.knownIncome * 100),
    knownExpense: total.knownExpense + Math.round(point.knownExpense * 100),
    estimatedIncome: total.estimatedIncome + Math.round(point.estimatedIncome * 100),
    estimatedExpense: total.estimatedExpense + Math.round(point.estimatedExpense * 100),
  }), { knownIncome: 0, knownExpense: 0, estimatedIncome: 0, estimatedExpense: 0 })
  const identical = safeData.every(point => Math.round(point.otimista * 100) === Math.round(point.realista * 100) && Math.round(point.pessimista * 100) === Math.round(point.realista * 100))

  const CustomTooltip = ({ active, payload, label }: TooltipProps<number, string>) => {
    if (!active || !payload?.length) return null

    const byKey = Object.fromEntries(
      Object.entries(payload[0].payload || {})
    )

    return (
      <div className="bg-white/95 dark:bg-slate-800/95 backdrop-blur-md p-4 rounded-[20px] shadow-[0_8px_30px_rgba(0,0,0,0.12)] border border-gray-100 dark:border-slate-700/50 z-50">
        <p className="font-bold text-gray-800 dark:text-gray-100 text-sm mb-3 border-b pb-2">
          {label}
        </p>
        <div className="space-y-2 text-[13px] font-medium">
          <p className="text-emerald-600 dark:text-emerald-400 flex justify-between gap-6">
            Otimista:
            <span className="font-bold">{formatCurrency(Number(byKey.otimista))}</span>
          </p>
          <p className="text-blue-600 dark:text-blue-400 flex justify-between gap-6">
            Realista:
            <span className="font-bold">{formatCurrency(Number(byKey.realista))}</span>
          </p>
          <p className="text-red-500 dark:text-red-400 flex justify-between gap-6">
            Pessimista:
            <span className="font-bold">{formatCurrency(Number(byKey.pessimista))}</span>
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="bg-white dark:bg-slate-800 rounded-[28px] p-6 shadow-sm border border-gray-50 dark:border-slate-700/50 transition-colors duration-300">
      <div className="mb-6">
        <h3 className="font-bold text-[16px] text-gray-800 dark:text-gray-100">{title}</h3>
        <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400 mt-1">
          A partir de hoje: compromissos registrados e tendência estimada. O filtro de mês não altera o horizonte futuro. Não é garantia de saldo.
        </p>
        {accountCount === 0 && <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">Nenhuma conta cadastrada neste contexto. A base de saldo registrado é R$ 0,00; não representa saldo bancário verificado.</p>}
        <dl className="mt-4 grid gap-2 rounded-2xl bg-[#F7F6F2] p-3 dark:bg-[#0E151B]">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2"><dt className="text-xs text-gray-500 dark:text-gray-400">Saldo atual</dt><dd className="text-sm font-semibold text-gray-900 dark:text-gray-100">{formatCurrency(initial)}</dd></div>
          {([
            ['Recebíveis conhecidos', bridge.knownIncome],
            ['Compromissos conhecidos', -bridge.knownExpense],
            ['Entradas estimadas adicionais', bridge.estimatedIncome],
            ['Saídas estimadas adicionais', -bridge.estimatedExpense],
          ] as const).map(([label, cents]) => (
            <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-2">
              <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
              <dd className="text-sm font-semibold tabular-nums">{cents > 0 ? '+' : ''}{formatCurrency(cents / 100)}</dd>
            </div>
          ))}
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 border-t border-gray-200 pt-2 dark:border-white/10"><dt className="text-xs font-medium text-gray-600 dark:text-gray-300">Saldo final · cenário realista</dt><dd className="text-sm font-semibold text-blue-600 dark:text-blue-300">{formatCurrency(final)}</dd></div>
        </dl>
      </div>

      {identical && <p className="mb-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:bg-slate-900/60 dark:text-slate-300">Os três cenários coincidem: não há tendência residual suficiente para produzir deltas neste horizonte. Compromissos conhecidos não mudam entre cenários; uma única curva representa os valores calculados, sem diferença inventada.</p>}
      <div className="h-[248px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={safeData} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.4} vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fontSize: 11, fill: '#9ca3af' }}
              axisLine={false}
              tickLine={false}
              interval="preserveStartEnd"
            />
            <YAxis
              tickFormatter={(v) => formatAxisCurrency(Number(v))}
              tick={{ fontSize: 11, fill: '#9ca3af' }}
              axisLine={false}
              tickLine={false}
              width={72}
            />
            <ReferenceLine y={initial} stroke="#64748b" strokeDasharray="4 4" />
            <Tooltip content={<CustomTooltip />} />
            {!identical && <Line type="linear" dataKey="otimista" name="Otimista" stroke="#10b981" strokeWidth={4} dot={false} isAnimationActive={false} />}
            <Line type="linear" dataKey="realista" name={identical ? "Três cenários" : "Realista"} stroke="#3b82f6" strokeWidth={3} strokeDasharray={identical ? undefined : "8 4"} dot={false} isAnimationActive={false} />
            {!identical && <Line type="linear" dataKey="pessimista" name="Pessimista" stroke="#ef4444" strokeWidth={2} strokeDasharray="2 5" dot={false} isAnimationActive={false} />}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <dl className="mt-3 grid gap-2 text-xs" aria-label="Valores finais dos cenários">
        {([['otimista','Otimista','text-emerald-600'],['realista','Realista','text-blue-600'],['pessimista','Pessimista','text-red-500']] as const).map(([key,label,color]) =>
          <div key={key} className="flex flex-wrap justify-between gap-1"><dt className={color}>{label} · {safeData[safeData.length - 1].name}</dt><dd className="font-semibold tabular-nums">{formatCurrency(safeData[safeData.length - 1][key])}</dd></div>)}
      </dl>
    </div>
  )
}

export default React.memo(ProjectionChartComponent)