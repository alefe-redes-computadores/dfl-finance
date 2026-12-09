export type ReminderMember = { kind: 'invoice' | 'debt' | 'financing' | 'loan' | 'subscription' | 'goal' | 'transaction' | 'mei-das'; id: string; competence?: string; key: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const KINDS = ['invoice','debt','financing','loan','subscription','goal','transaction'] as const

/** Only references, never title, amounts or user-supplied navigation destinations. */
export function parseReminderMembers(raw: unknown): ReminderMember[] {
  if (!Array.isArray(raw) || raw.length > 56) return []
  const seen = new Set<string>()
  const result: ReminderMember[] = []
  for (const key of raw) {
    if (typeof key !== 'string' || key.length > 180 || seen.has(key)) continue
    const [kind, id, competence, ...rest] = key.split(':')
    if (rest.length || !id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) continue
    if (kind === 'mei-das') {
      if (!UUID.test(id) || !competence || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(competence)) continue
      result.push({ kind, id, competence, key })
    } else if ((KINDS as readonly string[]).includes(kind) && competence === undefined) {
      result.push({ kind: kind as typeof KINDS[number], id, key })
    } else continue
    seen.add(key)
  }
  return result
}
export function reminderGroupRoute(raw: unknown, context: NotificationContext): string | null {
  const members = parseReminderMembers(raw).filter(member => member.kind !== 'mei-das' || context === 'dfl')
  if (!members.length) return null
  return '/notifications?' + new URLSearchParams({ context, members: JSON.stringify(members.map(member => member.key)) }).toString()
}
export function readReminderGroup(route: string): { context: NotificationContext; members: ReminderMember[] } | null {
  if (!route.startsWith('/notifications?') || route.length > 16000) return null
  const params = new URLSearchParams(route.slice('/notifications?'.length))
  const context = params.get('context')
  if (context !== 'dfl' && context !== 'personal') return null
  try {
    const members = parseReminderMembers(JSON.parse(params.get('members') || 'null')).filter(member => member.kind !== 'mei-das' || context === 'dfl')
    return members.length ? { context, members } : null
  } catch { return null }
}
/** A native notification is a navigation hint, not a financial operation. */
export type NotificationContext = 'dfl' | 'personal'
export type NativeNotificationAction = { route: string; context: NotificationContext | null }

export function resolveNativeNotificationAction(
  extra: Record<string, unknown> | undefined,
  userId: string,
  route: string | null,
): NativeNotificationAction | null {
  if (!extra || !userId || !route) return null
  if (extra.managedBy === 'dfl-finance-test') {
    return route === '/notification-center' ? { route, context: null } : null
  }
  if (extra.managedBy !== 'dfl-finance' && extra.managedBy !== 'dfl-finance-proactive') return null
  if (extra.ownerId === undefined) return { route: '/notifications', context: null }
  if (extra.ownerId !== userId) return null
  if (route.startsWith('/notifications?')) {
    const group = readReminderGroup(route)
    return group && group.context === extra.context ? { route: reminderGroupRoute(group.members.map(member => member.key), group.context)!, context: group.context } : null
  }
  if (route === '/notifications' && Array.isArray(extra.memberKeys)) {
    const context = extra.context
    if (context !== 'personal' && context !== 'dfl') return null
    const groupRoute = reminderGroupRoute(extra.memberKeys, context)
    return groupRoute ? { route: groupRoute, context } : null
  }
  if (route === '/notifications' || route === '/notification-center') {
    return { route, context: extra.context === 'personal' || extra.context === 'dfl' ? extra.context : null }
  }
  const context = extra.context
  if (context !== 'personal' && context !== 'dfl') return null
  if (route === '/intelligence-center/observations') return { route, context }
  if (route.startsWith('/commercial/mei?')) {
    if (context !== 'dfl') return null
    const params = new URLSearchParams(route.split('?')[1])
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.get('organizationId') || '') || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(params.get('competence') || '')) return null
    return { route: '/commercial/mei?organizationId=' + encodeURIComponent(params.get('organizationId')!) + '&competence=' + encodeURIComponent(params.get('competence')!), context }
  }
  const cardCycle = /^\/cards\/details\?id=([a-zA-Z0-9_-]{1,128})&month=(20\d{2}-(?:0[1-9]|1[0-2]))$/.exec(route)
  if (cardCycle) return {route,context}
  const match = /^\/(cards|debts|financings|loans|subscriptions|goals|transactions)\/details\?id=([a-zA-Z0-9_-]{1,128})$/.exec(route)
  return match ? { route, context } : null
}
