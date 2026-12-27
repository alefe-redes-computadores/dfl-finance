import { db, type LocalSyncQueue } from '@/lib/db'

const REVIEW_REASON_PATTERN = /DFL_REVIEW_REQUIRED|DFL_LEGACY_REVIEW|sem propriet[aá]rio v[aá]lido/i

export interface SyncDispositionReceipt {
  id: string
  user_id: string
  queue_id: string
  table: LocalSyncQueue['table']
  operation: LocalSyncQueue['operation']
  record_id: string
  decision: 'human_dismiss_invalid_conversational'
  reason: string
  original_snapshot: LocalSyncQueue
  decided_at: string
}

const storageKey = (userId: string) => `dfl_sync_dispositions_v1:${userId}`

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

export interface DispositionStorageAdapter {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function getDefaultStorage(): DispositionStorageAdapter | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  return window.localStorage
}

export function readDispositionReceipts(
  userId: string,
  storage?: DispositionStorageAdapter | null
): {
  ok: true
  rows: SyncDispositionReceipt[]
} | {
  ok: false
  error: string
} {
  try {
    const store = storage === undefined ? getDefaultStorage() : storage
    if (!store) return { ok: true, rows: [] }
    const raw = store.getItem(storageKey(userId))
    if (!raw) return { ok: true, rows: [] }
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return { ok: false, error: 'Registro de baixas manuais em formato inesperado.' }
    }
    const rows = (parsed as SyncDispositionReceipt[])
      .filter((item) => item && item.user_id === userId && item.queue_id)
      .sort((a, b) => String(b.decided_at || '').localeCompare(String(a.decided_at || '')))
    return { ok: true, rows }
  } catch {
    return { ok: false, error: 'Não foi possível ler o histórico de baixas manuais.' }
  }
}

function writeDispositionReceipts(
  userId: string,
  rows: SyncDispositionReceipt[],
  storage?: DispositionStorageAdapter | null
): void {
  const store = storage === undefined ? getDefaultStorage() : storage
  if (!store) {
    throw new Error('Armazenamento local indisponível para gravar comprovante.')
  }
  const serialized = JSON.stringify(rows)
  store.setItem(storageKey(userId), serialized)
  // Read-back verification guarantees the receipt is durably written before removing from syncQueue.
  if (store.getItem(storageKey(userId)) !== serialized) {
    throw new Error('Não foi possível confirmar a gravação do comprovante local.')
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
 * GF-R02 / R15-F04 — Human disposition of an isolated conversational queue item
 * WITHOUT altering the frozen Dexie schema (`src/lib/db.ts`).
 * Re-verifies active identity, ownership, classification, and concurrent state inside
 * a Dexie rw transaction, durably persists & verifies a recoverable snapshot receipt,
 * and only then removes the row from `syncQueue` (rolling back the receipt if delete fails).
 * Never fabricates remote ACK and never touches financial operations.
 */
export async function resolveConversationalReviewItem(input: {
  userId: string
  queueId: string
  expectedRevision?: number
  expectedLastError?: string | null
  getCurrentUserId?: () => string | null | undefined
  storage?: DispositionStorageAdapter | null
}): Promise<ResolveConversationalResult> {
  const { userId, queueId, expectedRevision, expectedLastError, getCurrentUserId, storage } = input
  if (!userId || !queueId) {
    return { status: 'ineligible', message: 'Identidade ou identificador de operação inválido.' }
  }

  return db.transaction('rw', db.syncQueue, async () => {
    if (getCurrentUserId && getCurrentUserId() !== userId) {
      return {
        status: 'identity_changed',
        message: 'A conta ativa mudou antes da confirmação. Nenhuma operação foi alterada.',
      }
    }

    const existing = readDispositionReceipts(userId, storage)
    if (!existing.ok) {
      throw new Error(existing.error)
    }
    const priorReceipt = existing.rows.find((row) => row.queue_id === queueId)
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

    // Persist receipt FIRST (fail-closed if storage unavailable/full)
    const nextRows = [receipt, ...existing.rows]
    writeDispositionReceipts(userId, nextRows, storage)

    try {
      await db.syncQueue.delete(queueId)
    } catch (error) {
      // Roll back the receipt so queue and receipt log stay consistent
      try {
        writeDispositionReceipts(userId, existing.rows, storage)
      } catch {
        // Original delete error takes precedence
      }
      throw error
    }

    return { status: 'resolved', receipt }
  })
}
