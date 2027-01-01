'use client'

import { ShieldAlert } from 'lucide-react'

const HML_REF = 'lsjlbssmasghzrbfnlkl'
const CANDIDATE_SHA = (process.env.NEXT_PUBLIC_COMMIT_SHA || process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA || '').slice(0, 7)

export function isHmlRuntime(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
  const env = process.env.NEXT_PUBLIC_APP_ENV || ''
  const hostMatch = typeof window !== 'undefined' && window.location.hostname.includes('dfl-finance-hml')
  return env.toLowerCase() === 'hml' || url.includes(HML_REF) || hostMatch
}

export function HmlEnvironmentBadge({ className = '' }: { className?: string }) {
  if (!isHmlRuntime()) return null
  const label = CANDIDATE_SHA
    ? `HML · ${CANDIDATE_SHA} · PR #11 · ${HML_REF.slice(0, 8)}`
    : `HML · Dados sintéticos · PR #11 · ${HML_REF.slice(0, 8)}`
  return (
    <div
      role="status"
      aria-label="Ambiente de homologação com dados sintéticos"
      className={`inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold tracking-tight text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-300 ${className}`}
    >
      <ShieldAlert size={13} aria-hidden="true" className="shrink-0" />
      <span>{label}</span>
    </div>
  )
}
