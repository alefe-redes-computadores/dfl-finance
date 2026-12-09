// src/contexts/ToastContext.tsx
'use client'

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import { useAuth } from '@/lib/hooks/useAuth'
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
  const {user}=useAuth()
  const owner=user?.id||null
  const scopeRef=useRef({owner,epoch:0})
  if(scopeRef.current.owner!==owner)scopeRef.current={owner,epoch:scopeRef.current.epoch+1}
  const epoch=scopeRef.current.epoch
  // UI-only identity, independent from financial identifiers.
  const toastSequence=useRef(0)
  const [state,setToasts]=useState<{epoch:number;items:ToastItem[]}>({epoch,items:[]})
  const toasts=state.epoch===epoch?state.items:[]

  const showToast = useCallback((message: string, type: ToastType = 'success', details?: FinanceToastDetails) => {
    const cleanMessage = normalizeToastMessage(message)
    if (!cleanMessage||scopeRef.current.epoch!==epoch) return
    const id=`${epoch}:${++toastSequence.current}`

    setToasts(previous=>{
      if(scopeRef.current.epoch!==epoch)return previous
      const current=previous.epoch===epoch?previous.items:[]
      return {epoch,items:enqueueFinanceToast(current,{
        id,message:cleanMessage,type,...(details?{details}:{})
      })}
    })
  }, [epoch])

  const removeToast = useCallback((id: string) => {
    setToasts(current=>current.epoch===epoch?{epoch,items:current.items.filter(toast=>toast.id!==id)}:current)
  }, [epoch])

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
