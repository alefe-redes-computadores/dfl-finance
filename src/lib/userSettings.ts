// src/lib/userSettings.ts
import { supabase } from '@/lib/supabase'
import { normalizeNotificationPrivacy, normalizeNotificationLockscreen, type NotificationPrivacy, type NotificationLockscreen } from '@/lib/notificationPrivacy'
import { normalizeProactiveHistory, type ProactiveHistoryEntry, type ProactiveFrequency } from '@/lib/proactiveObservations'
import { normalizeNotificationRules, type NotificationRuleOverrides } from '@/lib/nativeNotificationRules'
import { normalizeCommercialTaxProfiles, type CommercialTaxProfiles } from '@/lib/meiObligations'
import { normalizePlanningGroups, normalizePlanningReserves, normalizePlanningFlexLimits, type PlanningGroupMap, type PlanningReserve } from '@/lib/financePlanning'

import { normalizeMoreShortcuts, type MoreShortcutId } from '@/lib/moreShortcuts'

export type ThemePreference = 'light' | 'dark'
export type AppMode = 'full' | 'personal_only'

export type DefaultAccountMap = { dfl: string; personal: string }
export type SpendingLimitMap = { dfl: number; personal: number }

export interface UserPreferences {
  default_accounts: DefaultAccountMap
  spending_limits: SpendingLimitMap
  planning_groups: PlanningGroupMap
  planning_reserves: PlanningReserve[]
  planning_flex_limits: SpendingLimitMap
  hide_overview_values: boolean
  experience_density: 'comfort' | 'compact'
  haptic_enabled: boolean
  reduced_motion: boolean
  ai_enabled: boolean
  auto_categorize: boolean
  weekly_report: boolean
  monthly_report: boolean
  push_notifications: boolean
  notification_hour: number
  notification_lead_days: number[]
  notification_overdue: boolean
  notification_grouping: boolean
  notification_action_open: boolean
  notification_rules: NotificationRuleOverrides
  notification_privacy: NotificationPrivacy
  notification_lockscreen: NotificationLockscreen
  notification_onboarding_done: boolean
  commercial_tax_profiles: CommercialTaxProfiles
  more_shortcuts?: MoreShortcutId[]
  proactive_frequency: ProactiveFrequency
  proactive_android_enabled: boolean
  proactive_history: ProactiveHistoryEntry[]
  notification_categories: {
    invoices: boolean
    transactions: boolean
    debts: boolean
    financings: boolean
    loans: boolean
    subscriptions: boolean
    goals: boolean
    taxes: boolean
  }
  email_summary: boolean
  language: 'pt-BR'
  share_usage_data: boolean
  [key: string]: unknown
}

export interface UserSettingsSnapshot {
  user_id: string
  theme: ThemePreference
  app_mode: AppMode
  preferences: UserPreferences
  updated_at: string | null
}

export interface UserSettingsPatch {
  theme?: ThemePreference
  app_mode?: AppMode
  preferences?: Partial<UserPreferences>
}

export interface UserSettingsSaveResult {
  settings: UserSettingsSnapshot
  synced: boolean
  error?: string
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  default_accounts: { dfl: '', personal: '' },
  spending_limits: { dfl: 0, personal: 0 },
  planning_groups: { dfl: {}, personal: {} },
  planning_reserves: [],
  planning_flex_limits: { dfl: 0, personal: 0 },
  hide_overview_values: false,
  experience_density: 'comfort',
  haptic_enabled: true,
  reduced_motion: false,
  ai_enabled: false,
  auto_categorize: true,
  weekly_report: true,
  monthly_report: true,
  push_notifications: false,
  notification_hour: 9,
  notification_lead_days: [3, 1, 0],
  notification_overdue: true,
  notification_grouping: true,
  notification_action_open: true,
  notification_rules: {},
  notification_privacy: 'private',
  notification_lockscreen: 'private',
  notification_onboarding_done: false,
  commercial_tax_profiles: {},
  more_shortcuts: normalizeMoreShortcuts(undefined),
  proactive_frequency: 'daily',
  proactive_android_enabled: false,
  proactive_history: [],
  notification_categories: {
    invoices: true,
    transactions: true,
    debts: true,
    financings: true,
    loans: true,
    subscriptions: true,
    goals: true,
    taxes: false,
  },
  email_summary: false,
  language: 'pt-BR',
  share_usage_data: false,
}

