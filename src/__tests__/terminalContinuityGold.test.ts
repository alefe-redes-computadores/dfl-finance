import { matchStatementToLedger, parseStatementText } from '@/lib/bankConciliationMatcher'
import {
  initialCertimMemory,
  rememberCertimTurn,
  resolveCertimFollowUp,
} from '@/lib/certimConversation'
import { mergeNotificationLifecycle } from '@/lib/notificationLifecycle'

describe('Terminal Continuity GOLD (FIN-04, FIN-18, FIN-19)', () => {
  test('FIN-04: generalized Certim follow-ups handle named months, comparisons, corrections, and reset', () => {
    let mem = initialCertimMemory('dfl')
    mem = rememberCertimTurn(mem, 'quanto gastei este mês', 'dfl')

    const march = resolveCertimFollowUp(mem, 'e em março de 2027?', 'dfl')
    expect(march?.rewrittenQuery).toBe('quanto gastei em marco de 2027')

    const cmp = resolveCertimFollowUp(mem, 'comparar com mês passado', 'dfl')
    expect(cmp?.rewrittenQuery).toBe('comparar despesas este mes com mes passado')

    const fix = resolveCertimFollowUp(mem, 'na verdade receitas', 'dfl')
    expect(fix?.rewrittenQuery).toBe('quanto recebi este mês')

    const reset = resolveCertimFollowUp(mem, 'esquecer conversa', 'dfl')
    expect(reset?.memory.lastMetric).toBeNull()
    expect(reset?.memory.turns).toBe(0)
  })

  test('FIN-18: matcher flags ambiguous tied candidates and duplicate statement lines', () => {
    const stmt = parseStatementText(
      '2026-12-24;PIX Cliente;-100,00\n2026-12-24;PIX Cliente;-100,00'
    )
    const matches = matchStatementToLedger(stmt, [
      { id: 'l1', date: '2026-12-24', description: 'Pagamento A', amount: 100.0, type: 'expense' },
      { id: 'l2', date: '2026-12-24', description: 'Pagamento B', amount: 100.0, type: 'expense' },
    ])
    expect(matches[0].kind).toBe('ambiguous')
    expect(matches[0].candidates.map((c) => c.id)).toEqual(['l1', 'l2'])
    expect(matches[1].isDuplicateStatementLine).toBe(true)
  })

  test('FIN-19: multi-device lifecycle merge keeps latest updatedAt decision', () => {
    const merged = mergeNotificationLifecycle(
      {
        n1: { state: 'snoozed', snoozedUntil: '2026-12-26T12:00:00Z', updatedAt: '2026-12-25T10:00:00Z' },
        n2: { state: 'resolved', snoozedUntil: null, updatedAt: '2026-12-25T12:00:00Z' },
      },
      {
        n1: { state: 'resolved', snoozedUntil: null, updatedAt: '2026-12-25T11:00:00Z' },
        n2: { state: 'snoozed', snoozedUntil: '2026-12-26T12:00:00Z', updatedAt: '2026-12-25T09:00:00Z' },
      }
    )
    expect(merged.n1.state).toBe('resolved')
    expect(merged.n2.state).toBe('resolved')
  })
})
