import type { UserPreferences } from '@/lib/userSettings'
export const ASSISTANT_PREFERENCE_KEYS=['ai_enabled','auto_categorize','weekly_report','monthly_report','email_summary'] as const
export type AssistantPreferenceKey=typeof ASSISTANT_PREFERENCE_KEYS[number]
export type AssistantPreferenceDraft=Partial<Pick<UserPreferences,AssistantPreferenceKey>>
/** Only fields explicitly edited on this surface may be sent to the shared authority. */
export function assistantPreferencePatch(current:UserPreferences|undefined,edits:AssistantPreferenceDraft):AssistantPreferenceDraft{
 const result:AssistantPreferenceDraft={}
 if(!current)return result
 for(const key of ASSISTANT_PREFERENCE_KEYS){const value=edits[key];if(typeof value==='boolean'&&value!==current[key])result[key]=value}
 return result
}
