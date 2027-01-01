if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = (value: any) => (value === undefined ? value : JSON.parse(JSON.stringify(value)))
}
import 'fake-indexeddb/auto'
import { db } from '@/lib/db'
import { supabase } from '@/lib/supabase'
import {
  pushAtomicFinancialBatch,
  isReviewRequiredError,
} from '@/lib/atomicFinancialSync'
import {
  answerFinancialReadOnlyQuestion,
  interpretFinancialReadOnlyQuestion,
} from '@/lib/financialReadOnlyQuestions'

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: jest.fn(),
  },
}))

const USER_ID = '5a9acbe1-6699-439b-9465-82184f95ae5f'

describe('GOLD-F11 resilient sync behavioral proof (real Dexie)', () => {
  beforeEach(async () => {
    jest.clearAllMocks()
    await db.syncQueue.clear()
    await db.financialOutbox.clear()
    await db.transactions.clear()
    await db.chat_history.clear()
  })

  it('quarantines legacy invalid chat_history deletes while committing valid chat and independent financial writes with ACK', async () => {
    const now = '2026-12-27T10:00:00.000Z'
    const committedVersion = '2026-12-27T10:00:01.000Z'

    // 2 legacy invalid chat_history deletes (missing user_id — exact Muse root cause)
    await db.syncQueue.add({
      id: 'q-bad-1',
      user_id: USER_ID,
      table: 'chat_history',
      operation: 'delete',
      record_id: 'legacy-chat-1',
      data: { id: 'legacy-chat-1' },
      attempts: 1,
      revision: 0,
      created_at: now,
    } as any)
    await db.syncQueue.add({
      id: 'q-bad-2',
      user_id: USER_ID,
      table: 'chat_history',
      operation: 'delete',
      record_id: 'legacy-chat-2',
      data: { id: 'legacy-chat-2' },
      attempts: 1,
      revision: 0,
      created_at: now,
    } as any)

    // 3rd item: valid chat_history create
    await db.chat_history.add({
      id: 'chat-valid-3',
      user_id: USER_ID,
      session_id: 'sess-1',
      role: 'user',
      content: 'quanto gastei com fornecedores?',
      created_at: now,
      sync_status: 'pending',
    } as any)
    await db.syncQueue.add({
      id: 'q-chat-3',
      user_id: USER_ID,
      table: 'chat_history',
      operation: 'create',
      record_id: 'chat-valid-3',
      data: { id: 'chat-valid-3', user_id: USER_ID },
      attempts: 0,
      revision: 0,
      created_at: now,
    } as any)

    // Independent valid financial transaction create
    await db.transactions.add({
      id: 'tx-valid-1',
      user_id: USER_ID,
      context: 'dfl',
      type: 'expense',
      amount: 123.45,
      description: 'Compra Fornecedor Teste',
      date: '2026-12-27',
      status: 'done',
      affects_balance: true,
      created_at: now,
      updated_at: now,
      sync_status: 'pending',
    } as any)
    await db.syncQueue.add({
      id: 'q-tx-1',
      user_id: USER_ID,
      table: 'transactions',
      operation: 'create',
      record_id: 'tx-valid-1',
      data: { id: 'tx-valid-1', user_id: USER_ID },
      attempts: 0,
      revision: 0,
      created_at: now,
    } as any)

    ;(supabase.rpc as jest.Mock).mockImplementation(async (_fn: string, args: any) => ({
      data: {
        batch_id: args.p_batch_id,
        status: 'committed',
        versions: {
          'chat_history/chat-valid-3': committedVersion,
          'transactions/tx-valid-1': committedVersion,
        },
        accounts: {},
      },
      error: null,
    }))

    const remainingFailures = await pushAtomicFinancialBatch(USER_ID, true, () => true)
    expect(remainingFailures).toBe(2)
    expect(supabase.rpc).toHaveBeenCalledTimes(1)

    // Valid transaction & valid chat received ACK and drained from syncQueue
    const remainingQueue = await db.syncQueue.where('user_id').equals(USER_ID).toArray()
    expect(remainingQueue.map((item) => item.id).sort()).toEqual(['q-bad-1', 'q-bad-2'])
    for (const bad of remainingQueue) {
      expect(isReviewRequiredError(bad.last_error)).toBe(true)
    }

    const syncedTx = await db.transactions.get('tx-valid-1')
    expect(syncedTx?.sync_status).toBe('synced')
    const syncedChat = await db.chat_history.get('chat-valid-3')
    expect(syncedChat?.sync_status).toBe('synced')

    // Re-running with only quarantined conversational items makes zero unnecessary RPC calls
    const secondRun = await pushAtomicFinancialBatch(USER_ID, false, () => true)
    expect(secondRun).toBe(0)
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
  })

  it('fails closed when a financial delete lacks a valid owner (never silently skips financial records)', async () => {
    await db.syncQueue.add({
      id: 'q-fin-bad',
      user_id: USER_ID,
      table: 'transactions',
      operation: 'delete',
      record_id: 'tx-missing-owner',
      data: { id: 'tx-missing-owner' },
      attempts: 0,
      revision: 0,
      created_at: '2026-12-27T10:00:00.000Z',
    } as any)

    const failures = await pushAtomicFinancialBatch(USER_ID, true, () => true)
    expect(failures).toBe(1)
    expect(supabase.rpc).not.toHaveBeenCalled()
    const preserved = await db.syncQueue.get('q-fin-bad')
    expect(preserved).toBeTruthy()
    expect(preserved?.last_error).toMatch(/proprietário válido/i)
  })

  it('GF02/GOLD-F10: answers dynamic categories with traceable source items and strict context isolation', () => {
    const refDate = new Date(2026, 11, 27, 12)
    const cats = [
      { id: 'c-sup', name: 'Fornecedores' },
      { id: 'c-health', name: 'Saúde' },
      { id: 'c-rent', name: 'Aluguel' },
    ]
    const txs = [
      { id: 't1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, category_id: 'c-sup', description: 'Distribuidora Alfa', amount: 850.25, date: '2026-12-05' },
      { id: 't2', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, category_id: 'c-sup', description: 'Atacado Beta', amount: 149.75, date: '2026-12-11' },
      { id: 't3', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, category_id: 'c-rent', description: 'Galpão Loja', amount: 1200, date: '2026-12-01' },
      { id: 't4', context: 'personal', type: 'expense', status: 'done', affects_balance: true, category_id: 'c-health', description: 'Farmácia', amount: 95.5, date: '2026-12-15' },
    ]

    const qSup = interpretFinancialReadOnlyQuestion('gastos com fornecedores este mês', refDate)
    const aSup = answerFinancialReadOnlyQuestion(qSup!, txs as any, cats, 'dfl', refDate)
    expect(aSup.state).toBe('ready')
    expect(aSup.expense).toBe(1000)
    expect(aSup.items?.length).toBe(2)
    expect(aSup.items?.map((i) => i.description)).toEqual(['Distribuidora Alfa', 'Atacado Beta'])

    // Personal category MUST NOT leak into dfl context
    const qHealth = interpretFinancialReadOnlyQuestion('despesas de saude', refDate)
    const aHealthInDfl = answerFinancialReadOnlyQuestion(qHealth!, txs as any, cats, 'dfl', refDate)
    expect(aHealthInDfl.state).toBe('no-data')
    const aHealthInPersonal = answerFinancialReadOnlyQuestion(qHealth!, txs as any, cats, 'personal', refDate)
    expect(aHealthInPersonal.state).toBe('ready')
    expect(aHealthInPersonal.expense).toBe(95.5)

    // Linear projection methodology
    const qProj = interpretFinancialReadOnlyQuestion('como vai fechar o mês?', refDate)
    const aProj = answerFinancialReadOnlyQuestion(qProj!, txs as any, cats, 'dfl', refDate)
    expect(aProj.state).toBe('ready')
    expect(aProj.detail).toMatch(/Estimativa linear/i)
    expect(aProj.items?.length).toBe(3)
  })

  it('GF13: solveCertimLocalFallback answers balance, missing category, and free-form projection locally without Gemini', () => {
    const { solveCertimLocalFallback } = require('@/lib/financialReadOnlyQuestions')
    const refDate = new Date(2026, 11, 27, 12)
    const params = {
      context: 'dfl' as const,
      transactions: [
        { id: 't1', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, category_id: 'c-sup', description: 'Atacado', amount: 270, date: '2026-12-10' },
      ],
      categories: [{ id: 'c-sup', name: 'Fornecedores' }],
      accounts: [
        { id: 'a1', name: 'PJ Principal', context: 'dfl', balance: 1000.5, is_archived: false },
        { id: 'a2', name: 'Pessoal', context: 'personal', balance: 500, is_archived: false },
      ],
      creditCards: [{ id: 'cc1', name: 'PJ Card', context: 'dfl', limit_amount: 5000 }],
      reference: refDate,
    }

    const bal = solveCertimLocalFallback('qual meu saldo agora?', params)
    expect(bal?.lines.join(' ')).toContain('1.000,50')
    expect(bal?.lines.join(' ')).not.toContain('500,00')

    const missing = solveCertimLocalFallback('quanto gastei na categoria PetShop', params)
    expect(missing?.title).toMatch(/não encontrada/i)

    const proj = solveCertimLocalFallback('se continuar nesse ritmo como vou fechar o mês?', params)
    expect(proj?.lines.join(' ')).toMatch(/estimativa/i)
  })

  it('GP-F01/GP-F02: avoids false zero when invoices are unloaded, reuses getCardLimitSnapshot, honors explicit period, and asks clarification on compound intents', () => {
    const { solveCertimLocalFallback } = require('@/lib/financialReadOnlyQuestions')
    const refDate = new Date(2026, 11, 27, 12)
    const baseParams = {
      context: 'dfl' as const,
      transactions: [
        { id: 't-nov', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, category_id: 'c-sup', description: 'Fornecedor Nov', amount: 420.5, date: '2026-11-12' },
        { id: 't-dec', context: 'dfl', type: 'expense', status: 'done', affects_balance: true, category_id: 'c-sup', description: 'Fornecedor Dez', amount: 99, date: '2026-12-10' },
      ],
      categories: [{ id: 'c-sup', name: 'Fornecedores' }],
      accounts: [{ id: 'a1', name: 'PJ Principal', context: 'dfl', balance: 1000, is_archived: false }],
      creditCards: [{ id: 'cc1', name: 'PJ Card', context: 'dfl', limit_amount: 5000, closing_day: 25, due_day: 5 }],
      reference: refDate,
    }

    // GP-F01: unloaded invoices -> honest message, never R$ 0,00
    const unloaded = solveCertimLocalFallback('qual o total da minha fatura?', {
      ...baseParams,
      creditInvoices: undefined,
    })
    expect(unloaded?.lines.join(' ')).toMatch(/ainda não estão carregados/i)
    expect(unloaded?.lines.join(' ')).not.toContain('0,00')

    // GP-F01: loaded unpaid invoice -> uses getCardLimitSnapshot
    const loaded = solveCertimLocalFallback('qual o total da minha fatura?', {
      ...baseParams,
      creditInvoices: [
        { id: 'inv-dec', credit_card_id: 'cc1', closing_date: '2026-12-25', total_amount: 1250.4, paid_amount: 0, status: 'open', due_date: '2026-12-05' },
      ],
    })
    expect(loaded?.lines.join(' ')).toContain('1.250,40')

    // GP-F02: explicit month preserved (November, not December)
    const novCat = solveCertimLocalFallback('quanto gastei com Fornecedores em novembro?', {
      ...baseParams,
      creditInvoices: [],
    })
    expect(novCat?.title).toMatch(/novembro/i)
    expect(novCat?.lines.join(' ')).toContain('420,50')
    expect(novCat?.lines.join(' ')).not.toContain('99,00')

    // GP-F02: compound query asks for clarification instead of picking first keyword
    const compound = solveCertimLocalFallback('qual meu saldo e minha fatura?', {
      ...baseParams,
      creditInvoices: [],
    })
    expect(compound?.title).toMatch(/múltiplos temas/i)
    expect(compound?.lines.join(' ')).toMatch(/Saldo em contas/);
    expect(compound?.lines.join(' ')).toMatch(/Cartões e faturas/)
  })

  it('GP-F03: blocks compound queries partially matched by R430 before interpreter selection', () => {
    const { detectLocalFinancialIntentGuard, interpretFinancialReadOnlyQuestion, solveCertimLocalFallback } = require('@/lib/financialReadOnlyQuestions')
    const refDate = new Date(2026, 11, 27, 12)
    const cats = [{ id: 'c-sup', name: 'Fornecedores' }]
    const cases = [
      'gastos por categoria e projeção do mês',
      'quanto gastei com Fornecedores e qual meu saldo?',
      'quanto recebi em outubro e quanto gastei com Fornecedores?',
    ]
    for (const phrase of cases) {
      const guard = detectLocalFinancialIntentGuard(phrase, cats)
      expect(guard.isCompound).toBe(true)
      expect(interpretFinancialReadOnlyQuestion(phrase, refDate)).toBeNull()
      const fb = solveCertimLocalFallback(phrase, {
        context: 'dfl',
        transactions: [],
        categories: cats,
        accounts: [],
        creditCards: [],
        creditInvoices: [],
        reference: refDate,
      })
      expect(fb?.title).toMatch(/múltiplos temas/i)
    }

    // Single-intent R430 queries MUST remain accepted directly
    expect(interpretFinancialReadOnlyQuestion('quanto gastei com alimentação no mês passado', refDate)?.kind).toBe('category-expense')
    expect(interpretFinancialReadOnlyQuestion('qual a categoria com mais gastos em outubro', refDate)?.kind).toBe('top-category')
    expect(interpretFinancialReadOnlyQuestion('quanto recebi em outubro', refDate)?.kind).toBe('income')
  })

  it('R15-F01/F02/F05: handles card superlatives, future projection semantics, and replaces contradictory sync toasts', () => {
    const { solveCertimLocalFallback } = require('@/lib/financialReadOnlyQuestions')
    const { enqueueFinanceToast } = require('@/lib/toastQueuePolicy')
    const refDate = new Date(2026, 11, 27, 12)

    // R15-F01: card superlative
    const cardRes = solveCertimLocalFallback('qual cartão tem a maior fatura?', {
      context: 'dfl',
      transactions: [],
      categories: [],
      accounts: [{ id: 'a1', name: 'PJ', context: 'dfl', balance: 2000, is_archived: false }],
      creditCards: [
        { id: 'c1', name: 'Card Alpha', context: 'dfl', limit_amount: 5000, closing_day: 25, due_day: 5 },
        { id: 'c2', name: 'Card Beta', context: 'dfl', limit_amount: 8000, closing_day: 25, due_day: 5 },
      ],
      creditInvoices: [
        { id: 'i1', credit_card_id: 'c1', closing_date: '2026-12-25', total_amount: 400, paid_amount: 0, status: 'open', due_date: '2026-12-05' },
        { id: 'i2', credit_card_id: 'c2', closing_date: '2026-12-25', total_amount: 1900, paid_amount: 0, status: 'open', due_date: '2026-12-05' },
      ],
      reference: refDate,
    })
    expect(cardRes?.lines[0]).toMatch(/Destaque \(maior fatura/i)
    expect(cardRes?.lines[0]).toContain('Card Beta')
    expect(cardRes?.lines[0]).toContain('1.900,00')

    // R15-F02: future month (January 2027) MUST NEVER be labeled "encerrado"
    const futureProj = solveCertimLocalFallback('qual a projeção para janeiro de 2027?', {
      context: 'dfl',
      transactions: [
        { id: 'tf', context: 'dfl', type: 'income', status: 'done', affects_balance: true, amount: 500, date: '2027-01-10', description: 'Recebimento' },
      ],
      categories: [],
      accounts: [{ id: 'a1', name: 'PJ', context: 'dfl', balance: 2000, is_archived: false }],
      creditCards: [],
      creditInvoices: [],
      reference: refDate,
    })
    const futureText = `${futureProj?.title} ${futureProj?.lines.join(' ')}`
    expect(futureText).toMatch(/futuro/i)
    expect(futureText).not.toMatch(/período encerrado/i)
    expect(futureText).toContain('2.000,00') // saldo atual
    expect(futureText).toContain('500,00')   // fluxo projetado
    expect(futureText).not.toContain('2.500,00') // competência não pode ser somada ao saldo atual

    // R15-F05: newer sync confirmation replaces older sync error toast
    const afterErr = enqueueFinanceToast([], { id: '1', message: 'Não foi possível confirmar a sincronização.', type: 'error' })
    const afterOk = enqueueFinanceToast(afterErr, { id: '2', message: 'Dados financeiros confirmados.', type: 'success' })
    expect(afterOk).toHaveLength(1)
    expect(afterOk[0].id).toBe('2')
    expect(afterOk[0].type).toBe('success')
  })

  it('R15 recurrence shields: pending card disclosure, isPaid receipt gate (never window.status), and Extrato FAB clearance', () => {
    const fs = require('node:fs')
    const path = require('node:path')
    const refDate = new Date(2026, 11, 27, 12)

    // 1. Pending credit card purchase MUST be disclosed as competência, never pure cash settled
    const qExp = interpretFinancialReadOnlyQuestion('despesas este mês', refDate)
    const ans = answerFinancialReadOnlyQuestion(
      qExp!,
      [{ id: 'cc-p1', context: 'dfl', type: 'expense', status: 'pending', credit_card_id: 'cc1', amount: 300, date: '2026-12-10' }] as any,
      [],
      'dfl',
      refDate
    )
    expect(ans.detail).toMatch(/pendente\(s\) no cartão.*competência/i)

    // 2. Settlement receipt must be based on persisted status, not window.status or unsaved edits
    const detailsSrc = fs.readFileSync(path.join(process.cwd(), 'src/app/(app)/transactions/details/page.tsx'), 'utf8')
    expect(detailsSrc).toContain('data-testid="settlement-receipt-card"')
    expect(detailsSrc).toMatch(/\{isSettlementReceiptRecord\(tx, user\?\.id, effectiveContext\)\s*&&\s*\(\s*<section[^>]*data-testid="settlement-receipt-card"/m)
    expect(detailsSrc).not.toMatch(/\{status\s*===\s*'done'\s*&&/)

    // 3. Extrato MUST keep pb-28 on root (R470) AND add inner list pb-24 above FAB
    const txSrc = fs.readFileSync(path.join(process.cwd(), 'src/app/(app)/transactions/page.tsx'), 'utf8')
    expect(txSrc).toContain('className="space-y-4 pb-24 animate-in fade-in duration-500"')
  })
})
