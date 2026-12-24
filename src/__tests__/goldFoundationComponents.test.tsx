import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import PageHeader from '@/components/PageHeader'
import CertimContextualCard from '@/components/CertimContextualCard'

const mockPush = jest.fn()
const mockBack = jest.fn()

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack }),
}))

describe('PageHeader (FIN-C119) and CertimContextualCard (FIN-C110/C128)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('PageHeader form variant shows close without redundant back when onClose is given', () => {
    const onClose = jest.fn()
    render(<PageHeader variant="form" title="Nova despesa" onClose={onClose} />)
    expect(screen.getByRole('heading', { name: 'Nova despesa' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Voltar' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('PageHeader destination variant exposes compact search and Certim triggers', () => {
    render(<PageHeader variant="destination" title="Extrato" subtitle="Da Família Lanches" searchHref="/search" certimHref="/search" />)
    fireEvent.click(screen.getByRole('button', { name: 'Buscar neste contexto' }))
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Certim' }))
    expect(mockPush).toHaveBeenCalledTimes(2)
    expect(mockPush).toHaveBeenCalledWith('/search')
  })

  it('CertimContextualCard renders nothing in silent mode', () => {
    const { container } = render(<CertimContextualCard form="silent" title="Não deve aparecer" />)
    expect(container.firstChild).toBeNull()
  })

  it('CertimContextualCard renders diagnosis, evidence, estimate badge and explicit action', () => {
    const onAction = jest.fn()
    render(
      <CertimContextualCard
        form="contextual"
        title="Compromissos próximos"
        evidence="Existem pagamentos previstos para os próximos dias."
        actionLabel="Consultar agenda"
        onAction={onAction}
        isEstimate
      />
    )
    expect(screen.getByText('Compromissos próximos')).toBeInTheDocument()
    expect(screen.getByText('Estimativa')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Consultar agenda/i }))
    expect(onAction).toHaveBeenCalledTimes(1)
  })
})
