'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'
import { EyeOff, Eye, ArrowLeft } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useUserSettings } from '@/hooks/useUserSettings'

type Privacy = { hidden: boolean; loading: boolean; saving: boolean; reveal: () => Promise<void>; error: string | null }
const PrivacyContext = createContext<Privacy>({hidden:true,loading:true,saving:false,reveal:async()=>{},error:null})

/** One owner-scoped preference for every route, including charts, free text,
 * tooltips, assistant history and portals. Fail closed until owner preference
 * is known. A privacy screen never mounts private financial descendants. */
export function FinancialPrivacyProvider({children}:{children:ReactNode}) {
  const {settings,loading,unverified,updateSettings}=useUserSettings()
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState<string|null>(null)
  const hidden=loading||unverified||!settings||settings.preferences.hide_overview_values
  const reveal=async()=>{
    if(saving||loading||!settings)return
    setSaving(true);setError(null)
    try { await updateSettings({preferences:{hide_overview_values:false}}) }
    catch {setError('Não foi possível salvar a preferência. Os valores continuam protegidos.')}
    finally {setSaving(false)}
  }
  return <PrivacyContext.Provider value={{hidden,loading,saving,reveal,error}}>{children}</PrivacyContext.Provider>
}
export const useFinancialPrivacy=()=>useContext(PrivacyContext)

const ROUTES:Record<string,string>={
  home:'Início',transactions:'Extrato',analysis:'Análises',projections:'Projeções',
  cards:'Cartões',accounts:'Contas',assistant:'Certim',search:'Busca',
  'data-safety':'Diagnóstico e integridade',more:'Mais',settings:'Configurações',
  receipts:'Comprovantes',budgets:'Orçamentos',goals:'Metas',debts:'Dívidas',
}
/** The menu is navigation-only. All financial routes use the same protection;
 * unknown/new routes are protected by default. Do not hide via CSS or blur. */
export function FinancialPrivacySurface({pathname,children}:{pathname:string;children:ReactNode}) {
  const privacy=useFinancialPrivacy(),router=useRouter()
  if(!privacy.hidden||pathname==='/more')return <>{children}</>
  const title=ROUTES[pathname.split('/')[1]]||'Finance'
  return <main data-financial-privacy-surface="true" className="mx-auto w-full max-w-md px-5 pb-8 pt-6" aria-label={title}>
    <div className="flex items-center gap-3">
      <button type="button" onClick={()=>router.back()} className="rounded-xl p-2 text-slate-600 dark:text-slate-300" aria-label="Voltar"><ArrowLeft size={21}/></button>
      <h1 className="text-xl font-semibold text-slate-900 dark:text-white">{title}</h1>
    </div>
    <section className="mt-6 rounded-3xl border border-black/5 bg-white p-6 dark:border-white/10 dark:bg-[#131C24]" aria-label="Privacidade financeira">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#0F766E] dark:bg-emerald-500/10 dark:text-[#50C9A0]"><EyeOff size={24}/></div>
      <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-white">{privacy.loading?'Conferindo privacidade':'Valores ocultos'}</h2>
      <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">Seus valores, gráficos e respostas financeiras ficam protegidos em todas as telas.</p>
      <button type="button" disabled={privacy.loading||privacy.saving} onClick={()=>void privacy.reveal()} aria-label="Mostrar saldos" className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#0F766E] px-4 font-semibold text-white disabled:opacity-50 dark:bg-[#50C9A0] dark:text-[#0E151B]"><Eye size={18}/>{privacy.saving?'Salvando…':'Mostrar valores'}</button>
      {privacy.error&&<p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300">{privacy.error}</p>}
    </section>
  </main>
}
