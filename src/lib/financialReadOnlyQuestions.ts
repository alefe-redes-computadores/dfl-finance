/** R430 — perguntas financeiras locais, deterministicas e apenas de leitura.
 * O Gemini continua sendo o dono da conversa aberta; este motor so responde
 * frases com periodo e metrica inequivocos. Nunca calcula saldo bancario.
 */
import {
  filterRealizedFinancialTransactions,
  getFinancialFlowSummary,
  getFinancialStateBreakdown,
  isExpenseTransaction,
  type FinancialTransactionLike,
} from '@/lib/financialMetrics'
import { getCardLimitSnapshot, getCardCycleFinancialSnapshot } from '@/lib/cardOperations'
import { buildMonthlyCashProjection } from '@/lib/financialProjection'
import type { CommitmentSources } from '@/lib/financialCommitments'

export type ReadOnlyQuestionKind = 'expense' | 'income' | 'flow' | 'top-category' | 'category-expense' | 'projection'
export type ReadOnlyFinancialQuestion = {
  kind: ReadOnlyQuestionKind
  start: string
  end: string
  month: string
  periodLabel: string
  category?: string
}
export type LocalNamedCategory = { id: string; name: string }
export type ReadOnlyCategoryBreakdownItem = { id: string; name: string; amount: number; count: number }
export type ReadOnlySourceItem = { id?: string; date?: string; description?: string; amount: number; status?: string | null }
export type ReadOnlyFinancialAnswer = {
  state: 'ready' | 'no-data' | 'missing-category'
  title: string
  detail: string
  count: number
  income: number
  expense: number
  net: number
  category?: string
  breakdown?: ReadOnlyCategoryBreakdownItem[]
  items?: ReadOnlySourceItem[]
  pendingCardCount?: number
}

function fold(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[?!.,:;]+$/g, '').replace(/\s+/g, ' ').trim()
}
const MONTHS: Record<string, number> = {
  janeiro: 1, jan: 1, fevereiro: 2, fev: 2, marco: 3, mar: 3,
  abril: 4, abr: 4, maio: 5, mai: 5, junho: 6, jun: 6,
  julho: 7, jul: 7, agosto: 8, ago: 8, setembro: 9, set: 9,
  outubro: 10, out: 10, novembro: 11, nov: 11, dezembro: 12, dez: 12,
}
function pad(value: number): string { return String(value).padStart(2, '0') }
function monthAt(year: number, month: number): { start: string; end: string; month: string; periodLabel: string } {
  const ym = `${year}-${pad(month)}`
  return {
    start: `${ym}-01`, end: `${ym}-${pad(new Date(year, month, 0).getDate())}`,
    month: ym,
    periodLabel: new Date(year, month - 1, 15, 12).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }),
  }
}
const MONTH_WORDS = '(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)'

export type LocalFinancialIntentGuard = {
  wantsBalance: boolean
  wantsCards: boolean
  wantsProjection: boolean
  wantsIncome: boolean
  wantsExpense: boolean
  wantsTopCategory: boolean
  wantsCategory: boolean
  namedCategory: LocalNamedCategory | null
  explicitMissingMatch: RegExpMatchArray | null
  topics: string[]
  isCompound: boolean
}

/** GP-F03: autoridade única de detecção de intenção composta antes da escolha do interpretador.
 * Não cria um terceiro motor de resposta — apenas impede captura parcial por regexes estreitos. */
