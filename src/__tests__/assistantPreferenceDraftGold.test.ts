import {assistantPreferencePatch} from '@/lib/assistantPreferenceDraft'
import {DEFAULT_USER_PREFERENCES} from '@/lib/userSettings'
test('assistant draft preserves concurrently changed notification and appearance settings',()=>{
 const current={...DEFAULT_USER_PREFERENCES,notification_privacy:'contextual' as const,hide_overview_values:true,push_notifications:true}
 const edits={ai_enabled:false,notification_privacy:'private',hide_overview_values:false,push_notifications:false} as any
 expect(assistantPreferencePatch(current,edits)).toEqual({ai_enabled:false})
})
test('unchanged values and unauthenticated baselines cannot produce a patch',()=>{
 expect(assistantPreferencePatch(DEFAULT_USER_PREFERENCES,{ai_enabled:true})).toEqual({})
 expect(assistantPreferencePatch(undefined,{ai_enabled:false})).toEqual({})
})
