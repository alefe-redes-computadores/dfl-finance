import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import SelectField from '@/components/SelectField'

jest.mock('@/hooks/useHapticFeedback', () => ({
  useHapticFeedback: () => ({ vibrate: jest.fn() }),
}))

test('empty relational selector offers explicit management without inventing a selected ID', () => {
  const onChange = jest.fn()
  const onManage = jest.fn()
  render(<SelectField title="Selecionar loja" placeholder="Escolher loja" value="" options={[]}
    onChange={onChange} managementAction={{ label: 'Cadastrar loja', onClick: onManage }}
    emptyDescription="Nenhuma loja cadastrada nesta conta." />)
  fireEvent.click(screen.getByRole('button', { name: 'Escolher loja' }))
  const dialog = screen.getByRole('dialog', { name: 'Selecionar loja' })
  expect(screen.getByRole('button', { name: 'Escolher loja' }).getAttribute('aria-controls')).toBe(dialog.id)
  const headingId = dialog.getAttribute('aria-labelledby')
  expect(headingId).toBeTruthy()
  expect(document.getElementById(headingId!)).toBe(screen.getByRole('heading', { name: 'Selecionar loja' }))
  expect(dialog.id).not.toBe(headingId)
  expect(Array.from(document.querySelectorAll('[id]')).filter(node => node.id === headingId)).toHaveLength(1)
  expect(screen.getByText('Nenhuma loja cadastrada nesta conta.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Cadastrar loja' }))
  expect(onManage).toHaveBeenCalledTimes(1)
  expect(onChange).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('equal display names retain distinct canonical IDs and management is not a selection', () => {
  const onChange = jest.fn()
  render(<SelectField title="Organização" placeholder="Escolher organização" value="" onChange={onChange}
    options={[{value:'org-a',label:'Empresa',description:'Primeira'}, {value:'org-b',label:'Empresa',description:'Segunda'}]} />)
  fireEvent.click(screen.getByRole('button', { name: 'Escolher organização' }))
  fireEvent.click(screen.getByRole('button', { name: /Empresa Segunda/ }))
  expect(onChange).toHaveBeenCalledWith('org-b')
  expect(screen.queryByRole('button', { name: /Cadastrar/ })).toBeNull()
})

test('closed authority cannot open a relational selector while loading or unavailable', () => {
  const onManage = jest.fn()
  render(<SelectField disabled title="Plataforma" placeholder="Selecione primeiro uma loja" value="" options={[]}
    onChange={jest.fn()} managementAction={{label:'Cadastrar plataforma',onClick:onManage}} />)
  fireEvent.click(screen.getByRole('button', {name:'Selecione primeiro uma loja'}))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onManage).not.toHaveBeenCalled()
})

test('a selector loses authority while open and closes without a management or selection action', () => {
  const onChange = jest.fn(), onManage = jest.fn()
  const props = {title:'Loja',placeholder:'Escolher loja',value:'',options:[{value:'store-a',label:'Loja A'}],onChange,managementAction:{label:'Cadastrar loja',onClick:onManage}}
  const { rerender } = render(<SelectField {...props}/>)
  fireEvent.click(screen.getByRole('button',{name:'Escolher loja'}))
  expect(screen.getByRole('dialog',{name:'Loja'})).toBeTruthy()
  rerender(<SelectField {...props} disabled/>)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onChange).not.toHaveBeenCalled()
  expect(onManage).not.toHaveBeenCalled()
})
