/** FIN-N01/N04 — presentation policy. No financial writes or inferred amounts. */
export type NotificationPrivacy = 'private' | 'contextual' | 'full'
export type NotificationLockscreen = 'private' | 'public'

export function normalizeNotificationPrivacy(value: unknown): NotificationPrivacy {
  return value === 'full' || value === 'contextual' ? value : 'private'
}
export function normalizeNotificationLockscreen(value: unknown): NotificationLockscreen {
  return value === 'public' ? 'public' : 'private'
}

const categoryLabels = {
  invoices: 'Fatura', transactions: 'Lançamento previsto', debts: 'Recebível',
  financings: 'Financiamento', loans: 'Empréstimo', subscriptions: 'Assinatura',
  goals: 'Meta financeira', taxes: 'Obrigação fiscal',
} as const
export type NotificationContentCategory = keyof typeof categoryLabels

export function financialNotificationContent(
  privacy: unknown,
  candidate: { category: NotificationContentCategory; title: string; body: string; dueDate: string; context?: 'dfl' | 'personal' },
  occurrence: { leadDays: number; overdue: boolean },
): { title: string; body: string } {
  const mode = normalizeNotificationPrivacy(privacy)
  if (mode === 'private') return {
    title: 'Lembrete financeiro', body: 'Há um compromisso para conferir no DFL Finance.',
  }
  const label = categoryLabels[candidate.category]
  const timing = candidate.category === 'taxes'
    ? ' · conferir data na guia oficial'
    : occurrence.overdue ? ' · prazo vencido'
      : occurrence.leadDays === 0 ? ' · vence hoje'
      : occurrence.leadDays === 1 ? ' · vence amanhã'
      : ` · vence em ${occurrence.leadDays} dias`
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(candidate.dueDate)
  const date = match ? `${match[3]}/${match[2]}/${match[1]}` : ''
  const due = date ? `${candidate.category === 'taxes' ? 'Data estimada' : 'Vencimento'}: ${date}` : 'Consulte o prazo no Finance.'
  const scope = candidate.context === 'dfl' ? 'Empresarial' : candidate.context === 'personal' ? 'Pessoal' : ''
  return mode === 'contextual'
    ? { title: label + timing, body: [due, scope].filter(Boolean).join(' · ') }
    : { title: candidate.title + timing, body: [candidate.body, due, scope].filter(Boolean).join(' · ') }
}
