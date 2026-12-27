import { buildSettlementReceipt, isSettlementReceiptRecord } from '@/lib/settlementReceipt'

const record = {
  id: 'tx-original', user_id: 'owner', context: 'personal', status: 'done',
  type: 'expense', amount: 152.34, date: '2026-12-27', description: 'Compra',
}

describe('settlement receipt authority', () => {
  it('rebuilds a stable receipt from the saved transaction after a reload', () => {
    expect(isSettlementReceiptRecord(record, 'owner', 'personal')).toBe(true)
    const copy = JSON.parse(JSON.stringify(record))
    expect(buildSettlementReceipt(copy)).toEqual(buildSettlementReceipt(record))
    expect(buildSettlementReceipt(copy)).toContain('152,34')
    expect(buildSettlementReceipt(copy)).toContain('tx-original')
  })

  it.each([
    { status: 'pending' }, { credit_card_id: 'card' }, { goal_id: 'goal' },
    { transfer_group_id: 'transfer' }, { affects_balance: false },
    { deleted_at: '2026-12-27' }, { user_id: 'other' }, { context: 'dfl' },
  ])('rejects unrelated or unsettled records: %j', (patch) => {
    expect(isSettlementReceiptRecord({ ...record, ...patch }, 'owner', 'personal')).toBe(false)
  })
})
