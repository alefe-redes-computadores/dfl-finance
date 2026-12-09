'use client'
import type { ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
export type FinanceActionTone='income'|'expense'|'primary'|'secondary'|'destructive'
const tones:Record<FinanceActionTone,string>={income:'bg-emerald-600 text-white hover:bg-emerald-700 shadow-emerald-600/20',expense:'bg-rose-600 text-white hover:bg-rose-700 shadow-rose-600/20',primary:'bg-teal-600 text-white hover:bg-teal-700 shadow-teal-600/20',secondary:'border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100',destructive:'bg-rose-500/10 text-rose-700 dark:text-rose-300'}
/** FIN-CT01: a presentation-only control. Persistence and idempotency remain in the caller. */
export default function FinanceActionButton({tone='primary',busy=false,disabled=false,label,busyLabel='Processando…',icon,onClick,className=''}:{tone?:FinanceActionTone;busy?:boolean;disabled?:boolean;label:string;busyLabel?:string;icon?:ReactNode;onClick:()=>void;className?:string}) {
 return <button type="button" disabled={disabled||busy} aria-busy={busy} onClick={onClick} className={`flex min-h-14 w-full items-center justify-center gap-2 rounded-[20px] px-4 py-3 text-center text-[15px] font-bold shadow-lg transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 motion-reduce:transition-none ${tones[tone]} ${className}`}>{busy?<Loader2 size={20} aria-hidden="true" className="shrink-0 animate-spin motion-reduce:animate-none"/>:icon}<span aria-live="polite">{busy?busyLabel:label}</span></button>
}
