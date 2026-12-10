'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { eligibleCommercialMeiProfiles, normalizeCommercialTaxProfiles, validCompetence } from '@/lib/meiObligations'

/** Discovery only. No tax status is inferred from a CNPJ or an unavailable read. */
export function useEligibleMeiShortcut(owner: string | undefined, authorized: boolean, rawProfiles: unknown) {
  const profiles = normalizeCommercialTaxProfiles(rawProfiles)
  const ids = Object.keys(profiles).filter(id => profiles[id].regime === 'mei' && validCompetence(profiles[id].startCompetence)).sort()
  const key = owner && authorized && ids.length ? JSON.stringify([owner, ids]) : ''
  const [snapshot, setSnapshot] = useState<{key: string; rows: {id:string; owner_id:string; tax_id:string|null}[]} | null>(null)
  useEffect(() => {
    if (!key || !owner) { setSnapshot(null); return }
    let active = true
    let epoch = 0
    const load = async () => {
      const version = ++epoch
      try {
        const candidateIds: string[] = JSON.parse(key)[1]
        const { data, error } = await supabase.from('dfl_commercial_organizations')
          .select('id,owner_id,tax_id').eq('owner_id', owner).in('id', candidateIds)
        if (active && version === epoch) setSnapshot(error || !Array.isArray(data) ? null : { key, rows: data })
      } catch { if (active && version === epoch) setSnapshot(null) }
    }
    void load()
    window.addEventListener('online', load)
    return () => { active = false; window.removeEventListener('online', load) }
  }, [key, owner])
  return !!(key && owner && snapshot?.key === key &&
    eligibleCommercialMeiProfiles(profiles, snapshot.rows, owner).length)
}
