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
  const [settings, setSettings] = useState<UserSettingsSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const owner = useRef(user?.id)
  owner.current = user?.id

  const refresh = useCallback(async () => {
    if (!user?.id) {
      setSettings(null)
      setLoading(false)
      return null
    }

    const cached = getCachedUserSettings(user.id)
    setSettings(cached)
    setLoading(true)

    const result = await loadUserSettings(user.id)
    if (owner.current === user.id) {
      setSettings(getCachedUserSettings(user.id))
      setLoading(false)
    }

    return result
  }, [user?.id])

  useEffect(() => {
    if (!user?.id) {
      setSettings(null)
      setLoading(false)
      return
    }

    const cached = getCachedUserSettings(user.id)
    setSettings(cached)
    setLoading(true)

    let active = true

    loadUserSettings(user.id).then(() => {
      if (!active || owner.current !== user.id) return
      setSettings(getCachedUserSettings(user.id))
      setLoading(false)
    })

    const unsubscribe = subscribeToUserSettings((nextSettings) => {
      if (nextSettings.user_id !== user.id) return
      setSettings(nextSettings)
    })

    const handleOnline = () => {
      loadUserSettings(user.id).then(() => {
        if (!active || owner.current !== user.id) return
        setSettings(getCachedUserSettings(user.id))
      })
    }

    window.addEventListener('online', handleOnline)

    return () => {
      active = false
      unsubscribe()
      window.removeEventListener('online', handleOnline)
    }
  }, [user?.id])

  const updateSettings = useCallback(
    async (patch: UserSettingsPatch): Promise<UserSettingsSaveResult> => {
      if (!user?.id) {
        throw new Error('Usuário não autenticado.')
      }

      const result = await saveUserSettings(user.id, patch)
      if (owner.current === user.id) setSettings(getCachedUserSettings(user.id))
      return result
    },
    [user?.id]
  )

  return {
    settings: user?.id && settings?.user_id === user.id ? settings : null,
    loading: loading || (!!user?.id && settings?.user_id !== user.id),
    refresh,
    updateSettings,
  }
}
