type LedgerMovement = {
  id?: string
  type?: string | null
  transfer_group_id?: string | null
  transfer_direction?: string | null
  idempotency_key?: string | null
  description?: string | null
}

/** The ledger retains both legs; a movement list presents the transfer once.
 * Choose the outgoing leg when both are visible, respecting filtered scopes.
 */
export function groupLedgerMovements<T extends LedgerMovement>(rows: readonly T[]) {
  const transfers = new Map<string, T[]>()
  for (const row of rows) {
    if (row.type !== 'transfer' || !row.transfer_group_id) continue
    const group = transfers.get(row.transfer_group_id) || []
    group.push(row)
    transfers.set(row.transfer_group_id, group)
  }
  const seen = new Set<string>()
  return rows.flatMap(row => {
    if (row.type !== 'transfer' || !row.transfer_group_id) return [{row, legs: [row], transfer: false}]
    if (seen.has(row.transfer_group_id)) return []
    seen.add(row.transfer_group_id)
    const legs = transfers.get(row.transfer_group_id) || [row]
    const out = legs.find(leg => leg.transfer_direction === 'out') ||
      legs.find(leg => String(leg.idempotency_key || '').endsWith(':out')) ||
      legs.find(leg => /^Transferência para\b/i.test(String(leg.description || ''))) || legs[0]
    return [{row: out, legs, transfer: true}]
  })
}
