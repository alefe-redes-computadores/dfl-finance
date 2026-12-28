// src/hooks/useUserSettings.ts
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '@/lib/hooks/useAuth'
import {
  getCachedUserSettings,
  loadUserSettings,
  saveUserSettings,
  subscribeToUserSettings,
  type UserSettingsPatch,
  type UserSettingsSaveResult,
  type UserSettingsSnapshot,
} from '@/lib/userSettings'

export function useUserSettings() {
  const { user } = useAuth()
  const [settings, setSettings] = useState<UserSettingsSnapshot | null>(() => user?.id ? getCachedUserSettings(user.id) : null)
  const [loading, setLoading] = useState(() => !user?.id || !getCachedUserSettings(user.id).updated_at)
  // The read failed and this device never held a confirmed copy: values that depend
  // on a privacy choice stay hidden, but screens must not spin forever.
  const [unverified, setUnverified] = useState(false)
  const scope = useRef({owner:user?.id,epoch:0})
  if(scope.current.owner!==user?.id)scope.current={owner:user?.id,epoch:scope.current.epoch+1}
  const epoch=scope.current.epoch
  const current = useCallback(()=>scope.current.epoch===epoch,[epoch])

  const refresh = useCallback(async () => {
    if (!current()) return null
    if (!user?.id) {
      setSettings(null)
      setLoading(false)
      return null
    }

    const cached = getCachedUserSettings(user.id)
    setSettings(cached)
    setLoading(!cached.updated_at)

    const result = await loadUserSettings(user.id)
    if (current()) {
      setSettings(getCachedUserSettings(user.id))
      setUnverified(!result.synced && !getCachedUserSettings(user.id).updated_at)
      setLoading(false)
    }

    return result
  }, [user?.id,current])

  useEffect(() => {
    if (!user?.id) {
      setSettings(null)
      setLoading(false)
      return
    }

    const cached = getCachedUserSettings(user.id)
    setSettings(cached)
    setLoading(!cached.updated_at)
    setUnverified(false)

    let active = true

    loadUserSettings(user.id).then(result => {
      if (!active || !current()) return
      setSettings(getCachedUserSettings(user.id))
      setUnverified(!result.synced && !getCachedUserSettings(user.id).updated_at)
      setLoading(false)
    })

    const unsubscribe = subscribeToUserSettings((nextSettings) => {
      if (!active || !current() || nextSettings.user_id !== user.id) return
      setSettings(nextSettings)
      if (nextSettings.updated_at) { setLoading(false); setUnverified(false) }
    })

    const handleOnline = () => {
      loadUserSettings(user.id).then(result => {
        if (!active || !current()) return
        setSettings(getCachedUserSettings(user.id))
        setUnverified(!result.synced && !getCachedUserSettings(user.id).updated_at)
      })
    }

    window.addEventListener('online', handleOnline)

    return () => {
      active = false
      unsubscribe()
      window.removeEventListener('online', handleOnline)
    }
  }, [user?.id,current])

  const updateSettings = useCallback(
    async (patch: UserSettingsPatch): Promise<UserSettingsSaveResult> => {
      if (!user?.id || !current()) {
        throw new Error('Sessão alterada. Confira as preferências da conta atual.')
      }

      const result = await saveUserSettings(user.id, patch)
      if (current()) setSettings(getCachedUserSettings(user.id))
      return result
    },
    [user?.id,current]
  )

  return {
    settings: user?.id && settings?.user_id === user.id ? settings : null,
    loading: loading || (!!user?.id && settings?.user_id !== user.id),
    unverified: !!user?.id && unverified,
    refresh,
    updateSettings,
  }
}
