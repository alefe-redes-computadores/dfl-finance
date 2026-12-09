import {fireEvent,render,screen} from '@testing-library/react'
import FinanceActionButton from '@/components/FinanceActionButton'
test('primary action keeps its footprint and cannot dispatch while busy',()=>{
 const onClick=jest.fn()
 const {rerender}=render(<FinanceActionButton tone="expense" label="Adicionar despesa" onClick={onClick}/>)
 fireEvent.click(screen.getByRole('button',{name:'Adicionar despesa'}))
 expect(onClick).toHaveBeenCalledTimes(1)
 rerender(<FinanceActionButton tone="expense" busy label="Adicionar despesa" busyLabel="Registrando despesa…" onClick={onClick}/>)
 const button=screen.getByRole('button',{name:'Registrando despesa…'})
 expect(button).toBeDisabled()
 expect(button).toHaveAttribute('aria-busy','true')
 expect(button).toHaveClass('min-h-14','bg-rose-600')
 fireEvent.click(button)
 expect(onClick).toHaveBeenCalledTimes(1)
})
