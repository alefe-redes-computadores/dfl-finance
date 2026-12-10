// Stable route IDs, never arbitrary persisted URLs.
export const MORE_SHORTCUTS = [
  { id: 'accounts', label: 'Contas', href: '/accounts', icon: 'wallet', scope: 'all' },
  { id: 'assistant', label: 'Assistente', href: '/assistant', icon: 'bot', scope: 'all' },
  { id: 'conciliation', label: 'Conciliação', href: '/conciliation', icon: 'check-square', scope: 'all' },
  { id: 'settings', label: 'Configurações', href: '/settings', icon: 'sliders-horizontal', scope: 'all' },
  { id: 'agenda', label: 'Agenda', href: '/agenda', icon: 'calendar-days', scope: 'all' },
  { id: 'brain', label: 'Inteligência financeira', href: '/intelligence-center', icon: 'brain', scope: 'all' },
  { id: 'diagnostics', label: 'Diagnóstico', href: '/data-safety', icon: 'shield-check', scope: 'all' },
  { id: 'commercial', label: 'Gestão comercial', href: '/commercial', icon: 'store', scope: 'business' },
  { id: 'mei', label: 'Obrigações MEI', href: '/commercial/mei', icon: 'landmark', scope: 'mei' },
] as const
export type MoreShortcutId = typeof MORE_SHORTCUTS[number]['id']
export function normalizeMoreShortcuts(value: unknown): MoreShortcutId[] {
  if (!Array.isArray(value)) return ['accounts', 'assistant', 'conciliation', 'settings']
  return Array.from(new Set(value.filter((id): id is MoreShortcutId =>
    typeof id === 'string' && MORE_SHORTCUTS.some(item => item.id === id)))).slice(0, 8)
}
export function availableMoreShortcuts(business: boolean, mei: boolean) {
  return MORE_SHORTCUTS.filter(item => item.scope === 'all' ||
    (business && (item.scope === 'business' || (item.scope === 'mei' && mei))))
}
