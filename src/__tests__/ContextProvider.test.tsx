import { render, screen, fireEvent } from '@testing-library/react'
import ContextToggle, { ContextProvider, useContext_ } from '@/components/ContextToggle'

// Mock do localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {}
  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => { store[key] = value },
    removeItem: (key: string) => { delete store[key] },
    clear: () => { store = {} }
  }
})()

Object.defineProperty(window, 'localStorage', { value: localStorageMock })

// Mock do supabase
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
      getUser: jest.fn().mockResolvedValue({ data: { user: { id: 'test-user' } }, error: null })
    },
    from: jest.fn().mockReturnValue({
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({ data: null, error: null })
    })
  }
}))

// Mock do useAuth
jest.mock('@/lib/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'test-user' }, loading: false })
}))

// Componente de teste para acessar o contexto
function TestConsumer() {
  const { context, setContext, appMode, setAppMode } = useContext_()
  return (
    <div>
      <span data-testid="context-value">{context}</span>
      <span data-testid="appmode-value">{appMode || 'null'}</span>
      <button data-testid="set-dfl" onClick={() => setContext('dfl')}>Set DFL</button>
      <button data-testid="set-personal" onClick={() => setContext('personal')}>Set Personal</button>
      <button data-testid="set-mode-full" onClick={() => setAppMode('full')}>Full Mode</button>
      <button data-testid="set-mode-personal-only" onClick={() => setAppMode('personal_only')}>Personal Only</button>
    </div>
  )
}

describe('ContextProvider', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('inicia no modo full e contexto dfl', () => {
    render(<ContextProvider><TestConsumer /></ContextProvider>)
    expect(screen.getByTestId('appmode-value').textContent).toBe('full')
    expect(screen.getByTestId('context-value').textContent).toBe('dfl')
  })

  it('carrega appMode do localStorage', () => {
    localStorage.setItem('dfl_app_mode', 'personal_only')
    render(<ContextProvider><TestConsumer /></ContextProvider>)
    expect(screen.getByTestId('appmode-value').textContent).toBe('personal_only')
    expect(screen.getByTestId('context-value').textContent).toBe('personal')
  })

  it('bloqueia setContext no modo personal_only', () => {
    render(<ContextProvider><TestConsumer /></ContextProvider>)
    fireEvent.click(screen.getByTestId('set-mode-personal-only'))
    expect(screen.getByTestId('context-value').textContent).toBe('personal')
    fireEvent.click(screen.getByTestId('set-dfl')) // deve ser ignorado
    expect(screen.getByTestId('context-value').textContent).toBe('personal')
  })

  it('permite setContext no modo full', () => {
    localStorage.setItem('dfl_app_mode', 'full')
    render(<ContextProvider><TestConsumer /></ContextProvider>)
    fireEvent.click(screen.getByTestId('set-personal'))
    expect(screen.getByTestId('context-value').textContent).toBe('personal')
  })
})

describe('ContextToggle', () => {
  it('não renderiza quando appMode não é full', () => {
    localStorage.setItem('dfl_app_mode', 'personal_only')
    const { container } = render(<ContextProvider><ContextToggle /></ContextProvider>)
    expect(container.firstChild).toBeNull()
  })

  it('renderiza com PJ e PF quando appMode é full', () => {
    localStorage.setItem('dfl_app_mode', 'full')
    render(<ContextProvider><ContextToggle /></ContextProvider>)
    expect(screen.getByText('Empresa')).toBeInTheDocument()
    expect(screen.getByText('Pessoal')).toBeInTheDocument()
  })
})


test('nested route providers preserve the global session context', () => {
  localStorage.clear()
  render(<ContextProvider><TestConsumer/><ContextProvider><TestConsumer/></ContextProvider></ContextProvider>)
  fireEvent.click(screen.getAllByTestId('set-personal')[0])
  expect(screen.getAllByTestId('context-value').map(node => node.textContent)).toEqual(['personal','personal'])
  fireEvent.click(screen.getAllByTestId('set-mode-personal-only')[1])
  expect(screen.getAllByTestId('appmode-value').map(node => node.textContent)).toEqual(['personal_only','personal_only'])
})

test('persiste contexto Pessoal entre recarregamentos no modo full', () => {
  localStorage.clear()
  localStorage.setItem('dfl_app_mode', 'full')
  const { unmount } = render(<ContextProvider><TestConsumer /></ContextProvider>)
  fireEvent.click(screen.getByTestId('set-personal'))
  expect(screen.getByTestId('context-value').textContent).toBe('personal')
  expect(localStorage.getItem('dfl_active_context')).toBe('personal')
  unmount()

  render(<ContextProvider><TestConsumer /></ContextProvider>)
  expect(screen.getByTestId('context-value').textContent).toBe('personal')
})
