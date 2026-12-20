import React from 'react'
import {render,screen,within,fireEvent} from '@testing-library/react'
import ReviewPage from '@/app/(app)/review/page'
let mockContext:'dfl'|'personal'='dfl'
let mockLoading=true
let mockOwner='owner-a'
let mockRows:Record<string,unknown>[]=[]
const mockPush=jest.fn()
jest.mock('next/navigation',()=>({useRouter:()=>({push:mockPush})}))
jest.mock('@/components/ContextToggle',()=>({__esModule:true,default:()=>null,useContext_:()=>({effectiveContext:mockContext})}))
jest.mock('@/lib/hooks/useAuth',()=>({useAuth:()=>({user:{id:mockOwner}})}))
jest.mock('@/hooks/useLocalData',()=>({useLocalData:({table}:{table:string})=>({loading:mockLoading,data:table==='transactions'?mockRows:[]})}))
const date=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
const row=(id:string,other:Record<string,unknown>={})=>({id,context:mockContext,user_id:mockOwner,type:'income',status:'done',date:date(),amount:25,account_id:'account',category_id:'cat',description:'Venda fictícia',...other})
beforeEach(()=>{mockContext='dfl';mockOwner='owner-a';mockLoading=true;mockRows=[];localStorage.clear();mockPush.mockClear()})
test('loading never displays misleading zero cash or queue completion',()=>{
 const {rerender}=render(<ReviewPage/>)
 const summary=screen.getByRole('region',{name:'Resumo de caixa realizado'})
 expect(summary).toHaveAttribute('aria-busy','true')
 expect(within(summary).getByText('Consultando caixa local…')).toBeVisible()
 expect(within(summary).queryByText('Entradas de caixa')).not.toBeInTheDocument()
 expect(screen.queryByText('Nenhuma sugestão neste filtro')).not.toBeInTheDocument()
 mockLoading=false;mockRows=[row('sale')];rerender(<ReviewPage/>)
 expect(summary).toHaveAttribute('aria-busy','false')
 expect(within(summary).getByText('Entradas de caixa')).toBeVisible()
 expect(within(summary).getAllByText(/R\$\s*25,00/).length).toBeGreaterThan(0)
 expect(screen.getByText('Certim · conferência da empresa')).toBeVisible()
})
test('local dismissals never follow to another profile or account',()=>{
 mockLoading=false;mockRows=[row('same',{category_id:undefined})]
 const {rerender}=render(<ReviewPage/>)
 fireEvent.click(screen.getByRole('button',{name:'Ignorar'}))
 expect(screen.queryByText('Falta categoria')).not.toBeInTheDocument()
 mockContext='personal';mockRows=[row('same',{category_id:undefined})];rerender(<ReviewPage/>)
 expect(screen.getByText('Falta categoria')).toBeVisible()
 expect(screen.queryByText('Certim · conferência da empresa')).not.toBeInTheDocument()
 mockContext='dfl';mockOwner='owner-b';mockRows=[row('same',{category_id:undefined})];rerender(<ReviewPage/>)
 expect(screen.getByText('Falta categoria')).toBeVisible()
})
test('only real ready empty snapshot may show zero and empty state',()=>{
 mockLoading=false
 render(<ReviewPage/>)
 const summary=screen.getByRole('region',{name:'Resumo de caixa realizado'})
 expect(within(summary).getAllByText(/R\$\s*0,00/)).toHaveLength(3)
 expect(screen.getByText('Nenhuma sugestão neste filtro')).toBeVisible()
})

test('duplicate signal offers the two real records, without automatic correction',()=>{
 mockLoading=false;mockRows=[row('first'),row('second')]
 render(<ReviewPage/>)
 expect(screen.getByText('Possível lançamento repetido')).toBeVisible()
 expect(screen.getByText('Os dois registros podem ser legítimos. Confira antes de corrigir.')).toBeVisible()
 fireEvent.click(screen.getByRole('button',{name:'Conferir'}))
 fireEvent.click(screen.getByRole('button',{name:'Ver outro lançamento'}))
 expect(new Set(mockPush.mock.calls.map(call=>call[0]))).toEqual(new Set(['/transactions/details?id=first','/transactions/details?id=second']))
 expect(mockRows).toHaveLength(2)
})

test('more than 130 suggestions remain accessible, including lower-priority filters',()=>{
 mockLoading=false
 mockRows=Array.from({length:140},(_,i)=>row('sale-'+i,{description:'Venda fictícia '+i,category_id:undefined}))
 mockRows.push(row('inbox',{description:'Importação fictícia',status:'pending',source:'csv'}))
 render(<ReviewPage/>)
 expect(screen.getByText('141')).toBeVisible()
 expect(screen.getByText('Exibindo 30 de 141 sugestões')).toBeVisible()
 fireEvent.click(screen.getByRole('button',{name:'Mostrar mais sugestões'}))
 expect(screen.getByText('Exibindo 60 de 141 sugestões')).toBeVisible()
 fireEvent.click(screen.getByRole('button',{name:'Dados'}))
 expect(screen.getByText('Exibindo 30 de 140 sugestões')).toBeVisible()
 fireEvent.click(screen.getByRole('button',{name:'Importações'}))
 expect(screen.getByText('Importação para conferir')).toBeVisible()
})

test('ignore can be undone individually; previous dismissals remain and scope does not leak',()=>{
 mockLoading=false;mockRows=[row('first',{description:'Venda primeira',category_id:undefined}),row('second',{description:'Venda segunda',category_id:undefined})]
 const {rerender}=render(<ReviewPage/>)
 fireEvent.click(screen.getAllByRole('button',{name:'Ignorar'})[0])
 fireEvent.click(screen.getByRole('button',{name:'Ignorar'}))
 expect(screen.queryByText('Falta categoria')).not.toBeInTheDocument()
 fireEvent.click(screen.getByRole('button',{name:'Desfazer'}))
 expect(screen.getAllByText('Falta categoria')).toHaveLength(1)
 fireEvent.click(screen.getByRole('button',{name:'Ignorar'}))
 mockContext='personal';mockRows=[row('first',{category_id:undefined})];rerender(<ReviewPage/>)
 expect(screen.queryByRole('button',{name:'Desfazer'})).not.toBeInTheDocument()
 expect(screen.getByText('Falta categoria')).toBeVisible()
})
