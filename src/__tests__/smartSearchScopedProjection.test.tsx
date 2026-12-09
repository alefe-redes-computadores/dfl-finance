import { act, renderHook } from '@testing-library/react'
import { useSmartSearch } from '@/hooks/useSmartSearch'

const mockAuth = jest.fn()
const mockLiveQuery = jest.fn()
jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => mockAuth() }))
jest.mock('dexie-react-hooks', () => ({
  useLiveQuery: (...args: unknown[]) => mockLiveQuery(...args),
}))
jest.mock('@/lib/db', () => ({ db: {} }))

const fixture = (userId: string, context: 'personal' | 'dfl') => ({
  userId,
  context,
  rows: [{ description: 'Internet', type: 'expense', amount: 10, date: '2026-12-01' }],
})

describe('FIN-S01 — autocomplete scoped projection', () => {
  beforeEach(() => {
    jest.useFakeTimers()
    mockAuth.mockReset().mockReturnValue({ user: { id: 'synthetic-a' } })
    mockLiveQuery.mockReset().mockReturnValue(fixture('synthetic-a', 'personal'))
  })
  afterEach(() => jest.useRealTimers())

  test('changing the query does not change the live database subscription dependencies', () => {
    const { result, rerender } = renderHook(({ query }) => useSmartSearch(query, 'personal', 'expense'), {
      initialProps: { query: 'in' },
    })
    expect(result.current).toHaveLength(1)
    const deps = mockLiveQuery.mock.calls[0][1]
    rerender({ query: 'internet' })
    expect(result.current).toEqual([])
    act(() => { jest.advanceTimersByTime(220) })
    expect(result.current).toHaveLength(1)
    expect(mockLiveQuery.mock.calls.every(call => JSON.stringify(call[1]) === JSON.stringify(deps))).toBe(true)
  })

  test('never returns the previous account or context while a live query is resolving', () => {
    const { result, rerender } = renderHook(({ context }) => useSmartSearch('internet', context), {
      initialProps: { context: 'personal' as 'personal' | 'dfl' },
    })
    expect(result.current).toHaveLength(1)
    rerender({ context: 'dfl' })
    expect(result.current).toEqual([])
    mockLiveQuery.mockReturnValue(fixture('synthetic-a', 'dfl'))
    rerender({ context: 'dfl' })
    expect(result.current).toHaveLength(1)
    mockAuth.mockReturnValue({ user: { id: 'synthetic-b' } })
    rerender({ context: 'dfl' })
    expect(result.current).toEqual([])
    mockAuth.mockReturnValue({ user: null })
    rerender({ context: 'dfl' })
    expect(result.current).toEqual([])
  })

  test('clearing immediately hides suggestions even while a stale snapshot exists', () => {
    const { result, rerender } = renderHook(({ query }) => useSmartSearch(query, 'personal'), {
      initialProps: { query: 'internet' },
    })
    expect(result.current).toHaveLength(1)
    rerender({ query: '' })
    expect(result.current).toEqual([])
  })
})
