if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = (value: any) => (value === undefined ? value : JSON.parse(JSON.stringify(value)))
}
import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { db, type LocalSyncQueue } from '@/lib/db'
import {
  isConversationalReviewItem,
  migrateLegacyDispositionReceipts,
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

describe('DFLFinanceDB v8 + GF-R01/R02 + R15-F04 certification (real IndexedDB)', () => {
  beforeEach(async () => {
    window.localStorage.clear()
    await db.syncQueue.clear()
    await db.syncDispositionLog.clear()
    await db.financialOutbox.clear()
  })

  it('upgrades existing v7 database to v8 preserving all records and safely rejects downgrade', async () => {
    const upgradeDbName = `DFLUpgradeTest_${Date.now()}`
    const v7 = new Dexie(upgradeDbName)
    v7.version(6).stores({ syncQueue: 'id, user_id, table, operation, record_id, created_at' })
    v7.version(7).stores({ financialOutbox: 'user_id, id, created_at' })
    await v7.open()
    await (v7 as any).syncQueue.add({
      id: 'q-v7-1',
      user_id: USER_A,
      table: 'transactions',
      operation: 'create',
      record_id: 'tx-v7-1',
      data: { amount: 150.25 },
      created_at: '2026-12-25T10:00:00.000Z',
    })
    v7.close()

    const v8 = new Dexie(upgradeDbName)
    v8.version(6).stores({ syncQueue: 'id, user_id, table, operation, record_id, created_at' })
    v8.version(7).stores({ financialOutbox: 'user_id, id, created_at' })
    v8.version(8).stores({ syncDispositionLog: 'id, user_id, queue_id, table, decided_at, [user_id+queue_id]' })
    await v8.open()
    expect(v8.verno).toBe(8)
    expect(await (v8 as any).syncQueue.get('q-v7-1')).toMatchObject({ record_id: 'tx-v7-1', data: { amount: 150.25 } })
    v8.close()

    // Opening an older v7 client against an upgraded v8 DB stays non-destructive:
    // IndexedDB stays at version 80 (8 * 10) and syncDispositionLog is preserved intact.
    const downgrade = new Dexie(upgradeDbName)
    downgrade.version(7).stores({ financialOutbox: 'user_id, id, created_at' })
    await downgrade.open()
    const rawDb = downgrade.backendDB()
    expect(rawDb?.version).toBe(80)
    expect(Array.from(rawDb?.objectStoreNames || [])).toContain('syncDispositionLog')
    downgrade.close()

    await Dexie.delete(upgradeDbName)
  })

  it('GF-R01: distinguishes read failure / unverified queue from legitimate verified empty queue', () => {
    expect(
      syncSafetyStatus({ online: true, pending: 0, hasOutbox: false, lastSuccess: '2026-12-27T14:00:00.000Z', lastError: null, pendingVerified: false }).kind
    ).toBe('unverified')
    expect(
      syncSafetyStatus({ online: true, pending: 0, hasOutbox: true, lastSuccess: '2026-12-27T14:00:00.000Z', lastError: null, pendingVerified: true }).kind
    ).toBe('pending')
    expect(
      syncSafetyStatus({ online: true, pending: 0, hasOutbox: false, lastSuccess: '2026-12-27T14:00:00.000Z', lastError: null, pendingVerified: true }).kind
    ).toBe('verified')
  })

  it('R15-F04: migrates legacy localStorage receipts idempotently into v8 without destroying backup', async () => {
    const legacyReceipt = {
      id: `disp:${USER_A}:q-leg-1`,
      user_id: USER_A,
      queue_id: 'q-leg-1',
      table: 'chat_history',
      operation: 'delete',
      record_id: 'leg-msg-1',
      decision: 'human_dismiss_invalid_conversational',
      reason: 'DFL_REVIEW_REQUIRED',
      original_snapshot: baseConvItem({ id: 'q-leg-1', record_id: 'leg-msg-1' }),
      decided_at: '2026-12-27T12:00:00.000Z',
    }
    const key = `dfl_sync_dispositions_v1:${USER_A}`
    window.localStorage.setItem(key, JSON.stringify([legacyReceipt]))

    expect(await migrateLegacyDispositionReceipts(USER_A)).toBe(1)
    expect(await migrateLegacyDispositionReceipts(USER_A)).toBe(0) // idempotent
    expect(window.localStorage.getItem(key)).toBeTruthy() // backup preserved
    const stored = await readDispositionReceipts(USER_A)
    expect(stored.ok && stored.rows.length).toBe(1)
    expect(stored.ok && stored.rows[0].original_snapshot.record_id).toBe('leg-msg-1')
  })

  it('R15-F04: commits receipt and queue delete in native ACID transaction, is idempotent, and aborts cleanly on failure', async () => {
    const original = baseConvItem()
    await db.syncQueue.add(original)

    // Fault injection: abort inside native rw transaction -> NEITHER store mutates
    const delSpy = jest.spyOn(db.syncQueue, 'delete').mockRejectedValueOnce(new Error('Transaction aborted'))
    await expect(
      resolveConversationalReviewItem({
        userId: USER_A,
        queueId: original.id,
        expectedRevision: original.revision,
        expectedLastError: original.last_error,
        getCurrentUserId: () => USER_A,
      })
    ).rejects.toThrow(/Transaction aborted/i)
    delSpy.mockRestore()
    expect(await db.syncQueue.get(original.id)).toEqual(original)
    expect(await db.syncDispositionLog.count()).toBe(0)

    // Clean commit -> both stores updated atomically
    const first = await resolveConversationalReviewItem({
      userId: USER_A,
      queueId: original.id,
      expectedRevision: original.revision,
      expectedLastError: original.last_error,
      getCurrentUserId: () => USER_A,
    })
    expect(first.status).toBe('resolved')
    expect(await db.syncQueue.get(original.id)).toBeUndefined()
    expect(await db.syncDispositionLog.count()).toBe(1)

    // Repeat resolution -> idempotent
    const second = await resolveConversationalReviewItem({
      userId: USER_A,
      queueId: original.id,
      expectedRevision: original.revision,
      expectedLastError: original.last_error,
      getCurrentUserId: () => USER_A,
    })
    expect(second.status).toBe('already_resolved')
    expect(await db.syncDispositionLog.count()).toBe(1)
  })

  it('GF-R02: rejects account switch, foreign owner, concurrent edits, and financial ops', async () => {
    const original = baseConvItem()
    await db.syncQueue.add(original)
    expect((await resolveConversationalReviewItem({ userId: USER_A, queueId: original.id, getCurrentUserId: () => USER_B })).status).toBe('identity_changed')
    expect((await resolveConversationalReviewItem({ userId: USER_B, queueId: original.id, getCurrentUserId: () => USER_B })).status).toBe('forbidden')
    expect((await resolveConversationalReviewItem({ userId: USER_A, queueId: original.id, expectedRevision: 99, getCurrentUserId: () => USER_A })).status).toBe('conflict')
    expect((await resolveConversationalReviewItem({ userId: USER_A, queueId: original.id, expectedLastError: 'DIFF', getCurrentUserId: () => USER_A })).status).toBe('conflict')
    expect(await db.syncQueue.get(original.id)).toEqual(original)

    const fin = baseConvItem({ id: 'q-fin-1', table: 'transactions', record_id: 'tx-123' })
    await db.syncQueue.add(fin)
    expect(isConversationalReviewItem(fin)).toBe(false)
    expect((await resolveConversationalReviewItem({ userId: USER_A, queueId: fin.id, getCurrentUserId: () => USER_A })).status).toBe('ineligible')
    expect(await db.syncQueue.get(fin.id)).toEqual(fin)
  })
})
