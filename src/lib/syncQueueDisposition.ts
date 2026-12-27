import { db, type LocalSyncQueue, type SyncDispositionReceipt } from '@/lib/db'

export type { SyncDispositionReceipt }

const REVIEW_REASON_PATTERN = /DFL_REVIEW_REQUIRED|DFL_LEGACY_REVIEW|sem propriet[aá]rio v[aá]lido/i

const legacyStorageKey = (userId: string) => `dfl_sync_dispositions_v1:${userId}`

export function isConversationalTable(table: string): boolean {
  return table === 'chat_history' || table === 'chat_sessions'
}

export function isReviewRequiredMessage(message?: string | null): boolean {
  return REVIEW_REASON_PATTERN.test(String(message || ''))
}

export function isConversationalReviewItem(item: {
  table: string
  last_error?: string | null
}): boolean {
  return isConversationalTable(item.table) && isReviewRequiredMessage(item.last_error)
}

/**
 * R15-F04 — Idempotently migrates historical disposition receipts from localStorage
 * (`dfl_sync_dispositions_v1:${userId}`) into the native Dexie v8 `syncDispositionLog` store.
 * Preserves localStorage intact as non-destructive backup until independently audited,
 * and never duplicates receipts already present in IndexedDB.
 */
export async function migrateLegacyDispositionReceipts(userId: string): Promise<number> {
  if (!userId || typeof window === 'undefined' || !window.localStorage) return 0
  let raw: string | null = null
  try {
    raw = window.localStorage.getItem(legacyStorageKey(userId))
  } catch {
    return 0
  }
  if (!raw) return 0

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return 0
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return 0

  const validRows = (parsed as SyncDispositionReceipt[]).filter(
    (item) => item && item.user_id === userId && item.queue_id && item.id
  )
  if (!validRows.length) return 0

  let migrated = 0
  await db.transaction('rw', db.syncDispositionLog, async () => {
    for (const row of validRows) {
      const existing = await db.syncDispositionLog
        .where('[user_id+queue_id]')
        .equals([userId, row.queue_id])
        .first()
      if (!existing) {
        await db.syncDispositionLog.put({
          ...row,
          original_snapshot: JSON.parse(JSON.stringify(row.original_snapshot)),
        })
        migrated += 1
      }
    }
  })
  return migrated
}

/**
 * Reads disposition receipts from native Dexie v8 `syncDispositionLog` (after running
 * idempotent legacy migration from localStorage). Fails closed on read error.
 */
export async function readDispositionReceipts(userId: string): Promise<{
  ok: true
  rows: SyncDispositionReceipt[]
} | {
  ok: false
  error: string
}> {
  try {
    await migrateLegacyDispositionReceipts(userId)
    const rows = await db.syncDispositionLog
      .where('user_id')
      .equals(userId)
      .toArray()
    rows.sort((a, b) => String(b.decided_at || '').localeCompare(String(a.decided_at || '')))
    return { ok: true, rows }
  } catch {
    return { ok: false, error: 'Não foi possível ler o histórico de baixas manuais.' }
  }
}

export type ResolveConversationalResult =
  | { status: 'resolved'; receipt: SyncDispositionReceipt }
  | { status: 'already_resolved'; receipt: SyncDispositionReceipt }
  | {
      status: 'identity_changed' | 'not_found' | 'forbidden' | 'ineligible' | 'conflict'
      message: string
    }

/**
 * GF-R02 / R15-F04 — Native ACID transactional human disposition using DFLFinanceDB v8.
 * Re-verifies active identity, ownership, classification, and concurrent state inside
 * a single `db.transaction('rw', db.syncQueue, db.syncDispositionLog, ...)`.
 * If any error or abrupt abort occurs before commit, IndexedDB rolls back BOTH stores
 * atomically — zero partial state, zero fake ACK, zero financial record deletion.
 */
export async function resolveConversationalReviewItem(input: {
  userId: string
  queueId: string
  expectedRevision?: number
  expectedLastError?: string | null
  getCurrentUserId?: () => string | null | undefined
}): Promise<ResolveConversationalResult> {
  const { userId, queueId, expectedRevision, expectedLastError, getCurrentUserId } = input
  if (!userId || !queueId) {
    return { status: 'ineligible', message: 'Identidade ou identificador de operação inválido.' }
  }

  // Ensure any historical localStorage receipt for this user is present before checking idempotency.
  await migrateLegacyDispositionReceipts(userId)

  return db.transaction('rw', db.syncQueue, db.syncDispositionLog, async () => {
    if (getCurrentUserId && getCurrentUserId() !== userId) {
      return {
        status: 'identity_changed',
        message: 'A conta ativa mudou antes da confirmação. Nenhuma operação foi alterada.',
      }
    }

    const priorReceipt = await db.syncDispositionLog
      .where('[user_id+queue_id]')
      .equals([userId, queueId])
      .first()
    if (priorReceipt) {
      return { status: 'already_resolved', receipt: priorReceipt }
    }

    const current = await db.syncQueue.get(queueId)
    if (!current) {
      return {
        status: 'not_found',
        message: 'A operação não está mais na fila local. Atualize a tela para conferir o estado atual.',
      }
    }

    if (current.user_id !== userId) {
      return {
        status: 'forbidden',
        message: 'Esta operação pertence a outra conta e não pode ser alterada.',
      }
    }

    if (!isConversationalReviewItem(current)) {
      return {
        status: 'ineligible',
        message: 'Somente operações conversacionais isoladas para revisão podem receber esta baixa.',
      }
    }

    if (expectedRevision !== undefined && (current.revision ?? 0) !== expectedRevision) {
      return {
        status: 'conflict',
        message: 'A operação foi modificada por outra ação antes da confirmação. Revise novamente.',
      }
    }

    if (
      expectedLastError !== undefined &&
      String(current.last_error || '') !== String(expectedLastError || '')
    ) {
      return {
        status: 'conflict',
        message: 'O diagnóstico desta operação mudou antes da confirmação. Revise novamente.',
      }
    }

    const clonedSnapshot: LocalSyncQueue = JSON.parse(JSON.stringify(current))
    const receipt: SyncDispositionReceipt = {
      id: `disp:${userId}:${queueId}`,
      user_id: userId,
      queue_id: queueId,
      table: current.table,
      operation: current.operation,
      record_id: current.record_id,
      decision: 'human_dismiss_invalid_conversational',
      reason: String(current.last_error || 'DFL_REVIEW_REQUIRED'),
      original_snapshot: clonedSnapshot,
      decided_at: new Date().toISOString(),
    }

    await db.syncDispositionLog.put(receipt)
    await db.syncQueue.delete(queueId)

    return { status: 'resolved', receipt }
  })
}
