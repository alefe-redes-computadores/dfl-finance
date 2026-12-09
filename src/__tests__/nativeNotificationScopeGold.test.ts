import { resolveNativeNotificationAction } from '@/lib/nativeNotificationScope'
import { defaultTaxProfile, eligibleCommercialMeiProfiles } from '@/lib/meiObligations'

describe('FIN-N01 / AD01 — ownership and fiscal applicability', () => {
  const extra = { managedBy: 'dfl-finance', ownerId: 'synthetic-a', context: 'personal' }
  test('same owner restores exact context and known route', () => {
    expect(resolveNativeNotificationAction(extra, 'synthetic-a', '/transactions/details?id=record-1')).toEqual({ route: '/transactions/details?id=record-1', context: 'personal' })
  })
  test('foreign owner and unexpected local routes are rejected', () => {
    expect(resolveNativeNotificationAction(extra, 'synthetic-b', '/transactions/details?id=record-1')).toBeNull()
    expect(resolveNativeNotificationAction(extra, 'synthetic-a', '/settings')).toBeNull()
    expect(resolveNativeNotificationAction(extra, 'synthetic-a', '/transactions/details?id=x&other=y')).toBeNull()
  })
  test('legacy without ownership opens only safe central', () => {
    expect(resolveNativeNotificationAction({ managedBy: 'dfl-finance' }, 'synthetic-a', '/transactions/details?id=old')).toEqual({ route: '/notifications', context: null })
  })
  test('fiscal profiles require owner, real organization identity, confirmed regime and competence', () => {
    const id = '00000000-0000-4000-8000-000000000001'
    const org = { id, owner_id: 'synthetic-a', tax_id: '11.222.333/0001-81' }
    const mei = { ...defaultTaxProfile(), regime: 'mei', startCompetence: '2026-11' }
    expect(eligibleCommercialMeiProfiles({ [id]: mei }, [org], 'synthetic-a')).toHaveLength(1)
    expect(eligibleCommercialMeiProfiles({ [id]: mei }, [], 'synthetic-a')).toEqual([])
    expect(eligibleCommercialMeiProfiles({ [id]: mei }, [org], 'synthetic-b')).toEqual([])
    expect(eligibleCommercialMeiProfiles({ [id]: mei }, [{ ...org, tax_id: null }], 'synthetic-a')).toEqual([])
    expect(eligibleCommercialMeiProfiles({ [id]: { ...mei, regime: 'simples' } }, [org], 'synthetic-a')).toEqual([])
    expect(eligibleCommercialMeiProfiles({ [id]: { ...mei, startCompetence: '' } }, [org], 'synthetic-a')).toEqual([])
  })
})

 test('group preserves exact member identities and context on action and replay', () => {
  const extra = { managedBy: 'dfl-finance', ownerId: 'synthetic-a', context: 'personal', memberKeys: ['invoice:a','transaction:b','invoice:a','bad:evil'] }
  const result = resolveNativeNotificationAction(extra,'synthetic-a','/notifications')
  expect(result?.route).toContain('members=')
  expect(result?.context).toBe('personal')
  expect(resolveNativeNotificationAction({...extra, context:'dfl'},'synthetic-a',result!.route)).toBeNull()
  expect(resolveNativeNotificationAction(extra,'synthetic-b','/notifications')).toBeNull()
  expect(resolveNativeNotificationAction(extra,'synthetic-a',result!.route)).toEqual(result)
 })