export function detectLocalFinancialIntentGuard(
  input: string,
  categories: readonly LocalNamedCategory[] = []
): LocalFinancialIntentGuard {
  const normalized = fold(input)
  const wantsBalance = !/\bsaldo (?:projetado|previsto|estimado|futuro)\b/.test(normalized) && /\b(?:saldo|quanto tenho|quanto tem|em caixa|disponivel em contas?|total nas contas?)\b/.test(normalized)
  const wantsCards = /\b(?:faturas?|cart(?:ao|oes)|limite(?:s)? (?:do|de)? ?cart(?:ao|oes)?)\b/.test(normalized)
  const wantsProjection = /\b(?:projec(?:ao|oes)|projetad[oa]s?|previs(?:ao|oes)|projeta(?:r)?|fechamento|fechar o mes|vai fechar|se continuar|estimativa|ritmo|quanto vou (?:gastar|fechar|sobrar))\b/.test(normalized)
  const wantsIncome = /\b(?:recebi|ganhei|receitas?|entradas?|quanto entrou)\b/.test(normalized)
  const wantsTopCategory = /\b(?:por categoria|categoria com mais gastos|categoria (?:em que|que) (?:eu )?mais gastei|onde (?:eu )?mais gastei|categorias que mais gastei|distribuicao de gastos|categoria (?:com )?(?:a )?maior despesa|maior gasto por categoria|maior categoria de (?:despesas|gastos)|categoria (?:que )?mais (?:consome|pesa))\b/.test(normalized)
  const namedCategory = [...categories].sort((a,b) => b.name.length - a.name.length).find((c) => c?.name && (` ${normalized.replace(/[^a-z0-9 ]/g, " ")} `).includes(` ${fold(c.name)} `)) || null
  const explicitMissingMatch = !wantsTopCategory
    ? normalized.match(/\bcategoria\s+([a-z0-9\s]{2,40})$/)
    : null
  const hasExplicitNamedExpense = Boolean(
    !wantsTopCategory && (namedCategory || /\b(?:gastei|gasto|despesas?)\s+(?:com|em|na categoria|de categoria|de|da|do)\s+/.test(normalized))
  )
  const wantsCategory = Boolean(!wantsTopCategory && (namedCategory || explicitMissingMatch || hasExplicitNamedExpense))

  const wantsExpense = !wantsTopCategory && !wantsCategory && /\b(?:gastei|gastos?|despesas?|saidas?)\b/.test(normalized)
  const topics: string[] = []
  if (wantsBalance) topics.push('saldo em contas')
  if (wantsCards) topics.push('cartões/faturas')
  if (wantsProjection) topics.push('projeção de fechamento')
  if (wantsIncome) topics.push('receitas')
  if (wantsExpense) topics.push('despesas')
  if (wantsTopCategory) topics.push('gastos por categoria')
  else if (wantsCategory) topics.push(`categoria${namedCategory ? ` (${namedCategory.name})` : ''}`)

  return {
    wantsBalance,
    wantsCards,
    wantsProjection,
    wantsIncome,
    wantsExpense,
    wantsTopCategory,
    wantsCategory,
    namedCategory,
    explicitMissingMatch,
    topics,
    isCompound: topics.length > 1,
  }
}

/** Nao interpreta datas complexas, periodos vagos ou classificacoes duvidosas. */
export function interpretFinancialReadOnlyQuestion(input: string, reference = new Date()): ReadOnlyFinancialQuestion | null {
  if (input.length > 240) return null
  let base = fold(input)
  if (!base || /\b(?:pendentes?|proximos?|futuro|previst[oa]s?|cartao|cartoes|nubank|comparar|por que|porque|deveria)\b/.test(base)) return null
  // GP-F03: perguntas compostas nunca devem ser capturadas parcialmente pelo motor estrito R430
  if (detectLocalFinancialIntentGuard(input).isCompound) return null
  const today = new Date(reference.getFullYear(), reference.getMonth(), 15, 12)
  let year = today.getFullYear(), month = today.getMonth() + 1
  let matched = false
  const relative = base.match(/\s+(?:(?:em|no|neste|nesse|deste|do) )?(mes passado|mes anterior|mes atual|este mes|esse mes|neste mes|nesse mes|mes)$/)
  if (relative) {
    base = base.slice(0, relative.index).trim()
    if (/passado|anterior/.test(relative[1])) {
      const prev = new Date(year, month - 2, 15, 12)
      year = prev.getFullYear(); month = prev.getMonth() + 1
    }
    matched = true
  }
  if (!matched) {
    const textMonth = new RegExp(`\\s+(?:(?:em|de|do|no) )?${MONTH_WORDS}(?: de (20\\d{2}))?$`)
    const found = base.match(textMonth)
    if (found) {
      base = base.slice(0, found.index).trim()
      year = found[2] ? Number(found[2]) : year
      month = MONTHS[found[1]]
      matched = true
    }
  }
  if (!matched) {
    const numeric = base.match(/\s+(?:(?:em|de|do|no) )?(0?[1-9]|1[0-2])\/(20\d{2}|\d{2})$/)
    if (numeric) {
      base = base.slice(0, numeric.index).trim()
      month = Number(numeric[1])
      year = numeric[2].length === 2 ? 2000 + Number(numeric[2]) : Number(numeric[2])
      matched = true
    }
  }
  // Nunca faz suposicoes sobre periodo ou entidade desconhecida.
  if (/\b(?:mes|ano|ontem|hoje|periodo|semana|desde|ate|durante|nos ultimos|20\d{2})\b/.test(base)) return null
  if (year < 2000 || year > 2099 || month < 1 || month > 12) return null
  const span = monthAt(year, month)
  const expense = base.match(/^(?:quanto (?:eu )?(?:gastei|gasto)|total(?: de despesas| gasto)?|despesas|gastos|quanto foram(?: minhas despesas)?)(?: (?:com|em|na categoria|de categoria|de|da|do) (.{2,60}))?$/)
  if (expense && !/^(?:por categoria|categoria)$/.test((expense[1] || '').trim())) {
    const rawCat = expense[1]?.replace(/^(?:a )?categoria\s+/, '').trim()
    return { ...span, kind: rawCat ? 'category-expense' : 'expense', category: rawCat }
  }
  const directCat = base.match(/^(?:categoria )(.{2,60})$/)
  if (directCat && !/mais gastos|com mais/.test(directCat[1])) return { ...span, kind: 'category-expense', category: directCat[1].trim() }
  if (/^(?:quanto (?:eu )?(?:recebi|ganhei)|total de receitas|quanto entrou)$/.test(base)) return { ...span, kind: 'income' }
  if (/^(?:como (?:estao|andam) (?:minhas )?financas|resumo financeiro|balanco financeiro)$/.test(base)) return { ...span, kind: 'flow' }
  if (/\b(?:por categoria|categoria com mais gastos|onde (?:eu )?mais gastei|categorias que mais gastei|distribuicao de gastos|quais (?:foram )?(?:os |meus )?gastos por categoria)\b/.test(base)) return { ...span, kind: 'top-category' }
  if (/\b(?:projecao|previsao|projeta|projetar)(?: de fechamento| financeira| do mes| mensal| o fechamento)?\b|\b(?:quanto|como) vai? fechar\b|\bquanto vou (?:gastar|fechar|sobrar)\b/.test(base)) return { ...span, kind: 'projection' }
  return null
}

