'use client'
import { useEffect } from 'react'
import { useUserSettings } from '@/hooks/useUserSettings'

/** FIN-P01. One shell bridge; no new settings store, polling or financial writer. */
export default function ExperiencePreferencesBridge() {
  const { settings } = useUserSettings()
  const owner = settings?.user_id
  const density = settings?.preferences.experience_density
  const haptics = settings?.preferences.haptic_enabled
  const reducedMotion = settings?.preferences.reduced_motion
  useEffect(() => {
    const root = document.documentElement
    if (!owner) return
    root.dataset.financeDensity = density === 'compact' ? 'compact' : 'comfort'
    root.dataset.financeHaptics = haptics === false ? 'off' : 'on'
    root.dataset.financeMotion = reducedMotion === true ? 'reduced' : 'system'
    return () => {
      delete root.dataset.financeDensity
      delete root.dataset.financeHaptics
      delete root.dataset.financeMotion
    }
  }, [owner, density, haptics, reducedMotion])
  return null
}
