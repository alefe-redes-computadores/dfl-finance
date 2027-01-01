// src/components/ContextToggle.tsx
'use client'

import React, { createContext, useContext, useEffect, useState } from 'react'
import { Store, User } from 'lucide-react'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'
import { supabase } from '@/lib/supabase'
import {
  getCachedUserSettings,
  loadUserSettings,
  saveUserSettings,
  subscribeToUserSettings,
  type AppMode,
} from '@/lib/userSettings'

type Context = 'dfl' | 'personal'

interface ContextCtx {
  context: Context
  setContext: (c: Context) => void
  appMode: AppMode | null
  setAppMode: (m: AppMode) => void
  effectiveContext: Context
}

const ContextCtx = createContext<ContextCtx>({
  context: 'dfl',
  setContext: () => {},
  appMode: null,
  setAppMode: () => {},
  effectiveContext: 'dfl',
})

export const useContext_ = () => useContext(ContextCtx)

const ContextAuthority = createContext(false)

/** Legacy route wrappers inherit the single AppShell authority. */
export function ContextProvider({ children }: { children: React.ReactNode }) {
  const inherited = useContext(ContextAuthority)
  return inherited ? <>{children}</> : <ContextAuthority.Provider value={true}><ContextRoot>{children}</ContextRoot></ContextAuthority.Provider>
}

const ACTIVE_CONTEXT_KEY = 'dfl_active_context'

function readStoredContext(): Context {
  if (typeof window === 'undefined') return 'dfl'
  return localStorage.getItem(ACTIVE_CONTEXT_KEY) === 'personal'
    ? 'personal'
    : 'dfl'
}

function ContextRoot({ children }: { children: React.ReactNode }) {
  const [appMode, setAppModeState] = useState<AppMode | null>(null)
  const [context, setContextState] = useState<Context>('dfl')
  const [userId, setUserId] = useState<string | null>(null)

  const applyAppMode = (mode: AppMode, resetContext = false) => {
    setAppModeState(mode)

    if (typeof window !== 'undefined') {
      localStorage.setItem('dfl_app_mode', mode)
    }

    setContextState((current) => {
      if (mode === 'personal_only') return 'personal'
      if (resetContext) return readStoredContext()
      return current
    })
  }

  useEffect(() => {
    const cachedMode =
      typeof window !== 'undefined'
        ? localStorage.getItem('dfl_app_mode')
        : null

    const initialMode: AppMode =
      cachedMode === 'personal_only' ? 'personal_only' : 'full'

    applyAppMode(initialMode, true)
  }, [])

  useEffect(() => {
    let active = true

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setUserId(data?.session?.user?.id || null)
    })

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setUserId(session?.user?.id || null)
      }
    )

    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!userId) return

    const cached = getCachedUserSettings(userId)
    applyAppMode(cached.app_mode, true)

    let active = true

    loadUserSettings(userId).then((result) => {
      if (!active) return
      applyAppMode(result.settings.app_mode)
    })

    const unsubscribe = subscribeToUserSettings((settings) => {
      if (settings.user_id !== userId) return
      applyAppMode(settings.app_mode)
    })

    const handleOnline = () => {
      loadUserSettings(userId).then((result) => {
        if (!active) return
        applyAppMode(result.settings.app_mode)
      })
    }

    window.addEventListener('online', handleOnline)

    return () => {
      active = false
      unsubscribe()
      window.removeEventListener('online', handleOnline)
    }
  }, [userId])

  const effectiveContext: Context =
    appMode === 'personal_only' ? 'personal' : context

  return (
    <ContextCtx.Provider
      value={{
        context,
        setContext: (nextContext) => {
          if (appMode !== 'personal_only') {
            setContextState(nextContext)
            if (typeof window !== 'undefined') {
              localStorage.setItem(ACTIVE_CONTEXT_KEY, nextContext)
            }
          }
        },
        appMode,
        setAppMode: (mode) => {
          applyAppMode(mode)

          if (userId) {
            void saveUserSettings(userId, { app_mode: mode })
          }
        },
        effectiveContext,
      }}
    >
      {children}
    </ContextCtx.Provider>
  )
}

export default function ContextToggle() {
  const { context, setContext, appMode } = useContext_()
  const [mounted, setMounted] = useState(false)
  const { vibrate } = useHapticFeedback()

  useEffect(() => {
    setMounted(true)
  }, [])

  const handleToggle = (newContext: Context) => {
    if (context !== newContext) {
      vibrate([10])
      setContext(newContext)
    }
  }

  if (!mounted || appMode === null) {
    return (
      <div className="h-10 w-full min-w-0 max-w-[196px] rounded-[18px] border border-gray-200/70 dark:border-slate-700/80 bg-white dark:bg-[#131C24] shadow-sm animate-pulse" />
    )
  }

  if (appMode === 'personal_only') return null

  return (
    <div
      role="group"
      aria-label="Alternar contexto entre Empresa e Pessoal"
      className="grid min-h-10 min-w-0 grid-cols-2 items-center gap-1 rounded-[18px] border border-gray-200/70 bg-white p-1 shadow-sm shrink-0 transition-colors duration-200 dark:border-white/10 dark:bg-[#131C24]"
    >
      <button
        type="button"
        aria-pressed={context === 'dfl'}
        onClick={() => handleToggle('dfl')}
        className={`flex h-8 min-w-0 items-center justify-center gap-1 rounded-[14px] px-1.5 min-[360px]:px-2.5 text-[12px] font-semibold transition-all duration-200 active:scale-[0.98] motion-reduce:transition-none ${
          context === 'dfl'
            ? 'bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/30 dark:bg-[#E9B65F]/15 dark:text-[#E9B65F] dark:ring-[#E9B65F]/35'
            : 'text-gray-500 hover:bg-gray-50 hover:text-gray-700 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-200'
        }`}
      >
        <Store size={14} className="shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap">Empresa</span>
      </button>

      <button
        type="button"
        aria-pressed={context === 'personal'}
        onClick={() => handleToggle('personal')}
        className={`flex h-8 min-w-0 items-center justify-center gap-1 rounded-[14px] px-1.5 min-[360px]:px-2.5 text-[12px] font-semibold transition-all duration-200 active:scale-[0.98] motion-reduce:transition-none ${
          context === 'personal'
            ? 'bg-blue-500/15 text-blue-700 ring-1 ring-blue-500/30 dark:bg-[#79B4F8]/15 dark:text-[#79B4F8] dark:ring-[#79B4F8]/35'
            : 'text-gray-500 hover:bg-gray-50 hover:text-gray-700 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-200'
        }`}
      >
        <User size={14} className="shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap">Pessoal</span>
      </button>
    </div>
  )
}
