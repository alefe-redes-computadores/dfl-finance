/** @jest-environment jsdom */
import { renderHook, waitFor } from '@testing-library/react'
import { useUserSettings } from '@/hooks/useUserSettings'

const mockRead = jest.fn()
jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'r17-offline' } }) }))
jest.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mockRead }) }) }) },
}))

test('R17 a failed first read ends loading and stays marked unverified', async () => {
  localStorage.clear()
  mockRead.mockResolvedValue({ data: null, error: { message: 'offline' } })
  const { result } = renderHook(() => useUserSettings())
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.unverified).toBe(true)
  expect(result.current.settings?.updated_at).toBeNull()
})