const THEME_KEY = 'theme'
const APP_MODE_KEY = 'dfl_app_mode'
const LEGACY_NOTIFICATIONS_KEY = 'dfl_notifications_enabled'
const SETTINGS_EVENT = 'dfl:user-settings-changed'

const writeChains = new Map<string, Promise<void>>()
const loadPromises = new Map<string, Promise<UserSettingsSaveResult>>()

function coreKey(userId: string) {
  return `dfl_user_settings_core_${userId}`
}

function preferencesKey(userId: string) {
  return `dfl_user_preferences_${userId}`
}

function pendingKey(userId: string) {
  return `dfl_user_settings_pending_${userId}`
}

function canUseStorage() {
  return typeof window !== 'undefined' && typeof localStorage !== 'undefined'
}

function safeParse<T>(value: string | null): T | null {
  if (!value) return null

  try {
    return JSON.parse(value) as T
  } catch {
    return null
  }
}

function normalizeTheme(value: unknown): ThemePreference {
  return value === 'dark' ? 'dark' : 'light'
}

function normalizeAppMode(value: unknown): AppMode {
  return value === 'personal_only' ? 'personal_only' : 'full'
}

function normalizeSpendingLimit(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.round(Math.min(n, 100000000) * 100) / 100 : 0
}

function normalizePreferences(value: unknown): UserPreferences {
  const raw =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}

  return {
    ...DEFAULT_USER_PREFERENCES,
    ...raw,
    default_accounts: {
      dfl: typeof (raw.default_accounts as Record<string, unknown> | undefined)?.dfl === 'string' ? String((raw.default_accounts as Record<string, unknown>).dfl) : '',
      personal: typeof (raw.default_accounts as Record<string, unknown> | undefined)?.personal === 'string' ? String((raw.default_accounts as Record<string, unknown>).personal) : '',
    },
    spending_limits: {
      dfl: normalizeSpendingLimit((raw.spending_limits as Record<string, unknown> | undefined)?.dfl),
      personal: normalizeSpendingLimit((raw.spending_limits as Record<string, unknown> | undefined)?.personal),
    },
    planning_groups: normalizePlanningGroups(raw.planning_groups),
    planning_reserves: normalizePlanningReserves(raw.planning_reserves),
    planning_flex_limits: normalizePlanningFlexLimits(raw.planning_flex_limits),
    hide_overview_values: raw.hide_overview_values === true,
    experience_density: raw.experience_density === 'compact' ? 'compact' : 'comfort',
    haptic_enabled: raw.haptic_enabled !== false,
    reduced_motion: raw.reduced_motion === true,
    ai_enabled:
      typeof raw.ai_enabled === 'boolean'
        ? raw.ai_enabled
        : DEFAULT_USER_PREFERENCES.ai_enabled,
    auto_categorize:
      typeof raw.auto_categorize === 'boolean'
        ? raw.auto_categorize
        : DEFAULT_USER_PREFERENCES.auto_categorize,
    weekly_report:
      typeof raw.weekly_report === 'boolean'
        ? raw.weekly_report
        : DEFAULT_USER_PREFERENCES.weekly_report,
    monthly_report:
      typeof raw.monthly_report === 'boolean'
        ? raw.monthly_report
        : DEFAULT_USER_PREFERENCES.monthly_report,
    push_notifications:
      typeof raw.push_notifications === 'boolean'
        ? raw.push_notifications
        : DEFAULT_USER_PREFERENCES.push_notifications,
    notification_hour:
      typeof raw.notification_hour === 'number' &&
      Number.isFinite(raw.notification_hour)
        ? Math.min(21, Math.max(6, raw.notification_hour))
        : DEFAULT_USER_PREFERENCES.notification_hour,
    notification_lead_days:
      Array.isArray(raw.notification_lead_days)
        ? Array.from(new Set(raw.notification_lead_days.map(Number).filter(
            (value) => Number.isInteger(value) && value >= 0 && value <= 30
          ))).sort((a, b) => b - a)
        : DEFAULT_USER_PREFERENCES.notification_lead_days,
    notification_overdue:
      typeof raw.notification_overdue === 'boolean'
        ? raw.notification_overdue
        : DEFAULT_USER_PREFERENCES.notification_overdue,
    notification_grouping: typeof raw.notification_grouping === 'boolean' ? raw.notification_grouping : true,
    notification_action_open: typeof raw.notification_action_open === 'boolean' ? raw.notification_action_open : true,
    notification_rules: normalizeNotificationRules(raw.notification_rules),
    notification_privacy: normalizeNotificationPrivacy(raw.notification_privacy),
    notification_lockscreen: normalizeNotificationLockscreen(raw.notification_lockscreen),
    notification_onboarding_done: raw.notification_onboarding_done === true,
    commercial_tax_profiles: normalizeCommercialTaxProfiles(raw.commercial_tax_profiles),
    more_shortcuts: normalizeMoreShortcuts(raw.more_shortcuts),
    proactive_frequency: raw.proactive_frequency === 'weekly' || raw.proactive_frequency === 'off' ? raw.proactive_frequency : 'daily',
    proactive_android_enabled: raw.proactive_android_enabled === true,
    proactive_history: normalizeProactiveHistory(raw.proactive_history),
    notification_categories: {
      ...DEFAULT_USER_PREFERENCES.notification_categories,
      ...(raw.notification_categories &&
      typeof raw.notification_categories === 'object' &&
      !Array.isArray(raw.notification_categories)
        ? raw.notification_categories
        : {}),
      taxes: (raw.notification_categories as Record<string, unknown> | undefined)?.taxes === true,
    },
    email_summary:
      typeof raw.email_summary === 'boolean'
        ? raw.email_summary
        : DEFAULT_USER_PREFERENCES.email_summary,
    language: 'pt-BR',
    share_usage_data:
      typeof raw.share_usage_data === 'boolean'
        ? raw.share_usage_data
        : DEFAULT_USER_PREFERENCES.share_usage_data,
  }
}

