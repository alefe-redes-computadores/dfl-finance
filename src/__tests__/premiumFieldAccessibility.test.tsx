import React from 'react'
import { render, screen } from '@testing-library/react'
import MoneyInput from '@/components/MoneyInput'
import SelectField from '@/components/SelectField'

describe('Premium field accessibility contract — FIN-C146', () => {
  it('MoneyInput exposes required, aria-invalid, aria-describedby, alert error, and shake class', () => {
    render(
      <MoneyInput
        id="tx-amount"
        value={0}
        onChange={jest.fn()}
        required
        error="Informe um valor maior que zero."
        shake
      />
    )
    const input = screen.getByRole('textbox', { name: 'Valor em reais' })
    expect(input).toHaveAttribute('id', 'tx-amount')
    expect(input).toHaveAttribute('aria-required', 'true')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAttribute('aria-describedby', 'tx-amount-error')
    expect(input).toHaveAttribute('data-invalid', 'true')
    expect(input.className).toContain('dfl-field-shake')
    expect(screen.getByRole('alert')).toHaveTextContent('Informe um valor maior que zero.')
  })

  it('SelectField exposes required, aria-invalid, aria-describedby, alert error, and shake class', () => {
    render(
      <SelectField
        id="tx-account"
        value=""
        onChange={jest.fn()}
        options={[{ value: 'a1', label: 'Conta empresarial' }]}
        placeholder="Selecionar conta"
        required
        error="Selecione uma conta."
        shake
      />
    )
    const trigger = screen.getByRole('button', { name: 'Selecionar conta' })
    expect(trigger).toHaveAttribute('id', 'tx-account')
    expect(trigger).toHaveAttribute('data-required', 'true')
    expect(trigger).toHaveAttribute('data-invalid', 'true')
    expect(trigger.className).toContain('dfl-field-shake')
    const errorEl = screen.getByRole('alert')
    expect(errorEl).toHaveTextContent('Selecione uma conta.')
    expect(trigger.getAttribute('aria-describedby')).toBe(errorEl.getAttribute('id'))
  })
})
