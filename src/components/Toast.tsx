// src/components/Toast.tsx
'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { FinanceToastDetails } from '@/lib/toastQueuePolicy'
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'

type ToastType = 'success' | 'error' | 'info' | 'warning'

interface ToastProps {
  message: string
  type: ToastType
  onClose: () => void
  details?: FinanceToastDetails
}

const ICONS = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
  warning: AlertTriangle,
}

const STYLE_MAP = {
  success: { iconColor: 'text-emerald-500', bgLight: 'bg-emerald-500/10', border: 'border-emerald-500/20' },
  error: { iconColor: 'text-red-500', bgLight: 'bg-red-500/10', border: 'border-red-500/20' },
  info: { iconColor: 'text-blue-500', bgLight: 'bg-blue-500/10', border: 'border-blue-500/20' },
  warning: { iconColor: 'text-orange-500', bgLight: 'bg-orange-500/10', border: 'border-orange-500/20' },
}

const DURATION_BY_TYPE: Record<ToastType, number> = {
  success: 3200,
  info: 3600,
  warning: 4500,
  error: 5200,
}

export default function Toast({ message, type, onClose, details }: ToastProps) {
  const [isVisible, setIsVisible] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const detailsActive = useRef(false)
  const detailsButton = useRef<HTMLButtonElement>(null)
  const drawer = useRef<HTMLElement>(null)
  const drawerClose = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  const onCloseRef = useRef(onClose)
  const closingRef = useRef(false)
  const lifetimeTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const startedAtRef = useRef(0)
  const remainingRef = useRef(DURATION_BY_TYPE[type])
  const pausedRef = useRef(false)
  const mountedRef = useRef(true)
  const Icon = ICONS[type]
  const styles = STYLE_MAP[type]

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  const clearLifetime = () => {
    if (lifetimeTimerRef.current !== null) {
      window.clearTimeout(lifetimeTimerRef.current)
      lifetimeTimerRef.current = null
    }
  }

  const startClose = () => {
    if (closingRef.current || !mountedRef.current) return
    closingRef.current = true
    clearLifetime()
    setIsVisible(false)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      if (mountedRef.current) onCloseRef.current()
    }, 220)
  }

  const resumeLifetime = () => {
    if (detailsActive.current || closingRef.current || !mountedRef.current || !pausedRef.current) return
    pausedRef.current = false
    startedAtRef.current = Date.now()
    lifetimeTimerRef.current = window.setTimeout(startClose, Math.max(1, remainingRef.current))
  }

  const pauseLifetime = () => {
    if (pausedRef.current || closingRef.current) return
    pausedRef.current = true
    remainingRef.current = Math.max(1, remainingRef.current - (Date.now() - startedAtRef.current))
    clearLifetime()
  }

  useEffect(() => {
    mountedRef.current = true
    closingRef.current = false
    pausedRef.current = false
    remainingRef.current = DURATION_BY_TYPE[type]
    startedAtRef.current = Date.now()
    const enter = requestAnimationFrame(() => setIsVisible(true))
    lifetimeTimerRef.current = window.setTimeout(startClose, remainingRef.current)

    return () => {
      mountedRef.current = false
      cancelAnimationFrame(enter)
      clearLifetime()
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
    // O ciclo do aviso é vinculado à identidade do toast (key no Provider).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, message])

  const urgent = type === 'error' || type === 'warning'
  const detailContent = details || (type === 'error' ? {title:'Não foi possível confirmar a ação',lines:['Confira a situação do registro antes de tentar novamente.','Este aviso não comprova que a operação foi desfeita ou sincronizada.']} : undefined)
  const openDetails = () => { pauseLifetime(); detailsActive.current = true; setDetailsOpen(true) }
  const closeDetails = () => { detailsActive.current = false; setDetailsOpen(false); detailsButton.current?.focus(); resumeLifetime() }

  useEffect(() => {
    if (!detailsOpen) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    drawerClose.current?.focus()
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeDetails(); return }
      if (event.key === 'Tab') { event.preventDefault(); drawerClose.current?.focus() }
    }
    document.addEventListener('keydown',handleKey)
    return () => { document.body.style.overflow=previous; document.removeEventListener('keydown',handleKey) }
    // The drawer is bound to this toast instance and its lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[detailsOpen])

  return (<>
    <div
      className={`pointer-events-auto flex w-fit max-w-full items-center gap-2 rounded-[18px] border bg-white/95 px-3 py-1.5 shadow-[0_14px_40px_rgba(15,23,42,0.18)] backdrop-blur-xl transition-all duration-200 motion-reduce:transition-none motion-reduce:transform-none dark:bg-slate-800/95 ${styles.border} ${
        isVisible ? 'translate-y-0 scale-100 opacity-100' : '-translate-y-2 scale-[0.98] opacity-0'
      }`}
      role={urgent ? 'alert' : 'status'}
      aria-live={urgent ? 'assertive' : 'polite'}
      aria-atomic="true"
      onPointerEnter={pauseLifetime}
      onPointerLeave={resumeLifetime}
      onFocusCapture={pauseLifetime}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) resumeLifetime()
      }}
    >
      <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${styles.bgLight}`}>
        <Icon size={18} className={styles.iconColor} />
      </div>

      <p className="min-w-0 break-words text-[13px] font-semibold leading-5 text-gray-800 dark:text-gray-100">
        {message}
      </p>

      {detailContent && <button ref={detailsButton} type="button" onClick={openDetails} aria-haspopup="dialog" aria-expanded={detailsOpen} className="min-h-11 shrink-0 rounded-xl px-1.5 text-[11px] font-semibold text-teal-700 focus-visible:ring-2 focus-visible:ring-teal-500 dark:text-teal-300">Detalhes</button>}
      <button
        type="button"
        onClick={startClose}
        aria-label="Fechar aviso"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-gray-600 transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 motion-reduce:transition-none dark:bg-slate-700 dark:text-gray-200"
      >
        <X size={14} />
      </button>
    </div>
    {detailsOpen && detailContent && typeof document !== 'undefined' && createPortal(<div className="fixed inset-0 z-[200001] flex items-end justify-center sm:items-center sm:p-6"><div aria-hidden="true" className="app-overlay absolute bg-black/60" onClick={closeDetails}/><section ref={drawer} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId} className="app-sheet-panel relative max-h-[85dvh] max-w-md overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-[24px]"><div className="app-sheet-handle sm:hidden"/><div className="flex items-start gap-3"><span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${styles.bgLight}`}><Icon size={21} className={styles.iconColor}/></span><div className="min-w-0 flex-1"><h2 id={titleId} className="text-base font-bold text-slate-900 dark:text-white">{detailContent.title}</h2><div id={descriptionId} className="mt-2 space-y-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{detailContent.lines.map((line,index)=><p key={index}>{line}</p>)}</div></div></div><button ref={drawerClose} type="button" onClick={closeDetails} className="mt-5 min-h-12 w-full rounded-2xl bg-slate-100 text-sm font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-100">Fechar detalhes</button></section></div>,document.body)}
    </>)
}