/** Mesma semantica de realizado usada nas Analises; nunca conta transferencias ou liquidacao de fatura como nova despesa. */
export function answerFinancialReadOnlyQuestion(
  question: ReadOnlyFinancialQuestion,
  transactions: readonly FinancialTransactionLike[],
  categories: readonly LocalNamedCategory[],
  context: 'dfl' | 'personal',
  reference = new Date()
): ReadOnlyFinancialAnswer {
  const realized = filterRealizedFinancialTransactions([...transactions], {
    context, start: question.start, end: question.end,
  })
  const zero = { count: 0, income: 0, expense: 0, net: 0 }
  const categoryName = question.category ? fold(question.category) : ''
  const chosen = categoryName
    ? (categories.find(item => fold(item.name) === categoryName) || null)
    : null
  if (categoryName && !chosen) return {
    ...zero, state: 'missing-category', title: 'Categoria não identificada',
    detail: `Não encontrei a categoria “${question.category}” neste contexto (${context === 'dfl' ? 'Empresa' : 'Pessoal'}). Confira o nome em Categorias.`,
  }
  const selected = chosen ? realized.filter(tx => tx.category_id === chosen.id && isExpenseTransaction(tx))
    : question.kind === 'income' ? realized.filter(tx => tx.type === 'income')
    : question.kind === 'expense' ? realized.filter(isExpenseTransaction)
    : realized
  if (!selected.length) return {
    ...zero, state: 'no-data', title: 'Sem lançamentos para essa consulta',
    detail: `Não há registros compatíveis disponíveis neste dispositivo em ${question.periodLabel}.`,
  }
  const toSourceItems = (rows: readonly FinancialTransactionLike[]): ReadOnlySourceItem[] =>
    rows.slice(0, 8).map((tx: any) => ({
      id: tx.id,
      date: tx.date,
      status: tx.status,
      description: tx.description || undefined,
      amount: Math.round((Number(tx.amount) || 0) * 100) / 100,
    }))

  const pendingCardCount = selected.filter(tx => Boolean(tx.credit_card_id) && tx.status === 'pending').length
  const competenceNote = pendingCardCount > 0
    ? `Inclui ${pendingCardCount} compra(s) pendente(s) no cartão; competência, não saída de caixa.`
    : 'Movimentações realizadas, sem transferências nem reservas de meta.'
  if (question.kind === 'top-category') {
    const expenseTxs = realized.filter(isExpenseTransaction)
    const totals = new Map<string, { cents: number; count: number }>()
    expenseTxs.forEach(tx => {
      const id = tx.category_id || ''
      const prev = totals.get(id) || { cents: 0, count: 0 }
      totals.set(id, { cents: prev.cents + Math.round((Number(tx.amount) || 0) * 100), count: prev.count + 1 })
    })
    const sorted = Array.from(totals.entries()).sort((a, b) => b[1].cents - a[1].cents)
    if (!sorted.length) return { ...zero, state: 'no-data', title: 'Nenhuma despesa identificada', detail: `Não há despesas realizadas em ${question.periodLabel}.` }
    const breakdown: ReadOnlyCategoryBreakdownItem[] = sorted.map(([id, info]) => ({
      id,
      name: categories.find(c => c.id === id)?.name || 'Sem categoria',
      amount: info.cents / 100,
      count: info.count,
    }))
    const totalExpenseCents = sorted.reduce((acc, [, info]) => acc + info.cents, 0)
    const top = breakdown[0]
    return {
      ...zero,
      state: 'ready',
      title: 'Gastos por categoria',
      detail: `${question.periodLabel} · Maior: ${top.name}. ${competenceNote}`,
      pendingCardCount,
      expense: totalExpenseCents / 100,
      count: expenseTxs.length,
      category: top.name,
      breakdown,
      items: toSourceItems(expenseTxs),
    }
  }
  const flow = getFinancialFlowSummary(selected)
  if (question.kind === 'projection') {
    const [yStr, mStr] = question.month.split('-')
    const y = Number(yStr), m = Number(mStr)
    const refYM = reference.getFullYear() * 12 + (reference.getMonth() + 1)
    const targetYM = y * 12 + m
    const periodState: 'past' | 'current' | 'future' =
      targetYM < refYM ? 'past' : targetYM === refYM ? 'current' : 'future'
    const daysInMonth = new Date(y, m, 0).getDate()
    const elapsedDays = periodState === 'current' ? Math.max(1, reference.getDate()) : daysInMonth
    const projectedExpense = periodState === 'future'
      ? Math.round(flow.expense * 100) / 100
      : Math.round((flow.expense / elapsedDays) * daysInMonth * 100) / 100
    const projectedIncome = periodState === 'future'
      ? Math.round(flow.income * 100) / 100
      : Math.round((flow.income / elapsedDays) * daysInMonth * 100) / 100
    const projectedNet = Math.round((projectedIncome - projectedExpense) * 100) / 100
    const detail =
      periodState === 'current'
        ? `${question.periodLabel} (mês atual) · Estimativa linear do fluxo (média diária de ${elapsedDays} dia(s) × ${daysInMonth} dias) sobre lançamentos realizados locais. Fluxo não é saldo em conta.`
        : periodState === 'future'
          ? `${question.periodLabel} (período futuro — ainda não encerrado) · Base preliminar somente com lançamentos já registrados neste mês; ainda não há histórico realizado completo.`
          : `${question.periodLabel} (período encerrado) · Fluxo realizado consolidado localmente.`
    return {
      state: 'ready',
      title: periodState === 'future' ? 'Projeção preliminar (período futuro)' : 'Projeção de fechamento',
      detail,
      count: flow.count,
      income: projectedIncome,
      expense: projectedExpense,
      net: projectedNet,
      items: toSourceItems(selected),
    }
  }
  const scopeNote =
    pendingCardCount > 0
      ? `Inclui ${pendingCardCount} compra(s) pendente(s) no cartão (competência; ainda não quitada(s) no caixa). Sem transferências nem reservas de meta.`
      : 'Somente movimentações realizadas (mesma regra das Análises; sem transferências nem reservas de meta).'
  return {
    state: 'ready',
    title: question.kind === 'income' ? 'Receitas do período' : question.kind === 'flow' ? 'Fluxo do período' : 'Despesas do período',
    detail: `${question.periodLabel} · ${scopeNote}`,
    count: flow.count, income: flow.income, expense: flow.expense, net: flow.balance, pendingCardCount,
    ...(chosen ? { category: chosen.name } : {}),
    items: toSourceItems(selected),
  }
}

