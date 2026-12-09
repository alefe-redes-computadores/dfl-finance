// src/contexts/ToastContext.tsx
'use client'

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react'
import Toast from '@/components/Toast'
import {
  enqueueFinanceToast,
  normalizeToastMessage,
  type FinanceToastDetails
} from '@/lib/toastQueuePolicy'

type ToastType = 'success' | 'error' | 'info' | 'warning'

interface ToastItem {
  id: string
  message: string
  type: ToastType
  details?: FinanceToastDetails
}

interface ToastContextType {
  showToast: (message: string, type?: ToastType, details?: FinanceToastDetails) => void
}

const ToastContext = createContext<ToastContextType>({ showToast: () => {} })

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  const showToast = useCallback((message: string, type: ToastType = 'success', details?: FinanceToastDetails) => {
    const cleanMessage = normalizeToastMessage(message)
    if (!cleanMessage) return

    setToasts(current => enqueueFinanceToast(current, {
      id: crypto.randomUUID(),
      message: cleanMessage,
      type,
      ...(details ? {details} : {})
    }))
  }, [])

  const removeToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  const contextValue = useMemo(() => ({ showToast }), [showToast])

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <div className="pointer-events-none fixed left-1/2 top-[max(1rem,env(safe-area-inset-top))] z-[200000] flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 flex-col items-center gap-2">
        {toasts.map((toast) => (
          <Toast
            key={toast.id}
            message={toast.message}
            type={toast.type}
            details={toast.details}
            onClose={() => removeToast(toast.id)}
          />
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  return useContext(ToastContext)
}
