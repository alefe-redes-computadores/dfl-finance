if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = (value: any) => (value === undefined ? value : JSON.parse(JSON.stringify(value)))
}
import 'fake-indexeddb/auto'
import { db, type LocalSyncQueue } from '@/lib/db'
import {
  isConversationalReviewItem,
  resolveConversationalReviewItem,
} from '@/lib/syncQueueDisposition'
import { syncSafetyStatus } from '@/lib/syncSafetyPresentation'

const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'

const baseConvItem = (overrides: Partial<LocalSyncQueue> = {}): LocalSyncQueue => ({
  id: 'q-conv-1',
  user_id: USER_A,
  table: 'chat_history',
  operation: 'delete',
  record_id: 'legacy-msg-1',
  data: { id: 'legacy-msg-1', content: 'mensagem antiga' },
  attempts: 2,
  revision: 1,
  last_error: 'DFL_REVIEW_REQUIRED: sem proprietário válido',
  created_at: '2026-12-26T12:00:00.000Z',
  ...overrides,
})

describe('GF-R01 & GF-R02 Data Safety behavioral proof (real Dexie v8)', () => {
  beforeEach(async () => {
    await db.syncQueue.clear()
    await db.syncDispositionLog.clear()
    await db.financialOutbox.clear()
  })

  it('GF-R01: distinguishes read failure / unverified queue from legitimate verified empty queue', () => {
    // Queue read failed -> pendingVerified is false -> MUST NEVER report verified
    const unverified = syncSafetyStatus({
      online: true,
      pending: 0,
      hasOutbox: false,
      lastSuccess: '2026-12-27T14:00:00.000Z',
      lastError: null,
      pendingVerified: false,
    })
    expect(unverified.kind).toBe('unverified')

    // Active financial outbox -> MUST report pending even when syncQueue has 0 rows
    const outboxActive = syncSafetyStatus({
      online: true,
      pending: 0,
      hasOutbox: true,
      lastSuccess: '2026-12-27T14:00:00.000Z',
      lastError: null,
      pendingVerified: true,
    })
    expect(outboxActive.kind).toBe('pending')

    // Legitimate empty queue + verified + remote success -> verified
    const verified = syncSafetyStatus({
      online: true,
      pending: 0,
      hasOutbox: false,
      lastSuccess: '2026-12-27T14:00:00.000Z',
      lastError: null,
      pendingVerified: true,
    })
    expect(verified.kind).toBe('verified')
  })

  it('GF-R02: resolves eligible conversational review item transactionally, preserves original snapshot, and is idempotent on repeat', async () => {
    const original = baseConvItem()
    await db.syncQueue.add(original)

    const first = await resolveConversationalReviewItem({
      userId: USER_A,
      queueId: original.id,
      expectedRevision: original.revision,
      expectedLastError: original.last_error,
      getCurrentUserId: () => USER_A,
    })
    expect(first.status).toBe('resolved')
    if (first.status !== 'resolved') return

    expect(await db.syncQueue.get(original.id)).toBeUndefined()
    const saved = await db.syncDispositionLog.get(first.receipt.id)
    expect(saved).toBeTruthy()
    expect(saved?.decision).toBe('human_dismiss_invalid_conversational')
    expect(saved?.original_snapshot).toEqual(original)
    expect(saved?.user_id).toBe(USER_A)
    expect(saved?.queue_id).toBe(original.id)

    // Repeated resolution -> idempotent, zero duplicate receipts
    const second = await resolveConversationalReviewItem({
      userId: USER_A,
      queueId: original.id,
      expectedRevision: original.revision,
      expectedLastError: original.last_error,
      getCurrentUserId: () => USER_A,
    })
    expect(second.status).toBe('already_resolved')
    expect(await db.syncDispositionLog.where('user_id').equals(USER_A).count()).toBe(1)
  })

  it('GF-R02: aborts without mutation on account switch, foreign ownership, or concurrent revision/error change', async () => {
    const original = baseConvItem()
    await db.syncQueue.add(original)

    // Account switch before commit
    const switched = await resolveConversationalReviewItem({
      userId: USER_A,
      queueId: original.id,
      expectedRevision: 1,
      expectedLastError: original.last_error,
      getCurrentUserId: () => USER_B,
    })
    expect(switched.status).toBe('identity_changed')

    // Foreign user ownership
    const foreign = await resolveConversationalReviewItem({
      userId: USER_B,
      queueId: original.id,
      expectedRevision: 1,
      expectedLastError: original.last_error,
      getCurrentUserId: () => USER_B,
    })
    expect(foreign.status).toBe('forbidden')

    // Concurrent revision change
    const revConflict = await resolveConversationalReviewItem({
      userId: USER_A,
      queueId: original.id,
      expectedRevision: 0,
      expectedLastError: original.last_error,
      getCurrentUserId: () => USER_A,
    })
    expect(revConflict.status).toBe('conflict')

    // Concurrent diagnostic message change
    const errConflict = await resolveConversationalReviewItem({
      userId: USER_A,
      queueId: original.id,
      expectedRevision: 1,
      expectedLastError: 'OUTRO ERRO',
      getCurrentUserId: () => USER_A,
    })
    expect(errConflict.status).toBe('conflict')

    // Original row MUST remain completely untouched and zero receipts saved
    expect(await db.syncQueue.get(original.id)).toEqual(original)
    expect(await db.syncDispositionLog.count()).toBe(0)
  })

  it('GF-R02: strictly isolates financial operations even when marked for review', async () => {
    const financialOp = baseConvItem({
      id: 'q-fin-1',
      table: 'transactions',
      record_id: 'tx-123',
      last_error: 'DFL_REVIEW_REQUIRED: divergência financeira',
    })
    await db.syncQueue.add(financialOp)

    expect(isConversationalReviewItem(financialOp)).toBe(false)
    const res = await resolveConversationalReviewItem({
      userId: USER_A,
      queueId: financialOp.id,
      expectedRevision: financialOp.revision,
      expectedLastError: financialOp.last_error,
      getCurrentUserId: () => USER_A,
    })
    expect(res.status).toBe('ineligible')
    expect(await db.syncQueue.get(financialOp.id)).toEqual(financialOp)
    expect(await db.syncDispositionLog.count()).toBe(0)
  })
})
