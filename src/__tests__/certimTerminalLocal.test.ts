import { answerFinancialReadOnlyQuestion, expandCertimContinuation, replayCertimContinuation, interpretFinancialReadOnlyQuestion, solveCertimLocalFallback } from '@/lib/financialReadOnlyQuestions'

const reference = new Date(2026, 11, 27, 12)
const context = 'dfl' as const
const categories = [{ id: 'c', name: 'Fornecedores' }]
const transactions = [
  { id: 'a', context, type: 'expense', credit_card_id: 'card', status: 'pending', category_id: 'c', amount: 150, date: '2026-12-10' },
  { id: 'b', context, type: 'expense', status: 'done', category_id: 'c', amount: 70, date: '2026-11-10' },
  { id: 'c', context: 'personal', type: 'expense', status: 'done', category_id: 'c', amount: 1000, date: '2026-12-10' },
]
const params = { context, categories, transactions, reference, accounts: [{ context, balance: 250, name: 'Conta' }] }

it('labels pending-card category totals by competence, not payment', () => {
  const answer = solveCertimLocalFallback('quanto gastei com Fornecedores em dezembro?', params)
  expect(answer?.lines.join(' ')).toContain('Total por competência')
  expect(answer?.lines.join(' ')).toContain('150,00')
  expect(answer?.lines.join(' ')).not.toContain('1.000,00')
  const ranking = answerFinancialReadOnlyQuestion(interpretFinancialReadOnlyQuestion('gastos por categoria', reference)!, transactions, categories, context, reference)
  expect(ranking.pendingCardCount).toBe(1)
  expect(ranking.detail).toContain('competência')
})

it('answers distinct clauses and preserves explicitly different periods', () => {
  const answer = solveCertimLocalFallback('quanto gastei com Fornecedores em novembro e qual meu saldo?', params)
  expect(answer?.lines.join(' ')).toContain('70,00')
  expect(answer?.lines.join(' ')).toContain('250,00')
})

it('inherits a metric, not prior values, for a follow-up in the same conversation', () => {
  const query = expandCertimContinuation('e em novembro?', 'quanto gastei com Fornecedores em dezembro?', reference)
  const result = solveCertimLocalFallback(query, params)
  expect(result?.lines.join(' ')).toContain('70,00')
  expect(result?.lines.join(' ')).not.toContain('150,00')
})

it('does not crash for unknown named categories in free-form questions', () => {
  expect(solveCertimLocalFallback('me diga quanto gastei com categoria inexistente em dezembro', params)?.title).toMatch(/não encontrada/)
})

it('replays successive followups from the scoped conversation instead of losing their metric', () => {
  const query = replayCertimContinuation('e as receitas?', ['quanto gastei com Fornecedores em dezembro?', 'e em novembro?'], reference)
  expect(query).toBe('quanto recebi em 11/2026')
})
