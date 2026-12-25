import fs from 'node:fs'
import path from 'node:path'
import { syncFailurePresentation } from '@/lib/syncSafetyPresentation'
import { validDefaultAccountId } from '@/lib/defaultAccount'

describe('FIN-01 P0 / FIN-22 / FIN-25 / defaultAccount regression guards', () => {
  test('syncFailurePresentation exposes DFL_UNKNOWN_COLUMN table and column without masking', () => {
    const res = syncFailurePresentation('DFL_UNKNOWN_COLUMN:categories/is_archived')
    expect(res?.kind).toBe('backend')
    expect(res?.message).toContain('categories/is_archived')
  })

  test('validDefaultAccountId rejects pending or error unconfirmed accounts', () => {
    const settings = { preferences: { default_accounts: { dfl: 'acc-1', personal: '' } } } as any
    expect(validDefaultAccountId(settings, 'dfl', [{ id: 'acc-1', context: 'dfl', sync_status: 'pending' }])).toBe('')
    expect(validDefaultAccountId(settings, 'dfl', [{ id: 'acc-1', context: 'dfl', sync_status: 'error' }])).toBe('')
    expect(validDefaultAccountId(settings, 'dfl', [{ id: 'acc-1', context: 'dfl', sync_status: 'synced' }])).toBe('acc-1')
    expect(validDefaultAccountId(settings, 'dfl', [{ id: 'acc-1', context: 'dfl' }])).toBe('acc-1')
  })

  test('FIN-25: goals/page.tsx declares parseGoalCivilDate before goalsWithProgress useMemo', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/app/(app)/goals/page.tsx'), 'utf8')
    const defIdx = src.indexOf('function parseGoalCivilDate')
    const useIdx = src.indexOf('parseGoalCivilDate(goal.deadline)')
    expect(defIdx).toBeGreaterThan(-1)
    expect(useIdx).toBeGreaterThan(defIdx)
  })

  test('FIN-22: PageHeader renders HmlEnvironmentBadge across all header variants', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/components/PageHeader.tsx'), 'utf8')
    expect(src).toContain('<HmlEnvironmentBadge')
    expect(src).not.toContain("variant === 'home' || variant === 'destination'")
  })

  test('FIN-29: Home uses canonical transfer_direction instead of substring de heuristic', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/app/(app)/home/page.tsx'), 'utf8')
    expect(src).toContain('tx.transfer_direction === "in"')
    expect(src).not.toContain('includes("de") ? "+" : "-"')
  })

  test('FIN-24: Accounts list displays explicit Pendente badge for unconfirmed accounts', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/app/(app)/accounts/page.tsx'), 'utf8')
    expect(src).toContain("account.sync_status === 'pending'")
    expect(src).toContain("'Pendente'")
  })
})
