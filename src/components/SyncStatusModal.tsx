'use client'

import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import SyncSafetyDetails from '@/components/SyncSafetyDetails'
import { syncSafetyStatus } from '@/lib/syncSafetyPresentation'
import { useLocalSync } from '@/hooks/useLocalSync'
import { RefreshCw, Wifi, WifiOff, X, Shield } from 'lucide-react'

interface SyncStatusModalProps {
  isOpen: boolean
  onClose: () => void
}

export default function SyncStatusModal({ isOpen, onClose }: SyncStatusModalProps) {
  const localSync = useLocalSync()
  
  const pendingCount = Number(localSync?.pendingCount ?? 0)
  const reviewRequiredCount = Number(localSync?.reviewRequiredCount ?? 0)
  const actionablePending = Math.max(0, pendingCount - reviewRequiredCount)
  const isSyncing = Boolean(localSync?.isSyncing)
  const forceSync = localSync?.forceSync
  const isOnline = localSync?.isOnline
  const syncStatus = localSync?.syncStatus

  const panelRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const [mounted, setMounted] = useState(false)
  const [isDevMode, setIsDevMode] = useState(false)

  useEffect(() => {
    setMounted(true)
    setIsDevMode(localStorage.getItem('devMode') === 'true')
  }, [])

  useEffect(() => {
    if (!mounted || !isOpen) return

    const previousOverflow = document.body.style.overflow
    const previousFocus = document.activeElement as HTMLElement | null

    document.body.style.overflow = 'hidden'

    const focusFrame = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus()
    })

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }

      if (event.key !== 'Tab' || !panelRef.current) return

      const candidates = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'
        )
      )

      if (!candidates.length) return

      const first = candidates[0]
      const last = candidates[candidates.length - 1]

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      window.cancelAnimationFrame(focusFrame)
      window.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow

      if (previousFocus?.isConnected) {
        previousFocus.focus()
      }
    }
  }, [isOpen, mounted])

  if (!isOpen || !mounted) return null

  const browserOnline =
    typeof window !== 'undefined' && typeof navigator !== 'undefined'
      ? navigator.onLine
      : true

  const isOnlineStatus = typeof isOnline === 'boolean' ? isOnline : browserOnline
  const StatusIcon = isOnlineStatus ? Wifi : WifiOff
  const statusColor = isOnlineStatus ? 'text-emerald-500' : 'text-red-500'
  const statusText = isOnlineStatus ? 'Online' : 'Offline'
  const syncStatusText =
    isSyncing
      ? 'Sincronizando...'
      : actionablePending > 0
        ? `${actionablePending} aguardando confirmação${reviewRequiredCount > 0 ? ` · ${reviewRequiredCount} de conversa em revisão` : ''}`
        : reviewRequiredCount > 0
          ? `${reviewRequiredCount} de conversa em revisão`
          : syncStatus === 'offline'
            ? 'Aguardando conexão'
            : localSync.lastSuccessfulSyncAt && !localSync.lastSyncError && !localSync.hasFinancialOutbox ? 'Última sincronização confirmada' : 'Confirmação ainda não verificada'

  const handleForceSync = () => {
    if (!isOnlineStatus || isSyncing) return
    if (typeof forceSync === 'function') {
      forceSync()
    }
  }

  const modalContent = (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div
        className="app-overlay absolute transition-opacity duration-300"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dfl-sync-modal-title"
        className="app-modal-panel max-h-[88dvh] max-w-md overflow-y-auto overscroll-contain p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] transform transition-all duration-300 animate-in fade-in zoom-in-95 slide-in-from-bottom-4 motion-reduce:animate-none"
        style={{ boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}
      >
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-teal-100 dark:bg-teal-900/30 rounded-full text-teal-600 dark:text-teal-400">
              <RefreshCw size={22} className={isSyncing ? 'animate-spin' : ''} />
            </div>
            <div>
              <h2 id="dfl-sync-modal-title" className="text-xl font-bold text-gray-800 dark:text-white">Sincronização</h2>
              <div className="flex items-center gap-2 mt-0.5">
                <StatusIcon size={14} className={statusColor} />
                <span className={`text-xs font-medium ${statusColor}`}>{statusText}</span>
                <span className="text-gray-300 dark:text-gray-600">•</span>
                <span className="text-xs text-gray-500 dark:text-gray-400">{syncStatusText}</span>
              </div>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            onClick={onClose}
            aria-label="Fechar detalhes da sincronização"
            className="flex h-11 w-11 items-center justify-center rounded-2xl text-gray-500 transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 hover:bg-gray-100 dark:hover:bg-slate-700 motion-reduce:transition-none"
            type="button"
          >
            <X size={20} />
          </button>
        </div>

        <div className="bg-gray-50 dark:bg-slate-800/50 rounded-2xl p-4 mb-6 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-gray-600 dark:text-gray-300">Aguardando confirmação</span>
            <span className="text-2xl font-bold text-gray-800 dark:text-white">
              {localSync.pendingVerified === false ? '—' : actionablePending}
            </span>
          </div>
          {localSync.pendingVerified !== false && reviewRequiredCount > 0 && (
            <div className="flex items-center justify-between border-t border-gray-200/70 pt-2 dark:border-slate-700/70">
              <span className="text-xs font-medium text-amber-700 dark:text-amber-300">De conversa em revisão</span>
              <span className="text-sm font-bold text-amber-700 dark:text-amber-300">{reviewRequiredCount}</span>
            </div>
          )}
        </div>

        <p className="mb-3 text-xs leading-5 text-gray-500 dark:text-gray-400">{syncSafetyStatus({ online: isOnlineStatus, pending: pendingCount, reviewRequired: reviewRequiredCount, hasOutbox: localSync.hasFinancialOutbox, lastSuccess: localSync.lastSuccessfulSyncAt, lastError: localSync.lastSyncError, pendingVerified:localSync.pendingVerified }).message}</p>
        <SyncSafetyDetails />
        <Link href="/data-safety" onClick={onClose} className="mb-4 flex min-h-11 items-center gap-2 rounded-2xl bg-slate-50 px-3 text-sm font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200"><Shield size={18} className="text-teal-600"/> Diagnóstico e integridade</Link>
        <button
          onClick={handleForceSync}
          disabled={isSyncing || !isOnlineStatus}
          type="button"
          className={`
            w-full py-3.5 rounded-2xl font-bold text-white transition-all duration-200
            flex items-center justify-center gap-2
            ${isSyncing || !isOnlineStatus
              ? 'bg-gray-300 dark:bg-slate-700 cursor-not-allowed opacity-70'
              : 'bg-teal-500 hover:bg-teal-600 shadow-lg shadow-teal-500/30 active:scale-[0.97]'
            }
          `}
        >
          {isSyncing ? (
            <>
              <RefreshCw size={18} className="animate-spin" />
              <span>Sincronizando...</span>
            </>
          ) : !isOnlineStatus ? (
            <>
              <WifiOff size={18} />
              <span>Sem conexão</span>
            </>
          ) : (
            <>
              <RefreshCw size={18} />
              <span>Forçar Sincronização</span>
            </>
          )}
        </button>

        <button
          onClick={onClose}
          className="w-full mt-3 py-2.5 text-sm font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors"
          type="button"
        >
          Fechar
        </button>

        {isDevMode && (
          <Link
            href="/admin/sync"
            onClick={onClose}
            className="mt-4 w-full flex items-center justify-center gap-2.5 px-4 py-3.5 bg-purple-50 dark:bg-purple-900/20 hover:bg-purple-100 dark:hover:bg-purple-900/30 border border-purple-200 dark:border-purple-800/30 rounded-2xl transition-all group active:scale-[0.97]"
          >
            <Shield size={18} className="text-purple-600 dark:text-purple-400 group-hover:scale-110 transition-transform" />
            <span className="text-sm font-bold text-purple-700 dark:text-purple-300">
              Acessar Painel de Admin
            </span>
            <span className="text-purple-400 dark:text-purple-500 group-hover:translate-x-0.5 transition-transform">→</span>
          </Link>
        )}
      </div>
    </div>
  )

  return createPortal(modalContent, document.body)
}
