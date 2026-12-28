import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import HomeDecisionPulse from '@/components/home/HomeDecisionPulse'
import Chat from '@/app/(app)/assistant/chat/page'

const mockUser = { id: 'synthetic-r16' }
const mockSession = { id: 'session-r16', user_id: mockUser.id, title: 'Assistente:dfl', status: 'active' }
const mockSessions = [mockSession]
const mockMessages: any[] = []
const mockEmpty: any[] = []
const mockCategory = [{id:'supplier', name:'Fornecedores', context:'dfl'}]
const month = new Date().toISOString().slice(0, 7)
const mockTransactions = [
  {id:'done', context:'dfl', type:'expense', status:'done', amount:100, category_id:'supplier', date:month+'-01', description:'Compra liquidada'},
  {id:'pending', context:'dfl', type:'expense', status:'pending', amount:35, category_id:'supplier', date:month+'-01', description:'Compra pendente'},
  {id:'other', context:'personal', type:'expense', status:'done', amount:999, category_id:'supplier', date:month+'-01', description:'Outro contexto'},
]
const mockAccounts = [{id:'account', context:'dfl', balance:450, name:'Conta'}]
const mockToast = jest.fn()
const mockStream = jest.fn()
const mockParams = new URLSearchParams()
const mockRouter = {push:jest.fn(), back:jest.fn()}
jest.mock('next/navigation', () => ({useRouter:()=>mockRouter,useSearchParams:()=>mockParams}))
jest.mock('@/components/PageHeader', () => () => null)
jest.mock('@/components/ContextToggle', () => ({__esModule:true, default:()=>null, useContext_:()=>({context:'dfl',appMode:'full'})}))
jest.mock('@/lib/hooks/useAuth', () => ({useAuth:()=>({user:mockUser})}))
jest.mock('@/hooks/useUserSettings', () => ({useUserSettings:()=>({settings:{preferences:{ai_enabled:true}},loading:false})}))
jest.mock('@/contexts/ToastContext', () => ({useToast:()=>({showToast:mockToast})}))
jest.mock('@/hooks/useHapticFeedback', () => ({useHapticFeedback:()=>({vibrate:()=>{},success:()=>{},error:()=>{}})}))
jest.mock('@/hooks/useLocalData', () => ({useLocalData:({table}:any)=>({loading:false,data:
  table==='transactions'?mockTransactions: table==='categories'?mockCategory:table==='accounts'?mockAccounts:table==='chat_sessions'?mockSessions:mockEmpty
})}))
jest.mock('@/lib/services/chatService',()=>({streamChatMessage:(...args:any[])=>mockStream(...args),AssistantChatError:Error}))
jest.mock('@/lib/db',()=>({db:{
  chat_sessions:{get:async()=>mockSession},
  chat_history:{where:()=>({equals:()=>({toArray:async()=>mockMessages})})},
  table:()=>({add:async(row:any)=>{mockMessages.push(row)}}),
  syncQueue:{}, transaction:async(...args:any[])=>args[args.length-1](),
},addToSyncQueue:async()=>{}}))

const trust = {isOnline:true,isSyncing:false,hasSyncFailure:false,pendingCount:0,hasFinancialOutbox:false,isBalanceReconciling:false,balanceVerifiedAt:null,lastSuccessfulSyncAt:null}
const homeProps = {userId:mockUser.id,context:'dfl',isDataReady:true,upcomingAlerts:0,onOpenAgenda:()=>{},onOpenSync:()=>{},...trust}

beforeEach(()=> {
  localStorage.clear()
  let uuid=0
  Object.defineProperty(crypto,'randomUUID',{configurable:true,value:()=>`synthetic-id-${++uuid}`})
  mockMessages.length=0
  mockToast.mockClear()
  mockStream.mockClear()
  Element.prototype.scrollIntoView = jest.fn()
})