function dispatchSettingsChanged(settings: UserSettingsSnapshot) {
  if (typeof window === 'undefined') return

  window.dispatchEvent(
    new CustomEvent<UserSettingsSnapshot>(SETTINGS_EVENT, {
      detail: settings,
    })
  )
}

export function getCachedUserSettings(userId: string): UserSettingsSnapshot {
  const defaultSnapshot: UserSettingsSnapshot = {
    user_id: userId,
    theme: 'light',
    app_mode: 'full',
    preferences: { ...DEFAULT_USER_PREFERENCES },
    updated_at: null,
  }

  if (!canUseStorage()) return defaultSnapshot

  const cachedCore = safeParse<{
    theme?: unknown
    app_mode?: unknown
    updated_at?: unknown
  }>(localStorage.getItem(coreKey(userId)))

  const cachedPreferences = safeParse<Record<string, unknown>>(
    localStorage.getItem(preferencesKey(userId))
  )

  const legacyNotifications = localStorage.getItem(LEGACY_NOTIFICATIONS_KEY)

  const preferences = normalizePreferences({
    ...(cachedPreferences || {}),
    ...(legacyNotifications !== null &&
    cachedPreferences?.push_notifications === undefined
      ? { push_notifications: legacyNotifications !== 'false' }
      : {}),
  })

  return {
    user_id: userId,
    theme: normalizeTheme(
      cachedCore?.theme ?? localStorage.getItem(THEME_KEY)
    ),
    app_mode: normalizeAppMode(
      cachedCore?.app_mode ?? localStorage.getItem(APP_MODE_KEY)
    ),
    preferences,
    updated_at:
      typeof cachedCore?.updated_at === 'string'
        ? cachedCore.updated_at
        : null,
  }
}

