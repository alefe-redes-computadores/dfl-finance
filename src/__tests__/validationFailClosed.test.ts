import { checkRecordExistsSafe, hasDependencies, isValidId, recordExists } from '@/lib/validation'
import { db } from '@/lib/db'

jest.mock('@/lib/db', () => ({
  db: {
    table: jest.fn(),
  },
}))

const mockTable = db.table as jest.Mock

describe('validation.ts — fail-closed integrity (FIN-C149)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('recordExists returns true when record exists and false when missing', async () => {
    mockTable.mockReturnValue({ get: jest.fn().mockResolvedValueOnce({ id: 'abc-123' }).mockResolvedValueOnce(undefined) })
    await expect(recordExists('accounts', 'abc-123')).resolves.toBe(true)
    await expect(recordExists('accounts', 'missing')).resolves.toBe(false)
  })

  it('recordExists propagates read errors instead of silently returning false', async () => {
    mockTable.mockReturnValue({ get: jest.fn().mockRejectedValue(new Error('IndexedDB unavailable')) })
    await expect(recordExists('accounts', 'abc-123')).rejects.toThrow('IndexedDB unavailable')
  })

  it('checkRecordExistsSafe returns null on read error to distinguish unknown from missing', async () => {
    mockTable.mockReturnValue({ get: jest.fn().mockRejectedValue(new Error('DB locked')) })
    await expect(checkRecordExistsSafe('accounts', 'abc-123')).resolves.toBeNull()
  })

  it('hasDependencies fails closed (returns true) when account read fails', async () => {
    mockTable.mockReturnValue({
      where: jest.fn().mockReturnValue({
        equals: jest.fn().mockReturnValue({
          toArray: jest.fn().mockRejectedValue(new Error('Read error')),
        }),
      }),
    })
    await expect(hasDependencies('accounts', 'acc-1')).resolves.toBe(true)
  })

  it('hasDependencies fails closed (returns true) when card read fails', async () => {
    mockTable.mockReturnValue({
      where: jest.fn().mockReturnValue({
        equals: jest.fn().mockReturnValue({
          toArray: jest.fn().mockRejectedValue(new Error('Card read error')),
        }),
      }),
    })
    await expect(hasDependencies('credit_cards', 'card-1')).resolves.toBe(true)
  })

  it('hasDependencies fails closed (returns true) when transaction dependency check fails', async () => {
    mockTable.mockImplementation((name: string) => {
      if (name === 'transactions') {
        return { get: jest.fn().mockResolvedValue({ id: 'tx-1', account_id: 'acc-1' }) }
      }
      return { get: jest.fn().mockRejectedValue(new Error('Dependent table unavailable')) }
    })
    await expect(hasDependencies('transactions', 'tx-1')).resolves.toBe(true)
  })

  it('isValidId validates minimum string length', () => {
    expect(isValidId(null)).toBe(false)
    expect(isValidId('1234')).toBe(false)
    expect(isValidId('12345')).toBe(true)
  })
})
