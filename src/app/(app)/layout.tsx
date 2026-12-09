'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAuth } from '@/lib/hooks/useAuth'
import BottomNav from '@/components/BottomNav'
import { ContextProvider } from '@/components/ContextToggle'
import { Loader2 } from 'lucide-react'
import { useBottomNavVisible } from '@/hooks/useBottomNavVisible'
import NativeNotificationManager from '@/components/NativeNotificationManager'
import AppUpdateBanner from '@/components/AppUpdateBanner'
import ExperiencePreferencesBridge from '@/components/ExperiencePreferencesBridge'

// Exact routes audited with a slate-950 premium root. Editors and nested details
// retain their own surface; the shared fallback inherits the shell.
const premiumSurfaceRoutes = new Set([
  '/analysis', '/budgets', '/monthly-review', '/search', '/accounts', '/cards',
  '/data-safety', '/intelligence-center/observations',
])

function AppContent({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  const router = useRouter()
  const pathname = usePathname() || ''
  const [mounted, setMounted] = useState(false)

  const bottomNavVisible = useBottomNavVisible()
  const premiumSurface = premiumSurfaceRoutes.has(pathname)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    document.documentElement.style.overflow = ''
    document.documentElement.style.touchAction = ''
    document.body.style.overflow = ''
    document.body.style.touchAction = ''
  }, [pathname])

  useEffect(() => {
    if (!loading && !user && mounted) {
      router.replace('/login')
    }
  }, [user, loading, router, mounted])

  if (loading || !mounted) {
    return (
      <div className="app-page flex items-center justify-center px-6">
        <div className="flex max-w-sm flex-col items-center gap-6 text-center" role="status" aria-live="polite">
          <div aria-label="DFL Finance" className="flex flex-col items-center"><span className="text-[48px] font-black leading-none tracking-[-0.07em] text-slate-900 dark:text-white">DFL<span className="text-teal-600 dark:text-teal-400">.</span></span><span className="mt-1 text-xs font-semibold tracking-[0.38em] text-slate-500 dark:text-slate-400">FINANCE</span><p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Seu controle financeiro, em um só lugar.</p></div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400"><Loader2 size={17} aria-hidden="true" className="animate-spin motion-reduce:animate-none text-teal-600 dark:text-teal-400" />Carregando seus dados…</div>
        </div>
      </div>
    )
  }

  if (!user) return null

  return (
    <div
      data-r470-surface={premiumSurface ? 'premium' : undefined}
      className="app-page flex h-[100dvh] flex-col overflow-y-auto overscroll-y-contain"
      style={{
        backgroundColor: premiumSurface ? 'var(--dfl-premium-route-surface)' : undefined,
        WebkitOverflowScrolling: 'touch',
        touchAction: 'pan-y',
      }}
    >
      <ExperiencePreferencesBridge />
      <NativeNotificationManager userId={user.id} />
      <AppUpdateBanner />
      <div className="page-transition flex w-full flex-1 shrink-0 flex-col">
        {children}
      </div>
      {bottomNavVisible && (
        <div
          data-r472-nav-clearance
          aria-hidden="true"
          className="pointer-events-none w-full shrink-0"
          style={{ height: 'calc(68px + var(--safe-area-bottom) + 12px)' }}
        />
      )}
      <BottomNav />
    </div>
  )
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <ContextProvider>
      <AppContent>{children}</AppContent>
    </ContextProvider>
  )
}