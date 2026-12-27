import { db, type LocalSyncQueue, type SyncDispositionReceipt } from '@/lib/db'

const REVIEW_REASON_PATTERN = /DFL_REVIEW_REQUIRED|DFL_LEGACY_REVIEW|sem propriet[aá]rio v[aá]lido/i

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

export type ResolveConversationalResult =
  | { status: 'resolved'; receipt: SyncDispositionReceipt }
  | { status: 'already_resolved'; receipt: SyncDispositionReceipt }
  | {
      status: 'identity_changed' | 'not_found' | 'forbidden' | 'ineligible' | 'conflict'
      message: string
    }

/**
 * GF-R02 — Transactional human disposition of an isolated conversational queue item.
 * Re-verifies active identity, ownership, classification, and concurrent state inside
 * the same Dexie rw transaction, persists a recoverable snapshot receipt in
 * `syncDispositionLog`, and only then removes the row from `syncQueue`.
 * Never fabricates remote ACK and never touches financial operations.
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

  return db.transaction('rw', db.syncQueue, db.syncDispositionLog, async () => {
    if (getCurrentUserId && getCurrentUserId() !== userId) {
      return {
        status: 'identity_changed',
        message: 'A conta ativa mudou antes da confirmação. Nenhuma operação foi alterada.',
      }
    }

    const existingReceipt = await db.syncDispositionLog
      .where('[user_id+queue_id]')
      .equals([userId, queueId])
      .first()
    if (existingReceipt) {
      return { status: 'already_resolved', receipt: existingReceipt }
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
