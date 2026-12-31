import { resolveCertimSemanticTurn } from '@/lib/financialReadOnlyQuestions'
import { syncSafetyStatus } from '@/lib/syncSafetyPresentation'
import { getSyncBadgePresentation } from '@/lib/syncBadgePresentation'

const REF = new Date(2026, 11, 30, 12, 0, 0) // 30/12/2026

describe('R33 HOLD Closure — média/ticket, sync status consistency, build SHA', () => {
  test('G05: média and ticket médio compute exact integer-cent average (NOT total) and avoid false zero on empty base', () => {
    const categories = [{ id: 'cat-op', name: 'Operacional', context: 'dfl' as const }]
    const accounts = [{ id: 'a-pj', name: 'Conta PJ', context: 'dfl' as const, balance: 20000, is_archived: false }]
    const transactions = [
      { id: 'e1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-05', amount: 100.00, category_id: 'cat-op', account_id: 'a-pj', description: 'A' },
      { id: 'e2', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-06', amount: 200.00, category_id: 'cat-op', account_id: 'a-pj', description: 'B' },
      { id: 'e3', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, date: '2026-12-07', amount: 300.00, category_id: 'cat-op', account_id: 'a-pj', description: 'C' },
      { id: 'i1', context: 'dfl', type: 'income', status: 'done', affects_balance: true, date: '2026-12-10', amount: 500.00, category_id: 'cat-op', account_id: 'a-pj', description: 'V1' },
      { id: 'i2', context: 'dfl', type: 'income', status: 'done', affects_balance: true, date: '2026-12-11', amount: 1000.00, category_id: 'cat-op', account_id: 'a-pj', description: 'V2' },
    ]
    const params = { context: 'dfl' as const, transactions, categories, accounts, reference: REF }

    // Expenses average: (100 + 200 + 300) / 3 = R$ 200,00 (total R$ 600,00)
    const expAvg = resolveCertimSemanticTurn('qual a média das despesas em dezembro de 2026?', [], params)
    const expText = [expAvg.localFallback?.title, ...(expAvg.localFallback?.lines || [])].join('\n')
    expect(expAvg.localFallback?.title).toContain('Média de despesas')
    expect(expText).toContain('Média / ticket médio')
    expect(expText).toContain('200,00')
    expect(expText).toContain('600,00')
    expect((expAvg.localFallback?.sourceItems || []).map(i => i.id).sort()).toEqual(['e1', 'e2', 'e3'])

    // Income ticket médio: (500 + 1000) / 2 = R$ 750,00 (total R$ 1.500,00)
    const incAvg = resolveCertimSemanticTurn('qual o ticket médio das receitas em dezembro de 2026?', [], params)
    const incText = [incAvg.localFallback?.title, ...(incAvg.localFallback?.lines || [])].join('\n')
    expect(incAvg.localFallback?.title).toContain('Média de receitas')
    expect(incText).toContain('750,00')
    expect(incText).toContain('1.500,00')
    expect((incAvg.localFallback?.sourceItems || []).map(i => i.id).sort()).toEqual(['i1', 'i2'])

    // Empty period -> NO false zero average
    const emptyAvg = resolveCertimSemanticTurn('qual a média das despesas em novembro de 2026?', [], params)
    const emptyText = (emptyAvg.localFallback?.lines || []).join('\n')
    expect(emptyText).toContain('não há base para calcular a média')
    expect(emptyText).not.toContain('R$ 0,00')
  })

  test('sync status consistency: conversational review items do NOT contradict Home as pending financial writes', () => {
    const safetyReviewOnly = syncSafetyStatus({
      online: true,
      pending: 2,
      reviewRequired: 2,
      hasOutbox: false,
      lastSuccess: '2026-12-30T20:00:00.000Z',
      lastError: null,
      pendingVerified: true,
    })
    expect(safetyReviewOnly.kind).toBe('legacy')
    expect(safetyReviewOnly.message).toContain('2 item(ns) de conversa')
    expect(safetyReviewOnly.message).toContain('Nenhum lançamento financeiro pendente')

    const badgeReviewOnly = getSyncBadgePresentation({
      isOnline: true,
      isSyncing: false,
      pendingCount: 2,
      reviewRequiredCount: 2,
      hasFinancialOutbox: false,
      lastSuccessfulSyncAt: '2026-12-30T20:00:00.000Z',
      lastSyncError: null,
    })
    expect(badgeReviewOnly.kind).toBe('error')
    expect(badgeReviewOnly.detail).toContain('Nenhum lançamento financeiro pendente')

    const safetyMixed = syncSafetyStatus({
      online: true,
      pending: 3,
      reviewRequired: 2,
      hasOutbox: false,
      lastSuccess: '2026-12-30T20:00:00.000Z',
      lastError: null,
      pendingVerified: true,
    })
    expect(safetyMixed.kind).toBe('pending')
    expect(safetyMixed.message).toContain('1 alteração(ões) aguardando confirmação remota')
    expect(safetyMixed.message).toContain('2 de conversa em revisão')
  })
})
