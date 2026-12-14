import {fireEvent,render,screen,waitFor,within} from '@testing-library/react'
import {useState} from 'react'
import NotificationPreferencesCard from '@/components/NotificationPreferencesCard'
import {DEFAULT_USER_PREFERENCES, type UserSettingsSnapshot, type UserSettingsPatch} from '@/lib/userSettings'
const mockSave=jest.fn()
const mockPermission=jest.fn()
const mockToast=jest.fn()
let mockContext:'dfl'|'personal'='dfl'
let mockEligible=false
jest.mock('@/components/ContextToggle',()=>({useContext_:()=>({appMode:'full',effectiveContext:mockContext})}))
jest.mock('@/hooks/useEligibleMeiShortcut',()=>({useEligibleMeiShortcut:(_owner:string,authorized:boolean)=>authorized&&mockEligible}))
jest.mock('@/lib/hooks/useAuth',()=>({useAuth:()=>({user:{id:'synthetic'}})}))
jest.mock('@/contexts/ToastContext',()=>({useToast:()=>({showToast:mockToast})}))
jest.mock('@/hooks/useHapticFeedback',()=>({useHapticFeedback:()=>({light:()=>{},success:()=>{},error:()=>{}})}))
jest.mock('@/lib/nativeNotifications',()=>({getNativeNotificationPermission:async()=> 'denied',requestNativeNotificationPermission:()=>mockPermission(),sendNativeNotificationTest:jest.fn()}))
jest.mock('@/hooks/useUserSettings',()=>({useUserSettings:()=>mockSettingsHook()}))
const mockSettingsHook = function useMockSettings(){
 const [settings,setSettings]=useState<UserSettingsSnapshot>({user_id:'synthetic',theme:'dark',app_mode:'full',updated_at:null,preferences:{...DEFAULT_USER_PREFERENCES,notification_rules:{debts:{hour:18}},notification_hour:9}})
 return {settings,loading:false,updateSettings:async(patch:UserSettingsPatch)=>{
   mockSave(patch)
   const next={...settings,preferences:{...settings.preferences,...patch.preferences}}
   setSettings(next)
   return {settings:next,synced:true}
 }}
}
beforeEach(()=>{mockSave.mockClear();mockToast.mockClear();mockPermission.mockReset();mockContext='dfl';mockEligible=false})
test('canonical panel exposes all eligible categories, preserves unrelated rules and never assumes fiscal consent',async()=>{
 mockEligible=true
 render(<NotificationPreferencesCard/>)
 const finance=['Cartões e faturas','Despesas e receitas previstas','Quem me deve','Financiamentos','Empréstimos','Assinaturas','Metas financeiras']
 for(const title of finance) expect(screen.getByRole('switch',{name:'Ativar '+title})).toBeInTheDocument()
 const invoice=screen.getByRole('switch',{name:'Ativar Cartões e faturas'}).closest('section')!
 fireEvent.click(within(invoice).getByRole('button',{name:'11:00'}))
 await waitFor(()=>expect(mockSave).toHaveBeenCalledWith({preferences:{notification_rules:{debts:{hour:18},invoices:{hour:11}}}}))
 await waitFor(()=>expect(within(invoice).getByRole('button',{name:'11:00'})).toHaveAttribute('aria-pressed','true'))
 fireEvent.click(screen.getByRole('button',{name:'Fiscais · MEI'}))
 expect(screen.getByRole('switch',{name:'Ativar MEI · DAS mensal'})).toHaveAttribute('aria-checked','false')
 expect(screen.getByText(/Não confere débitos na Receita/)).toBeInTheDocument()
})
test('Android denial never enables alerts and permission is requested only on explicit action',async()=>{
 mockPermission.mockResolvedValue('denied')
 render(<NotificationPreferencesCard/>)
 expect(mockPermission).not.toHaveBeenCalled()
 const master=screen.getByRole('switch',{name:'Ativar notificações financeiras'})
 fireEvent.click(master)
 await waitFor(()=>expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('Android bloqueou'),'warning'))
 expect(mockSave).not.toHaveBeenCalled()
 expect(master).toHaveAttribute('aria-checked','false')
})
test('global defaults and grouping remain editable without changing category overrides',async()=>{
 render(<NotificationPreferencesCard/>)
 const summary=screen.getByText('Padrões gerais e apresentação')
 fireEvent.click(summary)
 const defaults=summary.closest('details')!
 fireEvent.click(within(defaults).getByRole('button',{name:'13:00'}))
 await waitFor(()=>expect(mockSave).toHaveBeenCalledWith({preferences:{notification_hour:13}}))
 const grouping=within(defaults).getByRole('switch',{name:'Agrupar avisos do mesmo horário'})
 await waitFor(()=>expect(grouping).not.toBeDisabled())
 fireEvent.click(grouping)
 await waitFor(()=>expect(mockSave).toHaveBeenCalledWith({preferences:{notification_grouping:false}}))
})

test('ineligible business never discovers fiscal category and personal context hides even eligible fiscal settings',()=>{
 const {rerender}=render(<NotificationPreferencesCard/>)
 expect(screen.queryByRole('button',{name:'Fiscais · MEI'})).not.toBeInTheDocument()
 mockEligible=true
 rerender(<NotificationPreferencesCard/>)
 fireEvent.click(screen.getByRole('button',{name:'Fiscais · MEI'}))
 expect(screen.getByRole('switch',{name:'Ativar MEI · DAS mensal'})).toBeInTheDocument()
 mockContext='personal'
 rerender(<NotificationPreferencesCard/>)
 expect(screen.queryByRole('button',{name:'Fiscais · MEI'})).not.toBeInTheDocument()
 expect(screen.queryByRole('switch',{name:'Ativar MEI · DAS mensal'})).not.toBeInTheDocument()
 expect(mockSave).not.toHaveBeenCalled()
})