export type CertimLocalFallbackResult = {
  title: string
  lines: string[]
  sourceItems?: ReadOnlySourceItem[]
}

/** GF13: autoridade local determinística para perguntas naturais que fogem do regex estrito R430.
 * Nunca fabrica números e nunca empurra saldo/fatura/categoria/projeção para o Gemini. */
export function solveCertimLocalFallback(
  input: string,
  params: {
    context: 'dfl' | 'personal'
    transactions: readonly FinancialTransactionLike[]
    categories: readonly LocalNamedCategory[]
    accounts?: readonly any[]
    creditCards?: readonly any[]
    creditInvoices?: readonly any[]
    commitments?: CommitmentSources
    reference?: Date
  }
): CertimLocalFallbackResult | null {
  const normalized = fold(input)
  if (!normalized || normalized.length > 260) return null
  const ref = params.reference || new Date()
  const ctxLabel = params.context === 'dfl' ? 'Empresa' : 'Pessoal'
  const brl = (v: number) =>
    `R$ ${(Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  // GP-F02: resolve período explicitamente pedido; nunca troca silenciosamente pelo mês atual
  const resolveExplicitSpan = () => {
    if (/\b(?:mes passado|mes anterior)\b/.test(normalized)) {
      const prev = new Date(ref.getFullYear(), ref.getMonth() - 1, 15, 12)
      return monthAt(prev.getFullYear(), prev.getMonth() + 1)
    }
    const textMonth = normalized.match(new RegExp(`\\b${MONTH_WORDS}(?: de (20\\d{2}))?\\b`))
    if (textMonth) {
      const y = textMonth[2] ? Number(textMonth[2]) : ref.getFullYear()
      const m = MONTHS[textMonth[1]]
      if (m >= 1 && m <= 12) return monthAt(y, m)
    }
    const numMonth = normalized.match(/\b(0?[1-9]|1[0-2])\/(20\d{2}|\d{2})\b/)
    if (numMonth) {
      const m = Number(numMonth[1])
      const y = numMonth[2].length === 2 ? 2000 + Number(numMonth[2]) : Number(numMonth[2])
      return monthAt(y, m)
    }
    return monthAt(ref.getFullYear(), ref.getMonth() + 1)
  }

  const describeStates = (span: ReturnType<typeof monthAt>, kind: ReadOnlyQuestionKind, categoryId?: string) => {
    const states = getFinancialStateBreakdown(params.transactions.filter(tx =>
      kind === 'income' ? tx.type === 'income' : kind === 'flow' ? true : isExpenseTransaction(tx)
    ), { context: params.context, start: span.start, end: span.end, categoryId, paidInvoiceIds: new Set((params.creditInvoices || []).filter(i => i.status === 'paid').map(i => String(i.id))) })
    const lines = kind === 'income'
      ? [`Receitas realizadas: **${brl(states.realized.income)}** · pendentes: **${brl(states.pending.income)}**.`]
      : kind === 'flow'
        ? [`Realizado: entradas **${brl(states.realized.income)}** · despesas **${brl(states.realized.expense)}**.`,
           `Pendente: entradas **${brl(states.pending.income)}** · despesas **${brl(states.pending.expense)}**.`]
        : [`Despesas realizadas: **${brl(states.realized.expense)}** · pendentes: **${brl(states.pending.expense)}**.`]
    return { lines: [...lines, 'Fonte: Extrato local, período e contexto acima. Pendente não é quitado; previsão é consultada separadamente.'],
      sourceItems: states.rows.slice(0,8).map(tx => ({id:tx.id, date:tx.date || undefined, description:(tx as any).description, amount:Number(tx.amount)||0, status:states.realized.rows.includes(tx) ? 'done' : 'pending'})),
      states }
  }

  const intent = detectLocalFinancialIntentGuard(input, params.categories)
  const { wantsBalance, wantsCards, wantsProjection, wantsCategory, namedCategory: namedCat, explicitMissingMatch: explicitMissing } = intent

  // Preserve the individual periods in explicit clauses. Never collapse different metrics
  // into one number or silently assign an ambiguous period to another clause.
  if (intent.isCompound) {
    const clauses = input.split(/\s+(?:e|também|além disso)\s+|[;?]\s*|,(?=\s*[a-zA-ZÀ-ÿ])\s*/i).filter(Boolean)
    const explicitPeriod = normalized.match(new RegExp(`(?:mes passado|mes anterior|mes atual|este mes|\\b${MONTH_WORDS}(?: de 20\\d{2})?\\b|\\b(?:0?[1-9]|1[0-2])/(?:20\\d{2}|\\d{2})\\b)`, 'g')) || []
    const sharedPeriod = explicitPeriod.length === 1 ? explicitPeriod[0] : ''
    const hasPeriod = (clause: string) => new RegExp(`mes passado|mes anterior|mes atual|este mes|\\b${MONTH_WORDS}\\b|\\b\\d{1,2}/\\d{2,4}\\b`).test(fold(clause))
    const results = clauses.length > 1 ? clauses.map(clause => solveCertimLocalFallback(sharedPeriod && !hasPeriod(clause) && !detectLocalFinancialIntentGuard(clause).wantsBalance ? `${clause} em ${sharedPeriod}` : clause, params)) : []
    if (results.length > 1 && results.every(Boolean)) {
      return {
        title: `Consultas com múltiplos temas (${ctxLabel})`,
        lines: results.flatMap(result => result ? [`**${result.title}**`, ...result.lines, ''] : []),
        sourceItems: results.flatMap(result => result?.sourceItems || []),
      }
    }
    return {
      title: `Pergunta com múltiplos temas (${ctxLabel})`,
      lines: [`Identifiquei: **${intent.topics.join(', ')}**.`, 'Não consegui separar as consultas com segurança. Separe os temas e indique o período de cada um.'],
    }
  }

  // 1. Saldo / Caixa local
  if (wantsBalance) {
    const activeAccounts = (params.accounts || []).filter(
      (a: any) => a && a.context === params.context && !a.is_archived
    )
    if (!activeAccounts.length) {
      return {
        title: `Saldo (${ctxLabel})`,
        lines: [`Nenhuma conta ativa encontrada no contexto ${ctxLabel} neste dispositivo.`],
      }
    }
    const totalCents = activeAccounts.reduce((acc: number, a: any) => acc + Math.round((Number(a.balance) || 0) * 100), 0)
    return {
      title: `Saldo em contas (${ctxLabel})`,
      lines: [
        `Saldo atual registrado (contas ativas locais): **${brl(totalCents / 100)}** (${activeAccounts.length} conta${activeAccounts.length === 1 ? '' : 's'}).`,
        ...activeAccounts.slice(0, 6).map((a: any) => `- ${a.name || 'Conta'}: **${brl(Number(a.balance) || 0)}**`),
      ],
    }
  }

  // 2. Cartões / Faturas / Limites locais (GP-F01: reutiliza getCardLimitSnapshot — zero motor paralelo!)
  if (wantsCards) {
    if (params.creditInvoices === undefined) {
      return {
        title: `Cartões e faturas (${ctxLabel})`,
        lines: [
          'Os dados de faturas persistidas ainda não estão carregados neste momento.',
          'Aguarde um instante ou abra a tela Cartões para ver os totais reconciliados sem risco de valor zerado.',
        ],
      }
    }
    const cards = (params.creditCards || []).filter((c: any) => c && c.context === params.context)
    if (!cards.length) {
      return {
        title: `Cartões e faturas (${ctxLabel})`,
        lines: [`Nenhum cartão cadastrado no contexto ${ctxLabel} neste dispositivo.`],
      }
    }
    const span = resolveExplicitSpan()
    const [sy, sm] = span.month.split('-').map(Number)
    const spanRef = new Date(sy, sm - 1, 15, 12)
    const snapshots = cards.map((card: any) => ({
      name: card.name || 'Cartão',
      cycle: getCardCycleFinancialSnapshot(card, params.transactions as any[], params.creditInvoices as any[], spanRef, ref),
      snap: getCardLimitSnapshot(
        card,
        params.transactions as any[],
        params.creditInvoices as any[],
        spanRef,
        ref
      ),
    }))
    const lines = snapshots.map(({ name, snap, cycle }) =>
      `- ${name}: fatura total ${span.periodLabel} **${brl(cycle.displayAmount)}** · em aberto **${brl(cycle.openAmount)}** · comprometido **${brl(snap.committedLimit)}** · disponível **${brl(snap.availableLimit)}**${snap.futureExposure > 0 ? ` · exposição futura **${brl(snap.futureExposure)}**` : ''}`
    )
    // R15-F01: responde superlativos sobre cartões usando os mesmos snapshots oficiais
    if (/\b(?:maior|mais alt[oa]|mais car[oa]|menor|mais baix[oa]|mais limite|menos limite)\b/.test(normalized) && snapshots.length > 0) {
      const wantsMin = /\b(?:menor|mais baix[oa]|menos limite)\b/.test(normalized)
      const wantsAvail = /\b(?:limite|disponivel)\b/.test(normalized)
      const wantsOpen = /\b(?:abert[oa]|pendente|a pagar)\b/.test(normalized)
      const amount = (item: typeof snapshots[number]) => wantsAvail ? item.snap.availableLimit : wantsOpen ? item.cycle.openAmount : item.cycle.displayAmount
      const ranked = [...snapshots].sort((a, b) => {
        const av = amount(a)
        const bv = amount(b)
        return wantsMin ? av - bv : bv - av
      })
      const winner = ranked[0]
      const metricLabel = wantsAvail ? 'limite disponível' : `fatura em ${span.periodLabel}`
      const metricVal = amount(winner)
      lines.unshift(`Destaque (${wantsMin ? 'menor' : 'maior'} ${metricLabel}): **${winner.name}** (**${brl(metricVal)}**).`)
    }
    return {
      title: `Cartões e faturas (${ctxLabel} · ${span.periodLabel})`,
      lines,
    }
  }

  // 3. Projeção / Estimativa em frase livre (R15-F02: separa saldo atual, fluxo projetado e saldo final estimado)
  if (wantsProjection) {
    const span = resolveExplicitSpan()
    const activeAccounts = (params.accounts || []).filter(
      (a: any) => a && a.context === params.context && !a.is_archived
    )
    const currentBalanceCents = activeAccounts.reduce(
      (acc: number, a: any) => acc + Math.round((Number(a.balance) || 0) * 100),
      0
    )
    const currentBalance = currentBalanceCents / 100
    const answer = answerFinancialReadOnlyQuestion(
      { ...span, kind: 'projection' },
      params.transactions,
      params.categories,
      params.context,
      ref
    )
    const [sy, sm] = span.month.split('-').map(Number)
    const offset = sy * 12 + sm - (ref.getFullYear() * 12 + ref.getMonth() + 1)
    if (offset >= 0 && offset <= 12 && activeAccounts.length > 0) {
      const model = buildMonthlyCashProjection({
        ...params.commitments,
        context: params.context, now: ref,
        transactions: [...params.transactions], accounts: [...(params.accounts || [])],
        categories: [...params.categories], creditCards: [...(params.creditCards || [])],
        creditInvoices: [...(params.creditInvoices || [])],
      }, offset)
      const target = model.points.find(point => point.month === span.month)
      if (target) return {
        title: `Projeção de caixa (${ctxLabel} · ${span.periodLabel}${offset > 0 ? ' · período futuro' : ''})`,
        lines: [
          `- Saldo atual: **${brl(currentBalance)}**`,
          `- Entradas estimadas no horizonte do mês: **${brl(target.income)}**`,
          `- Saídas estimadas no horizonte do mês: **${brl(target.expense)}**`,
          `- Fluxo líquido do mês: **${brl(target.income - target.expense)}**`,
          `- Saldo de caixa projetado ao fim do mês: **${brl(target.balance)}**`,
          `Compromissos identificados: ${brl(target.knownExpense)} a pagar e ${brl(target.knownIncome)} a receber. Confiança ${model.confidence === 'low' ? 'baixa' : model.confidence === 'medium' ? 'moderada' : 'alta'}; estimativa, não garantia.`,
          ...(offset > 0 && answer.state === 'ready' && answer.count > 0 ? [`- Fluxo já registrado por competência (não somado novamente ao caixa): **${brl(answer.net)}**`] : []),
          ...model.warnings,
        ],
      }
    }
    if (offset > 12) return {title: 'Horizonte de projeção', lines: ['A projeção local cobre até 12 meses à frente. Selecione um mês nesse intervalo.']}
    if (answer.state === 'no-data') return {title: answer.title, lines: [answer.detail, 'Sem dados suficientes para estimar saldo de caixa.']}
    return {
      title: `${answer.title} (${ctxLabel} · ${span.periodLabel})`,
      lines: [
        answer.detail,
        `- Fluxo líquido do período: **${brl(answer.net)}**`,
        'Fluxo do período não é saldo final em conta. Não há base para reconstruir um saldo histórico ou projetar caixa sem contas.',
      ],
      sourceItems: answer.items,
    }
  }

  // 4. Categoria dinâmica citada em frase livre (existente ou inexistente!)
  if (wantsCategory) {
    const targetName = namedCat?.name || explicitMissing?.[1]?.trim() ||
      normalized.match(/\b(?:gastei|gasto|despesas?)\s+(?:com|em|na categoria|de categoria|de|da|do)\s+(.+?)(?=\s+(?:em|no|neste|nesse|deste|do)\s+(?:mes|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|\d)|$)/)?.[1]?.trim()
    if (!targetName) return { title: 'Categoria não identificada', lines: ['Informe o nome da categoria que deseja consultar.'] }
    const span = resolveExplicitSpan()
    const answer = answerFinancialReadOnlyQuestion(
      { ...span, kind: 'category-expense', category: targetName },
      params.transactions,
      params.categories,
      params.context,
      ref
    )
    if (answer.state === 'missing-category') {
      return {
        title: `Categoria não encontrada (${ctxLabel})`,
        lines: [answer.detail],
      }
    }
    const states = describeStates(span, 'category-expense', namedCat?.id || params.categories.find(c => fold(c.name) === fold(targetName))?.id)
    if (answer.state === 'no-data' && !states.states.rows.length) {
      return {
        title: `${targetName} (${ctxLabel} · ${span.periodLabel})`,
        lines: [answer.detail],
      }
    }
    return {
      title: `Despesas em ${answer.category || targetName} (${ctxLabel} · ${span.periodLabel})`,
      lines: [
        ...states.lines,
        `Total por competência: **${brl(answer.expense)}** (${answer.count} lançamento${answer.count === 1 ? '' : 's'}).`,
      ],
      sourceItems: states.sourceItems,
    }
  }

  // 5. Qualquer pedido de resumo / quanto gastei / quanto recebi em frase livre
  if (intent.wantsTopCategory || intent.wantsIncome || intent.wantsExpense || /\b(?:gastei|gastos?|despesas?|recebi|receitas?|resumo|balanco|fluxo|por categoria)\b/.test(normalized)) {
    const span = resolveExplicitSpan()
    const kind: ReadOnlyQuestionKind = intent.wantsTopCategory
      ? 'top-category'
      : /receb|receit/.test(normalized)
        ? 'income'
        : /resumo|balanco|fluxo/.test(normalized)
          ? 'flow'
          : 'expense'
    const answer = answerFinancialReadOnlyQuestion(
      { ...span, kind },
      params.transactions,
      params.categories,
      params.context,
      ref
    )
    const states = describeStates(span, kind)
    if (answer.state === 'no-data' && !states.states.rows.length) {
      return { title: `${answer.title} (${ctxLabel} · ${span.periodLabel})`, lines: [answer.detail] }
    }
    const lines = [...states.lines, ...(answer.breakdown?.length ? [`Maior categoria por competência: **${answer.breakdown[0].name}**.`] : [])]
    if (answer.breakdown?.length) {
      lines.push(`Total de despesas por competência: **${brl(answer.expense)}** (${answer.count}).`)
      for (const item of answer.breakdown) {
        const itemStates = describeStates(span, 'category-expense', item.id).states
        lines.push(`- ${item.name}: competência **${brl(item.amount)}** (${item.count}); realizado **${brl(itemStates.realized.expense)}**; pendente **${brl(itemStates.pending.expense)}**.`)
      }
      const rankedIds = new Set(answer.breakdown.map(item => item.id))
      for (const id of Array.from(new Set(states.states.pending.rows.map(tx => tx.category_id || '')))) {
        if (rankedIds.has(id)) continue
        const pending = states.states.pending.rows.filter(tx => (tx.category_id || '') === id)
          .reduce((sum, tx) => sum + Math.round((Number(tx.amount) || 0)*100),0)/100
        lines.push(`- ${params.categories.find(c => c.id === id)?.name || 'Sem categoria'}: pendente **${brl(pending)}** (fora da competência).`)
      }
    } else if (kind === 'income') {
      lines.push(`Total de receitas realizadas: **${brl(answer.income)}** (${answer.count}).`)
    } else if (kind === 'flow') {
      lines.push(`- Receitas realizadas: **${brl(answer.income)}**`)
      lines.push(`- Despesas por competência: **${brl(answer.expense)}**`)
      lines.push(`- Resultado líquido por competência: **${brl(answer.net)}**`)
    } else {
      lines.push(`Total de despesas por competência: **${brl(answer.expense)}** (${answer.count}).`)
    }
    return { title: `${answer.title} (${ctxLabel} · ${span.periodLabel})`, lines, sourceItems: states.sourceItems }
  }

  if (/\b(?:autoridade financeira|fonte dos valores|origem dos valores|criterio financeiro)\b/.test(normalized)) return {
    title: `Autoridade financeira local (${ctxLabel})`,
    lines: ['Saldo: contas ativas. Despesas e receitas: Extrato local por contexto e período; compras no cartão entram por competência, mas não são quitadas enquanto pendentes.', 'Faturas: registros persistidos e compras vinculadas. Projeções: saldo registrado, compromissos e estimativa de fluxo, sem contar pagamentos de faturas duas vezes.'],
  }
  return null
}

/** A continuation inherits only the previous metric, never a previous answer or value. */
export function replayCertimContinuation(input: string, priorTurns: readonly string[], reference = new Date()): string {
  const previous = priorTurns.reduce<string | undefined>((last, turn) => {
    if (/^(?:limpar|esquecer)(?: a conversa)?$/i.test(turn.trim())) return undefined
    return expandCertimContinuation(turn, last, reference)
  }, undefined)
  return expandCertimContinuation(input, previous, reference)
}

export function expandCertimContinuation(input: string, previous: string | undefined, reference = new Date()): string {
  if (!previous) return input
  const normalized = fold(input)
  const period = normalized.match(new RegExp(`^(?:e )?(?:(?:em|no|neste|nesse) )?(mes passado|mes anterior|mes atual|este mes|esse mes|${MONTH_WORDS}(?: de 20\\d{2})?|(?:0?[1-9]|1[0-2])/(?:20\\d{2}|\\d{2}))$`))
  const question = interpretFinancialReadOnlyQuestion(previous, reference)
  if (!question) {
    if (!period) return input
    const prior = fold(previous)
    const intent = detectLocalFinancialIntentGuard(previous)
    if (!intent.topics.length && !/resumo|fluxo|balanco/.test(prior)) return input
    const head = prior.replace(new RegExp(`\\s+(?:(?:em|de|do|no) )?(?:mes passado|mes anterior|mes atual|este mes|${MONTH_WORDS}(?: de 20\\d{2})?|(?:0?[1-9]|1[0-2])/(?:20\\d{2}|\\d{2}))$`), '')
    return `${head} em ${period[1]}`
  }
  if (!period) {
    const [year, month] = question.month.split('-')
    if (/^e (?:as )?(?:receitas?|entradas?)$/.test(normalized)) return `quanto recebi em ${month}/${year}`
    if (/^e (?:as |os )?(?:despesas?|gastos?)$/.test(normalized)) return `quanto gastei em ${month}/${year}`
    if (/^e (?:o )?(?:resultado|resumo|quanto sobrou)$/.test(normalized)) return `resumo financeiro em ${month}/${year}`
    if (/^(?:e (?:a )?|na verdade (?:quero (?:ver )?)?(?:a )?)(?:projecao|previsao)$/.test(normalized)) return `projeção em ${month}/${year}`
    if (/^e (?:por )?categoria$/.test(normalized)) return `gastos por categoria em ${month}/${year}`
    return input
  }
  const head: Record<ReadOnlyQuestionKind, string> = {
    expense: 'quanto gastei', income: 'quanto recebi', flow: 'resumo financeiro',
    'top-category': 'gastos por categoria', 'category-expense': `quanto gastei com ${question.category || ''}`,
    projection: 'projeção',
  }
  return `${head[question.kind]} em ${period[1]}`
}
