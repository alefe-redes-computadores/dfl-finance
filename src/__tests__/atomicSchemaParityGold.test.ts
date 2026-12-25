import fs from 'node:fs'
import path from 'node:path'
import { getCardCycleFinancialSnapshot } from '@/lib/cardOperations'

const INTERFACE_TO_TABLE: Record<string, string> = {
  LocalTransaction: 'transactions',
  LocalAccount: 'accounts',
  LocalCategory: 'categories',
  LocalDebt: 'debts',
  LocalLoan: 'loans',
  LocalFinancing: 'financings',
  LocalSubscription: 'subscriptions',
  LocalTag: 'tags',
  LocalContact: 'contacts',
  LocalBudget: 'budgets',
  LocalGoal: 'goals',
  LocalCreditCard: 'credit_cards',
  LocalCreditInvoice: 'credit_invoices',
  LocalNotification: 'notifications',
  LocalChatMessage: 'chat_history',
  LocalChatSession: 'chat_sessions',
}

const LOCAL_ONLY_KEYS = new Set([
  'sync_status',
  'sync_attempts',
  'last_sync_error',
  '_sync_base',
  '_sync_remote_version',
])

describe('FIN-01 P0 automated 16-table schema parity guard (Dexie ↔ HML)', () => {
  test('every non-local field declared in src/lib/db.ts exists in HML schema snapshot', () => {
    const dbSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/db.ts'), 'utf8')
    const snapshotRaw = fs.readFileSync(
      path.join(process.cwd(), 'supabase/hml/hml_16_tables_columns.json'),
      'utf8'
    )
    const snapshot: Record<string, Array<{ column_name: string }>> = JSON.parse(snapshotRaw)

    const missing: string[] = []
    const regex = /export interface (\w+)\s*\{([^}]+)\}/g
    let match: RegExpExecArray | null
    while ((match = regex.exec(dbSrc)) !== null) {
      const iface = match[1]
      const table = INTERFACE_TO_TABLE[iface]
      if (!table) continue
      const hmlCols = new Set((snapshot[table] || []).map((c) => c.column_name))
      expect(hmlCols.size).toBeGreaterThan(0)

      const body = match[2]
      const fieldRegex = /^\s*(\w+)\??\s*:/gm
      let fMatch: RegExpExecArray | null
      while ((fMatch = fieldRegex.exec(body)) !== null) {
        const col = fMatch[1]
        if (LOCAL_ONLY_KEYS.has(col)) continue
        if (!hmlCols.has(col)) {
          missing.push(`${table}.${col}`)
        }
      }
    }

    expect(missing).toEqual([])
  })
})

describe('FIN-28 persisted closed invoice reconciliation', () => {
  test('getCardCycleFinancialSnapshot includes closed invoice balance when transactions are unlinked', () => {
    const card = {
      id: 'card-pj-1',
      closing_day: 20,
      due_day: 28,
      limit_amount: 12000,
    }
    const invoice = {
      id: 'inv-pj-1',
      credit_card_id: 'card-pj-1',
      closing_date: '2026-12-20',
      due_date: '2026-12-28',
      total_amount: 3359.5,
      paid_amount: 0,
      status: 'closed',
    }

    const snap = getCardCycleFinancialSnapshot(
      card,
      [],
      [invoice],
      new Date(2026, 11, 25, 12, 0, 0),
      new Date(2026, 11, 25, 12, 0, 0)
    )

    expect(snap.displayAmount).toBe(3359.5)
    expect(snap.openAmount).toBe(3359.5)
    expect(snap.status).toBe('open')
  })
})
