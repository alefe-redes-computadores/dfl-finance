'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useUserSettings } from '@/hooks/useUserSettings'
import { useContext_ } from '@/components/ContextToggle'
import { resolveNativeNotificationAction, type NotificationContext } from '@/lib/nativeNotificationScope'
import {
  addNativeNotificationActionListener,
  clearNativeFinancialReminders,
  syncNativeFinancialReminders,
  normalizeNativeNotificationRoute,
} from '@/lib/nativeNotifications'
import { clearProactiveNativeDigest } from '@/lib/proactiveNativeDigest'

const DFL_NOTIFICATION_ROUTE_STORAGE_KEY = 'dfl_finance_pending_notification_route'
const DFL_NOTIFICATION_ROUTE_TTL_MS = 5 * 60 * 1000

function persistNotificationRoute(route: string, userId: string, context: NotificationContext | null) {
  try {
    sessionStorage.setItem(
      DFL_NOTIFICATION_ROUTE_STORAGE_KEY,
      JSON.stringify({ route, userId, context, at: Date.now() })
    )
  } catch {
    // Navegação continua funcionando mesmo sem storage.
  }
}

function consumeNotificationRoute(userId: string) {
  try {
    const raw = sessionStorage.getItem(DFL_NOTIFICATION_ROUTE_STORAGE_KEY)
    if (!raw) return null

    sessionStorage.removeItem(DFL_NOTIFICATION_ROUTE_STORAGE_KEY)

    const parsed = JSON.parse(raw) as { route?: unknown; at?: unknown; userId?: unknown; context?: unknown }
    if (
      parsed.userId !== userId ||
      typeof parsed.route !== 'string' ||
      typeof parsed.at !== 'number' || !Number.isFinite(parsed.at) || parsed.at > Date.now() ||
      Date.now() - parsed.at > DFL_NOTIFICATION_ROUTE_TTL_MS
    ) {
      return null
    }

    return resolveNativeNotificationAction({ managedBy: 'dfl-finance', ownerId: userId, context: parsed.context }, userId, normalizeNativeNotificationRoute(parsed.route))
  } catch {
    return null
  }
}

export default function NativeNotificationManager({
  userId,
}: {
  userId: string
}) {
  const router = useRouter()
  const { settings } = useUserSettings()
  const { appMode, setContext } = useContext_()
  const digestPolicy = useRef<{owner:string; key:string} | null>(null)
  const contextSetter = useRef(setContext)
  useEffect(() => { contextSetter.current = setContext }, [setContext])
  const lastNotificationRouteRef = useRef<{
    route: string
    userId: string
    at: number
  } | null>(null)

  /*
   * V44 — replay estrutural do deep link persistido.
   * O checker V41.1 podia aceitar apenas a definição da função.
   * Aqui existe uma chamada real após o router estar montado.
   */
  useEffect(() => {
    if (!userId || settings?.user_id !== userId || appMode === null) return
    const pending = consumeNotificationRoute(userId)
    if (!pending || (pending.context === 'dfl' && settings.app_mode === 'personal_only')) return
    const pendingRoute = pending.route

    const now = Date.now()
    const last = lastNotificationRouteRef.current

    if (
      last?.userId === userId && last.route === pendingRoute &&
      now - last.at < 1500
    ) {
      return
    }

    lastNotificationRouteRef.current = {
      route: pendingRoute,
      userId,
      at: now,
    }

    if (pending.context) contextSetter.current(pending.context)
    router.push(pendingRoute)
  }, [router, userId, settings, appMode])


  useEffect(() => {
    if (!userId || !settings || settings.user_id !== userId || appMode === null) return

    let active = true
    let actionListener:
      | { remove: () => Promise<void> }
      | null = null

    let syncing = false
    let rerun = false

    const sync = async () => {
      if (!active) return

      if (syncing) {
        rerun = true
        return
      }

      syncing = true

      try {
        do {
          rerun = false
          await syncNativeFinancialReminders(
            userId,
            settings.preferences,
            settings.app_mode,
            () => active
          )
          // OFF/pausa remove resumos antigos, sem afetar vencimentos R457.
          if (active && (settings.preferences.proactive_android_enabled !== true || settings.preferences.proactive_frequency === 'off')) {
            await clearProactiveNativeDigest()
          }
        } while (active && rerun)
      } catch (error) {
        console.warn(
          '[NativeNotifications] Não foi possível sincronizar lembretes:',
          error
        )
      } finally {
        syncing = false
      }
    }

    void sync()

    void addNativeNotificationActionListener(userId, (route, context) => {
      if (!active || (context === 'dfl' && settings.app_mode === 'personal_only')) return
      const now = Date.now()
      const last = lastNotificationRouteRef.current

      if (
        last?.userId === userId && last.route === route &&
        now - last.at < 1200
      ) {
        return
      }

      lastNotificationRouteRef.current = {
        route,
        userId,
        at: now,
      }

      // O listener só existe depois que o shell autenticado e o router
      // estão montados. Assim, toque em notificação abre a ação contextual
      // em vez de depender da Home como destino intermediário.
      persistNotificationRoute(route, userId, context)
      if (context) contextSetter.current(context)
      router.push(route)
    }).then((listener) => {
      if (!active) {
        void listener?.remove()
        return
      }

      actionListener = listener
    })

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void sync()
      }
    }

    window.addEventListener('online', sync)
    document.addEventListener(
      'visibilitychange',
      handleResume
    )

    return () => {
      active = false
      window.removeEventListener('online', sync)
      document.removeEventListener(
        'visibilitychange',
        handleResume
      )

      if (actionListener) {
        void actionListener.remove()
      }
    }
  }, [router, settings, userId, appMode])

  useEffect(() => {
    if (!userId || settings?.user_id !== userId) return
    const p = settings.preferences
    const key = JSON.stringify([p.notification_privacy, p.notification_lockscreen, p.notification_hour, p.proactive_frequency, p.proactive_android_enabled, settings.app_mode])
    const previous = digestPolicy.current
    digestPolicy.current = {owner:userId,key}
    if (previous?.owner === userId && previous.key !== key) void clearProactiveNativeDigest(userId).catch(() => undefined)
  }, [userId, settings])

  useEffect(() => {
    if (!userId) return undefined
    return () => {
      void clearNativeFinancialReminders(userId).catch(() => undefined)
      void clearProactiveNativeDigest(userId).catch(() => undefined)
    }
  }, [userId])

  return null
}
