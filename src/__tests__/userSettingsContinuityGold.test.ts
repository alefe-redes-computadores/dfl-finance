import { cacheUserSettings, DEFAULT_USER_PREFERENCES, flushPendingUserSettings, getCachedUserSettings, loadUserSettings, saveUserSettings } from '@/lib/userSettings'
const mockUpsert = jest.fn()
const mockRead = jest.fn()
jest.mock('@/lib/supabase', () => ({ supabase: { from: () => ({ upsert: (...args: unknown[]) => mockUpsert(...args), select: () => ({eq: () => ({maybeSingle: () => mockRead()})}) }) } }))
const owner='synthetic-prefs'
const pendingKey='dfl_user_settings_pending_'+owner
const seed=()=>cacheUserSettings({ user_id:owner,theme:'dark',app_mode:'full',preferences:{...DEFAULT_USER_PREFERENCES},updated_at:'2026-12-09T10:00:00Z' })
function deferred<T>() {
  let resolve!: (value:T)=>void
  const promise = new Promise<T>(done=>{resolve=done})
  return {promise,resolve}
}
beforeEach(()=>{localStorage.clear();mockRead.mockReset();mockUpsert.mockReset();seed()})
test('older ACK cannot clear newer pending preference; retry preserves latest values',async()=>{
  const first=deferred<{error:null}>()
  mockUpsert.mockReturnValueOnce(first.promise).mockResolvedValueOnce({error:{message:'offline'}})
  const one=saveUserSettings(owner,{preferences:{experience_density:'compact'}})
  const two=saveUserSettings(owner,{preferences:{haptic_enabled:false}})
  first.resolve({error:null})
  expect((await one).synced).toBe(true)
  expect((await two).synced).toBe(false)
  expect(JSON.parse(localStorage.getItem(pendingKey)!).preferences).toMatchObject({experience_density:'compact',haptic_enabled:false})
  mockUpsert.mockResolvedValueOnce({error:null})
  expect((await flushPendingUserSettings(owner))?.synced).toBe(true)
  expect(localStorage.getItem(pendingKey)).toBeNull()
  expect(getCachedUserSettings(owner).preferences).toMatchObject({experience_density:'compact',haptic_enabled:false})
})
test('older read cannot overwrite an edit saved while the remote query was in flight',async()=>{
  const old=getCachedUserSettings(owner)
  const response=deferred<{data:typeof old;error:null}>()
  mockRead.mockReturnValueOnce(response.promise)
  const loading=loadUserSettings(owner)
  await Promise.resolve()
  mockUpsert.mockResolvedValueOnce({error:null})
  await saveUserSettings(owner,{preferences:{reduced_motion:true}})
  response.resolve({data:old,error:null})
  expect((await loading).settings.preferences.reduced_motion).toBe(true)
  expect(getCachedUserSettings(owner).preferences.reduced_motion).toBe(true)
})

test('overview masking persists locally while offline, retries the same preference, and remains owner scoped',async()=>{
 const other='synthetic-other'
 mockUpsert.mockResolvedValueOnce({error:{message:'offline'}})
 const result=await saveUserSettings(owner,{preferences:{hide_overview_values:true}})
 expect(result.synced).toBe(false)
 expect(getCachedUserSettings(owner).preferences.hide_overview_values).toBe(true)
 expect(getCachedUserSettings(other).preferences.hide_overview_values).toBe(false)
 mockUpsert.mockResolvedValueOnce({error:null})
 expect((await flushPendingUserSettings(owner))?.synced).toBe(true)
 expect(mockUpsert.mock.calls[1][0].preferences.hide_overview_values).toBe(true)
 expect(getCachedUserSettings(owner).preferences.hide_overview_values).toBe(true)
 expect(getCachedUserSettings(other).preferences.hide_overview_values).toBe(false)
})

test('custom shortcuts preserve other preferences, explicit empty selection and account isolation', async () => {
  mockUpsert.mockResolvedValue({error:null})
  await saveUserSettings(owner,{preferences:{more_shortcuts:['agenda','mei'], notification_privacy:'full'}})
  expect(getCachedUserSettings(owner).preferences.more_shortcuts).toEqual(['agenda','mei'])
  await saveUserSettings(owner,{preferences:{more_shortcuts:[]}})
  expect(getCachedUserSettings(owner).preferences.more_shortcuts).toEqual([])
  expect(getCachedUserSettings(owner).preferences.notification_privacy).toBe('full')
  expect(getCachedUserSettings('other-shortcuts').preferences.more_shortcuts).toEqual(['accounts','assistant','conciliation','settings'])
})

test('R17 an older remote preferences row cannot unmask a more recent local privacy choice', async()=>{
 const old=getCachedUserSettings(owner)
 mockUpsert.mockResolvedValue({error:null})
 await saveUserSettings(owner,{preferences:{hide_overview_values:true}})
 mockRead.mockResolvedValue({error:null,data:old})
 await loadUserSettings(owner)
 expect(getCachedUserSettings(owner).preferences.hide_overview_values).toBe(true)
})
