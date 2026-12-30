/**
 * FIN-20 — Autoridade única e transversal de sinais operacionais e financeiros.
 * Reutilizada pela Central de Inteligência (/intelligence-center), Certim (/assistant)
 * e Observatório. Nunca altera registros nem inventa valores.
 */

import { classifyTemporalStatus, formatCivilDateBR } from '@/lib/financialMetrics'

export type UnifiedSignalSeverity = 'critical' | 'warning' | 'info'

export type UnifiedSignal = {
  id: string
  category: 'sync' | 'invoice' | 'review' | 'receivable'
  severity: UnifiedSignalSeverity
  title: string
  evidence: string
  actionLabel: string
  href: string
}

export type UnifiedSignalInput = {
  context: 'dfl' | 'personal'
  sync?: {
    pendingCount?: number
    hasFinancialOutbox?: boolean
    lastSyncError?: string | null
  }
  invoices?: readonly {
    id: string
    context?: string | null
    credit_card_id?: string | null
    due_date?: string | null
    total_amount?: number | null
    paid_amount?: number | null
    status?: string | null
  }[]
  cards?: readonly { id: string; name?: string | null; context?: string | null }[]
  pendingReviewCount?: number
  debts?: readonly {
    id: string
    context?: string | null
    person_name?: string | null
    total_amount?: number | null
    paid_amount?: number | null
    due_date?: string | null
    status?: string | null
  }[]
  todayIso?: string
}

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const toCents = (v: unknown) => Math.round((Number(v) || 0) * 100)

export function collectUnifiedSignals(input: UnifiedSignalInput): UnifiedSignal[] {
  const signals: UnifiedSignal[] = []
  const now = new Date()
  const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const today = input.todayIso || localToday
  const pendingCount = Number(input.sync?.pendingCount) || 0

  // 1. Integridade de sincronização
  if (input.sync?.lastSyncError || input.sync?.hasFinancialOutbox || pendingCount > 0) {
    signals.push({
      id: 'sync-attention',
      category: 'sync',
      severity: input.sync?.lastSyncError ? 'critical' : 'warning',
      title: input.sync?.lastSyncError
        ? 'Falha na confirmação remota'
        : `${pendingCount} ${pendingCount === 1 ? 'alteração' : 'alterações'} aguardando envio`,
      evidence: input.sync?.lastSyncError
        ? input.sync.lastSyncError
        : 'Registros salvos localmente; pendentes de confirmação no servidor.',
      actionLabel: 'Abrir diagnóstico',
      href: '/data-safety',
    })
  }

  // 2. Faturas fechadas ou vencidas com saldo restante neste contexto
  const cardNames = new Map(
    (input.cards || [])
      .filter((c) => !c.context || c.context === input.context)
      .map((c) => [c.id, c.name || 'Cartão'])
  )

  for (const inv of input.invoices || []) {
    if (inv.context && inv.context !== input.context) continue
    if (inv.status === 'paid') continue
    const remainingCents = Math.max(0, toCents(inv.total_amount) - toCents(inv.paid_amount))
    if (remainingCents <= 0) continue

    const dueIso = inv.due_date ? String(inv.due_date).slice(0, 10) : ''
    const isClosedOrOverdue =
      inv.status === 'closed' || (Boolean(dueIso) && dueIso <= today)
    if (!isClosedOrOverdue) continue

    const cardLabel = (inv.credit_card_id && cardNames.get(inv.credit_card_id)) || 'Cartão'
    const dueLabel = formatCivilDateBR(dueIso) || 'sem data'
    const temporal = classifyTemporalStatus({
      dueDate: dueIso,
      settled: false,
      pending: true,
      today,
    })
    const statusLabel =
      temporal === 'overdue'
        ? 'vencida'
        : temporal === 'due_today'
          ? 'vence hoje'
          : inv.status === 'closed'
            ? 'fechada'
            : 'aberta (futura)'

    signals.push({
      id: `invoice-${inv.id}`,
      category: 'invoice',
      severity: temporal === 'overdue' ? 'critical' : 'warning',
      title: `Fatura ${cardLabel} em aberto (${currency.format(remainingCents / 100)})`,
      evidence: `Status: ${statusLabel} · vencimento ${dueLabel}.`,
      actionLabel: 'Ver cartão',
      href: inv.credit_card_id ? `/cards/details?id=${encodeURIComponent(inv.credit_card_id)}` : '/cards',
    })
  }

  // 3. Lançamentos aguardando revisão na Inbox
  const reviewCount = Number(input.pendingReviewCount) || 0
  if (reviewCount > 0) {
    signals.push({
      id: 'inbox-review',
      category: 'review',
      severity: 'info',
      title: `${reviewCount} ${reviewCount === 1 ? 'lançamento pendente' : 'lançamentos pendentes'} na Inbox`,
      evidence: 'Revise conta, categoria ou comprovante antes de confirmar.',
      actionLabel: 'Abrir Inbox',
      href: '/conciliation',
    })
  }

  // 4. Recebíveis vencidos neste contexto
  for (const debt of input.debts || []) {
    if (debt.context && debt.context !== input.context) continue
    if (debt.status !== 'pending' && debt.status !== 'partial') continue
    const remainingCents = Math.max(0, toCents(debt.total_amount) - toCents(debt.paid_amount))
    if (remainingCents <= 0) continue
    if (!debt.due_date || String(debt.due_date) >= today) continue

    const dueLabel = String(debt.due_date).slice(0, 10).split('-').reverse().join('/')
    signals.push({
      id: `receivable-${debt.id}`,
      category: 'receivable',
      severity: 'warning',
      title: `Recebível vencido: ${debt.person_name || 'Contato'} (${currency.format(remainingCents / 100)})`,
      evidence: `Venceu em ${dueLabel}. Confirme se já foi recebido.`,
      actionLabel: 'Ver detalhe',
      href: `/debts/details?id=${encodeURIComponent(debt.id)}`,
    })
  }

  const rank: Record<UnifiedSignalSeverity, number> = { critical: 0, warning: 1, info: 2 }
  return signals.sort((a, b) => rank[a.severity] - rank[b.severity])
}
