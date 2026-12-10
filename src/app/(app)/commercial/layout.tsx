'use client'

import { useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { useAuth } from '@/lib/hooks/useAuth'
import { useContext_ } from '@/components/ContextToggle'
import { useUserSettings } from '@/hooks/useUserSettings'
import { businessContextAllowed } from '@/lib/businessContextPolicy'

/** All commercial descendants are unmounted when business context is not authorized.
 * This prevents rendering, reads and new actions from hidden personal-context routes. */
export default function CommercialLayout({children}: {children: React.ReactNode}) {
  const {user,loading:authLoading}=useAuth()
  const {appMode,effectiveContext}=useContext_()
  const {settings,loading}=useUserSettings()
  const router=useRouter()
  if(businessContextAllowed(user?.id,appMode,effectiveContext,settings)) return <>{children}</>
  const pending=authLoading || appMode===null || (effectiveContext==='dfl' && appMode==='full' && loading)
  return <main className="mx-auto w-full max-w-2xl space-y-3 p-4" data-finance-route-loading={pending ? '' : undefined}>
    {pending ? <p role="status" className="text-sm text-slate-500">Conferindo contexto…</p> :
      <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
        <h1 className="text-base font-bold">Recurso indisponível neste contexto</h1>
        <p className="mt-2 text-sm text-slate-500">Selecione o contexto correspondente antes de acessar este recurso.</p>
        <button type="button" onClick={()=>router.replace('/home')} className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-teal-600 text-sm font-bold text-white"><ArrowLeft size={17}/>Voltar à Home</button>
      </section>}
  </main>
}
