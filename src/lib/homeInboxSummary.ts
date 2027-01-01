// V204 — Resumo da Inbox, sem acesso ao ledger ou banco.
// reviewCount e subconjunto de actionableCount.
export type HomeInboxSignals = {
  overdueCount?: number
  openInvoiceTotal?: number
  upcomingObligationsTotal?: number
}

export function homeInboxSummary(
  actionableCount: number,
  reviewCount: number,
  syncPendingCount = 0,
  signals: HomeInboxSignals = {}
) {
  const total = Number.isFinite(actionableCount)
    ? Math.max(0, Math.floor(actionableCount))
    : 0
  const review = Number.isFinite(reviewCount)
    ? Math.min(total, Math.max(0, Math.floor(reviewCount)))
    : 0
  const syncPending = Number.isFinite(syncPendingCount)
    ? Math.max(0, Math.floor(syncPendingCount))
    : 0
  const overdueOutsideOrTotal = Number.isFinite(signals.overdueCount)
    ? Math.max(0, Math.floor(signals.overdueCount || 0))
    : 0
  const openInvoiceTotal = Number.isFinite(signals.openInvoiceTotal)
    ? Math.max(0, Number(signals.openInvoiceTotal) || 0)
    : 0
  const upcomingObligationsTotal = Number.isFinite(signals.upcomingObligationsTotal)
    ? Math.max(0, Number(signals.upcomingObligationsTotal) || 0)
    : 0
  const hasFutureObligations = openInvoiceTotal > 0 || upcomingObligationsTotal > 0
  const other = total - review

  const title = overdueOutsideOrTotal > 0
    ? `${overdueOutsideOrTotal} vencida${overdueOutsideOrTotal === 1 ? '' : 's'}`
    : syncPending > 0 && total === 0
      ? `${syncPending} pendente${syncPending === 1 ? '' : 's'} de envio`
      : total === 0 && hasFutureObligations
        ? 'Sem atrasos hoje'
        : total === 0
          ? 'Tudo em dia'
          : review > 0
            ? `${review} para revisar`
            : `${total} pendente${total === 1 ? '' : 's'}`

  const detail = overdueOutsideOrTotal > 0
    ? overdueOutsideOrTotal === 1
      ? 'Há 1 obrigação em atraso neste contexto'
      : `Há ${overdueOutsideOrTotal} obrigações em atraso neste contexto`
    : syncPending > 0 && total === 0
      ? 'Aguardando confirmação remota'
      : total === 0 && hasFutureObligations
        ? 'Faturas ou compromissos futuros em aberto'
        : total === 0
          ? 'Nenhuma ação imediata identificada'
          : review > 0 && other > 0
            ? `${other} outra${other === 1 ? ' pendência' : 's pendências'}`
            : review > 0
              ? 'Conferir categorias, contas e comprovantes'
              : 'Conferir pendências da Inbox'

  return {
    title,
    detail,
    accessible: `Abrir Inbox financeira. ${title}. ${detail}`,
    review,
    other,
    total,
    syncPending,
    overdueCount: overdueOutsideOrTotal,
    hasFutureObligations,
  }
}
