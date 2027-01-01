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

  test('FIN-26: legacy contact type client maps to canonical customer', () => {
    const { getContactRelationshipType } = require('@/lib/contactOperations')
    expect(getContactRelationshipType({ type: 'client' })).toBe('customer')
    expect(getContactRelationshipType({ type: 'supplier' })).toBe('supplier')
  })

  test('FIN-04: Certim supports context-switch follow-ups and navigation intents', () => {
    const { rememberCertimTurn, resolveCertimFollowUp, resolveCertimNavigationIntent, initialCertimMemory } = require('@/lib/certimConversation')
    const mem = rememberCertimTurn(initialCertimMemory('personal'), 'quanto gastei este mês', 'personal')
    const switched = resolveCertimFollowUp(mem, 'e só Empresa?', 'personal')
    expect(switched?.targetContext).toBe('dfl')
    expect(switched?.rewrittenQuery).toContain('quanto gastei')
    expect(resolveCertimNavigationIntent('abrir cartões')).toEqual({ href: '/cards', label: 'Abrir Cartões' })
    expect(resolveCertimNavigationIntent('abrir diagnóstico')).toEqual({ href: '/data-safety', label: 'Abrir Diagnóstico' })
  })

  test('FIN-27 / FIN-30: Updates displays HML badge and VoiceOrb uses Certim identity', () => {
    const updates = fs.readFileSync(path.join(process.cwd(), 'src/app/(app)/updates/page.tsx'), 'utf8')
    expect(updates).toContain('<HmlEnvironmentBadge />')
    const orb = fs.readFileSync(path.join(process.cwd(), 'src/components/FinanceVoiceOrb.tsx'), 'utf8')
    expect(orb).toContain('aria-label="Falar com Certim"')
  })

  test('FIN-04 integration: /search wires resolveCertimNavigationIntent and followUp.targetContext', () => {
    const searchSrc = fs.readFileSync(path.join(process.cwd(), 'src/app/(app)/search/page.tsx'), 'utf8')
    expect(searchSrc).toContain('resolveCertimNavigationIntent(trimmedQuery)')
    expect(searchSrc).toContain('followUp?.targetContext')
    expect(searchSrc).toContain('setContext(followUp.targetContext!)')
  })

  test('FIN-01 Delta 12: sanitizeRemotePayload derives subscriptions.due_day instead of sending null', () => {
    const { sanitizeRemotePayload } = require('@/lib/remoteSyncPayload')
    const withDate = sanitizeRemotePayload(
      { name: 'Test', due_day: null, next_due_date: '2027-01-15' },
      'sub-1',
      'user-1',
      'subscriptions'
    )
    expect(withDate.due_day).toBe(15)
    const noDate = sanitizeRemotePayload(
      { name: 'Test', due_day: null, next_due_date: null },
      'sub-2',
      'user-1',
      'subscriptions'
    )
    expect('due_day' in noDate).toBe(false)
  })

  test('FIN-34: debts/details only displays Quitado when isPaid is true', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/app/(app)/debts/details/page.tsx'), 'utf8')
    expect(src).toContain('Em aberto · sem vencimento')
    expect(src).toContain(': isPaid ?')
  })

  test('FIN-35: goals/details supports virtual deposit and withdraw with affects_balance false and excludes both from revenue/expense', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/app/(app)/goals/details/page.tsx'), 'utf8')
    expect(src).toContain("setContribMode('withdraw')")
    expect(src).toContain('affects_balance: false')
    expect(src).toContain("type: isWithdraw ? 'expense' : 'income'")
    const { isRealizedFinancialTransaction } = require('@/lib/financialMetrics')
    expect(isRealizedFinancialTransaction({ type: 'income', status: 'done', goal_id: 'g-1', amount: 100 })).toBe(false)
    expect(isRealizedFinancialTransaction({ type: 'expense', status: 'done', goal_id: 'g-1', amount: 40 })).toBe(false)
  })
})
