'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { ChevronLeft, Search, Sparkles, X } from 'lucide-react'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'
import { HmlEnvironmentBadge } from '@/components/HmlEnvironmentBadge'

export type PageHeaderVariant = 'home' | 'destination' | 'internal' | 'form' | 'selector'

export interface PageHeaderProps {
  /** Variante canônica de composição (FIN-C119). */
  variant?: PageHeaderVariant
  /** Título principal da tela (ou saudação na variante home). */
  title: string
  /** Linha contextual curta: nome real da empresa, período ou subtítulo. */
  subtitle?: string
  /** Ação de retorno customizada; quando omitida usa router.back(). */
  onBack?: () => void
  /** Ação de fechamento para variantes form/selector. */
  onClose?: () => void
  /** Rota para a busca contextual; exibe ícone de lupa. */
  searchHref?: string
  /** Exibe gatilho compacto do Certim (abre /search por padrão). */
  certimHref?: string
  /** Callback customizado para acionar o Certim. */
  onCertimClick?: () => void
  /** Slot opcional à direita (ex.: privacidade, sino, filtro). */
  rightSlot?: React.ReactNode
  /** Rótulo acessível do botão de retorno. */
  backLabel?: string
  /** Rótulo acessível do botão de fechamento. */
  closeLabel?: string
  /** Remove borda inferior quando o cabeçalho compõe diretamente um hero aberto. */
  borderless?: boolean
  className?: string
}

/**
 * Cabeçalho canônico único — DFL Finance GOLD (FIN-C119).
 *
 * Evita retorno e fechar redundantes:
 * - `home`: identidade + ações à direita
 * - `destination`: título + busca compacta + Certim
 * - `internal`: voltar + título + busca/Certim opcionais
 * - `form` / `selector`: voltar OU fechar (preferência para fechar quando `onClose` está presente)
 */
export default function PageHeader({
  variant = 'internal',
  title,
  subtitle,
  onBack,
  onClose,
  searchHref,
  certimHref,
  onCertimClick,
  rightSlot,
  backLabel = 'Voltar',
  closeLabel = 'Fechar',
  borderless = false,
  className = '',
}: PageHeaderProps) {
  const router = useRouter()
  const { vibrate } = useHapticFeedback()

  const showClose = (variant === 'form' || variant === 'selector') && Boolean(onClose)
  const showBack = !showClose && (variant === 'internal' || variant === 'form' || variant === 'selector')

  const handleBack = () => {
    vibrate([6])
    if (onBack) onBack()
    else router.back()
  }

  const handleClose = () => {
    vibrate([6])
    onClose?.()
  }

  const handleSearch = () => {
    if (!searchHref) return
    vibrate([6])
    router.push(searchHref)
  }

  const handleCertim = () => {
    vibrate([6])
    if (onCertimClick) onCertimClick()
    else if (certimHref) router.push(certimHref)
  }

  return (
    <header
      data-page-header-variant={variant}
      className={`sticky top-0 z-30 w-full bg-[#F7F6F2]/95 px-3 min-[360px]:px-4 pb-3 pt-3 backdrop-blur-xl transition-colors dark:bg-[#0E151B]/95 ${
        borderless ? '' : 'border-b border-black/5 dark:border-white/[0.07]'
      } ${className}`}
    >
      {(variant === 'home' || variant === 'destination') && (
        <div className="mx-auto mb-1 flex w-full max-w-2xl">
          <HmlEnvironmentBadge className="px-2 py-0.5 text-[10px]" />
        </div>
      )}
      <div className="mx-auto flex min-h-10 w-full max-w-2xl items-center justify-between gap-2 min-[360px]:gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2 min-[360px]:gap-2.5">
          {showBack && (
            <button
              type="button"
              onClick={handleBack}
              aria-label={backLabel}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] border border-black/5 bg-white text-slate-700 transition active:scale-95 motion-reduce:transition-none dark:border-white/10 dark:bg-[#131C24] dark:text-slate-200"
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
          )}

          <div className="min-w-0 flex-1">
            {subtitle && variant === 'home' && (
              <p className="truncate text-[11px] font-medium text-slate-500 dark:text-[#9DB4CA]">
                {subtitle}
              </p>
            )}
            <h1 className="truncate text-[16px] min-[360px]:text-[20px] font-semibold leading-tight tracking-[-0.02em] text-slate-900 dark:text-[#F3F5F7]">
              {title}
            </h1>
            {subtitle && variant !== 'home' && (
              <p className="truncate text-[10px] min-[360px]:text-[11px] font-medium text-slate-500 dark:text-[#9DB4CA]">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {rightSlot}

          {searchHref && (
            <button
              type="button"
              onClick={handleSearch}
              aria-label="Buscar neste contexto"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] border border-black/5 bg-white text-slate-600 transition active:scale-95 motion-reduce:transition-none dark:border-white/10 dark:bg-[#131C24] dark:text-slate-300"
            >
              <Search size={18} aria-hidden="true" />
            </button>
          )}

          {(certimHref || onCertimClick) && (
            <button
              type="button"
              onClick={handleCertim}
              aria-label="Abrir Certim"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] border border-emerald-600/20 bg-emerald-50 text-emerald-700 transition active:scale-95 motion-reduce:transition-none dark:border-[#50C9A0]/25 dark:bg-[#50C9A0]/[0.12] dark:text-[#50C9A0]"
            >
              <Sparkles size={18} aria-hidden="true" />
            </button>
          )}

          {showClose && (
            <button
              type="button"
              onClick={handleClose}
              aria-label={closeLabel}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] border border-black/5 bg-white text-slate-600 transition active:scale-95 motion-reduce:transition-none dark:border-white/10 dark:bg-[#131C24] dark:text-slate-300"
            >
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
