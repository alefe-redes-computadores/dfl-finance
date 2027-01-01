import { matchStatementToLedger, parseStatementText } from '@/lib/bankConciliationMatcher'
import {
  initialCertimMemory,
  rememberCertimTurn,
  resolveCertimFollowUp,
} from '@/lib/certimConversation'
import {
  reopenNotificationEntry,
  resolveLifecycleState,
  resolveNotificationEntry,
  snoozeNotificationEntry,
} from '@/lib/notificationLifecycle'
import { collectUnifiedSignals } from '@/lib/unifiedIntelligenceSignals'

describe('Guardian Absolute Contract Completion (FIN-04, FIN-18, FIN-19, FIN-20)', () => {
  test('FIN-04: Certim resolves implicit follow-ups using session memory strictly within context', () => {
    let mem = initialCertimMemory('dfl')
    mem = rememberCertimTurn(mem, 'quanto gastei este mês', 'dfl')
    const prev = resolveCertimFollowUp(mem, 'e no mês passado?', 'dfl')
    expect(prev?.rewrittenQuery).toBe('quanto gastei mês passado')

    const inc = resolveCertimFollowUp(prev!.memory, 'e as receitas?', 'dfl')
    expect(inc?.rewrittenQuery).toBe('quanto recebi mês passado')

    // Context isolation: memory from dfl must not bleed into personal
    expect(resolveCertimFollowUp(mem, 'e no mês passado?', 'personal')).toBeNull()
  })

  test('FIN-18: statement matcher classifies exact, near-date, and unmatched deterministically', () => {
    const stmt = parseStatementText(
      '2026-12-24;Fornecedor Teste;-123,45\n2026-12-25;PIX Recebido;500,11\n2026-12-26;Despesa Sem Par;-77,00'
    )
    expect(stmt).toHaveLength(3)
    const matches = matchStatementToLedger(stmt, [
      { id: 'tx1', date: '2026-12-24', description: 'Fornecedor Teste', amount: 123.45, type: 'expense' },
      { id: 'tx2', date: '2026-12-26', description: 'Venda cliente', amount: 500.11, type: 'income' },
    ])
    expect(matches[0].kind).toBe('exact')
    expect(matches[1].kind).toBe('same_amount_near_date')
    expect(matches[1].daysDifference).toBe(1)
    expect(matches[2].kind).toBe('unmatched')
  })

  test('FIN-19: notification lifecycle distinguishes snoozed, resolved, auto-resurface, and reopen', () => {
    const now = Date.parse('2026-12-25T12:00:00Z')
    let map = snoozeNotificationEntry({}, 'n1', 24, now)
    expect(resolveLifecycleState(map.n1, now + 3_600_000)).toBe('snoozed')
    expect(resolveLifecycleState(map.n1, now + 25 * 3_600_000)).toBe('active')

    map = resolveNotificationEntry(map, 'n2', now)
    expect(resolveLifecycleState(map.n2, now)).toBe('resolved')

    map = reopenNotificationEntry(map, 'n2')
    expect(resolveLifecycleState(map.n2, now)).toBe('active')
  })

  test('FIN-20: unified signal authority detects sync errors, closed invoices, review count, and overdue receivables', () => {
    const signals = collectUnifiedSignals({
      context: 'dfl',
      todayIso: '2026-12-25',
      sync: { pendingCount: 15, lastSyncError: 'RPC ausente' },
      cards: [{ id: 'c1', name: 'Cartão PJ', context: 'dfl' }],
      invoices: [
        {
          id: 'inv1',
          context: 'dfl',
          credit_card_id: 'c1',
          due_date: '2026-12-28',
          total_amount: 3359.5,
          paid_amount: 0,
          status: 'closed',
        },
      ],
      pendingReviewCount: 2,
      debts: [
        {
          id: 'd1',
          context: 'dfl',
          person_name: 'Cliente X',
          total_amount: 200,
          paid_amount: 50,
          due_date: '2026-12-20',
          status: 'partial',
        },
      ],
    })
    expect(signals.map((s) => s.category)).toEqual(['sync', 'invoice', 'receivable', 'review'])
    expect(signals[0].severity).toBe('critical')
    expect(signals[1].title).toContain('3.359,50')
    expect(signals[2].title).toContain('150,00')
  })
})
