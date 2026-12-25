/**
 * FIN-18 — Conciliação bancária determinística (extrato × lançamentos locais).
 * Motor puro, sem escrita, sem porcentagens arbitrárias de confiança (FIN-C88).
 */

export type StatementLine = {
  id: string
  date: string // YYYY-MM-DD
  description: string
  amount: number // positive BRL; direction indicates inflow/outflow
  type: 'income' | 'expense'
}

export type LedgerEntryCandidate = {
  id: string
  date: string
  description?: string | null
  amount: number
  type: string
  status?: string | null
}

export type ConciliationMatchKind = 'exact' | 'same_amount_near_date' | 'unmatched'

export type ConciliationMatch = {
  statement: StatementLine
  kind: ConciliationMatchKind
  candidate: LedgerEntryCandidate | null
  daysDifference: number | null
  reason: string
}

const toCents = (value: number) => Math.round(Math.abs(Number(value) || 0) * 100)

const fold = (value: string) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const dayDiff = (isoA: string, isoB: string): number | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoA) || !/^\d{4}-\d{2}-\d{2}$/.test(isoB)) return null
  const a = Date.parse(`${isoA}T12:00:00Z`)
  const b = Date.parse(`${isoB}T12:00:00Z`)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return Math.round(Math.abs(a - b) / 86_400_000)
}

/**
 * Emparelha linhas de extrato bancário com lançamentos locais em 1:1.
 * Não altera nenhum registro automaticamente: serve apenas como evidência para revisão.
 */
export function matchStatementToLedger(
  statementLines: readonly StatementLine[],
  ledgerEntries: readonly LedgerEntryCandidate[],
  maxDateWindowDays = 3
): ConciliationMatch[] {
  const usedLedgerIds = new Set<string>()
  const results: ConciliationMatch[] = []

  for (const line of statementLines) {
    const lineCents = toCents(line.amount)
    const lineDesc = fold(line.description)

    let best: { entry: LedgerEntryCandidate; diff: number; descMatches: boolean } | null = null

    for (const entry of ledgerEntries) {
      if (usedLedgerIds.has(entry.id)) continue
      const entryIsIncome = entry.type === 'income'
      const entryIsExpense = entry.type === 'expense' || entry.type === 'sangria'
      if (line.type === 'income' && !entryIsIncome) continue
      if (line.type === 'expense' && !entryIsExpense) continue
      if (toCents(entry.amount) !== lineCents) continue

      const diff = dayDiff(line.date, String(entry.date || '').slice(0, 10))
      if (diff === null || diff > maxDateWindowDays) continue

      const entryDesc = fold(entry.description || '')
      const descMatches =
        Boolean(lineDesc && entryDesc) &&
        (lineDesc.includes(entryDesc) || entryDesc.includes(lineDesc))

      if (
        !best ||
        diff < best.diff ||
        (diff === best.diff && descMatches && !best.descMatches)
      ) {
        best = { entry, diff, descMatches }
      }
    }

    if (!best) {
      results.push({
        statement: line,
        kind: 'unmatched',
        candidate: null,
        daysDifference: null,
        reason: 'Nenhum lançamento com mesmo valor e direção na janela de data.',
      })
      continue
    }

    usedLedgerIds.add(best.entry.id)
    if (best.diff === 0 && best.descMatches) {
      results.push({
        statement: line,
        kind: 'exact',
        candidate: best.entry,
        daysDifference: 0,
        reason: 'Mesmo valor, mesma data e descrição compatível.',
      })
    } else if (best.diff === 0) {
      results.push({
        statement: line,
        kind: 'same_amount_near_date',
        candidate: best.entry,
        daysDifference: 0,
        reason: 'Mesmo valor e mesma data; revise a descrição antes de confirmar.',
      })
    } else {
      results.push({
        statement: line,
        kind: 'same_amount_near_date',
        candidate: best.entry,
        daysDifference: best.diff,
        reason: `Mesmo valor com ${best.diff} ${best.diff === 1 ? 'dia' : 'dias'} de diferença.`,
      })
    }
  }

  return results
}

/** Parses simple pasted CSV/extrato lines: `YYYY-MM-DD;descricao;-123,45` or `DD/MM/YYYY,descricao,500.11`. */
export function parseStatementText(raw: string): StatementLine[] {
  const lines = String(raw || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  const parsed: StatementLine[] = []
  lines.forEach((line, idx) => {
    const sep = line.includes(';') ? ';' : line.includes('\t') ? '\t' : ','
    const parts = line.split(sep).map((p) => p.trim())
    if (parts.length < 3) return
    const [rawDate, rawDesc, rawAmount] = parts
    let isoDate = ''
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      isoDate = rawDate
    } else if (/^(\d{2})\/(\d{2})\/(\d{4})$/.test(rawDate)) {
      const [, dd, mm, yyyy] = rawDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)!
      isoDate = `${yyyy}-${mm}-${dd}`
    } else {
      return
    }
    const normalized = rawAmount.replace(/R\$\s*/gi, '').replace(/\./g, '').replace(',', '.').trim()
    const num = Number(normalized)
    if (!Number.isFinite(num) || num === 0) return
    parsed.push({
      id: `stmt-${idx + 1}`,
      date: isoDate,
      description: rawDesc || 'Lançamento do extrato',
      amount: Math.abs(num),
      type: num < 0 ? 'expense' : 'income',
    })
  })

  return parsed
}
