/**
 * FIN-19 — Ciclo de vida explícito de notificações (local-first, reversível, sem alterar schema remoto).
 * Distingue claramente: ler ≠ adiar ≠ resolver ≠ dispensar.
 */

export type NotificationLifecycleState = 'active' | 'snoozed' | 'resolved'

export type NotificationLifecycleEntry = {
  state: NotificationLifecycleState
  snoozedUntil?: string | null
  updatedAt: string
}

export type NotificationLifecycleMap = Record<string, NotificationLifecycleEntry>

const keyFor = (userId: string) => `dfl_notif_lifecycle_v1_${userId}`

export function loadNotificationLifecycle(userId: string | null | undefined): NotificationLifecycleMap {
  if (!userId || typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(keyFor(userId))
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as NotificationLifecycleMap) : {}
  } catch {
    return {}
  }
}

export function saveNotificationLifecycle(
  userId: string | null | undefined,
  map: NotificationLifecycleMap
): void {
  if (!userId || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(keyFor(userId), JSON.stringify(map))
  } catch {
    // Storage quota or privacy mode must never crash the UI.
  }
}

export function resolveLifecycleState(
  entry: NotificationLifecycleEntry | undefined,
  nowMs = Date.now()
): NotificationLifecycleState {
  if (!entry) return 'active'
  if (entry.state === 'resolved') return 'resolved'
  if (entry.state === 'snoozed') {
    const until = entry.snoozedUntil ? Date.parse(entry.snoozedUntil) : 0
    if (Number.isFinite(until) && until > nowMs) return 'snoozed'
    // Snooze expired: automatically resurfaces as active.
    return 'active'
  }
  return 'active'
}

export function snoozeNotificationEntry(
  map: NotificationLifecycleMap,
  id: string,
  hours = 24,
  nowMs = Date.now()
): NotificationLifecycleMap {
  return {
    ...map,
    [id]: {
      state: 'snoozed',
      snoozedUntil: new Date(nowMs + hours * 3_600_000).toISOString(),
      updatedAt: new Date(nowMs).toISOString(),
    },
  }
}

export function resolveNotificationEntry(
  map: NotificationLifecycleMap,
  id: string,
  nowMs = Date.now()
): NotificationLifecycleMap {
  return {
    ...map,
    [id]: {
      state: 'resolved',
      snoozedUntil: null,
      updatedAt: new Date(nowMs).toISOString(),
    },
  }
}

export function reopenNotificationEntry(
  map: NotificationLifecycleMap,
  id: string
): NotificationLifecycleMap {
  const next = { ...map }
  delete next[id]
  return next
}
