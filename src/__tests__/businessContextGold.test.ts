import { businessContextAllowed } from '@/lib/businessContextPolicy'
import { availableMoreShortcuts } from '@/lib/moreShortcuts'
import fs from 'node:fs'
test('business discovery fails closed before hydration and across owner, mode and context changes',()=>{
 const owner='owner-a',full={user_id:owner,app_mode:'full'}
 expect(businessContextAllowed(owner,'full','dfl',full)).toBe(true)
 for(const [id,mode,context,settings] of [[owner,'full','personal',full],[owner,'personal_only','dfl',full],[owner,null,'dfl',full],['owner-b','full','dfl',full],[owner,'full','dfl',null],[owner,'full','dfl',{user_id:owner,app_mode:'personal_only'}]] as const){
  expect(businessContextAllowed(id,mode,context,settings)).toBe(false)
  expect(availableMoreShortcuts(false,true).some(x=>x.id==='commercial'||x.id==='mei')).toBe(false)
 }
})
test('fixed menus, fiscal preferences and nested commercial routes share the context policy',()=>{
 const read=(path:string)=>fs.readFileSync(path,'utf8')
 expect(read('src/app/(app)/more/page.tsx')).toContain('{businessShortcuts && (<MenuItem iconName="store" label="Gestão comercial"')
 expect(read('src/components/NotificationPreferencesCard.tsx')).toContain('{fiscalAllowed && <button')
 const layout=read('src/app/(app)/commercial/layout.tsx')
 expect(layout).toContain('if(businessContextAllowed(user?.id,appMode,effectiveContext,settings)) return <>{children}</>')
})
