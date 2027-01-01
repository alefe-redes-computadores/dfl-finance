/** A02: one opening reconciliation per session scope. The sync engine remains
 * the authority for balance reconciliation, outbox, ACK and retries. */
export function createHomeStartupSyncGate() {
  let claimed: string | null = null
  return {
    claim(scope: string) {
      if (claimed === scope) return false
      claimed = scope
      return true
    },
  }
}

export function canReuseHomeSync(lastSuccess: number, now: number, pendingVerified: boolean, pendingCount: number) {
  return pendingVerified && pendingCount === 0 && Number.isFinite(lastSuccess)
    && lastSuccess > 0 && now >= lastSuccess && now - lastSuccess < 60_000
}
