import {assistantPreferencePatch} from '@/lib/assistantPreferenceDraft'
import {DEFAULT_USER_PREFERENCES} from '@/lib/userSettings'
test('assistant draft preserves concurrently changed notification and appearance settings',()=>{
 const current={...DEFAULT_USER_PREFERENCES,notification_privacy:'contextual' as const,hide_overview_values:true,push_notifications:true}
 const edits={ai_enabled:true,notification_privacy:'private',hide_overview_values:false,push_notifications:false} as any
 expect(assistantPreferencePatch(current,edits)).toEqual({ai_enabled:true})
})
test('unchanged values and unauthenticated baselines cannot produce a patch',()=>{
 // FIN-09: ai_enabled now defaults to false (explicit consent required for Gemini).
 expect(assistantPreferencePatch(DEFAULT_USER_PREFERENCES,{ai_enabled:false})).toEqual({})
 expect(assistantPreferencePatch(undefined,{ai_enabled:true})).toEqual({})
})
