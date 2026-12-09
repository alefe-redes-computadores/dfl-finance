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
  const match = /^\/(cards|debts|financings|loans|subscriptions|goals|transactions)\/details\?id=([a-zA-Z0-9_-]{1,128})$/.exec(route)
  return match ? { route, context } : null
}