export function cacheUserSettings(
  settings: UserSettingsSnapshot,
  emit = false
) {
  if (canUseStorage()) {
    localStorage.setItem(THEME_KEY, settings.theme)
    localStorage.setItem(APP_MODE_KEY, settings.app_mode)
    localStorage.setItem(
      coreKey(settings.user_id),
      JSON.stringify({
        theme: settings.theme,
        app_mode: settings.app_mode,
        updated_at: settings.updated_at,
      })
    )
    localStorage.setItem(
      preferencesKey(settings.user_id),
      JSON.stringify(settings.preferences)
    )
    localStorage.setItem(
      LEGACY_NOTIFICATIONS_KEY,
      String(settings.preferences.push_notifications)
    )
  }

  if (emit) {
    dispatchSettingsChanged(settings)
  }
}

function getPendingSettings(userId: string): UserSettingsSnapshot | null {
  if (!canUseStorage()) return null
  return safeParse<UserSettingsSnapshot>(localStorage.getItem(pendingKey(userId)))
}

/** An ACK may only retire the exact snapshot sent, never a newer local edit. */
function clearPendingSettings(userId: string, expected: UserSettingsSnapshot): boolean {
  if (!canUseStorage()) return false
  const raw = localStorage.getItem(pendingKey(userId))
  if (raw !== JSON.stringify(expected)) return false
  localStorage.removeItem(pendingKey(userId))
  return true
}

function latestSettingsIfChanged(userId: string, baseline: UserSettingsSnapshot): UserSettingsSaveResult | null {
  const latest = getCachedUserSettings(userId)
  const pending = getPendingSettings(userId)
  if (!pending && JSON.stringify(latest) === JSON.stringify(baseline)) return null
  return { settings: latest, synced: !pending }
}

function mergeSettings(
  current: UserSettingsSnapshot,
  patch: UserSettingsPatch
): UserSettingsSnapshot {
  return {
    ...current,
    theme: patch.theme ?? current.theme,
    app_mode: patch.app_mode ?? current.app_mode,
    preferences: patch.preferences
      ? normalizePreferences({
          ...current.preferences,
          ...patch.preferences,
        })
      : current.preferences,
    updated_at: new Date().toISOString(),
  }
}

