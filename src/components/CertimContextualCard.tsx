'use client'

import React from 'react'
import { ArrowRight, Sparkles, AlertTriangle, CheckCircle2 } from 'lucide-react'

export type CertimForm = 'compact' | 'contextual' | 'priority' | 'silent'

export interface CertimContextualCardProps {
  /** Forma adaptativa do Certim (FIN-C110 / FIN-C128). Em `silent` nada é renderizado. */
  form?: CertimForm
  /** Diagnóstico curto e humano (sem jargão nem metadado algorítmico). */
  title?: string
  /** Evidência real e objetiva que fundamenta o diagnóstico. */
  evidence?: string
  /** Rótulo da ação contextual (ex.: "Consultar agenda"). */
  actionLabel?: string
  /** Callback acionado apenas por toque explícito do usuário. */
  onAction?: () => void
  /** Indica se o dado é uma projeção/estimativa, nunca um fato confirmado. */
  isEstimate?: boolean
  className?: string
}

/**
 * Pele inteligente transversal do Certim — DFL Finance GOLD (FIN-C110 / FIN-C128).
 *
 * Princípio: silêncio quando não há nada relevante (`form="silent"`).
 * Quando há evidência real: diagnóstico + evidência + ação contextual.
 * Nunca inventa dados nem executa ações financeiras automaticamente.
 */
export default function CertimContextualCard({
  form = 'contextual',
  title,
  evidence,
  actionLabel,
  onAction,
  isEstimate = false,
  className = '',
}: CertimContextualCardProps) {
  if (form === 'silent' || !title) return null

  const isPriority = form === 'priority'
  const Icon = isPriority ? AlertTriangle : form === 'compact' ? CheckCircle2 : Sparkles

  if (form === 'compact') {
    return (
      <div
        data-certim-form="compact"
        role="status"
        className={`flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-[16px] border border-emerald-600/15 bg-emerald-50/70 px-3 py-2.5 text-[12px] text-slate-700 dark:border-[#50C9A0]/20 dark:bg-[#50C9A0]/[0.08] dark:text-slate-200 ${className}`}
      >
        <Icon size={15} className="shrink-0 text-emerald-700 dark:text-[#50C9A0]" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="break-words font-medium leading-snug">{title}</span>
            {isEstimate && (
              <span className="shrink-0 rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-white/10 dark:text-[#9DB4CA]">
                Estimativa
              </span>
            )}
          </div>
          {evidence && (
            <p className="mt-0.5 break-words text-[11px] leading-snug text-slate-600 dark:text-[#9DB4CA]">
              {evidence}
            </p>
          )}
        </div>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-[10px] px-2 text-[11px] font-semibold text-emerald-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:text-[#50C9A0]"
          >
            {actionLabel}
            <ArrowRight size={12} aria-hidden="true" />
          </button>
        )}
      </div>
    )
  }

  return (
    <section
      data-certim-form={form}
      role={isPriority ? 'alert' : 'status'}
      aria-label={isPriority ? 'Aviso prioritário do Certim' : 'Orientação contextual do Certim'}
      className={`border-y py-3.5 transition-colors ${
        isPriority
          ? 'rounded-[18px] border border-amber-500/25 bg-amber-50/60 px-3.5 dark:border-[#E5B76C]/25 dark:bg-[#E5B76C]/[0.07]'
          : 'border-black/[0.06] dark:border-white/[0.08]'
      } ${className}`}
    >
      <div className="flex items-start gap-2.5">
        <span
          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
            isPriority
              ? 'bg-amber-500/15 text-amber-700 dark:bg-[#E5B76C]/15 dark:text-[#E5B76C]'
              : 'bg-emerald-500/15 text-emerald-700 dark:bg-[#50C9A0]/15 dark:text-[#50C9A0]'
          }`}
          aria-hidden="true"
        >
          <Icon size={13} />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words text-[13px] font-semibold leading-snug text-slate-900 dark:text-[#F3F5F7]">
              {title}
            </h3>
            {isEstimate && (
              <span className="shrink-0 rounded-full bg-slate-200/70 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-white/10 dark:text-[#9DB4CA]">
                Estimativa
              </span>
            )}
          </div>

          {evidence && (
            <p className="mt-1 break-words text-[12px] leading-relaxed text-slate-600 dark:text-[#9DB4CA]">
              {evidence}
            </p>
          )}

          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className={`mt-1.5 inline-flex min-h-9 items-center gap-1 rounded-[10px] pr-2 text-[12px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 active:opacity-80 ${
                isPriority
                  ? 'text-amber-700 focus-visible:ring-amber-500/40 dark:text-[#E5B76C]'
                  : 'text-emerald-700 focus-visible:ring-emerald-500/40 dark:text-[#50C9A0]'
              }`}
            >
              {actionLabel}
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
