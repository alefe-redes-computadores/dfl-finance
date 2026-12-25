/**
 * FIN-18 — Conciliação bancária determinística (extrato × lançamentos locais).
 * Motor puro, sem escrita, sem porcentagens arbitrárias de confiança (FIN-C88).
 * Detecta explicitamente correspondências ambíguas e linhas duplicadas no extrato.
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

export type ConciliationMatchKind = 'exact' | 'same_amount_near_date' | 'ambiguous' | 'unmatched'

export type ConciliationMatch = {
  statement: StatementLine
  kind: ConciliationMatchKind
  candidate: LedgerEntryCandidate | null
  candidates: LedgerEntryCandidate[]
  isDuplicateStatementLine: boolean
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
 * Quando há mais de um candidato igualmente plausível, marca como `ambiguous`
 * para revisão humana explícita em vez de escolher silenciosamente o primeiro.
 */
export function matchStatementToLedger(
  statementLines: readonly StatementLine[],
  ledgerEntries: readonly LedgerEntryCandidate[],
  maxDateWindowDays = 3
): ConciliationMatch[] {
  const usedLedgerIds = new Set<string>()
  const seenStatementSignatures = new Set<string>()
  const results: ConciliationMatch[] = []

  for (const line of statementLines) {
    const lineCents = toCents(line.amount)
    const lineDesc = fold(line.description)
    const signature = `${line.date}|${line.type}|${lineCents}|${lineDesc}`
    const isDuplicateStatementLine = seenStatementSignatures.has(signature)
    seenStatementSignatures.add(signature)

    const matchingCandidates: { entry: LedgerEntryCandidate; diff: number; descMatches: boolean }[] = []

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

      matchingCandidates.push({ entry, diff, descMatches })
    }

    if (matchingCandidates.length === 0) {
      results.push({
        statement: line,
        kind: 'unmatched',
        candidate: null,
        candidates: [],
        isDuplicateStatementLine,
        daysDifference: null,
        reason: isDuplicateStatementLine
          ? 'Linha repetida no extrato sem lançamento correspondente.'
          : 'Nenhum lançamento com mesmo valor e direção na janela de data.',
      })
      continue
    }

    matchingCandidates.sort(
      (a, b) => a.diff - b.diff || Number(b.descMatches) - Number(a.descMatches)
    )
    const top = matchingCandidates[0]
    const tiedTop = matchingCandidates.filter(
      (c) => c.diff === top.diff && c.descMatches === top.descMatches
    )

    if (tiedTop.length > 1) {
      results.push({
        statement: line,
        kind: 'ambiguous',
        candidate: null,
        candidates: tiedTop.map((c) => c.entry),
        isDuplicateStatementLine,
        daysDifference: top.diff,
        reason: `${tiedTop.length} lançamentos possíveis com mesmo valor e proximidade de data. Escolha manualmente.`,
      })
      continue
    }

    usedLedgerIds.add(top.entry.id)
    const dupNote = isDuplicateStatementLine ? ' · Atenção: linha repetida no extrato.' : ''
    if (top.diff === 0 && top.descMatches) {
      results.push({
        statement: line,
        kind: 'exact',
        candidate: top.entry,
        candidates: [top.entry],
        isDuplicateStatementLine,
        daysDifference: 0,
        reason: `Mesmo valor, mesma data e descrição compatível.${dupNote}`,
      })
    } else if (top.diff === 0) {
      results.push({
        statement: line,
        kind: 'same_amount_near_date',
        candidate: top.entry,
        candidates: [top.entry],
        isDuplicateStatementLine,
        daysDifference: 0,
        reason: `Mesmo valor e mesma data; revise a descrição antes de confirmar.${dupNote}`,
      })
    } else {
      results.push({
        statement: line,
        kind: 'same_amount_near_date',
        candidate: top.entry,
        candidates: [top.entry],
        isDuplicateStatementLine,
        daysDifference: top.diff,
        reason: `Mesmo valor com ${top.diff} ${top.diff === 1 ? 'dia' : 'dias'} de diferença.${dupNote}`,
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
