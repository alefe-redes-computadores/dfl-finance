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
import { interpretScopedFinancialQuestion, answerScopedFinancialQuestion } from '@/lib/financialScopedQuestions'
import { interpretFinancialQuestion360, answerFinancialQuestion360 } from '@/lib/financialQuestion360'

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

/** Civil month parsing: never delegate human dates to Date.parse. */
const MONTH_PERIOD_PATTERN = String.raw`(?:\b20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b|\bdia (?:0?[1-9]|[12]\d|3[01])(?: de [a-z]+(?: de 20\d{2})?)?\b(?![/\d])|\b(?:hoje|ontem|esta semana|semana passada|ano passado|ano anterior|este ano|esse ano|neste ano|ultimos (?:7|15|30|60|90) dias)\b|\b(?:0?[1-9]|[12]\d|3[01])/(?:0?[1-9]|1[0-2])/20\d{2}\b|\b(?:mes passado|mes anterior|mes atual|este mes|esse mes|neste mes|nesse mes)\b|\b(?:20\d{2})-(?:0[1-9]|1[0-2])\b|\b(?:em|no ano de) 20\d{2}\b|\b(?:0?[1-9]|1[0-2])/(?:20\d{2}|\d{2})\b|\b${MONTH_WORDS}(?:\s+(?:de\s+)?20\d{2})?\b)`
export function findCertimMonth(input: string, reference = new Date()) {
  const normalized = fold(input)
  const isoDay = normalized.match(/\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/)
  const namedDay = normalized.match(/\bdia (\d{1,2})(?: de ([a-z]+)(?: de (20\d{2}))?)?\b(?![/\d])/)
  if (isoDay || namedDay) {
    const y = isoDay ? Number(isoDay[1]) : Number(namedDay?.[3] || reference.getFullYear())
    const m = isoDay ? Number(isoDay[2]) : namedDay?.[2] ? MONTHS[namedDay[2]] : reference.getMonth()+1
    const d = isoDay ? Number(isoDay[3]) : Number(namedDay?.[1])
    const date = new Date(y,m-1,d,12)
    if (!m || date.getMonth()!==m-1 || date.getDate()!==d) return null
    const day = [y,pad(m),pad(d)].join('-')
    return {start:day,end:day,month:day.slice(0,7),periodLabel:date.toLocaleDateString('pt-BR'),token:(isoDay || namedDay)![0]}
  }
  const token = normalized.match(new RegExp(MONTH_PERIOD_PATTERN))?.[0]
  if (!token) return null
  let year = reference.getFullYear(), month = reference.getMonth() + 1
  const civil = (d:Date) => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`
  const day = new Date(year,month-1,reference.getDate(),12)
  if (/^(hoje|ontem|esta semana|semana passada|ultimos)/.test(token)) {
    const end = new Date(day), start = new Date(day)
    if (token === 'ontem') {start.setDate(start.getDate()-1);end.setDate(end.getDate()-1)}
    if (token.includes('semana')) {
      start.setDate(start.getDate()-((start.getDay()+6)%7)-(token.includes('passada')?7:0))
      if (token.includes('passada')) {end.setTime(start.getTime());end.setDate(end.getDate()+6)}
    }
    if (token.startsWith('ultimos')) start.setDate(start.getDate()-Number(token.match(/\d+/)?.[0])+1)
    return {start:civil(start),end:civil(end),month:civil(start).slice(0,7),periodLabel:`${token} · ${civil(start).split('-').reverse().join('/')} a ${civil(end).split('-').reverse().join('/')}`,token}
  }
  if (/^(?:em|no ano de) 20\d{2}$/.test(token)) {
    year = Number(token.slice(-4))
    return {start:`${year}-01-01`,end:`${year}-12-31`,month:`${year}-01`,periodLabel:`ano de ${year}`,token}
  }
  if (/ano/.test(token)) {
    if (/passado|anterior/.test(token)) year--
    return {start:`${year}-01-01`,end:`${year}-12-31`,month:`${year}-01`,periodLabel:`ano de ${year}`,token}
  }
  if (/passado|anterior/.test(token)) {
    const prev = new Date(year, month - 2, 15, 12)
    year = prev.getFullYear(); month = prev.getMonth() + 1
  } else if (/^20\d{2}-/.test(token)) {
    [year, month] = token.split('-').map(Number)
  } else if (token.split('/').length === 3) {
    const [day, m, y] = token.split('/').map(Number)
    const date = new Date(y, m - 1, day, 12)
    if (date.getDate() !== day || date.getMonth() !== m - 1) return null
    const civil = `${y}-${pad(m)}-${pad(day)}`
    return {start:civil,end:civil,month:`${y}-${pad(m)}`,periodLabel:date.toLocaleDateString('pt-BR'),token}
  } else if (token.includes('/')) {
    const [m, y] = token.split('/')
    month = Number(m); year = y.length === 2 ? 2000 + Number(y) : Number(y)
  } else {
    const named = token.match(new RegExp(`^${MONTH_WORDS}(?:\\s+(?:de\\s+)?(20\\d{2}))?$`))
    if (named) { month = MONTHS[named[1]]; if (named[2]) year = Number(named[2]) }
  }
  return { ...monthAt(year, month), token }
}

/** Context is a scope qualifier, not a category or a new query. */
export function stripCertimContext(input: string) {
  return fold(input).replace(/\b(?:na|no|da|do|em|para a?|contexto(?: da| de| do)?|somente|apenas)\s+(?:empresa|pessoal|dfl|pj|pf)\b/g, ' ').replace(/\s+/g,' ').trim()
}

export type LocalFinancialIntentGuard = {
  wantsBalance: boolean
  wantsReceivables: boolean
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
  const normalized = stripCertimContext(input)
  const metricText = normalized.replace(new RegExp(MONTH_PERIOD_PATTERN, "g"), "").replace(/\b(?:(?:os|as) )?(?:pendentes?|realizad[oa]s?|quitad[oa]s?|pag[oa]s?|em aberto)\b/g, "").replace(/\s+(?:em|no|do|de|neste|nesse)\s*$/, '').trim()
  const wantsReceivables = /\b(?:a receber|para receber|pra receber|quem me deve)\b/.test(normalized)
  const balanceText = normalized.replace(/\bquanto (?:eu )?(?:tenho|falta) (?:para|pra|a) receber\b/g,'')
  const wantsBalance = !/\bsaldo (?:projetado|previsto|estimado|futuro)\b/.test(normalized) && /\b(?:saldo|quanto tenho|quanto tem|em caixa|disponivel em contas?|total nas contas?)\b/.test(balanceText)
  const wantsCards = /\b(?:faturas?|cart(?:ao|oes)|limite(?:s)? (?:do|de)? ?cart(?:ao|oes)?)\b/.test(normalized)
  const wantsProjection = /\b(?:projec(?:ao|oes)|projetad[oa]s?|previs(?:ao|oes)|projeta(?:r)?|fechamento|fechar o mes|vai fechar|se continuar|estimativa|ritmo|quanto vou (?:gastar|fechar|sobrar))\b/.test(normalized)
  const wantsIncome = /\b(?:recebi|ganhei|receitas?|entradas?|quanto entrou)\b/.test(normalized)
  const wantsTopCategory = /\b(?:por categoria|categoria com mais gastos|categoria (?:em que|que) (?:eu )?mais gastei|onde (?:eu )?mais gastei|categorias que mais gastei|distribuicao de gastos|categoria (?:com )?(?:a )?maior despesa|maior gasto por categoria|maior categoria de (?:despesas|gastos)|categoria (?:que )?mais (?:consome|pesa)|categoria (?:com |de )?(?:maior|mais alto) (?:gasto|despesa)|maior despesa|maior gasto|qual categoria (?:mais|teve mais|teve menos)|(?:maior|menor) categoria(?: de (?:despesas|gastos))?|categoria (?:com |de )?(?:menor|menos) (?:gasto|gastos|despesa|despesas)|onde (?:eu )?menos gastei)\b/.test(normalized)
  const namedCategory = /\b(?:gastei|gasto|gastos|despesa|despesas|categoria|categorias|saidas)\b/.test(normalized) ? [...categories].sort((a,b) => b.name.length - a.name.length).find((c) => c?.name && (` ${normalized.replace(/[^a-z0-9 ]/g, " ")} `).includes(` ${fold(c.name)} `)) || null : null
  const explicitMissingMatch = !wantsTopCategory
    ? metricText.match(/\bcategoria\s+([a-z0-9\s]{2,40})$/)
    : null
  const hasExplicitNamedExpense = Boolean(
    !wantsTopCategory && (namedCategory || /\b(?:gastei|gasto|despesas?)\s+(?:com|em|na categoria|de categoria|de|da|do)\s+/.test(metricText))
  )
  const wantsCategory = Boolean(!wantsTopCategory && (namedCategory || explicitMissingMatch || hasExplicitNamedExpense))

  const wantsExpense = !wantsTopCategory && !wantsCategory && /\b(?:gastei|gastos?|despesas?|saidas?)\b/.test(normalized)
  const topics: string[] = []
  if (wantsBalance) topics.push('saldo em contas')
  if (wantsReceivables) topics.push('valores a receber')
  if (wantsCards) topics.push('cartões/faturas')
  if (wantsProjection) topics.push('projeção de fechamento')
  if (wantsIncome) topics.push('receitas')
  if (wantsExpense) topics.push('despesas')
  if (wantsTopCategory) topics.push('gastos por categoria')
  else if (wantsCategory) topics.push(`categoria${namedCategory ? ` (${namedCategory.name})` : ''}`)

  return {
    wantsBalance,
    wantsReceivables,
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
  const matchedCategories = categoryName ? categories.filter(item => fold(item.name) === categoryName) : []
  const chosen = matchedCategories.length === 1 ? matchedCategories[0] : null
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
  const normalized = stripCertimContext(input)
  if (!normalized || normalized.length > 500) return null
  const ref = params.reference || new Date()
  const ctxLabel = params.context === 'dfl' ? 'Empresa' : 'Pessoal'
  const brl = (v: number) =>
    `R$ ${(Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  // GP-F02: resolve período explicitamente pedido; nunca troca silenciosamente pelo mês atual
  if (/\b(?:\d{1,2}\/\d{1,2}\/\d{4}|20\d{2}-\d{2}-\d{2}|dia \d{1,2})\b/.test(normalized) && !findCertimMonth(normalized,ref)) return {
    title: 'Período inválido', lines: ['Informe uma data válida no calendário. Nenhum total foi presumido.'],
  }
  const periodTokens = normalized.match(new RegExp(MONTH_PERIOD_PATTERN,'g')) || []
  const spans = periodTokens.map(token => findCertimMonth(token,ref))
  if (spans.some(span => !span)) return {title:'Período inválido',lines:['Uma das datas não é válida. Nenhum total foi presumido.']}
  const periods = spans.filter((span): span is NonNullable<typeof span> => span !== null)
  const isRange = periods.length === 2 && /\b(?:entre|desde|de)\b.*\b(?:ate|a|e)\b/.test(normalized) &&
    (/\b(?:entre|desde|ate)\b/.test(normalized) || /\d\s+a\s+\d/.test(normalized)) &&
    !/\b(?:compar|versus|diferen[cç]a)\w*/.test(normalized)
  const range = isRange ? {start:periods[0].start,end:periods[1].end,month:periods[0].month,
    periodLabel: periods[0].periodLabel+' a '+periods[1].periodLabel} : null
  if (range && range.start > range.end) return {title:'Intervalo inválido',lines:['A data inicial é posterior à final. Nenhum total foi presumido.']}
  const requestedState = /\b(?:pendentes?|em aberto|a pagar|nao pag[oa]s?)\b/.test(normalized) ? 'pending' :
    /\b(?:realizad[oa]s?|quitad[oa]s?|pag[oa]s?|liquidad[oa]s?)\b/.test(normalized) ? 'realized' : null
  const stateLabel = requestedState === 'pending' ? 'pendente' : 'realizado'
  const resolveExplicitSpan = () => range || findCertimMonth(normalized, ref) || monthAt(ref.getFullYear(), ref.getMonth() + 1)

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
    const selected = requestedState ? states[requestedState] : null
    if (selected) lines.unshift('Filtro '+stateLabel+': **'+brl(kind === 'income' ? selected.income : kind === 'flow' ? selected.income-selected.expense : selected.expense)+'** ('+selected.count+' lançamento(s)).')
    return { lines: [...lines, 'Fonte: Extrato local, período e contexto acima. Pendente não é quitado; previsão é consultada separadamente.'],
      sourceItems: (selected?.rows || states.rows).slice(0,8).map(tx => ({id:tx.id, date:tx.date || undefined, description:(tx as any).description, amount:Number(tx.amount)||0, status:states.realized.rows.includes(tx) ? 'done' : 'pending'})),
      states }
  }

  const explicitContext = fold(input).match(/\b(?:na|no|da|do|em|contexto(?: da| de| do)?)\s+(empresa|pessoal|dfl|pj|pf)\b/)?.[1]
  if (explicitContext && (/^(empresa|dfl|pj)$/.test(explicitContext) ? 'dfl' : 'personal') !== params.context) {
    return { title: 'Contexto diferente', lines: ['Alterne para o contexto solicitado antes de consultar seus dados. Nenhum valor do outro contexto foi usado.'] }
  }
  const intent = detectLocalFinancialIntentGuard(input, params.categories)
  const { wantsBalance, wantsCards, wantsProjection, wantsCategory, namedCategory: namedCat, explicitMissingMatch: explicitMissing } = intent

  // Comparison is an operation over comparable slices, not a competing keyword.
  // Every operand uses the same financial authority, state and context.
  const comparison = /\b(?:compar\w*|versus|vs|diferenca|variacao|cresceu|caiu|aumentou|diminuiu)\b/.test(normalized)
  const categoryWords = (value:string) => ' '+fold(value).replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim()+' '
  const namedCategories = params.categories.filter(c=>c.name && categoryWords(normalized).includes(categoryWords(c.name)))
    .sort((a,b)=>categoryWords(normalized).indexOf(categoryWords(a.name))-categoryWords(normalized).indexOf(categoryWords(b.name)))
  const hasExpense = /\b(?:gastei|gasto|gastos|despesa|despesas|saidas)\b/.test(normalized)
  const hasIncome = /\b(?:recebi|ganhei|receitas?|entradas?)\b/.test(normalized)
  if (comparison || (!isRange && periods.length > 1 && !intent.isCompound && (hasExpense || hasIncome))) {
    if (wantsBalance || wantsCards || wantsProjection || /\bconta\b/.test(normalized) || periods.length > 2 ||
        (/\b(?:pendentes?|em aberto|a pagar|nao pag[oa]s?)\b/.test(normalized) && /\b(?:realizad[oa]s?|quitad[oa]s?|liquidad[oa]s?)\b/.test(normalized)) ||
        (namedCategories.length > 1 && periods.length > 1) || (hasIncome && hasExpense && periods.length > 1))
      return {title:'Comparação precisa de critérios',lines:['Indique dois valores comparáveis, com a mesma base e contexto. Não presumi uma comparação entre bases diferentes.']}
    const metric = hasIncome && !hasExpense ? 'income' : 'expense'
    const basis = requestedState || 'competence'
    const basisLabel=basis==='competence'?'competência reconhecida':basis==='pending'?'pendente':'realizado'
    const slices: {label:string;span:ReturnType<typeof monthAt>;id?:string;metric:'income'|'expense'}[]=[]
    if (periods.length===2) {
      for(const span of periods) slices.push({label:span.periodLabel,span,id:namedCategories[0]?.id,metric})
    } else if (namedCategories.length===2) {
      for(const category of namedCategories) slices.push({label:category.name,span:resolveExplicitSpan(),id:category.id,metric})
    } else if(hasIncome && hasExpense) {
      slices.push({label:'Receitas',span:resolveExplicitSpan(),metric:'income'},{label:'Despesas',span:resolveExplicitSpan(),metric:'expense'})
    }
    if(slices.length!==2 || (!hasIncome&&!hasExpense) || new Set(namedCategories.map(c=>fold(c.name))).size!==namedCategories.length) {
      return {title:'Comparação precisa de critérios',lines:['Informe os dois períodos ou categorias e a métrica desejada. Nenhum valor foi presumido.']}
    }
    if(wantsCategory && !namedCategories.length && /\bcategoria\b|\b(?:gastos?|despesas?|gastei)\s+(?:com|da|do)\s+[a-z]/.test(normalized.replace(new RegExp(MONTH_PERIOD_PATTERN,'g'),' ').replace(/\s+(?:com|de|em|no|e|a)\s*$/,''))) return {title:'Categoria não identificada',lines:['Informe a categoria cadastrada antes da comparação.']}
    const values=slices.map(slice=>{
      const states=getFinancialStateBreakdown(params.transactions.filter(tx=>slice.metric==='income'?tx.type==='income':isExpenseTransaction(tx)),
        {context:params.context,start:slice.span.start,end:slice.span.end,categoryId:slice.id,paidInvoiceIds:new Set((params.creditInvoices||[]).filter(i=>i.status==='paid').map(i=>String(i.id)))})
      const state=states[basis]
      const cents=(row:typeof state)=>Math.round((slice.metric==='income'?row.income:row.expense)*100)
      return {...slice,cents:cents(state),count:state.count,realized:cents(states.realized),pending:cents(states.pending)}
    })
    const [a,b]=values
    const difference=b.cents-a.cents
    return {title:'Comparação ('+ctxLabel+' · '+basisLabel+')',lines:[
      ...values.flatMap(v=>[(v.label===v.span.periodLabel?v.label:v.label+' · '+v.span.periodLabel)+': **'+brl(v.cents/100)+'** ('+v.count+' lançamento(s) local(is)).',
        ...(basis==='competence'?['Realizado: '+brl(v.realized/100)+' · pendente: '+brl(v.pending/100)+'.']:[])]),
      'Diferença (segundo − primeiro): **'+brl(difference/100)+'**.',
      ...(a.cents>0?['Variação sobre a primeira base: '+(difference/a.cents*100).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%.']:['Variação percentual indisponível quando a primeira base é zero.']),
      ...(basis==='competence'?['A competência reconhecida inclui compras no cartão ainda não baixadas; pendências fora do cartão não integram essa base. Realizado e pendente são estados, não parcelas para somar à competência.']:[]),
      'Fonte: Extrato local · '+basisLabel+'. Ausência de registros locais não confirma ausência no servidor.'
    ]}
  }
  // A list of named categories without explicit comparison must not choose the first.
  if(namedCategories.length>1 && wantsCategory) return {title:'Categorias solicitadas',lines:['Identifiquei '+namedCategories.map(c=>c.name).join(' e ')+'. Informe se deseja comparar as categorias ou consultar uma delas; não escolhi uma arbitrariamente.']}
  // Preserve the individual periods in explicit clauses. Never collapse different metrics
  // into one number or silently assign an ambiguous period to another clause.
  if (intent.isCompound) {
    const explicitPeriods = normalized.match(new RegExp(MONTH_PERIOD_PATTERN, 'g')) || []
    if (range) return {title:'Consulta composta com intervalo',lines:['Identifiquei o intervalo '+range.periodLabel+'. Informe uma métrica por consulta para não atribuir datas incorretas.']}
    const sharedPeriod = explicitPeriods.length === 1 ? explicitPeriods[0] : ''
    // Break at semantic separators, not at commas used by numbers.
    const clauses = normalized.split(/\s+(?:e|tambem|alem disso|bem como)\s+|[;?]\s*|,(?=\s*[a-z])\s*/).filter(Boolean)
    let results = clauses.length > 1 ? clauses.map(clause => solveCertimLocalFallback(sharedPeriod && !findCertimMonth(clause, ref) && !detectLocalFinancialIntentGuard(clause).wantsBalance ? `${clause} em ${sharedPeriod}` : clause, params)) : []
    // Some natural queries share one verb ("saldo, receitas e despesas"). A
    // structured intent plan covers each metric once, rather than choosing the first.
    const clauseTopics = new Set(clauses.flatMap(clause=>detectLocalFinancialIntentGuard(clause,params.categories).topics))
    const completeClauses = intent.topics.every(topic=>clauseTopics.has(topic))
    if ((!results.length || !results.every(Boolean) || !completeClauses) && explicitPeriods.length <= 1) {
      const suffix = sharedPeriod ? ` em ${sharedPeriod}` : ''
      const plan = [
        intent.wantsBalance && 'qual meu saldo',
        intent.wantsReceivables && 'valores a receber',
        intent.wantsCards && `faturas${suffix}`,
        intent.wantsIncome && `quanto recebi${suffix}`,
        intent.wantsExpense && `quanto gastei${suffix}`,
        intent.wantsTopCategory && `gastos por categoria${suffix}`,
        intent.wantsCategory && namedCat && `quanto gastei com ${namedCat.name}${suffix}`,
        intent.wantsProjection && `projecao${suffix}`,
      ].filter((query): query is string => typeof query === 'string')
      if (plan.length === intent.topics.length && !/\b(?:na|pela|da) conta\b/.test(normalized)) results = plan.map(query => solveCertimLocalFallback(query + (requestedState === 'pending' ? ' pendentes' : requestedState === 'realized' ? ' realizadas' : ''), params))
      else results=[]
    }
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

  if (periods.length > 1 && !range) return {title:'Períodos múltiplos',lines:['Informe qual métrica pertence a cada período. Não reduzi duas datas a um único mês.']}
  // Receivables are not cash. Reuse the existing named control of debtors,
  // including partial settlements; do not substitute the balance of accounts.
  if (intent.wantsReceivables) {
    const question = interpretFinancialQuestion360('valores a receber',ref)
    if (question) {
      const answer=answerFinancialQuestion360(question,{debts:params.commitments?.debts as any},params.context)
      return {title:`${answer.title} (${ctxLabel})`,lines:[answer.detail,
        ...(answer.total === undefined ? [] : [`A receber, ainda não quitado: **${brl(answer.total)}** (${answer.count} registro(s)).`]),
        ...(answer.items || []).map(item=>`- ${item.label}: **${brl(item.amount || 0)}**`)]}
    }
  }
  // The indexed Search answer and the conversation share the exact account/category
  // resolution, including pending vs settled; never silently drop a named account.
  const scoped = interpretScopedFinancialQuestion(normalized,ref)
  if (scoped && (scoped.accountQuery || scoped.categoryQuery) && !range) {
    const answer = answerScopedFinancialQuestion(scoped,params.transactions,params.categories,
      (params.accounts || []).filter(a=>a.context === params.context),params.context,
      new Set((params.creditInvoices || []).filter(i=>i.status==='paid').map(i=>String(i.id))))
    const title = `${answer.title} (${ctxLabel} · ${scoped.period.label})`
    const labels = [answer.account && `Conta: ${answer.account}.`, answer.category && `Categoria: ${answer.category}.`].filter(Boolean) as string[]
    return {title,lines:[...labels,answer.detail,...(answer.realizedAmount === undefined ? [] : [
      `Realizado: **${brl(answer.realizedAmount)}** · pendente: **${brl(answer.pendingAmount || 0)}**.`,
      ...(answer.amount === undefined ? [] : [`Por competência: **${brl(answer.amount)}**.`])
    ])],sourceItems:answer.records?.map(item=>({id:item.id,description:item.label,date:item.date,amount:item.amount,status:item.status}))}
  }
  if (/\b(?:na|pela|da) conta\b/.test(normalized) && (intent.wantsExpense || intent.wantsIncome || intent.wantsCategory)) {
    return {title:'Consulta por conta',lines:['Não identifiquei com segurança o nome da conta e o período. Informe a conta e um período válido; não somei outras contas.']}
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
    const requestedAccount = normalized.match(/\b(?:na|da|pela) conta (.+)$/)?.[1]
    const matchedAccounts=requestedAccount?activeAccounts.filter(a=>fold(a.name||'')===requestedAccount):activeAccounts
    if(requestedAccount && matchedAccounts.length!==1) return {title:'Conta não identificada',lines:['Informe o nome exato da conta ativa. Nenhum saldo de outra conta foi presumido.']}
    if(findCertimMonth(normalized,ref))return {title:'Saldo atual registrado',lines:['Não há garantia de saldo histórico por data. Consulte o fluxo do período ou retire a data para obter o saldo atualmente registrado.']}
    const totalCents = matchedAccounts.reduce((acc: number, a: any) => acc + Math.round((Number(a.balance) || 0) * 100), 0)
    return {
      title: `Saldo em contas (${ctxLabel})`,
      lines: [
        `Saldo atual registrado (contas ativas locais): **${brl(totalCents / 100)}** (${matchedAccounts.length} conta${matchedAccounts.length === 1 ? '' : 's'}).`,
        ...matchedAccounts.slice(0, 6).map((a: any) => `- ${a.name || 'Conta'}: **${brl(Number(a.balance) || 0)}**`),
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
    if (span.start !== `${span.month}-01` || span.end !== monthAt(Number(span.month.slice(0,4)),Number(span.month.slice(5))).end) return {title:'Faturas por mês',lines:['Selecione um mês completo para consultar o ciclo de faturas.']}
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
    if (span.start !== `${span.month}-01` || span.end !== monthAt(Number(span.month.slice(0,4)),Number(span.month.slice(5))).end) return {title:'Horizonte de projeção',lines:['Informe um mês completo para a projeção mensal; o Radar de Caixa mostra o horizonte diário.']}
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
      normalized.replace(new RegExp(MONTH_PERIOD_PATTERN, 'g'), '').replace(/\s+(?:em|no|do|de|neste|nesse)\s*$/, '').trim().match(/\b(?:gastei|gasto|despesas?)\s+(?:com|em|na categoria|de categoria|de|da|do)\s+(.+?)(?=\s+(?:em|no|neste|nesse|deste|do)\s+(?:mes|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|\d)|$)/)?.[1]?.trim()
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
      : intent.wantsIncome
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
    const minRank = /\b(?:menor|menos|mais baix[oa])\b/.test(normalized)
    const rankedCategories = answer.breakdown?.slice().sort((a,b)=>minRank?a.amount-b.amount:b.amount-a.amount)
    const leaders=rankedCategories?.filter(item=>item.amount===rankedCategories[0].amount).map(item=>item.name).join(' e ')
    const lines = [...states.lines, ...(leaders ? [(minRank?'Menor':'Maior')+' categoria por competência: **'+leaders+'**.'] : [])]
    if (/\b(?:maior|menor) (?:despesa|gasto|receita)\b/.test(normalized) && !/\bcategorias?\b/.test(normalized)) {
      const source=requestedState?states.states[requestedState].rows:states.states.competence.rows
      const ordered=[...source].sort((a,b)=>(/\bmenor\b/.test(normalized)?1:-1)*(Number(a.amount)-Number(b.amount)))
      if(ordered[0]) {
        const row=ordered[0]
        lines.unshift('Lançamento de destaque ('+(requestedState?stateLabel:'competência')+'): **'+((row as any).description||params.categories.find(c=>c.id===row.category_id)?.name||'Lançamento')+' · '+brl(Number(row.amount))+'**.')
      }
    }
    if (requestedState && kind === 'top-category') {
      const grouped=new Map<string,number>()
      for(const row of states.states[requestedState].rows){const id=row.category_id||'';grouped.set(id,(grouped.get(id)||0)+Math.round(Number(row.amount||0)*100))}
      const ranked=Array.from(grouped).sort((a,b)=>/\bmenor\b/.test(normalized)?a[1]-b[1]:b[1]-a[1])
      return {title:'Categorias · '+stateLabel+' ('+ctxLabel+' · '+span.periodLabel+')',lines:[...states.lines,...ranked.map(([id,amount],i)=>'- '+(i===0?'Destaque: ':'')+(params.categories.find(c=>c.id===id)?.name||'Sem categoria')+': **'+brl(amount/100)+'**')],sourceItems:states.sourceItems}
    }
    if (answer.state === 'no-data' && !states.states.rows.length) {
      const metricLabel = kind === 'income' ? 'Receitas do período' : kind === 'flow' ? 'Fluxo do período' : kind === 'top-category' ? 'Gastos por categoria' : 'Despesas do período'
      return { title: `${answer.title} · ${metricLabel} (${ctxLabel} · ${span.periodLabel})`, lines: [answer.detail, ...states.lines] }
    }
    if (answer.breakdown?.length) {
      lines.push(`Total de despesas por competência: **${brl(answer.expense)}** (${answer.count}).`)
      for (const item of rankedCategories || answer.breakdown) {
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

  if (/\b(?:autoridade financeira|fonte dos valores|origem dos valores|criterio financeiro|o que (?:voce|certim) (?:faz|pode|consegue)|como (?:voce|certim) (?:funciona|calcula)|quais (?:sao )?suas capacidades)\b/.test(normalized)) return {
    title: `Autoridade financeira local (${ctxLabel})`,
    lines: ['Posso consultar os registros locais em modo de leitura, sem movimentar dinheiro ou alterar lançamentos. Saldo: contas ativas. Despesas e receitas: Extrato local por contexto e período; compras no cartão entram por competência, mas não são quitadas enquanto pendentes.', 'Faturas: registros persistidos e compras vinculadas. Projeções: saldo registrado, compromissos e estimativa de fluxo, sem contar pagamentos de faturas duas vezes.'],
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
  const priorMonth = findCertimMonth(previous, reference)
  const priorPeriods = fold(previous).match(new RegExp(MONTH_PERIOD_PATTERN,'g')) || []
  const corrected = normalized.match(/^(?:na verdade|corrigindo|nao(?:,| quero)?|quis dizer|eu quis dizer)\s*[, ]*\s*(?:quero (?:ver )?)?(?:as |os |o |a )?(.+)$/)
  const candidate = (corrected?.[1] || normalized.replace(/^e\s+/, '')).replace(/^(?:quero|prefiro|mostre)\s+/, '').replace(/\s*,?\s*(?:nao|em vez de) (?:o |a |as |os )?(?:saldo|receitas?|despesas?|gastos?|projecao|faturas?)$/, '')
  const currentIntent = detectLocalFinancialIntentGuard(candidate)
  if (/^(?:(?:e|so|somente|apenas) )?(?:os |as )?(?:pendentes?|realizad[oa]s?|quitad[oa]s?|pag[oa]s?|em aberto)$/.test(candidate)) {
    return previous.replace(/\b(?:pendentes?|realizad[oa]s?|quitad[oa]s?|pag[oa]s?|em aberto)\b/gi,'').trim()+' '+candidate
  }
  if ((corrected || /^e\s+/.test(normalized)) && currentIntent.topics.length && !findCertimMonth(candidate, reference)) {
    const metric = currentIntent.topics.length === 1 && !currentIntent.wantsTopCategory && !currentIntent.wantsCategory && !/\b(?:maior|menor|mais|menos|compar\w*)\b/.test(candidate) ? currentIntent.wantsIncome ? 'quanto recebi' : currentIntent.wantsExpense ? 'quanto gastei' : currentIntent.wantsTopCategory ? 'gastos por categoria' : null : null
    const topic = metric || candidate
    const suffix = priorPeriods.length > 1 ? (/\b(?:entre|desde|ate)\b/.test(fold(previous)) && !/\bcompar\w*\b/.test(fold(previous)) ? 'entre '+priorPeriods.join(' e ') : priorPeriods.join(' e ')) : priorMonth ? priorMonth.start === `${priorMonth.month}-01` && priorMonth.end === monthAt(Number(priorMonth.month.slice(0,4)),Number(priorMonth.month.slice(5))).end ? priorMonth.month.split('-').reverse().join('/') : priorMonth.token : ''
    return suffix && !currentIntent.wantsBalance ? `${topic} em ${suffix}` : topic
  }
  const singleMonth = findCertimMonth(candidate, reference)
  if (singleMonth && !currentIntent.topics.length && /^(?:em |no |mes de |no mes de )?[a-z0-9 /-]+$/.test(candidate)) {
    const previousIntent = detectLocalFinancialIntentGuard(previous)
    if (previousIntent.topics.length) {
      const head = stripCertimContext(previous).replace(new RegExp(MONTH_PERIOD_PATTERN, 'g'), '').replace(/\s+(?:em|no|de|do)\s*$/, '').trim()
      if (head) return `${head} em ${singleMonth.start === `${singleMonth.month}-01` && singleMonth.end === monthAt(Number(singleMonth.month.slice(0,4)),Number(singleMonth.month.slice(5))).end ? singleMonth.month.split('-').reverse().join('/') : singleMonth.token}`
    }
  }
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
