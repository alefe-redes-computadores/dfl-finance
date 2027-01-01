import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import LoginPage from '@/app/login/page'

const mockOAuth = jest.fn()
const mockOpen = jest.fn()
const mockPassword = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: jest.fn() }) }))
jest.mock('@/lib/supabase', () => ({ supabase: { auth: { signInWithOAuth: (...args: unknown[]) => mockOAuth(...args), signInWithPassword: (...args: unknown[]) => mockPassword(...args) } } }))
jest.mock('@/contexts/NativeAuthContext', () => ({ useNativeAuth: () => ({ isProcessing: false }) }))
jest.mock('@/components/HmlEnvironmentBadge', () => ({ HmlEnvironmentBadge: () => null, isHmlRuntime: () => true }))
jest.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }))
jest.mock('@capacitor/browser', () => ({ Browser: { open: (...args: unknown[]) => mockOpen(...args) } }))

describe('HML login', () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  beforeEach(() => {
    jest.clearAllMocks()
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://lsjlbssmasghzrbfnlkl.supabase.co'
    mockOAuth.mockResolvedValue({ data: { url: 'https://lsjlbssmasghzrbfnlkl.supabase.co/auth/v1/authorize' } })
    mockOpen.mockResolvedValue(undefined)
  })
  afterEach(() => { process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl })

  it('permits existing Google test accounts but not signup, opening the isolated native callback', async () => {
    render(<LoginPage />)
    expect(screen.queryByText(/criar conta/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Google' }))
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1))
    expect(mockOAuth).toHaveBeenCalledWith({ provider: 'google', options: { redirectTo: 'dfl-hml://callback', skipBrowserRedirect: true } })
  })

  it('does not contact the backend for either login method when configured to another project', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://not-hml.supabase.co'
    render(<LoginPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Google' }))
    expect(await screen.findByText('Ambiente de autenticação HML inválido.')).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('Seu melhor e-mail'), { target: { value: 'test@example.test' } })
    fireEvent.change(screen.getByPlaceholderText('Sua senha'), { target: { value: 'synthetic-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Entrar na conta' }))
    await waitFor(() => expect(screen.getByText('Ambiente de autenticação HML inválido.')).toBeInTheDocument())
    expect(mockOAuth).not.toHaveBeenCalled()
    expect(mockPassword).not.toHaveBeenCalled()
    expect(mockOpen).not.toHaveBeenCalled()
  })
})
