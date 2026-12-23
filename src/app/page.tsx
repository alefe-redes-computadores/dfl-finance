'use client'

import { BrandOpening } from '@/components/brand/BrandOpening'
import {
  useEffect,
} from 'react'
import {
  useRouter,
} from 'next/navigation'

export default function Page() {
  const router = useRouter()

  useEffect(() => {
    // A cold offline boot needs a cached HTML navigation, not an RSC fetch.
    if (!navigator.onLine) {
      window.location.replace('/home')
      return
    }
    router.replace('/home')
  }, [router])

  return (
    <main className="app-page flex min-h-[100dvh] items-center justify-center">
      <div className="flex flex-col items-center gap-4" role="status">
        <BrandOpening size={168} className="text-slate-900 dark:text-white" />
        <span className="text-xs font-medium text-gray-500 dark:text-gray-400">Abrindo DFL Finance…</span>
      </div>
    </main>
  )
}
