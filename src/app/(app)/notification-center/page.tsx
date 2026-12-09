'use client'
import {useRouter} from 'next/navigation'
import {ArrowLeft} from 'lucide-react'
import NotificationPreferencesCard from '@/components/NotificationPreferencesCard'
export default function NotificationCenterSettingsPage(){
  const router=useRouter()
  return <main className="mx-auto max-w-2xl space-y-3.5 px-4 pb-32 pt-4 text-slate-900 dark:text-slate-100">
    <header className="flex items-center gap-3 pb-1"><button type="button" aria-label="Voltar" onClick={()=>router.push('/notifications')} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800"><ArrowLeft size={19}/></button><div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-widest text-teal-600 dark:text-teal-300">DFL Finance · 360</p><h1 className="text-[19px] font-black tracking-tight">Preferências de notificações</h1></div></header>
    <NotificationPreferencesCard />
  </main>
}
