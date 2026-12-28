/** R453 — Indicadores de visita para a Home. Nunca calcula ou grava saldo. */
export type HomeDecisionTransaction = {
  id?: unknown
  type?: unknown
  amount?: unknown
  status?: unknown
  account_id?: unknown
  date?: unknown
  due_date?: unknown
  created_at?: unknown
  updated_at?: unknown
  category_id?: unknown
  description?: unknown
  credit_card_id?: unknown
  invoice_id?: unknown
  affects_balance?: unknown
  paid_date?: unknown
  notes?: unknown
  transfer_group_id?: unknown
  settledByInvoice?: boolean
}

export type HomeVisitSignature = {
  version: 2
  count: number
  fingerprint: string
  records?: Record<string, { content: string; settled: boolean }>
}

const text = (value: unknown): string => value == null ? '' : String(value)

/** Hash de comparação NÃO criptográfico. Nenhuma linha financeira é persistida. */
function fingerprint(payload: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < payload.length; index++) {
    hash ^= payload.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function createHomeVisitSignature(rows: HomeDecisionTransaction[]): HomeVisitSignature {
  const entries = rows.map(row => [
    text(row.id), text(row.type), text(row.amount), text(row.status),
    text(row.account_id), text(row.date), text(row.due_date),
    text(row.created_at), text(row.category_id), text(row.description),
    text(row.credit_card_id), text(row.invoice_id), text(row.affects_balance),
    text(row.paid_date), text(row.notes), text(row.transfer_group_id),
    ...(row.settledByInvoice ? ['invoice-paid'] : []),
  ].join('\u001f')).sort()
  const records = Object.fromEntries(rows.filter(row => row.id != null).map(row => {
    // Hash only the fields that represent a real user-visible change.
    const content = fingerprint([row.type,row.amount,row.status,row.account_id,row.date,row.due_date,row.category_id,row.description,row.credit_card_id,row.invoice_id,row.affects_balance,row.paid_date,row.notes,row.transfer_group_id].map(text).join('\u001f'))
    return [fingerprint(text(row.id)), {content,settled:row.status === 'done' || row.settledByInvoice === true}]
  }))
  return { version: 2, count: entries.length, fingerprint: fingerprint(entries.join('\u001e')), records }
}

export function readHomeVisitSignature(raw: string | null): HomeVisitSignature | null {
  if (!raw || raw.length > 5_000_000) return null
  try {
    const input: unknown = JSON.parse(raw)
    if (!input || typeof input !== 'object') return null
    const item = input as Partial<HomeVisitSignature>
    if (item.version !== 2 || typeof item.count !== 'number' || !Number.isSafeInteger(item.count) || item.count < 0 ||
        typeof item.fingerprint !== 'string' || !/^[a-f0-9]{8}$/.test(item.fingerprint)) return null
    const records = item.records && Object.entries(item.records).every(([id, row]) => /^[a-f0-9]{8}$/.test(id) && row && /^[a-f0-9]{8}$/.test(row.content) && typeof row.settled === 'boolean') ? item.records : undefined
    return { version: 2, count: item.count, fingerprint: item.fingerprint, ...(records ? {records} : {}) }
  } catch {
    return null
  }
}

export function describeHomeChanges(previous: HomeVisitSignature | null, current: HomeVisitSignature): string {
  if (!previous) return 'Primeira visita nesta instalação; sem comparação anterior.'
  if (previous.count === current.count && previous.fingerprint === current.fingerprint) {
    return 'Nenhuma alteração identificada nos lançamentos locais.'
  }
  if (previous.records && current.records && Object.keys(previous.records).length === previous.count && Object.keys(current.records).length === current.count) {
    let added=0, removed=0, edited=0, settled=0
    for (const [id, row] of Object.entries(current.records)) {
      const before = previous.records[id]
      if (!before) added++
      else if (!before.settled && row.settled) settled++
      else if (before.content !== row.content) edited++
    }
    for (const id of Object.keys(previous.records)) if (!current.records[id]) removed++
    const changes = [added && `${added} lançamento${added === 1 ? "" : "s"} a mais nesta visão`, edited && `${edited} lançamento${edited === 1 ? " alterado" : "s alterados"}`, settled && `${settled} baixa${settled===1?"":"s"}`, removed && `${removed} lançamento${removed===1?"":"s"} a menos nesta visão`].filter(Boolean)
    if (changes.length) return changes.join(' · ') + '.'
  }
  const difference = current.count - previous.count
  if (difference > 0) return `${difference} lançamento${difference === 1 ? '' : 's'} a mais nesta visão.`
  if (difference < 0) return `${Math.abs(difference)} lançamento${difference === -1 ? '' : 's'} a menos nesta visão.`
  return 'Há lançamentos alterados desde sua última visita.'
}

/** Explain actual changes without storing additional financial information or exposing amounts. */
export function describeHomeChangeDetails(previous: HomeVisitSignature | null, current: HomeVisitSignature, rows: HomeDecisionTransaction[]): string[] {
  if (!previous?.records || !current.records ||
      Object.keys(previous.records).length !== previous.count ||
      Object.keys(current.records).length !== current.count) return []
  const groups = new Map<string, number>()
  for (const row of rows) {
    if (row.id == null) continue
    const id = fingerprint(text(row.id))
    const before = previous.records[id]
    const after = current.records[id]
    if (!after) continue
    const action = !before ? 'novo' : !before.settled && after.settled ? 'baixa' : before.content !== after.content ? 'edição' : null
    if (!action) continue
    const type = row.type === 'income' ? 'receita' : row.type === 'expense' ? 'despesa' : row.type === 'transfer' ? 'transferência' : 'lançamento'
    const status = after.settled ? 'realizado' : 'não baixado'
    const label = action + ' · ' + type + ' · ' + status
    groups.set(label, (groups.get(label) || 0) + 1)
  }
  return Array.from(groups.entries()).map(([label, count]) => count + ' × ' + label)
}

export type HomeTrustInput = {
  isOnline: boolean
  isSyncing: boolean
  hasSyncFailure: boolean
  pendingCount: number
  hasFinancialOutbox: boolean
  isBalanceReconciling: boolean
  balanceVerifiedAt: string | null
  lastSuccessfulSyncAt: string | null
}
export type HomeTrustSignal = { label: string; description: string; tone: 'safe' | 'caution' | 'neutral' }

/** Nunca declarar confirmação com fila, erro, offline ou saldo em reconciliação. */
export function homeTrustSignal(input: HomeTrustInput): HomeTrustSignal {
  const waiting = Number.isFinite(input.pendingCount) ? Math.max(0, Math.trunc(input.pendingCount)) : 0
  if (!input.isOnline) return {
    label: 'Você está offline', description: waiting > 0 || input.hasFinancialOutbox
      ? 'Dados locais; há alterações aguardando envio.' : 'Dados salvos no dispositivo; servidor não verificado.', tone: 'caution',
  }
  if (input.hasSyncFailure) return {
    label: 'Sincronização exige atenção', description: 'Há uma falha registrada. Confira o status de sincronização.', tone: 'caution',
  }
  if (waiting > 0 || input.hasFinancialOutbox) return {
    label: 'Alterações não confirmadas', description: `${waiting} item(ns) na fila local${input.hasFinancialOutbox ? ' e operação financeira em espera' : ''}.`, tone: 'caution',
  }
  if (input.isSyncing || input.isBalanceReconciling) return {
    label: 'Conferindo dados', description: 'Sincronização ou saldo ainda em verificação.', tone: 'neutral',
  }
  if (!input.lastSuccessfulSyncAt && !input.balanceVerifiedAt) return {
    label: 'Aguardando primeira confirmação', description: 'Ainda não há confirmação de sincronização ou saldo nesta sessão.', tone: 'neutral',
  }
  if (!input.lastSuccessfulSyncAt || !input.balanceVerifiedAt) return {
    label: input.lastSuccessfulSyncAt ? 'Sincronização confirmada · conferindo saldo' : 'Saldo verificado · conferindo envio',
    description: input.lastSuccessfulSyncAt
      ? 'Fila local zerada com confirmação do servidor. Saldo ainda em verificação.'
      : 'Saldo conferido nesta sessão; sincronização ainda em verificação.',
    tone: 'neutral',
  }
  return {
    label: 'Última sincronização concluída', description: 'Sem pendências locais reportadas; consulte o status para detalhes.', tone: 'safe',
  }
}
