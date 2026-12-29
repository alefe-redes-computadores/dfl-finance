'use client'

import { BrandOpening } from '@/components/brand/BrandOpening'
import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAuth } from '@/lib/hooks/useAuth'
import BottomNav from '@/components/BottomNav'
import { ContextProvider } from '@/components/ContextToggle'
import { useBottomNavVisible } from '@/hooks/useBottomNavVisible'
import NativeNotificationManager from '@/components/NativeNotificationManager'
import AppUpdateBanner from '@/components/AppUpdateBanner'
import { FinancialPrivacyProvider, FinancialPrivacySurface } from '@/components/FinancialPrivacy'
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
  // Local session and theme may be available synchronously in the browser.
  // Preserve identical server/first-client markup until hydration has completed.
  const [mounted, setMounted] = useState(false)
  useEffect(() => { setMounted(true) }, [])

  const bottomNavVisible = useBottomNavVisible()
  const premiumSurface = premiumSurfaceRoutes.has(pathname)

  useEffect(() => {
    document.documentElement.style.overflow = ''
    document.documentElement.style.touchAction = ''
    document.body.style.overflow = ''
    document.body.style.touchAction = ''
  }, [pathname])

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.replace('/login')
    }
  }, [user, loading, router, mounted])

  if (!mounted || loading || !user) {
    return (
      <div className="app-page flex items-center justify-center px-6">
        <div className="flex max-w-sm flex-col items-center gap-6 text-center" role="status" aria-live="polite">
          <BrandOpening size={168} className="text-slate-900 dark:text-white" />
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Carregando seus dados…</p>
        </div>
      </div>
    )
  }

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
        <FinancialPrivacySurface pathname={pathname}>{children}</FinancialPrivacySurface>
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
      <FinancialPrivacyProvider><AppContent>{children}</AppContent></FinancialPrivacyProvider>
    </ContextProvider>
  )
}