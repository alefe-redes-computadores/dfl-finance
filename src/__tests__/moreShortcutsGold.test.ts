import { normalizeMoreShortcuts, availableMoreShortcuts } from '@/lib/moreShortcuts'
import { eligibleCommercialMeiProfiles } from '@/lib/meiObligations'
test('preserves default shortcuts, explicit empty selection and safe route identities', () => {
  expect(normalizeMoreShortcuts(undefined)).toEqual(['accounts','assistant','conciliation','settings'])
  expect(normalizeMoreShortcuts([])).toEqual([])
  expect(normalizeMoreShortcuts(['mei','mei','https://external.invalid','accounts'])).toEqual(['mei','accounts'])
})
test('MEI shortcut is unavailable outside authorized and eligible business context', () => {
  expect(availableMoreShortcuts(false,true).some(x=>x.id==='mei')).toBe(false)
  expect(availableMoreShortcuts(true,false).some(x=>x.id==='mei')).toBe(false)
  expect(availableMoreShortcuts(true,true).some(x=>x.id==='mei')).toBe(true)
})
test('declared MEI alone never proves an eligible organization', () => {
  const id='e4bb4011-15f2-4dd9-ace4-0c5e331d0203'
  const profiles={[id]:{regime:'mei',startCompetence:'2026-11'}}
  const row={id,owner_id:'owner',tax_id:'11222333000181'}
  expect(eligibleCommercialMeiProfiles(profiles,[row],'owner')).toHaveLength(1)
  expect(eligibleCommercialMeiProfiles(profiles,[row],'other')).toHaveLength(0)
  expect(eligibleCommercialMeiProfiles(profiles,[{...row,tax_id:null}],'owner')).toHaveLength(0)
  expect(eligibleCommercialMeiProfiles({},[row],'owner')).toHaveLength(0)
})

test('MEI route remains discoverable only for eligible business without altering stored preference', () => {
  const saved = normalizeMoreShortcuts(['mei','accounts'])
  expect(saved).toEqual(['mei','accounts'])
  expect(availableMoreShortcuts(false,false).filter(x=>saved.includes(x.id)).map(x=>x.id)).toEqual(['accounts'])
  expect(availableMoreShortcuts(true,false).filter(x=>saved.includes(x.id)).map(x=>x.id)).toEqual(['accounts'])
  expect(availableMoreShortcuts(true,true).find(x=>x.id==='mei')?.href).toBe('/commercial/mei')
  expect(saved).toEqual(['mei','accounts'])
})