async function persistSnapshot(
  settings: UserSettingsSnapshot
): Promise<{ synced: boolean; error?: string }> {
  try {
    const { error } = await supabase.from('user_settings').upsert(
      {
        user_id: settings.user_id,
        theme: settings.theme,
        app_mode: settings.app_mode,
        preferences: settings.preferences,
        updated_at: settings.updated_at || new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    )

    if (error) {
      return { synced: false, error: error.message }
    }

    return { synced: true }
  } catch (error: any) {
    return {
      synced: false,
      error: error?.message || 'Falha ao sincronizar configurações.',
    }
  }
}

async function persistSnapshotSerialized(
  settings: UserSettingsSnapshot
): Promise<{ synced: boolean; error?: string }> {
  const previous = writeChains.get(settings.user_id) || Promise.resolve()

  let remoteResult: { synced: boolean; error?: string } = {
    synced: false,
  }

  const current = previous
    .catch(() => undefined)
    .then(async () => {
      remoteResult = await persistSnapshot(settings)
    })

  writeChains.set(settings.user_id, current)

  await current

  if (writeChains.get(settings.user_id) === current) {
    writeChains.delete(settings.user_id)
  }

  return remoteResult
}


export async function saveUserSettings(
  userId: string,
  patch: UserSettingsPatch
): Promise<UserSettingsSaveResult> {
  const cached = getCachedUserSettings(userId)
  const pending = getPendingSettings(userId)

  const base = pending
    ? {
        ...cached,
        ...pending,
        preferences: normalizePreferences({
          ...cached.preferences,
          ...pending.preferences,
        }),
      }
    : cached

  const next = mergeSettings(base, patch)

  if (canUseStorage()) {
    localStorage.setItem(pendingKey(userId), JSON.stringify(next))
  }
  cacheUserSettings(next)
  const write = persistSnapshotSerialized(next)
  dispatchSettingsChanged(next)
  const remote = await write

  if (remote.synced) {
    clearPendingSettings(userId, next)
  }

  return {
    settings: next,
    synced: remote.synced,
    error: remote.error,
  }
}

export async function flushPendingUserSettings(
  userId: string
): Promise<UserSettingsSaveResult | null> {
  const pending = getPendingSettings(userId)

  if (!pending) return null

  const normalized: UserSettingsSnapshot = {
    ...pending,
    user_id: userId,
    theme: normalizeTheme(pending.theme),
    app_mode: normalizeAppMode(pending.app_mode),
    preferences: normalizePreferences(pending.preferences),
    updated_at: pending.updated_at || new Date().toISOString(),
  }

  const remote = await persistSnapshotSerialized(normalized)

  if (remote.synced && clearPendingSettings(userId, pending)) {
    cacheUserSettings(normalized, true)
  }
  const latest = latestSettingsIfChanged(userId, normalized)
  if (latest && JSON.stringify(latest.settings) !== JSON.stringify(normalized)) return latest

  return {
    settings: normalized,
    synced: remote.synced,
    error: remote.error,
  }
}

async function loadUserSettingsInternal(
  userId: string
): Promise<UserSettingsSaveResult> {
  const flushed = await flushPendingUserSettings(userId)
  const cached = getCachedUserSettings(userId)
  if ((flushed && !flushed.synced) || getPendingSettings(userId)) {
    return { settings: cached, synced: false, error: flushed?.error }
  }

  try {
    const { data, error } = await supabase
      .from('user_settings')
      .select('user_id, theme, app_mode, preferences, updated_at')
      .eq('user_id', userId)
      .maybeSingle()

    const interveningEdit = latestSettingsIfChanged(userId, cached)
    if (interveningEdit) return interveningEdit

    if (error) {
      return {
        settings: cached,
        synced: false,
        error: error.message,
      }
    }

    if (!data) {
      const created: UserSettingsSnapshot = {
        ...cached,
        updated_at: new Date().toISOString(),
      }

      const remote = await persistSnapshotSerialized(created)

      const interveningEdit = latestSettingsIfChanged(userId, cached)
      if (interveningEdit) return interveningEdit
      if (!remote.synced && canUseStorage()) {
        localStorage.setItem(pendingKey(userId), JSON.stringify(created))
      }

      cacheUserSettings(created, true)

      return {
        settings: created,
        synced: remote.synced,
        error: remote.error,
      }
    }

    const settings: UserSettingsSnapshot = {
      user_id: userId,
      theme: normalizeTheme(data.theme),
      app_mode: normalizeAppMode(data.app_mode),
      preferences: normalizePreferences(data.preferences),
      updated_at:
        typeof data.updated_at === 'string' ? data.updated_at : null,
    }

    // A stale remote read must not undo a newer preference already saved on this device.
    if (cached.updated_at && (!settings.updated_at || Date.parse(settings.updated_at) < Date.parse(cached.updated_at))) {
      return { settings: cached, synced: false, error: 'Preferência remota anterior à versão local.' }
    }
    cacheUserSettings(settings, true)

    return {
      settings,
      synced: true,
    }
  } catch (error: any) {
    return {
      settings: getCachedUserSettings(userId),
      synced: false,
      error: error?.message || 'Falha ao carregar configurações.',
    }
  }
}


export async function loadUserSettings(
  userId: string
): Promise<UserSettingsSaveResult> {
  const existing = loadPromises.get(userId)
  if (existing) return existing

  const request = loadUserSettingsInternal(userId)
  loadPromises.set(userId, request)

  try {
    return await request
  } finally {
    if (loadPromises.get(userId) === request) {
      loadPromises.delete(userId)
    }
  }
}

export function subscribeToUserSettings(
  listener: (settings: UserSettingsSnapshot) => void
) {
  if (typeof window === 'undefined') {
    return () => {}
  }

  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<UserSettingsSnapshot>
    if (customEvent.detail) {
      listener(customEvent.detail)
    }
  }

  window.addEventListener(SETTINGS_EVENT, handler)

  return () => {
    window.removeEventListener(SETTINGS_EVENT, handler)
  }
}