it('retains changes through navigation and context switches until reviewed', async()=>{
  const first = mockTransactions.slice(0,1)
  const next = mockTransactions.slice(0,2)
  const view=render(<HomeDecisionPulse {...homeProps} transactions={first}/>)
  await screen.findByText(/Nenhuma alteração identificada/)
  view.rerender(<HomeDecisionPulse {...homeProps} transactions={next}/>)
  await screen.findByText(/1 lançamento a mais/)
  view.rerender(<HomeDecisionPulse {...homeProps} context="personal" transactions={[]}/>)
  await screen.findByText(/Nenhuma alteração identificada/)
  view.unmount()
  const second=render(<HomeDecisionPulse {...homeProps} transactions={next}/>)
  await screen.findByText(/1 lançamento a mais/)
  fireEvent.click(screen.getByRole('button',{name:'Marcar como visto'}))
  await screen.findByText(/Nenhuma alteração identificada/)
  second.rerender(<HomeDecisionPulse {...homeProps} transactions={[next[0],{...next[1],status:'done'}]}/>)
  await screen.findByText(/1 baixa/)
})

it('sends a compound question via actual chat UI, shows realized/pending locally and persists the answer',async()=>{
  const previousFetch=global.fetch
  global.fetch=jest.fn(async()=>({ok:true,json:async()=>({available:false})})) as any
  try {
    render(<Chat/>)
    const input=await screen.findByPlaceholderText(/Pergunte ao Certim local/)
    fireEvent.change(input,{target:{value:'quanto gastei com Fornecedores e qual meu saldo?'}})
    fireEvent.keyDown(input,{key:'Enter'})
    await waitFor(()=>expect({ count:mockMessages.filter(row=>row.role==='assistant').length, errors:mockToast.mock.calls }).toEqual({count:1,errors:[]}))
    const answer=mockMessages.find(row=>row.role==='assistant').content
    expect(answer).toMatch(/Despesas realizadas: \*\*R\$ 100,00/)
    expect(answer).toMatch(/pendentes: \*\*R\$ 35,00/)
    expect(answer).toContain('450,00')
    expect(answer).not.toContain('999,00')
    expect(mockStream).not.toHaveBeenCalled()
    expect(await screen.findByText(/Despesas realizadas:/)).toBeVisible()
    expect(screen.queryByText('Certim local + Gemini disponível')).not.toBeInTheDocument()
  } finally {global.fetch=previousFetch}
})

it('R17 chat submits varied compound, civil day and corrective questions in the real interface',async()=>{
 const previousFetch=global.fetch
 global.fetch=jest.fn(async()=>({ok:true,json:async()=>({available:false})})) as any
 try {
  render(<Chat/>)
  const input=await screen.findByPlaceholderText(/Pergunte ao Certim local/)
  const date=month.split('-').reverse().join('/')
  const ask=async(question:string)=>{
   const before=mockMessages.filter(row=>row.role==='assistant').length
   fireEvent.change(input,{target:{value:question}})
   fireEvent.keyDown(input,{key:'Enter'})
   await waitFor(()=>expect(mockMessages.filter(row=>row.role==='assistant')).toHaveLength(before+1))
   await waitFor(()=>expect(input).not.toBeDisabled())
   return mockMessages.filter(row=>row.role==='assistant')[before].content
  }
  const combined=await ask(`Mostre saldo, receitas e despesas em ${date}`)
  expect(combined).toContain('450,00')
  expect(combined).toContain('100,00')
  expect(combined).toContain('35,00')
  const corrected=await ask('Na verdade, quero as despesas')
  expect(corrected).not.toContain('450,00')
  expect(corrected).toContain('100,00')
  const civil=await ask(`Qual categoria teve maior gasto na Empresa em 01/${date}?`)
  expect(civil).toContain('Fornecedores')
  expect(civil).not.toContain('janeiro de 2012')
  expect(mockStream).not.toHaveBeenCalled()
 } finally {global.fetch=previousFetch}
})
