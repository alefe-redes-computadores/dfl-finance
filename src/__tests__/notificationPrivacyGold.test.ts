import { financialNotificationContent, normalizeNotificationPrivacy, normalizeNotificationLockscreen, transactionReminderTitle, exampleNotificationContent } from '@/lib/notificationPrivacy'
const candidate = { category: 'invoices' as const, title: 'Fatura Banco Sintético', body: 'R$ 482,90 em aberto', dueDate: '2026-12-10' }
const occurrence = { leadDays: 1, overdue: false }
describe('FIN-N01/N04 — privacy content', () => {
  test.each([undefined, null, '', 'invalid', 'private'])('unknown or discreet %s is private', value => {
    expect(normalizeNotificationPrivacy(value)).toBe('private')
    expect(JSON.stringify(financialNotificationContent(value, candidate, occurrence))).not.toMatch(/Banco|482|10\/12/)
  })
  test('contextual reveals category and date, never the sensitive title or body', () => {
    const result = financialNotificationContent('contextual', candidate, occurrence)
    expect(result.title).toContain('Fatura')
    expect(result.body).toContain('10/12/2026')
    expect(JSON.stringify(result)).not.toMatch(/Banco|482/)
  })
  test('full uses authorized real content and date', () => {
    const result = financialNotificationContent('full', candidate, occurrence)
    expect(result.title).toContain('Banco Sintético')
    expect(result.body).toContain('R$ 482,90')
    expect(result.body).toContain('10/12/2026')
  })
  test('lockscreen never becomes public implicitly', () => {
    expect(normalizeNotificationLockscreen(undefined)).toBe('private')
    expect(normalizeNotificationLockscreen('full')).toBe('private')
    expect(normalizeNotificationLockscreen('public')).toBe('public')
  })
  test('tax deadline remains estimated', () => {
    const result = financialNotificationContent('contextual', { ...candidate, category: 'taxes' }, occurrence)
    expect(result.title).toContain('guia oficial')
    expect(result.body).toContain('Data estimada')
  })
})

test('detailed transaction contains the record identity, while private and contextual never reveal it', () => {
  const title = transactionReminderTitle('expense', '  Hospedagem sintética  ')
  const tx = { category:'transactions' as const, title, body:'R$ 31,29', dueDate:'2026-12-10' }
  expect(financialNotificationContent('full',tx,occurrence).title).toContain('Hospedagem sintética')
  for(const mode of ['private','contextual']) expect(JSON.stringify(financialNotificationContent(mode,tx,occurrence))).not.toMatch(/Hospedagem|31,29/)
  expect(transactionReminderTitle('income','')).toBe('Receita prevista')
})
test('synthetic preview and device test use the same policy and civil date', () => {
  const date = new Date(2026,11,10,12)
  expect(exampleNotificationContent('full',date)).toMatchObject({title:expect.stringContaining('Fatura de exemplo'),body:expect.stringContaining('10/12/2026')})
  expect(JSON.stringify(exampleNotificationContent('private',date))).not.toMatch(/482|10\/12/)
  expect(JSON.stringify(exampleNotificationContent('contextual',date))).not.toContain('482')
})
