/** @jest-environment jsdom */
import React from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { FinancialPrivacyProvider, FinancialPrivacySurface } from '@/components/FinancialPrivacy'
import { useUserSettings } from '@/hooks/useUserSettings'

jest.mock('next/navigation',()=>({useRouter:()=>({back:jest.fn()})}))
jest.mock('@/hooks/useUserSettings',()=>({useUserSettings:jest.fn()}))
const hook=useUserSettings as jest.Mock
const updateSettings=jest.fn(async()=>({synced:false}))
const owner={user_id:'owner',preferences:{hide_overview_values:true}}
const show=(route:string)=><FinancialPrivacyProvider><FinancialPrivacySurface pathname={route}><div data-testid="private">R$ 989.123,45</div></FinancialPrivacySurface></FinancialPrivacyProvider>

it('never mounts financial data across routes under the same owner preference',async()=>{
  hook.mockReturnValue({settings:owner,loading:false,unverified:false,updateSettings})
  const {rerender}=render(show('/home'))
  for(const route of ['/home','/transactions','/analysis','/projections','/cards','/assistant/chat','/search','/receipts','/transactions/edit','/unknown-financial-route']){
    rerender(show(route))
    expect(screen.queryByTestId('private')).toBeNull()
    expect(screen.getByRole('main').getAttribute('data-financial-privacy-surface')).toBe('true')
    expect(screen.getByRole('button',{name:'Mostrar saldos'})).toBeTruthy()
  }
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Mostrar saldos'}))})
  expect(updateSettings).toHaveBeenCalledWith({preferences:{hide_overview_values:false}})
})

it('fails closed while loading and after an unverifiable initial preference, but reveals after a verified choice',()=>{
  hook.mockReturnValue({settings:null,loading:true,unverified:false,updateSettings})
  const {rerender,container}=render(show('/analysis'))
  expect(screen.queryByTestId('private')).toBeNull()
  expect(screen.getByRole('main').getAttribute('data-financial-privacy-surface')).toBe('true')
  hook.mockReturnValue({settings:{...owner,preferences:{hide_overview_values:false}},loading:false,unverified:true,updateSettings})
  rerender(show('/analysis'))
  expect(screen.queryByTestId('private')).toBeNull()
  expect(screen.getByRole('main').getAttribute('data-financial-privacy-surface')).toBe('true')
  hook.mockReturnValue({settings:{...owner,preferences:{hide_overview_values:false}},loading:false,unverified:false,updateSettings})
  rerender(show('/analysis'))
  expect(screen.getByTestId('private').textContent).toContain('989.123,45')
  expect(container.querySelector('[data-financial-privacy-surface]')).toBeNull()
})
