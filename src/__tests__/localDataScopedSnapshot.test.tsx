import { renderHook } from '@testing-library/react'
import { useLocalData } from '@/hooks/useLocalData'
import { localFilterSignature } from '@/lib/localQueryPolicy'

const mockAuth = jest.fn()
const mockLiveQuery = jest.fn()
jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => mockAuth() }))
jest.mock('dexie-react-hooks', () => ({ useLiveQuery: (...args: unknown[]) => mockLiveQuery(...args) }))
jest.mock('@/lib/db', () => ({ db: {} }))

function fixture(owner: string, context: string) {
  return { scope: JSON.stringify([owner, 'transactions', localFilterSignature({ context }), undefined, 'date', 'desc']), rows: [{ id: 'synthetic-row' }] }
}

test('local data never publishes a previous owner or context snapshot', () => {
  mockAuth.mockReturnValue({ user: { id: 'synthetic-a' } })
  mockLiveQuery.mockReturnValue(fixture('synthetic-a', 'personal'))
  const { result, rerender } = renderHook(({ context }) => useLocalData({ table: 'transactions', filters: { context } }), { initialProps: { context: 'personal' } })
  expect(result.current.data).toHaveLength(1)
  rerender({ context: 'dfl' })
  expect(result.current.data).toEqual([])
  expect(result.current.loading).toBe(true)
  mockLiveQuery.mockReturnValue(fixture('synthetic-a', 'dfl'))
  rerender({ context: 'dfl' })
  expect(result.current.data).toHaveLength(1)
  mockAuth.mockReturnValue({ user: { id: 'synthetic-b' } })
  rerender({ context: 'dfl' })
  expect(result.current.data).toEqual([])
  expect(result.current.loading).toBe(true)
})
