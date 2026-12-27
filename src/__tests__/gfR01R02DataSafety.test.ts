if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = (value: any) => (value === undefined ? value : JSON.parse(JSON.stringify(value)))
}
import 'fake-indexeddb/auto'
import { db, type LocalSyncQueue } from '@/lib/db'
import {
  isConversationalReviewItem,
  readDispositionReceipts,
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

describe('GF-R01 & GF-R02 Data Safety behavioral proof (real Dexie v7, frozen schema)', () => {
  beforeEach(async () => {
    window.localStorage.clear()
    await db.syncQueue.clear()
    await db.financialOutbox.clear()
  })

  it('GF-R01: distinguishes read failure / unverified queue from legitimate verified empty queue', () => {
    const unverified = syncSafetyStatus({
      online: true,
      pending: 0,
      hasOutbox: false,
      lastSuccess: '2026-12-27T14:00:00.000Z',
      lastError: null,
      pendingVerified: false,
    })
    expect(unverified.kind).toBe('unverified')

    const outboxActive = syncSafetyStatus({
      online: true,
      pending: 0,
      hasOutbox: true,
      lastSuccess: '2026-12-27T14:00:00.000Z',
      lastError: null,
      pendingVerified: true,
    })
    expect(outboxActive.kind).toBe('pending')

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
    const log = readDispositionReceipts(USER_A)
    expect(log.ok).toBe(true)
    if (!log.ok) return
    expect(log.rows.length).toBe(1)
    expect(log.rows[0].decision).toBe('human_dismiss_invalid_conversational')
    expect(log.rows[0].original_snapshot).toEqual(original)
    expect(log.rows[0].user_id).toBe(USER_A)
    expect(log.rows[0].queue_id).toBe(original.id)

    // Repeated resolution -> idempotent, zero duplicate receipts
    const second = await resolveConversationalReviewItem({
      userId: USER_A,
      queueId: original.id,
      expectedRevision: original.revision,
      expectedLastError: original.last_error,
      getCurrentUserId: () => USER_A,
    })
    expect(second.status).toBe('already_resolved')
    const afterRepeat = readDispositionReceipts(USER_A)
    expect(afterRepeat.ok && afterRepeat.rows.length).toBe(1)
  })

  it('GF-R02: aborts without mutation on account switch, foreign ownership, or concurrent revision/error change', async () => {
    const original = baseConvItem()
    await db.syncQueue.add(original)

    const switched = await resolveConversationalReviewItem({
      userId: USER_A,
      queueId: original.id,
      expectedRevision: 1,
      expectedLastError: original.last_error,
      getCurrentUserId: () => USER_B,
    })
    expect(switched.status).toBe('identity_changed')

    const foreign = await resolveConversationalReviewItem({
      userId: USER_B,
      queueId: original.id,
      expectedRevision: 1,
      expectedLastError: original.last_error,
      getCurrentUserId: () => USER_B,
    })
    expect(foreign.status).toBe('forbidden')

    const revConflict = await resolveConversationalReviewItem({
      userId: USER_A,
      queueId: original.id,
      expectedRevision: 0,
      expectedLastError: original.last_error,
      getCurrentUserId: () => USER_A,
    })
    expect(revConflict.status).toBe('conflict')

    const errConflict = await resolveConversationalReviewItem({
      userId: USER_A,
      queueId: original.id,
      expectedRevision: 1,
      expectedLastError: 'OUTRO ERRO',
      getCurrentUserId: () => USER_A,
    })
    expect(errConflict.status).toBe('conflict')

    expect(await db.syncQueue.get(original.id)).toEqual(original)
    const log = readDispositionReceipts(USER_A)
    expect(log.ok && log.rows.length).toBe(0)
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
    const log = readDispositionReceipts(USER_A)
    expect(log.ok && log.rows.length).toBe(0)
  })

  it('R15-F04 fault-injection: preserves queue on receipt write failure and rolls back receipt on delete failure', async () => {
    const original = baseConvItem({ id: 'q-fault-1' })
    await db.syncQueue.add(original)

    // Fault 1: receipt storage throws -> queue item MUST remain untouched
    const failingStore = {
      getItem: () => null,
      setItem: () => { throw new Error('QuotaExceededError') },
    }
    await expect(
      resolveConversationalReviewItem({
        userId: USER_A,
        queueId: original.id,
        expectedRevision: original.revision,
        expectedLastError: original.last_error,
        getCurrentUserId: () => USER_A,
        storage: failingStore,
      })
    ).rejects.toThrow(/QuotaExceededError/i)
    expect(await db.syncQueue.get(original.id)).toEqual(original)

    // Fault 2: delete throws after receipt write -> receipt MUST be rolled back
    const mem = new Map<string, string>()
    const memStore = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v) },
    }
    const delSpy = jest.spyOn(db.syncQueue, 'delete').mockRejectedValueOnce(new Error('IndexedDB write aborted'))
    await expect(
      resolveConversationalReviewItem({
        userId: USER_A,
        queueId: original.id,
        expectedRevision: original.revision,
        expectedLastError: original.last_error,
        getCurrentUserId: () => USER_A,
        storage: memStore,
      })
    ).rejects.toThrow(/IndexedDB write aborted/i)
    delSpy.mockRestore()

    expect(await db.syncQueue.get(original.id)).toEqual(original)
    const afterRollback = readDispositionReceipts(USER_A, memStore)
    expect(afterRollback.ok && afterRollback.rows.length).toBe(0)
  })
})
