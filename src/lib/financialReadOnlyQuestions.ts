/** R430 — perguntas financeiras locais, deterministicas e apenas de leitura.
 * O Gemini continua sendo o dono da conversa aberta; este motor so responde
 * frases com periodo e metrica inequivocos. Nunca calcula saldo bancario.
 */
import {
  filterRealizedFinancialTransactions,
  getFinancialFlowSummary,
  getFinancialStateBreakdown,
  getAccountBalanceEvidence,
  isExpenseTransaction,
  classifyTemporalStatus,
  formatCivilDateBR,
  type FinancialTransactionLike,
} from '@/lib/financialMetrics'
import { scopeFinancialCategories } from '@/lib/transactionCategoryOperations'
import { getCardLimitSnapshot, getCardCycleFinancialSnapshot } from '@/lib/cardOperations'
import { buildMonthlyCashProjection } from '@/lib/financialProjection'
import { resolveKnownCommitments, type CommitmentSources } from '@/lib/financialCommitments'
import { civilISO } from '@/lib/financialForecast'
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
export type LocalNamedCategory = { id: string; name: string; context?: string | null; type?: string | null; is_archived?: boolean | null }
export type ReadOnlyCategoryBreakdownItem = { id: string; name: string; amount: number; count: number }
export type ReadOnlySourceItem = { id?: string; date?: string; description?: string; amount: number; status?: string | null; metric?: 'income' | 'expense'; account?: string; scope?: string }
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
const MONTH_WORDS = '(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez(?!\\s+(?:maiores|menores|primeir[oa]s|ultim[oa]s|despesas?|gastos?|receitas?|entradas?|saidas?|categorias?|lancamentos?|itens?|resultados?|posicoes?|compras?|faturas?|contas?|registros?)\\b))'

/** Civil month parsing: never delegate human dates to Date.parse. */
const MONTH_PERIOD_PATTERN = String.raw`(?:\b20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b|\bdia (?:0?[1-9]|[12]\d|3[01])(?: de [a-z]+(?: de 20\d{2})?)?\b(?![/\d])|\b(?:hoje|ontem|esta semana|semana passada|ano passado|ano anterior|este ano|esse ano|neste ano|ultimos (?:7|15|30|60|90) dias)\b|\b(?:0?[1-9]|[12]\d|3[01])/(?:0?[1-9]|1[0-2])/20\d{2}\b|\b(?:mes passado|mes anterior|mes atual|este mes|esse mes|neste mes|nesse mes)\b|\b(?:20\d{2})-(?:0[1-9]|1[0-2])\b|\b(?:em|no ano de) 20\d{2}\b(?![-/])|\b(?:0?[1-9]|1[0-2])/(?:20\d{2}|\d{2})\b|\b${MONTH_WORDS}(?:\s+(?:de\s+)?20\d{2})?\b)`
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

/** R29-P0: Canonical detector for explicitly requested financial context.
 * Ignores quoted literal descriptions. Never silently substitutes one context for another. */
export function detectExplicitCertimContext(
  input: string,
  entities: readonly LocalNamedCategory[] = []
): 'dfl' | 'personal' | 'both' | null {
  const unquotedRaw = fold(input).replace(/(".*?"|“.*?”|'.*?')/g, ' ')
  const unquoted = entities.length ? protectEntityNames(unquotedRaw, entities).masked : unquotedRaw
  const ctxPrefix = '(?:na|no|da|do|em|para\\s+a?|para\\s+o|pro|pra|de|entre|tanto|quanto|contexto(?:\\s+(?:da|de|do))?|somente|apenas|so)'
  const ctxNoun = '(?:(?:a|o)\\s+)?(?:(?:minha|meu)\\s+)?(?:(?:conta|base|area|lado|vida|escopo|negocio)\\s+)?'
  const metricHead = '(?:receitas?|despesas?|gastos?|saldo|faturas?|cart(?:ao|oes)|resumo|projecao|lancamentos?|categorias?|contas?|pendencias?|obrigacoes?|movimentacoes?)'
  const dflTerm = '(?:empresa|empresas|dfl|pj|empresari(?:al|ais)|pessoa\\s+juridica)'
  const personalTerm = '(?:pessoal|pessoais|pf|pessoa\\s+fisica)'
  const mentionsDfl = new RegExp(
    `\\b${ctxPrefix}\\s+${ctxNoun}${dflTerm}\\b|\\b${metricHead}\\s+(?:da\\s+|do\\s+|de\\s+)?${dflTerm}\\b|^(?:empresa|dfl|pj)\\s*[:,—-]`
  ).test(unquoted)
  const mentionsPersonal = new RegExp(
    `\\b${ctxPrefix}\\s+${ctxNoun}${personalTerm}\\b|\\b${metricHead}\\s+(?:da\\s+|do\\s+|de\\s+)?${personalTerm}\\b|^(?:pessoal|pf)\\s*[:,—-]`
  ).test(unquoted)
  const mixedPair =
    new RegExp(`\\b${dflTerm}\\b[\\s,]*(?:e|ou|vs|versus|contra|x|quanto|com|entre)\\b.*\\b${personalTerm}\\b`).test(unquoted) ||
    new RegExp(`\\b${personalTerm}\\b[\\s,]*(?:e|ou|vs|versus|contra|x|quanto|com|entre)\\b.*\\b${dflTerm}\\b`).test(unquoted)
  if ((mentionsDfl && mentionsPersonal) || mixedPair) return 'both'
  if (mentionsPersonal) return 'personal'
  if (mentionsDfl) return 'dfl'
  return null
}

/** Context is a scope qualifier, not a category or a new query. */
export function stripCertimContext(input: string) {
  return fold(input)
    .replace(/\b(?:na|no|da|do|em|para\s+a?|para\s+o|pro|pra|contexto(?:\s+(?:da|de|do))?|somente|apenas|so)\s+(?:(?:a|o)\s+)?(?:(?:minha|meu)\s+)?(?:(?:base|area|lado|vida|escopo|negocio)\s+)?(?:empresa|empresas|pessoal|dfl|pj|pf|pessoais|empresari(?:al|ais)|pessoa\s+fisica|pessoa\s+juridica)\b/g, ' ')
    .replace(/^(?:empresa|pessoal|dfl|pj|pf)\s*[:,—-]\s*/g, '')
    .replace(/\s+(?:pessoal|pessoais|pf|empresarial|empresariais|pj|dfl)(?=\s|$|[?.!,;:])/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export type LocalFinancialIntentGuard = {
  wantsBalance: boolean
  wantsAvailable: boolean
  wantsOverdue: boolean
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

const CANONICAL_INCOME_RE = /\b(?:recebi|recebeu|recebemos|ganhei|ganhou|receitas?|entradas?|entrou|entraram|valores?\s+recebidos?|faturamento|faturou)\b/
const CANONICAL_EXPENSE_RE = /\b(?:gastei|gastou|gastamos|gastos?|despesas?|saidas?|saiu|sairam|paguei|pagou|pagamos|valores?\s+pagos?)\b/

/** GP-F03: autoridade única de detecção de intenção composta antes da escolha do interpretador.
 * Não cria um terceiro motor de resposta — apenas impede captura parcial por regexes estreitos. */
export function detectLocalFinancialIntentGuard(
  input: string,
  categories: readonly LocalNamedCategory[] = []
): LocalFinancialIntentGuard {
  const normalized = stripCertimContext(input)
  const metricText = normalized.replace(new RegExp(MONTH_PERIOD_PATTERN, "g"), "").replace(/\b(?:(?:os|as) )?(?:pendentes?|realizad[oa]s?|quitad[oa]s?|pag[oa]s?|em aberto)\b/g, "").replace(/\s+(?:em|no|do|de|neste|nesse)\s*$/, '').trim()
  const wantsReceivables = /\b(?:a receber|para receber|pra receber|quem me deve)\b/.test(normalized)
  const hasTemporalObligation = /\b(?:vencid[oa]s?|atrasad[oa]s?|em atraso|vence(?:m|r|ra|rao|ndo|u|ram)?|venciment\w*|por vencer|a vencer|pendenc\w*|obrigac(?:ao|oes)\s+futur\w*|contas?\s+(?:a pagar|pendentes?|atrasadas?|vencidas?|que vencem)|falta(?:m)?\s+pagar|proximos?\s+vencimentos?)\b/.test(normalized)
  const wantsOverdue = hasTemporalObligation && !/\b(?:faturas?|cart(?:ao|oes)|limite)\b/.test(normalized)
  const projectionSignal = /\b(?:projec(?:ao|oes)|projetad[oa]s?|previs(?:ao|oes)|previst[oa]s?|projeta(?:r)?|fechamento|fechar o mes|vai fechar|deve fechar|como fecha|como (?:fica(?:ra)?|vai ficar)(?: o| meu)? saldo|como (?:termino|vou terminar|encerro|vou encerrar)|se continuar|estimativa|expectativa|ritmo|quanto (?:vou|devo) (?:gastar|fechar|sobrar|ter|receber)|quanto (?:vai|deve)?\s*sobrar|sobra(?:ra)? (?:no|ao) (?:fim|final)|saldo (?:ao final|no fim|final|projetado|previsto|estimado|futuro))\b/.test(normalized)
  const balanceText = normalized
    .replace(/\bquanto (?:eu )?(?:tenho|falta) (?:para|pra|a) receber\b/g, '')
    .replace(/\b(?:projec(?:ao|oes)|previs(?:ao|oes)|estimativa)(?: de| do| para o)? saldo\b/g, 'projecao')
    .replace(/\bsaldo (?:ao final|no fim|final|projetado|previsto|estimado|futuro)\b/g, 'projecao')
    .replace(/\bcomo (?:fica(?:ra)?|vai ficar)(?: o| meu)? saldo\b/g, 'projecao')
  const wantsBalance = /\b(?:saldo|quanto tenho|quanto tem|em caixa|disponivel em contas?|total nas contas?)\b/.test(balanceText)
  const wantsCards = /\b(?:faturas?|cart(?:ao|oes)|limite(?:s)? (?:do|de)? ?cart(?:ao|oes)?)\b/.test(normalized)
  const wantsAvailable = !wantsCards && /\b(?:quanto (?:esta|tenho|fica|ha) disponivel|esta disponivel|disponivel(?: hoje| agora| operacional| livre)?|valor livre|livre(?: hoje| agora)?)\b/.test(
    normalized.replace(/\bdisponivel em contas?\b/g, 'saldo')
  )
  const wantsProjection = projectionSignal
  const projectionOnlyExpense = wantsProjection && /\bquanto (?:vou|devo) gastar\b/.test(normalized) && !/\b(?:e|tambem|alem)\b/.test(normalized)
  const projectionOnlyIncome = wantsProjection && /\bquanto (?:vou|devo) receber\b/.test(normalized) && !/\b(?:e|tambem|alem)\b/.test(normalized)
  const wantsIncome = !projectionOnlyIncome && CANONICAL_INCOME_RE.test(normalized)
  const wantsTopCategory = /\b(?:por categoria|categoria com mais gastos|categoria (?:em que|que) (?:eu )?mais gastei|onde (?:eu )?mais gastei|onde (?:eu )?mais recebi|onde (?:eu )?menos recebi|categorias que mais gastei|distribuicao de gastos|categoria (?:com )?(?:a )?maior despesa|maior gasto por categoria|maior categoria de (?:despesas|gastos|receitas|entradas)|categoria (?:que )?mais (?:consome|pesa|gera|gerou|rende|rendeu)|categoria (?:com |de )?(?:o |a )?(?:maior|menor|mais alt[oa]|mais baix[oa]|mais car[oa]|mais barat[oa]) (?:gasto|gastos|despesa|despesas|receita|receitas|valor|valores)|categoria (?:lider|principal|campea|no topo|mais alt[oa]|mais baix[oa]|mais car[oa]|mais barat[oa])|maior despesa|maior gasto|qual categoria (?:mais|teve mais|teve menos)|(?:maior|menor) categoria(?: de (?:despesas|gastos|receitas|entradas))?|categoria (?:com |de )?(?:menor|menos) (?:gasto|gastos|despesa|despesas|receita|receitas)|onde (?:eu )?menos gastei|receitas? por categoria|podio|primeiras?\s+posicoes?|ultimas?\s+posicoes?)\b/.test(normalized)
  const namedCategory = /\b(?:gastei|gasto|gastos|despesa|despesas|recebi|receita|receitas|categoria|categorias|saidas|entradas|obrigac(?:ao|oes)|contas?|venc\w*|atras\w*)\b/.test(normalized) ? [...categories].sort((a,b) => b.name.length - a.name.length).find((c) => c?.name && (` ${normalized.replace(/[^a-z0-9 ]/g, " ")} `).includes(` ${fold(c.name)} `)) || null : null
  const rawMissingMatch = !wantsTopCategory
    ? metricText.match(/\bcategoria\s+([a-z0-9\s]{2,40})$/)
    : null
  const explicitMissingMatch = rawMissingMatch && !NON_ENTITY_HEAD_RE.test(rawMissingMatch[1].trim())
    ? rawMissingMatch
    : null
  const hasExplicitNamedExpense = Boolean(
    !wantsTopCategory && (namedCategory || /\b(?:gastei|gasto|despesas?)\s+(?:com|em|na categoria|de categoria|de|da|do)\s+/.test(metricText))
  )
  const wantsCategory = Boolean(!wantsTopCategory && (namedCategory || explicitMissingMatch || hasExplicitNamedExpense))

  const overdueOnlyExpense = wantsOverdue && !/\b(?:quanto|total|soma|valor total)\b/.test(normalized)
  const wantsExpense = !wantsTopCategory && !wantsCategory && !projectionOnlyExpense && !overdueOnlyExpense && CANONICAL_EXPENSE_RE.test(normalized)
  const topics: string[] = []
  if (wantsBalance) topics.push('saldo em contas')
  if (wantsAvailable) topics.push('disponível operacional')
  if (wantsOverdue) topics.push('obrigações vencidas/hoje')
  if (wantsReceivables) topics.push('valores a receber')
  if (wantsCards) topics.push('cartões/faturas')
  if (wantsProjection) topics.push('projeção de fechamento')
  if (wantsIncome) topics.push('receitas')
  if (wantsExpense) topics.push('despesas')
  if (wantsTopCategory) topics.push(wantsIncome ? 'receitas por categoria' : 'gastos por categoria')
  else if (wantsCategory) topics.push(`categoria${namedCategory ? ` (${namedCategory.name})` : ''}`)

  return {
    wantsBalance,
    wantsAvailable,
    wantsOverdue,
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

type CertimSpan = ReturnType<typeof monthAt>
type CertimMetric = 'income' | 'expense'
type CertimBasis = 'competence' | 'realized' | 'pending' | 'both'
type CategoryFilterMode = 'any' | 'none' | 'present'
type AmountPredicate = { op: 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'between'; cents: number; maxCents?: number }
type CertimExclusions = { excludedCategoryIds: readonly string[]; excludedAccountIds: readonly string[]; excludedDescriptionTerms?: readonly string[]; excludeUncategorized?: boolean }
type CertimSlice = {
  metric: CertimMetric
  span: CertimSpan
  spans?: readonly CertimSpan[]
  category?: LocalNamedCategory
  categories?: readonly LocalNamedCategory[]
  categoryMode?: CategoryFilterMode
  account?: LocalNamedCategory
  accounts?: readonly LocalNamedCategory[]
  excludedCategoryIds?: readonly string[]
  excludedAccountIds?: readonly string[]
  excludedDescriptionTerms?: readonly string[]
  description?: DescriptionPredicate
  amountPredicate?: AmountPredicate
  amountPredicates?: readonly AmountPredicate[]
}
type DescriptionPredicate = { value: string; mode: "prefix" | "contains" | "exact" }
type CertimAnalyticsPlan =
  | { operation: 'compare'; basis: CertimBasis; slices: [CertimSlice, CertimSlice]; aggregate?: 'sum' | 'average'; group?: 'account' | 'category' }
  | { operation: 'union'; basis: CertimBasis; slice: CertimSlice; spans: readonly CertimSpan[] }
  | { operation: 'flow'; basis: CertimBasis; slice: CertimSlice; incomeSlice?: CertimSlice; expenseSlice?: CertimSlice }
  | { operation: 'average'; basis: CertimBasis; slice: CertimSlice }
  | { operation: 'percentage'; basis: CertimBasis; slice: CertimSlice }
  | { operation: 'category'; basis: CertimBasis; slice: CertimSlice }
  | { operation: 'origin'; basis: CertimBasis; slice: CertimSlice; group: 'account' | 'category' }
  | { operation: 'rank'; basis: CertimBasis; slice: CertimSlice; direction: 'min' | 'max'; group: 'category' | 'transaction'; position?: number; limit?: number | 'all'; requestedAttribute?: 'description' }
  | { operation: 'compound'; clauses: { text: string; inherited: CertimExclusions }[] }
  | { operation: 'clarify'; reason: string }

/** R27: Canonical sort direction resolver.
 * Range phrases ("maior para o menor", "decrescente") MUST be evaluated BEFORE
 * standalone tokens ("menor"), otherwise "maior para o menor" falsely flips to ascending. */
function resolveSortDirection(input: string): 'min' | 'max' | null {
  if (/\b(?:do\s+)?maior\s+(?:para\s+o|pro|ao|ate\s+o)\s+menor\b|\bdecrescent\w*\b/.test(input)) return 'max'
  if (/\b(?:do\s+)?menor\s+(?:para\s+o|pro|ao|ate\s+o)\s+maior\b|\bcrescent\w*\b/.test(input)) return 'min'
  if (/maior\s*[→>-]\s*menor/.test(input)) return 'max'
  if (/menor\s*[→>-]\s*maior/.test(input)) return 'min'
  if (/\b(?:menor|menores|menos|mais\s+baix[oa]s?|mais\s+barat[oa]s?|barat[oa]s?|ultim[oa]s?)\b/.test(input)) return 'min'
  if (/\b(?:maior|maiores|mais|mais\s+alt[oa]s?|mais\s+car[oa]s?|car[oa]s?|primeir[oa]s?|top)\b/.test(input)) return 'max'
  return null
}

const WRITTEN_PT_NUMBERS: Record<string, string> = {
  um: '1', uma: '1', dois: '2', duas: '2', tres: '3', quatro: '4', cinco: '5',
  seis: '6', sete: '7', oito: '8', nove: '9', dez: '10', onze: '11', doze: '12',
  treze: '13', catorze: '14', quatorze: '14', quinze: '15', dezesseis: '16',
  dezessete: '17', dezoito: '18', dezenove: '19', vinte: '20', trinta: '30',
}

function normalizeWrittenNumbers(input: string): string {
  return input.replace(/\b(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|catorze|quatorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta)\b/g, (w) => WRITTEN_PT_NUMBERS[w] || w)
}

/** R27/R31: Extract explicit cardinality requested by user ("top 20", "20 maiores", "quinze despesas", "todos").
 * Keeps requested cardinality distinct from visual defaults. */
function parseRequestedLimit(input: string): number | 'all' | undefined {
  if (/\b(?:tod[oa]s|complet[oa]|inteir[oa]|sem\s+limite|lista\s+completa|ranking\s+completo)\b/.test(input)) return 'all'
  const normalizedInput = normalizeWrittenNumbers(input)
  const m =
    normalizedInput.match(/\b(?:top|limite(?:\s+de)?|ranking\s+(?:de|com)|primeir[oa]s|ultim[oa]s)\s+(\d{1,3})\b/) ||
    normalizedInput.match(/\b(?:apenas|somente|so|com)\s+(\d{1,3})\s+(?:maiores|menores|primeir[oa]s|ultim[oa]s|categorias?|lancamentos?|receitas?|despesas?|gastos?|itens?|resultados?|posicoes?)\b/) ||
    normalizedInput.match(/\b(?:os|as|liste|listar|mostre|mostrar|exiba|exibir|traga|trazer|veja|ver)\s+(\d{1,3})\b/) ||
    normalizedInput.match(/\b(\d{1,3})\s+(?:maiores|menores|primeir[oa]s|ultim[oa]s|categorias?|lancamentos?|receitas?|despesas?|gastos?|itens?|resultados?|posicoes?)\b/)
  if (m) {
    const n = Number(m[1])
    if (Number.isInteger(n) && n >= 1 && n <= 200) return n
  }
  return undefined
}

function parseOrdinalPosition(input: string): number {
  const numeric = input.match(/\b(\d{1,2})\s*(?:[ªº°]|[ao])\s*(?:maior|menor|mais alt[oa]|mais baix[oa]|categoria|receita|despesa|lancamento|posicao|lugar|colocad[oa])?\b/)
  if (numeric) {
    const n = Number(numeric[1])
    if (n >= 1 && n <= 20) return n
  }
  const compoundWord = input.match(/\bdecim[oa]\s+(primeir|segund|terceir|quart|quint|sext|setim|oitav|non)[oa]\b/)
  const wordsMap: Record<string, number> = {
    primeir: 1, segund: 2, terceir: 3, quart: 4, quint: 5,
    sext: 6, setim: 7, oitav: 8, non: 9, decim: 10,
  }
  if (compoundWord) return 10 + (wordsMap[compoundWord[1]] || 0)
  const qualified = input.match(/\b(primeir|segund|terceir|quart|quint|sext|setim|oitav|non|decim)[oa]\s+(?:maior|menor|mais alt[oa]|mais baix[oa]|categoria|receita|despesa|lancamento|posicao|lugar|colocad[oa])\b/)
  if (qualified) return wordsMap[qualified[1]] || 1
  const standalone = input.match(/\b(primeir|segund|terceir|quart|quint|sext|setim|oitav|non|decim)[oa]\b/)
  return standalone ? (wordsMap[standalone[1]] || 1) : 1
}

const words = (value:string) => fold(value).replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim()
/** Preserve registered names as lexical atoms while parsing dates, scope and operators.
 * Restore the exact text before resolving the typed entity; never remove part of a cadastro. */
function protectEntityNames(input:string, entities:readonly LocalNamedCategory[]) {
  let masked=fold(input)
  const atoms:string[]=[]
  for(const name of Array.from(new Set(entities.filter(e=>typeof e?.name==='string').map(e=>fold(e.name)))).sort((a,b)=>b.length-a.length)){
    if(!name)continue
    const literal=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
    masked=masked.replace(new RegExp('(?<![a-z0-9])'+literal+'(?![a-z0-9])','g'),matched=>{
      const index=atoms.push(matched)-1
      return 'certimatom'+index+'token'
    })
  }
  const restore=(value:string)=>value.replace(/certimatom(\d+)token/g,(_,i)=>atoms[Number(i)]??_)
  return {masked,restore}
}

function parseAmountToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/^r\$\s*/i, '').replace(/\s*reais?$/i, '').replace(/\s+/g, '')
  if (!cleaned) return null
  let normalized: string
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.')
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.')
  } else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, '')
  } else {
    normalized = cleaned
  }
  const n = Number(normalized)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.round(n * 100)
}

function matchesAmountPredicate(cents: number, pred: AmountPredicate): boolean {
  const absCents = Math.abs(cents)
  switch (pred.op) {
    case 'gt': return absCents > pred.cents
    case 'gte': return absCents >= pred.cents
    case 'lt': return absCents < pred.cents
    case 'lte': return absCents <= pred.cents
    case 'eq': return absCents === pred.cents
    case 'between': return absCents >= pred.cents && absCents <= (pred.maxCents ?? pred.cents)
  }
}

function formatAmountPredicate(pred: AmountPredicate): string {
  const brl = (v: number) => 'R$ ' + (v / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  switch (pred.op) {
    case 'gt': return `maior que ${brl(pred.cents)}`
    case 'gte': return `maior ou igual a ${brl(pred.cents)}`
    case 'lt': return `menor que ${brl(pred.cents)}`
    case 'lte': return `menor ou igual a ${brl(pred.cents)}`
    case 'eq': return `igual a ${brl(pred.cents)}`
    case 'between': return `entre ${brl(pred.cents)} e ${brl(pred.maxCents ?? pred.cents)}`
  }
}

const AMOUNT_NUM_PATTERN = String.raw`(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?:\s*reais?)?`

/** R32/R33 G03: Extract ALL structured monetary predicates in integer cents compositionally.
 * Never drops a second condition such as "acima de R$ 250 e abaixo de R$ 500". */
function extractAmountPredicates(input: string): { input: string; predicates: AmountPredicate[]; error?: boolean } {
  const predicates: AmountPredicate[] = []
  let working = input
  const rangeRe = new RegExp(`\\b(?:valores?\\s+)?(?:entre|de)\\s+${AMOUNT_NUM_PATTERN}\\s+(?:e|a|ate)\\s+${AMOUNT_NUM_PATTERN}\\b`)
  while (true) {
    const rm = working.match(rangeRe)
    if (!rm) break
    const startRaw = rm[1]
    const endRaw = rm[2]
    const hasCurrency = /\br\$|\breais?\b|\bvalores?\b/.test(rm[0])
    const looksLikeDate = /\bdia\s*$/.test(working.slice(0, rm.index!)) || /\b20\d{2}\b/.test(rm[0])
    if (!((hasCurrency || startRaw.includes(',') || endRaw.includes(',')) && !looksLikeDate)) break
    const c1 = parseAmountToCents(startRaw)
    const c2 = parseAmountToCents(endRaw)
    if (c1 === null || c2 === null) return { input, predicates: [], error: true }
    predicates.push({ op: 'between', cents: Math.min(c1, c2), maxCents: Math.max(c1, c2) })
    working = (working.slice(0, rm.index!) + ' ' + working.slice(rm.index! + rm[0].length)).replace(/\s+/g, ' ').trim()
  }
  const ops: { re: RegExp; op: AmountPredicate['op'] }[] = [
    { re: new RegExp(`\\b(?:com\\s+valor\\s+|de\\s+valor\\s+|valor\\s+)?(?:menor(?:es)?\\s+ou\\s+igual\\s+a|<=)\\s*${AMOUNT_NUM_PATTERN}\\b`), op: 'lte' },
    { re: new RegExp(`\\b(?:com\\s+valor\\s+|de\\s+valor\\s+|valor\\s+)?(?:maior(?:es)?\\s+ou\\s+igual\\s+a|>=)\\s*${AMOUNT_NUM_PATTERN}\\b`), op: 'gte' },
    { re: new RegExp(`\\b(?:com\\s+valor\\s+|de\\s+valor\\s+|valor\\s+)?(?:nao\\s+passa(?:m|ram|r)?\\s+de|nao\\s+ultrapassa(?:m|ram|r)?|menor(?:es)?\\s+que|abaixo\\s+de|inferior(?:es)?\\s+a|menos\\s+de|<)\\s*${AMOUNT_NUM_PATTERN}\\b`), op: 'lt' },
    { re: new RegExp(`\\b(?:com\\s+valor\\s+|de\\s+valor\\s+|valor\\s+)?(?:no\\s+maximo|ate)\\s*${AMOUNT_NUM_PATTERN}\\b`), op: 'lte' },
    { re: new RegExp(`\\b(?:com\\s+valor\\s+|de\\s+valor\\s+|valor\\s+)?(?:passa(?:m|ram|r)?\\s+de|ultrapassa(?:m|ram|r)?|excede(?:m|ram|r)?|maior(?:es)?\\s+que|acima\\s+de|superior(?:es)?\\s+a|mais\\s+de|>)\\s*${AMOUNT_NUM_PATTERN}\\b`), op: 'gt' },
    { re: new RegExp(`\\b(?:com\\s+valor\\s+|de\\s+valor\\s+|valor\\s+)?(?:a\\s+partir\\s+de|pelo\\s+menos|no\\s+minimo)\\s*${AMOUNT_NUM_PATTERN}\\b`), op: 'gte' },
    { re: new RegExp(`\\b(?:com\\s+valor\\s+|de\\s+valor\\s+|valor\\s+)?(?:igual\\s+a|exatamente|=)\\s*${AMOUNT_NUM_PATTERN}\\b`), op: 'eq' },
  ]
  for (let guard = 0; guard < 6; guard += 1) {
    let matchedAny = false
    for (const { re, op } of ops) {
      const m = working.match(re)
      if (!m) continue
      const tail = working.slice(m.index! + m[0].length)
      if (/\b(?:dias?|meses?|anos?|semanas?|parcelas?|vezes?)\b/.test(tail.slice(0, 14))) continue
      if (/^\/\d/.test(tail)) continue
      if (/^(?:ate|a\s+partir\s+de)\s+\d{1,2}$/.test(m[0]) && !/r\$|reais?/.test(m[0])) continue
      const cents = parseAmountToCents(m[1])
      if (cents === null) return { input, predicates: [], error: true }
      predicates.push({ op, cents })
      working = (working.slice(0, m.index!) + ' ' + working.slice(m.index! + m[0].length)).replace(/\s+/g, ' ').trim()
      matchedAny = true
      break
    }
    if (!matchedAny) break
  }
  return { input: working, predicates }
}

/** A text predicate is explicit: quoted descriptions can include financial words or dates.
 * Unquoted input ends at the next structural qualifier; ambiguous syntax is refused.
 * R32/R33 F05/G04: Distinguishes interrogative attribute projection from textual filters,
 * and consumes operators like "contendo", "que menciona", "mencionando", "que inclui" cleanly. */
function extractDescription(input:string): { input: string; description?: DescriptionPredicate; error: boolean; requestedAttribute?: 'description' } {
  const projectionRe = /\b(?:qual\s+(?:e\s+|foi\s+)?(?:a\s+)?|quais\s+(?:sao\s+|foram\s+)?(?:as\s+)?|(?:me\s+)?(?:diga|mostre|informe|exiba)\s+(?:a|as)\s+)?descric(?:ao|oes)\s+(?:da|do|das|dos|de)\s+(?=(?:maior(?:es)?|menor(?:es)?|primeir[oa]s?|ultim[oa]s?|\d{1,2}\s*[ªº°]|segund|terceir|quart|quint|sext|setim|oitav|non|decim|despesa|receita|gasto|lancamento|registro|item|compra))/
  const projMatch = input.match(projectionRe)
  if (projMatch) {
    const cleaned = (input.slice(0, projMatch.index!) + ' ' + input.slice(projMatch.index! + projMatch[0].length)).replace(/\s+/g, ' ').trim()
    return { input: cleaned, description: undefined, error: false, requestedAttribute: 'description' }
  }
  const opClause = String.raw`(?:(?:que\s+)?(?:comecando\s+com|comeca\s+com|comece\s+com|iniciando\s+com|inicia\s+com|contendo|contem|contenha|incluindo|inclui|mencionando|menciona|possuindo|possui|citando|cita|trazendo|traz|tem(?:\s+o\s+texto|\s+a\s+palavra)?|igual\s+a|exatamente|e|de))`
  const marker=new RegExp(`\\b(?:(?:com|pela|por|cuja)\\s+)?descricao(?:\\s+${opClause})?\\s*[:=]?\\s*`,'g')
  const allHits=Array.from(input.matchAll(marker))
  // Negative exclusions (e.g. "exceto descricao Alfa", "sem contar a descricao Alfa")
  // belong to splitExclusions + negativeEntities, never to the positive description predicate.
  const hits=allHits.filter(hit=>!/\b(?:sem|exceto|excluindo|exclua|excluir|tirando|retirando|retire|desconsiderando|desconsidere|ignore|nao inclua|nao considere)(?:\s+(?:contar|considerar|a|o|as|os))?\s*$/.test(input.slice(0,hit.index!)))
  if(!hits.length)return {input,description:undefined,error:false}
  if(hits.length!==1)return {input,description:undefined,error:true}
  const hit=hits[0], start=hit.index!, rest=input.slice(start+hit[0].length)
  const quoted=rest.match(/^["“']([^"”']+)["”']/)
  const bare=rest.match(/^(.+?)(?=\s+(?:em|no|na|pela|exceto|excluindo|sem|pendentes?|realizad[oa]s?|por conta|por categoria|e quanto|e qual)\b|$)/)
  const value=quoted?.[1]||bare?.[1]
  const consumed=quoted?.[0]||bare?.[0]
  if(!value||!consumed||!words(value))return {input,description:undefined,error:true}
  const cleanVal = words(value)
  const mode: DescriptionPredicate['mode'] = /\b(?:comeca|inicia)/.test(hit[0]) ? 'prefix' : /\b(?:igual a|exatamente)\b/.test(hit[0]) ? 'exact' : 'contains'
  return {input:(input.slice(0,start)+' '+rest.slice(consumed.length)).trim(),description:{value:cleanVal,mode},error:false}
}
const categoryStop = new Set(['categoria','categorias','gastos','despesas','receitas','entradas','saidas','empresa','pessoal','conta','total','pagamento','geral','outros'])
const categoryEquivalents: Record<string, string[]> = {
  alimentacao: ['comida', 'refeicao', 'refeicoes'],
  combustivel: ['gasolina','diesel','abastecimento'],
}
function categoryMentions(input:string, categories:readonly LocalNamedCategory[]) {
  const phrase=' '+words(input)+' '
  const candidates: {category:LocalNamedCategory; index:number; length:number; full:boolean}[]=[]
  for(const category of categories) {
    const label=words(category.name)
    if(!label)continue
    const exact=phrase.indexOf(' '+label+' ')
    if(exact>=0){candidates.push({category,index:exact,length:label.length,full:true});continue}
    for(const token of label.split(' ').filter(w=>w.length>=4&&!categoryStop.has(w))) {
      for(const alias of [token,...(categoryEquivalents[token]||[])]) {
        const index=phrase.indexOf(' '+alias+' ')
        if(index>=0)candidates.push({category,index,length:alias.length,full:false})
      }
    }
  }
  // Longest complete name wins over overlapping aliases. Ambiguity at an
  // identical mention is retained, never silently resolved to a cadastro.
  const sorted=candidates.sort((a,b)=>a.index-b.index||Number(b.full)-Number(a.full)||b.length-a.length)
  const visible=sorted.filter(x=>!sorted.some(y=>y.category.id!==x.category.id&&y.full&&y.index<=x.index&&y.index+y.length>=x.index+x.length&&(!x.full||y.length>x.length)))
  const unique=visible.filter((item,i)=>visible.findIndex(x=>x.category.id===item.category.id)===i)
  return {matches:unique,ambiguous:unique.some((a,i)=>unique.some((b,j)=>i!==j&&a.index===b.index))}
}
const CASH_BASIS_PHRASE_RE = /\b(?:(?:fluxo|regime|base|criterio|visao|projecao|previsao|estimativa|saida|saidas|entrada|entradas|saldo|movimentacao|movimento|posicao|controle)\s+(?:(?:de|do|no|em)\s+)?caixa|em\s+caixa|pelo\s+regime\s+de\s+caixa|regime\s+de\s+competencia)\b/g
const PRESERVE_CLAUSE_SPLIT_RE = /\s*,?\s*\b(?:mantendo|preservando|conservando|sem\s+(?:mudar|alterar|trocar))\b(?!.*\bde\s+fora\b)(.+)$/i
function splitPreservationClause(text: string): { main: string; preserve: string } {
  const m = text.match(PRESERVE_CLAUSE_SPLIT_RE)
  if (!m || m.index === undefined) return { main: text, preserve: '' }
  return { main: text.slice(0, m.index).replace(/[,;\s]+$/, '').trim(), preserve: m[1].trim() }
}
function extractBasisClauseFromText(text: string): string {
  const hasCashBasis = /\b(?:regime|base|criterio|visao)\s+(?:(?:de|do)\s+)?caixa\b/.test(text)
  const hasPending = /\b(?:pendentes?|em aberto|a pagar|por pagar|a receber|a vencer|nao pag[oa]s?|nao recebid[oa]s?|nao quitad[oa]s?|nao liquidad[oa]s?)\b/.test(text)
  const hasRealized = /\b(?:realizad[oa]s?|quitad[oa]s?|pag[oa]s?|liquidad[oa]s?|baixad[oa]s?)\b/.test(text)
  if (hasCashBasis && hasPending) return 'em regime de caixa e pendentes'
  if (hasCashBasis) return 'em regime de caixa'
  if (hasPending && hasRealized) return 'realizados e pendentes'
  if (hasPending) return 'pendentes'
  if (hasRealized) return 'realizados'
  return ''
}
function stripCashBasisPhrases(input: string): string {
  return words(input).replace(CASH_BASIS_PHRASE_RE, (m) => ' '.repeat(m.length))
}
function canonicalizePolarity(input:string) {
  return input.replace(/\b(?:deixe|deixar|deixando|mantenha|mantendo|coloque|colocando)\s+(.+?)\s+de fora\b/g,'exceto $1')
}
const AVERAGE_OPERATION_RE = /\b(?:media|medias|ticket\s+medio|tickets?\s+medios?|valor\s+medio|gasto\s+medio|despesa\s+media|receita\s+media|quanto\s+em\s+media|em\s+media|por\s+lancamento)\b/
const EXPLICIT_CAT_STOP = new Set(['todas','todos','geral','alguma','nenhuma','qualquer','empresa','pessoal','done','pending','realizado','realizada','realizados','realizadas','pendente','pendentes','aberto','quitado','quitada','liquidado','liquidada','pago','paga'])
function foldKeepListSeparators(rawText: string): string {
  return rawText
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9,+_-]+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim()
}
const NON_ENTITY_HEAD_RE = /^(?:teve|tem|tinha|foi|eram|gerou|rende|rendeu|concentrou|pesou|pesa|consumiu|consome|represent\w*|correspond\w*|equival\w*|registrou|acumulou|somou|apresentou|ficou|liderou|lider|principal|campea|topo|aparece|gasta|gastou|gastei|recebe|recebeu|maior(?:es)?|menor(?:es)?|mais|menos|melhor(?:es)?|pior(?:es)?|primeir[oa]s?|segund[oa]s?|terceir[oa]s?|quart[oa]s?|quint[oa]s?|ultim[oa]s?|mesm[oa]s?|ess[ea]s?|est[ea]s?|aquel[ea]s?|del[ea]s?|nel[ea]s?|ness[ea]s?|dess[ea]s?|mantendo|preservando|conservando|que|quem|onde|como|qual|quais|acima|abaixo|entre|igual|com|sem|exceto|apenas|somente|total|media|ticket|percentual|porcentagem|percentagem|participac\w*|proporc\w*|fatia|valor(?:es)?|gasto(?:s)?|despesa(?:s)?|receita(?:s)?|entrada(?:s)?|saida(?:s)?|realizado(?:s|a|as)?|pendente(?:s)?|em\s+aberto|em\s+que|no\s+qual|na\s+qual)\b/
function extractExplicitCategorySegments(rawText: string): string[] {
  const cleaned = foldKeepListSeparators(rawText)
    .replace(/\bsem\s+categorias?\b/g, ' ')
    .replace(/\bpor\s+categorias?\b/g, ' ')
    .replace(/\bcategorias?\s+(?:(?:de|das?|dos?|com|em|no|na|nos|nas)\s+)?(?:o|a|os|as)?\s*(?:maior(?:es)?|menor(?:es)?|mais|menos|melhor(?:es)?|pior(?:es)?|principal|lider|campea|topo|receitas?|entradas?|despesas?|gastos?|saidas?|valor(?:es)?|mes(?:es)?|periodo(?:s)?|ano(?:s)?|dia(?:s)?|semana(?:s)?|que|onde|qual|quais|del[ea]s?|nel[ea]s?|dess[ea]s?|ness[ea]s?|ess[ea]s?|est[ea]s?|mesm[oa]s?)\b/g, ' ')
    .replace(new RegExp(MONTH_PERIOD_PATTERN, 'g'), ' | ')
    .replace(/\b(?:0?[1-9]|1[0-2])\s+20\d{2}\b/g, ' | ')
    .replace(/\b(?:(?:(?:em|no|na|pelo|pela|por|sob)\s+)?(?:regime|base|criterio|visao)\s+(?:(?:de|do|da)\s+)?(?:caixa|competencia)|mantendo|preservando|conservando|sem\s+(?:mudar|alterar|trocar)|no\s+mes\s+de|mes\s+de|mes\s+passado|mes\s+anterior|mes\s+atual|este\s+mes|esse\s+mes|neste\s+mes|nesse\s+mes|acima\s+de|abaixo\s+de|maior(?:es)?\s+que|menor(?:es)?\s+que|igual\s+a|entre|com\s+valor|com\s+descricao|em\s+aberto|realizado(?:s|a|as)?|pendente(?:s)?|quitado(?:s|a|as)?|liquidado(?:s|a|as)?|pago(?:s|a|as)?|na\s+conta|nas\s+contas|da\s+conta|das\s+contas|pela\s+conta|no\s+conta|do\s+conta|em\s+conta|nas\s+despesas|das\s+despesas|nas\s+receitas|das\s+receitas|no\s+total|do\s+total|sobre\s+o\s+total|em\s+relacao|represent\w*|correspond\w*|equival\w*|por\s+cento|proporc\w*|participac\w*)\b/g, ' | ')
    .replace(/\s+/g, ' ')
    .trim()
  const out: string[] = []
  const re = /\bcategorias?\s+([a-z0-9][a-z0-9\s,+_-]*)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(cleaned)) !== null) {
    const rawTail = m[1].split('|')[0].trim()
    if (!rawTail || NON_ENTITY_HEAD_RE.test(rawTail)) continue
    const body = rawTail.replace(/\b(?:em|no|na|de\s+20\d{2}|de\s+19\d{2})\s*$/g, '').trim()
    for (const part of body.split(/\s+(?:e|ou|\+|vs|versus)\s+|,\s*/)) {
      const seg = part.replace(/^(?:o|a|os|as|de|da|do|das|dos|no|na|nas|nos)\s+/, '').trim()
      if (!seg || seg.length < 2 || EXPLICIT_CAT_STOP.has(seg) || NON_ENTITY_HEAD_RE.test(seg)) continue
      out.push(seg)
    }
  }
  return out
}
function extractExplicitAccountSegments(rawText: string): string[] {
  const cleaned = foldKeepListSeparators(rawText)
    .replace(/\b(?:por\s+conta|em\s+contas?|saldo\s+em\s+contas?|na\s+conta\s+de)\b/g, ' ')
    .replace(new RegExp(MONTH_PERIOD_PATTERN, 'g'), ' | ')
    .replace(/\b(?:0?[1-9]|1[0-2])\s+20\d{2}\b/g, ' | ')
    .replace(/\b(?:(?:(?:em|no|na|pelo|pela|por|sob)\s+)?(?:regime|base|criterio|visao)\s+(?:(?:de|do|da)\s+)?(?:caixa|competencia)|mantendo|preservando|conservando|sem\s+(?:mudar|alterar|trocar)|no\s+mes\s+de|mes\s+de|mes\s+passado|mes\s+anterior|mes\s+atual|este\s+mes|esse\s+mes|acima\s+de|abaixo\s+de|maior(?:es)?\s+que|menor(?:es)?\s+que|igual\s+a|entre|com\s+valor|com\s+descricao|em\s+aberto|realizado(?:s|a|as)?|pendente(?:s)?|quitado(?:s|a|as)?|liquidado(?:s|a|as)?|pago(?:s|a|as)?|na\s+categoria|nas\s+categorias|da\s+categoria|sem\s+categorias?|nas\s+despesas|das\s+despesas|nas\s+receitas|das\s+receitas|no\s+total|do\s+total|sobre\s+o\s+total|represent\w*|correspond\w*|equival\w*|por\s+cento|proporc\w*|participac\w*)\b/g, ' | ')
    .replace(/\s+/g, ' ')
    .trim()
  const out: string[] = []
  const re = /\b(?:na|pela|da|em|no|do|nas|pelas|das|nos|dos)\s+contas?\s+([a-z0-9][a-z0-9\s,+_-]*)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(cleaned)) !== null) {
    const rawTail = m[1].split('|')[0].trim()
    if (!rawTail || NON_ENTITY_HEAD_RE.test(rawTail)) continue
    const body = rawTail.replace(/\b(?:em|no|na|de\s+20\d{2}|de\s+19\d{2})\s*$/g, '').trim()
    for (const part of body.split(/\s+(?:e|ou|\+|vs|versus)\s+(?:(?:na|pela|da|em|no|do)\s+conta\s+)?|,\s*/)) {
      const seg = part.replace(/^(?:o|a|os|as|de|da|do|das|dos|no|na|nas|nos)\s+/, '').trim()
      if (!seg || seg.length < 2 || EXPLICIT_CAT_STOP.has(seg) || NON_ENTITY_HEAD_RE.test(seg)) continue
      out.push(seg)
    }
  }
  return out
}
const descriptionSuffixOf=(d?:DescriptionPredicate)=>d?' com descrição '+(d.mode==='prefix'?'começando com ':d.mode==='exact'?'igual a ':'contém ')+'"'+d.value+'"':''
const exclusionMarker = /\b(?:exceto|excluindo|exclua|excluir|tirando|tirar|retirando|retire|retirar|menos(?!\s+(?:gastei|gastos?|despesas?|receitas?|recebi|consome|consumiu|gastou|teve|gerou|rendeu|pesou))|sem contar|sem considerar|nao contando|sem(?!\s+(?:categoria|categorias|data|datas|limite|limites|alterar|filtro|filtros|dupla|valor|registro|registros|conta|contas|fatura|faturas|erro|erros|pendencia|pendencias|mudar|excluir|exclusao|exclusoes|truncar|resumir|misturar|repetir|duplicar))|fora de|fora|desconsiderando|desconsidere|ignore|nao inclua|nao considere)\b/g
const clearExclusionsPattern = /\b(?:sem exclus(?:ao|oes)|incluindo tudo|com tudo|remover exclus(?:ao|oes)|limpar exclus(?:ao|oes)|tudo incluido)\b/
const emptyExclusions: CertimExclusions = { excludedCategoryIds: [], excludedAccountIds: [], excludedDescriptionTerms: [] }
const hasExclusions = (value: CertimExclusions) => value.excludedCategoryIds.length > 0 || value.excludedAccountIds.length > 0 || (value.excludedDescriptionTerms?.length || 0) > 0
const unionExclusions = (a: CertimExclusions, b: CertimExclusions): CertimExclusions => ({
  excludedCategoryIds: Array.from(new Set([...a.excludedCategoryIds, ...b.excludedCategoryIds])),
  excludedAccountIds: Array.from(new Set([...a.excludedAccountIds, ...b.excludedAccountIds])),
  excludedDescriptionTerms: Array.from(new Set([...(a.excludedDescriptionTerms || []), ...(b.excludedDescriptionTerms || [])])),
})
function splitExclusions(input:string) {
  input=canonicalizePolarity(input)
  // Never treat "sem exclusoes" as excluding a literal entity named "exclusoes".
  input=input.replace(new RegExp(clearExclusionsPattern.source,'g'),' ')
  const markers=Array.from(input.matchAll(new RegExp(exclusionMarker.source,'g')))
  if(!markers.length)return {positive:input,negative:[] as string[]}
  const negative:string[]=[]
  let positive=input.slice(0,markers[0].index!)
  for(let i=0;i<markers.length;i++){
    const start=markers[i].index!+markers[i][0].length
    const end=markers[i+1]?.index??input.length
    const tail=input.slice(start,end)
    const period=tail.match(new RegExp(MONTH_PERIOD_PATTERN))
    const periodStart=period?.index
    // Keep civil period and state on the operation, not inside the entity.
    const boundary=tail.search(/\s+(?:realizad[oa]s?|pendentes?|quitad[oa]s?|pag[oa]s?|em aberto)\b/)
    // A prefix or a parenthetical exclusion ends before the next question,
    // not before comma-separated entity names. Keep its predicate out of the
    // entity resolver, and retain the following operation for composition.
    const nextQuestion=tail.search(/(?:[,;?]\s*|\s+(?:e|tambem|alem disso|bem como)\s+)(?:(?:e|tambem)\s+)?(?=(?:qual|quanto|quais|mostre|me diga|compare|calcule|gastei|recebi|ganhei|(?:a )?origem)\b)/)
    const cut=Math.min(periodStart??tail.length,boundary<0?tail.length:boundary,nextQuestion<0?tail.length:nextQuestion)
    const chunk=tail.slice(0,cut).replace(/\s+(?:em|de|no|do|neste|nesse)\s*$/,'').replace(/[,;.]+\s*$/,'').replace(/\s+(?:e|ou|nem)\s*$/,'').trim()
    if(chunk)negative.push(chunk)
    positive+=' '+tail.slice(cut)
  }
  return {positive:positive.trim(),negative}
}
function negativeEntities(
  parts:string[],
  categories:readonly LocalNamedCategory[],
  accounts:readonly LocalNamedCategory[],
  transactions:readonly FinancialTransactionLike[] = [],
  context?: 'dfl' | 'personal'
) {
  const excludedCategoryIds:string[]=[],excludedAccountIds:string[]=[],excludedDescriptionTerms:string[]=[]
  const resolve=(phrase:string, entities:readonly LocalNamedCategory[])=>{
    const name=words(phrase)
    if(!name)return {matches:[] as LocalNamedCategory[],exact:false}
    const exact=entities.filter(e=>words(e.name)===name)
    if(exact.length)return {matches:exact,exact:true}
    const partial=entities.filter(e=>words(e.name).split(' ').filter(w=>w.length>=4&&!categoryStop.has(w))
      .some(token=>[token,...(categoryEquivalents[token]||[])].includes(name)))
    return {matches:partial,exact:false}
  }
  const scopedTxs = context ? transactions.filter(t => t.context === context) : transactions
  const stripDescKindPrefix = (value: string) =>
    value.replace(/^(?:(?:a|o|as|os)\s+)?(?:despesas?|gastos?|lancamentos?|receitas?|item|itens|descricao|registros?)\s+(?:(?:de|da|do|com|chamada?|chamado)\s+)?(?:(?:a|o|as|os)\s+)?/, '').trim()
  for(const part of parts){
    const protectedNames=protectEntityNames(part,[...categories,...accounts])
    const segments=protectedNames.masked.split(/\s+(?:e tambem|e|ou|nem|alem de)\s+|,\s*/).map(v=>v.trim()).filter(Boolean)
    if(!segments.length)return null
    let scope:'category'|'account'|'description'|undefined
    for(let segment of segments){
      segment=segment.replace(/^(?:a|o|as|os)\s+/,'')
      const qualifier=segment.match(/^(categorias?|contas?|descricao)\s+(?:de\s+|da\s+|do\s+)?/)
      if(qualifier){
        scope=qualifier[1].startsWith('conta')?'account':qualifier[1].startsWith('categoria')?'category':'description'
        segment=segment.slice(qualifier[0].length).replace(/^(?:a|o|as|os)\s+/,'')
      }
      const phrase=protectedNames.restore(segment.replace(/\s+(?:do ranking|da lista|por favor)$/,'').trim())
      if(scope==='description'){
        const needle=words(stripDescKindPrefix(phrase))
        if(needle && needle.length>=2 && scopedTxs.some(tx=>words(String((tx as any).description||'')).includes(needle))){
          excludedDescriptionTerms.push(needle)
          continue
        }
        return null
      }
      const cRes=scope==='account'?{matches:[] as LocalNamedCategory[],exact:false}:resolve(phrase,categories)
      const aRes=scope==='category'?{matches:[] as LocalNamedCategory[],exact:false}:resolve(phrase,accounts)
      // Precedence: exact full-name matches win over partial collisions when entity kind wasn't forced.
      let c=cRes.matches, a=aRes.matches
      if(!scope){
        if(cRes.exact && !aRes.exact) a=[]
        else if(aRes.exact && !cRes.exact) c=[]
      }
      // If all matched categories share the exact same folded name (e.g. income + expense variants),
      // exclude every ID with that name so none can leak back into aggregations.
      const distinctCatNames = new Set(c.map(item => words(item.name)))
      if(c.length>0 && a.length===0 && (c.length===1 || (cRes.exact && distinctCatNames.size===1))){
        for(const item of c) excludedCategoryIds.push(item.id)
        continue
      }
      if(a.length===1 && c.length===0){
        excludedAccountIds.push(a[0].id)
        continue
      }
      if(!scope && c.length===0 && a.length===0){
        const rawNeedle = words(phrase)
        const strippedNeedle = words(stripDescKindPrefix(phrase))
        const candidates=[rawNeedle, strippedNeedle].filter((n,i,arr)=>n && n.length>=2 && arr.indexOf(n)===i)
        const hit=candidates.find(needle=>scopedTxs.some(tx=>words(String((tx as any).description||'')).includes(needle)))
        if(hit){
          excludedDescriptionTerms.push(hit)
          continue
        }
      }
      return null
    }
  }
  return {
    excludedCategoryIds:Array.from(new Set(excludedCategoryIds)),
    excludedAccountIds:Array.from(new Set(excludedAccountIds)),
    excludedDescriptionTerms:Array.from(new Set(excludedDescriptionTerms)),
  }
}
function analyticsMetric(input:string):CertimMetric|undefined {
  const income=CANONICAL_INCOME_RE.test(input)
  const expense=CANONICAL_EXPENSE_RE.test(input)
  return income===expense?undefined:income?'income':'expense'
}
function analyticsBasis(input:string):CertimBasis {
  const hasPending=/\b(?:pendentes?|em aberto|a pagar|por pagar|a receber|a vencer|nao pag[oa]s?|nao recebid[oa]s?|nao quitad[oa]s?|nao liquidad[oa]s?)\b/.test(input)
  const hasCashBasis=/\b(?:regime|base|criterio|visao)\s+(?:(?:de|do)\s+)?caixa\b/.test(input)
  const hasRealized=/\b(?:realizad[oa]s?|quitad[oa]s?|pag[oa]s?|liquidad[oa]s?|baixad[oa]s?)\b/.test(input) || hasCashBasis
  if(hasPending&&hasRealized)return 'both'
  return hasPending?'pending':hasRealized?'realized':'competence'
}
function scanCertimPeriods(input:string,ref:Date) {
  const matches=Array.from(input.matchAll(new RegExp(MONTH_PERIOD_PATTERN,'g')))
  const bareMonthRe=new RegExp('^(?:'+MONTH_WORDS+')$')
  const bareDayRe=/^dia\s+(\d{1,2})$/
  const dayWithMonthRe=/^dia\s+(\d{1,2})\s+de\s+([a-z]+)(?:\s+de\s+(20\d{2}))?$/
  // Propagate trailing explicit month+year right-to-left across adjacent bare month and day tokens
  // (e.g. "janeiro e fevereiro de 2027" OR "entre dia 5 e dia 10 de janeiro de 2027").
  const years:(string|undefined)[]=new Array(matches.length).fill(undefined)
  const monthNames:(string|undefined)[]=new Array(matches.length).fill(undefined)
  for(let i=matches.length-1;i>=0;i--){
    const raw=matches[i][0]
    const explicitYear=raw.match(/\b(20\d{2})\b/)?.[1]
    const dm=raw.match(dayWithMonthRe)
    if(dm){
      if(dm[3]) years[i]=dm[3]
      monthNames[i]=dm[2]
      continue
    }
    if(explicitYear){years[i]=explicitYear;continue}
    if(i+1<matches.length){
      const gap=input.slice(matches[i].index!+raw.length,matches[i+1].index!).trim()
      if(/^(?:,|e|a|ate|ou|,\s*e)$/.test(gap)){
        if(bareMonthRe.test(raw) && years[i+1]){
          years[i]=years[i+1]
        } else if(bareDayRe.test(raw)){
          if(monthNames[i+1]) monthNames[i]=monthNames[i+1]
          if(years[i+1]) years[i]=years[i+1]
        }
      }
    }
  }
  // Explicit future-intent card/due queries roll bare past months forward across year boundary
  // (e.g. "proxima fatura em janeiro" on Dec 30, 2026 -> janeiro de 2027).
  const hasFutureIntent=/\b(?:proxim[oa]s?|futur[oa]s?|a vencer|vai vencer|vence em|vencimento)\b/.test(fold(input))
  const refMonth=ref.getMonth()+1
  return matches.map((m,i)=>{
    const year=years[i]
    const mName=monthNames[i]
    let token=m[0]
    if(bareDayRe.test(token) && mName){
      token=`${token} de ${mName}${year ? ` de ${year}` : ''}`
    } else if(year && bareMonthRe.test(token)){
      token=`${token} de ${year}`
    } else if(!year && bareMonthRe.test(token) && hasFutureIntent){
      const monthNum=MONTHS[token]
      if(monthNum && monthNum<refMonth){
        token=`${token} de ${ref.getFullYear()+1}`
      }
    }
    return {token:m[0],index:m.index!,end:m.index!+m[0].length,span:findCertimMonth(token,ref)}
  })
}
/** Bind demonstrative months to the preceding explicit clause, not today's calendar.
 * Protected entity names and descriptions have already been removed/masked;
 * a standalone demonstrative still means the current month. */
const COMPOUND_CLAUSE_HEAD = String.raw`(?:qual|quanto|quais|onde|mostre|me diga|compare|calcule|gastei|recebi|ganhei|(?:a )?origem|(?:(?:a|o) )?(?:maior|menor)(?=\s+(?:categoria|despesa|gasto|lancamento|receita)s?\b))\b`
const COMPOUND_CLAUSE_SEPARATOR = new RegExp(`\\s+(?:e|tambem|alem disso|bem como)\\s+(?=${COMPOUND_CLAUSE_HEAD})|[;?]\\s*`, 'g')

function resolveCompoundMonthReferences(input:string, ref:Date) {
  const clauses=input.split(new RegExp('('+COMPOUND_CLAUSE_SEPARATOR.source+')','g'))
  let antecedent:string|undefined
  return clauses.map((clause,index)=>{
    if(index%2)return clause
    const tokens=scanCertimPeriods(clause,ref)
    const explicit=tokens.filter(t=>! /^(?:esse|nesse) mes$/.test(t.token))
    if(explicit.length===0 && antecedent && tokens.length===1 && /^(?:esse|nesse) mes$/.test(tokens[0].token)){
      const token=tokens[0]
      return clause.slice(0,token.index)+antecedent+clause.slice(token.end)
    }
    if(explicit.length===1 && explicit[0].span){
      const span=explicit[0].span
      // Do not infer a month from a requested day or a date range.
      if(span.start===span.month+'-01' && span.end===monthAt(Number(span.month.slice(0,4)),Number(span.month.slice(5))).end)antecedent=span.month
      else antecedent=undefined
    }else if(explicit.length>1)antecedent=undefined
    return clause
  }).join('')
}

function rangeBetween(input:string, periods:ReturnType<typeof scanCertimPeriods>) {
  if(periods.length!==2 || !periods[0].span || !periods[1].span)return null
  const gap=input.slice(periods[0].end,periods[1].index).trim()
  if(!/^(?:a|ate)$/.test(gap)&&!(gap==='e'&&/\bentre\s*$/.test(input.slice(0,periods[0].index))))return null
  return {...periods[0].span,end:periods[1].span.end,periodLabel:periods[0].span.periodLabel+' a '+periods[1].span.periodLabel}
}
/** Resolve a compound's exclusions as typed IDs before executing any operand.
 * An unqualified follow-up retains the established exclusion, even on another
 * aggregate. Unresolved criteria block the whole composition, rather than
 * allowing a later operand to expose an unfiltered result. */
function compileCompoundExclusions(clauses:string[], categories:readonly LocalNamedCategory[], accounts:readonly LocalNamedCategory[], inherited:CertimExclusions, transactions:readonly FinancialTransactionLike[]=[], context?:'dfl'|'personal'): CertimAnalyticsPlan {
  let active=inherited
  const operands: {text:string; inherited:CertimExclusions}[]=[]
  for(const text of clauses){
    const description=extractDescription(fold(text))
    if(description.error)return {operation:'clarify',reason:'Informe uma descrição inequívoca para cada operação da consulta.'}
    const names=protectEntityNames(description.input,[...categories,...accounts])
    const parts=splitExclusions(names.masked)
    const local=negativeEntities(parts.negative.map(names.restore),scopeFinancialCategories(categories,undefined,analyticsMetric(parts.positive)),accounts,transactions,context)
    if(!local)return {operation:'clarify',reason:'Não identifiquei todas as entidades excluídas. Informe os nomes completos antes de executar a consulta composta.'}
    operands.push({text,inherited:active})
    active=unionExclusions(active,local)
  }
  return {operation:'compound',clauses:operands}
}
const positiveQueryStop = new Set(['qual','quais','foi','foram','maior','maiores','menor','menores','mais','menos','despesa','despesas','gasto','gastos','receita','receitas','entrada','entradas','saida','saidas','valor','valores','total','totais','categoria','categorias','conta','contas','este','esse','neste','nesse','mes','meses','ano','anos','dia','dias','semana','semanas','passado','anterior','atual','hoje','agora','de','da','do','das','dos','em','no','na','nos','nas','com','por','para','pra','meu','minha','meus','minhas','me','te','lhe','se','o','a','os','as','e','ou','nem','que','teve','tiveram','realizada','realizado','realizadas','realizados','pendente','pendentes','pago','paga','pagos','pagas','quitada','quitado','quitadas','quitados','empresa','pessoal','dfl','pj','pf','sobre','quanto','ao','aos','um','uma','ate','entre','comparar','compare','diferenca','variacao','participacao','origem','lista','liste','listar','mostre','mostrar','exiba','exibir','traga','trazer','diga','informe','fale','quero','preciso','gostaria','ver','veja','pode','poderia','favor','ranking','top','tem','possui','marcada','marcado','codigo','identificada','identificado','registro','registros','lancamento','lancamentos','lancada','lancado','lancadas','lancados','registrada','registrado','registradas','registrados','feita','feito','feitas','feitos','ocorreu','ocorreram','aconteceu','aconteceram','fazer','sendo','esta','estao','esse','essa','aqui','dentre','dentro','onde','aparece','contendo','comecando','iniciando','contar','considerar','excluindo','exceto','tirando','retirando','incluindo','todas','todos','cujo','cuja','algum','alguma','somente','apenas','parte','tipo','grupo','nome','nota','item','itens','forma','meio','antes','depois','durante','contra','pelo','pela','pelos','pelas','nao','sem','mas','como','baix','baixo','baixa','baixos','baixas','alto','alta','altos','altas','caro','cara','caros','caras','barato','barata','baratos','baratas','consumiu','consome','pesou','pesa','ja','ainda','ordem','decrescente','crescente','limite','primeira','primeiro','primeiras','primeiros','ultima','ultimo','ultimas','ultimos','posicao','posicoes','sao','seria','estiverem','houver','existe','existem','tenho','temos','tinha','tive','gastei','gastou','recebi','recebeu','ganhei','paguei','pagou','entrou','saiu','sobrou','sobrar','ficou','ficar','tudo','nada','algo','quaisquer','cada','numero','numeros','vez','vezes','real','reais','centavos','dinheiro','verba','dois','duas','tres','quatro','cinco','seis','sete','oito','nove','dez','onze','doze','treze','catorze','quatorze','quinze','dezesseis','dezessete','dezoito','dezenove','vinte','trinta'])
/** Infer a non-entity marker token (e.g. batch/project code) only when it is unambiguous
 * and narrows the active context's transactions. Scores by selectivity, zero hardcode. */
function inferPositiveMarkerDescription(
  positive: string,
  span: CertimSpan,
  transactions: readonly FinancialTransactionLike[],
  context: 'dfl' | 'personal' | undefined,
  entityNames: readonly string[]
): DescriptionPredicate | undefined {
  const withoutPeriod = positive.replace(new RegExp(MONTH_PERIOD_PATTERN, 'g'), ' ')
  const entityWords = new Set(entityNames.flatMap(n => words(n).split(' ')).filter(Boolean))
  // R33 G04: Never promote ordinary Portuguese words/articles/verbs into description filters
  // just because they happen to occur in a transaction description.
  // Require either an alphanumeric code token (contains a digit) or an explicit marker cue.
  const cueMatch = withoutPeriod.match(/\b(?:marcad[oa]s?\s+(?:como|com)|cod(?:igo)?|identificad[oa]s?\s+(?:como|por|com)|lote|ref(?:erencia)?)\s+([a-z0-9_-]{2,})\b/)
  const tokens = words(withoutPeriod).split(' ').filter(t => t.length >= 2 && !positiveQueryStop.has(t) && !entityWords.has(t) && !/^\d+$/.test(t) && (/\d/.test(t) || Boolean(cueMatch && t === words(cueMatch[1]))))
  if (!tokens.length) return undefined
  const scoped = transactions.filter(tx => (!context || tx.context === context) && String(tx.date || '').slice(0,10) >= span.start && String(tx.date || '').slice(0,10) <= span.end)
  if (!scoped.length) return undefined
  const scored = tokens
    .map(token => {
      const hits = scoped.filter(tx => words(String((tx as any).description || '')).includes(token)).length
      const hasDigit = /\d/.test(token) ? 1 : 0
      return { token, hits, hasDigit }
    })
    .filter(item => item.hits > 0 && item.hits < scoped.length || (item.hits > 0 && item.hasDigit === 1))
  if (!scored.length) return undefined
  scored.sort((a, b) => b.hasDigit - a.hasDigit || a.hits - b.hits || b.token.length - a.token.length)
  return { value: scored[0].token, mode: 'contains' }
}
/** Compile independent, explicit operands before performing financial operations.
 * This representation cannot invoke a write or calculate using returned prose. */
function compileCertimAnalytics(input:string, categories:readonly LocalNamedCategory[], accounts:readonly LocalNamedCategory[], ref:Date, inherited:CertimExclusions=emptyExclusions, transactions:readonly FinancialTransactionLike[]=[], context?:'dfl'|'personal'):CertimAnalyticsPlan|null {
  if(/\bdescricao\b/.test(input)){
    const fullNames=protectEntityNames(input,[...categories,...accounts])
    // Split outside quoted strings only. Each operation owns its description;
    // do not accidentally attach one operand's filter to another operand.
    const parts=fullNames.masked.split(/(".*?"|“.*?”|'.*?')/g)
    const safe=parts.map((part,i)=>i%2?'certimquote'+i+'token':part).join('')
    const clauses=safe.split(COMPOUND_CLAUSE_SEPARATOR).filter(Boolean)
    if(clauses.length>1){
      const periods=scanCertimPeriods(extractDescription(safe).input,ref)
      const shared=periods.length===1?periods[0].token:''
      return compileCompoundExclusions(clauses.map(clause=>{
        const restored=fullNames.restore(clause.replace(/certimquote(\d+)token/g,(_,i)=>parts[Number(i)]||''))
        return shared&&!findCertimMonth(extractDescription(clause).input,ref)&&!detectLocalFinancialIntentGuard(clause).wantsBalance?restored+' em '+shared:restored
      }),categories,accounts,inherited,transactions,context)
    }
  }
  const desc=extractDescription(input)
  if(desc.error)return {operation:'clarify',reason:'Informe uma única descrição, preferencialmente entre aspas, para não ignorar o filtro.'}
  const amountRes=extractAmountPredicates(desc.input)
  if(amountRes.error)return {operation:'clarify',reason:'Não consegui ler o valor monetário informado. Use formato como R$ 250 ou R$ 250,50.'}
  const amountPredicates=amountRes.predicates
  const hasAmountFilter=amountPredicates.length>0
  const protectedNames=protectEntityNames(amountRes.input,[...categories,...accounts])
  input=canonicalizePolarity(protectedNames.masked)
  if(/\bde fora\b/.test(input))return {operation:'clarify',reason:'Indique explicitamente as categorias ou contas a excluir.'}
  const restore=protectedNames.restore
  const comparison=/\b(?:compar\w*|versus|vs|diferenca|variacao|cresceu|caiu|aumentou|diminuiu)\b/.test(input)
  const percentage=/\b(?:percentual|percentuais|porcentagem|porcentagens|percentagem|por\s+cento|participac\w*|proporc\w*|fatia|represent\w*|correspond\w*|equival\w*|peso)\b|%/.test(input)
  const flowNoun=/\b(?:fluxo(?:\s+de\s+caixa|\s+financeiro)?|balanco|resultado(?:\s+liquido)?|saldo\s+liquido|movimentac\w*)\b/.test(input)
  const periods=scanCertimPeriods(input,ref), range=rangeBetween(input,periods)
  const basis=analyticsBasis(restore(input))
  const guardedRaw=/\b(?:saldo|disponivel|faturas?|cart(?:ao|oes)|projec\w*|previs\w*|a receber|legad[oa]s?|status\s+completed|venc\w*|atras\w*|por vencer|a vencer|obrigac\w*|falta(?:m)?\s+pagar|proximos?\s+vencimentos?)\b/.test(input)
  const guarded=guardedRaw && !(flowNoun && !/\b(?:faturas?|cart(?:ao|oes)|projec\w*|previs\w*|legad[oa]s?|status\s+completed|disponivel|saldo\s+atual|saldo\s+total)\b/.test(input))
  // Split only before a new financial question, never inside a category name,
  // date range or comparison operand.
  // R28-04: Pure balance + operational available (Q05) belongs to the unified canonical
  // Saldo e disponível handler, never split into two separate compound clauses.
  const q05Guard = detectLocalFinancialIntentGuard(restore(input), categories)
  if (q05Guard.wantsBalance && q05Guard.wantsAvailable && q05Guard.topics.length === 2 && !q05Guard.wantsCards && !q05Guard.wantsProjection && !hasExclusions(inherited) && !desc.description && !hasAmountFilter) {
    return null
  }
  const hasIncomeVerb=CANONICAL_INCOME_RE.test(input)
  const hasExpenseVerb=CANONICAL_EXPENSE_RE.test(input)
  const clauses=input.split(COMPOUND_CLAUSE_SEPARATOR).filter(Boolean)
  if(clauses.length>1 && !comparison && !flowNoun && clauses.every(x=>detectLocalFinancialIntentGuard(restore(x),categories).topics.length>0 || /\bcompar\w*\b/.test(x))) {
    const shared=range?'entre '+periods[0].token+' e '+periods[1].token:periods.length===1?periods[0].token:''
    const sharedAccounts=categoryMentions(restore(input),accounts)
    const commonAccount=sharedAccounts.matches.length===1&&!sharedAccounts.ambiguous&&/\b(?:na|pela|da|em) conta\b/.test(input)&&categoryMentions(restore(clauses[clauses.length-1]),accounts).matches.length===1?sharedAccounts.matches[0].category:undefined
    return compileCompoundExclusions(clauses.map(x=>{
      const g=detectLocalFinancialIntentGuard(restore(x))
      const withPeriod=shared&&!findCertimMonth(x,ref)&&!g.wantsBalance&&!g.wantsAvailable?x+' em '+shared:x
      return restore(commonAccount&&analyticsMetric(x)&&!categoryMentions(restore(x),accounts).matches.length?withPeriod+' na conta '+commonAccount.name:withPeriod)+descriptionSuffixOf(desc.description)
    }),categories,accounts,inherited,transactions,context)
  }
  const {positive:rawPositive,negative:rawNegative}=splitExclusions(input)
  const uncatRe=/\b(?:(?:lancamentos?|despesas?|receitas?|gastos?|itens?|registros?)\s+)?(?:sem\s+categorias?|nao\s+categorizad[oa]s?)\b/g
  const excludeUncatFromNeg=rawNegative.some(n=>/\b(?:sem\s+categorias?|nao\s+categorizad[oa]s?)\b/.test(n))
  const negative=rawNegative.map(n=>n.replace(uncatRe,'').trim()).filter(Boolean)
  const positiveHasUncat=/\b(?:sem\s+categorias?|nao\s+categorizad[oa]s?)\b/.test(rawPositive)
  const positive=positiveHasUncat?rawPositive.replace(uncatRe,' ').replace(/\s+/g,' ').trim():rawPositive
  const categoryMode:CategoryFilterMode=positiveHasUncat?'none':(excludeUncatFromNeg||inherited.excludeUncategorized)?'present':'any'
  const rawMetric=analyticsMetric(positive) || (positiveHasUncat ? analyticsMetric(rawPositive) : undefined)
  const bothFlowMetrics=(hasIncomeVerb&&hasExpenseVerb&&!comparison) || (flowNoun && !percentage && !comparison)
  const hasOrdinalTerm=/\b\d{1,2}\s*[ªº°](?=\s|$|[.,?;:])|\b(?:primeir|segund|terceir|quart|quint|sext|setim|oitav|non|decim)[oa]\b/.test(positive)
  const rank=/\b(?:maior(?:es)?|menor(?:es)?|mais\s+alt[oa]s?|mais\s+baix[oa]s?|mais\s+car[oa]s?|mais\s+barat[oa]s?|ranking|top\s+\d+|podio|primeiras?\s+posicoes?|ultimas?\s+posicoes?|decrescent\w*|crescent\w*)\b/.test(positive)||hasOrdinalTerm||(/\b(?:qual|quais|onde)\b/.test(positive)&&/\b(?:mais|menos)\b/.test(positive))
  const isCategoryRank=rank && /\bcategorias?\b|\bonde\b/.test(positive)
  const metric:CertimMetric|undefined=rawMetric || (isCategoryRank ? 'expense' : (hasAmountFilter && !bothFlowMetrics ? 'expense' : undefined))
  const allContextCats=scopeFinancialCategories(categories,context,undefined)
  const candidates=allContextCats
  const localExclusions=negative.length?negativeEntities(negative.map(restore),candidates,accounts,transactions,context):emptyExclusions
  // An exclusion must not fall through to a legacy query that ignores it.
  if(!localExclusions)return {operation:'clarify',reason:'Não identifiquei todas as entidades excluídas. Informe os nomes completos.'}
  const exclusions:CertimExclusions={
    ...unionExclusions(inherited,localExclusions),
    excludeUncategorized:Boolean(excludeUncatFromNeg||inherited.excludeUncategorized),
  }
  if(guarded)return hasExclusions(exclusions)||desc.description||hasAmountFilter?{operation:'clarify',reason:'Não consigo aplicar essa exclusão com segurança a saldo, fatura ou previsão.'}:null
  const explicitAccountPhrase = /\b(?:na|pela|da|em|no|do|nas|pelas|das|nos|dos)\s+contas?\b/.test(positive)
  const rawMentions=categoryMentions(restore(positive),allContextCats)
  const rawAccountMentions=categoryMentions(stripCashBasisPhrases(restore(positive)),accounts)
  // R21-04: exact full-name category match supersedes partial account token collision
  // when the user did NOT explicitly qualify "conta" (and vice versa).
  const fullCategorySpans = rawMentions.matches.filter(m => m.full)
  const fullAccountSpans = rawAccountMentions.matches.filter(m => m.full)
  const filteredAccountMatches = !explicitAccountPhrase && fullCategorySpans.length > 0
    ? rawAccountMentions.matches.filter(a => a.full || !fullCategorySpans.some(c => a.index >= c.index && a.index + a.length <= c.index + c.length))
    : rawAccountMentions.matches
  const filteredCategoryMatches = explicitAccountPhrase && fullAccountSpans.length > 0
    ? rawMentions.matches.filter(c => c.full || !fullAccountSpans.some(a => c.index >= a.index && c.index + c.length <= a.index + a.length))
    : rawMentions.matches
  const mentions = {
    matches: filteredCategoryMatches,
    ambiguous: filteredCategoryMatches.some((a,i)=>filteredCategoryMatches.some((b,j)=>i!==j&&a.index===b.index)),
  }
  const accountMentions = {
    matches: filteredAccountMatches,
    ambiguous: filteredAccountMatches.some((a,i)=>filteredAccountMatches.some((b,j)=>i!==j&&a.index===b.index)),
  }
  // R35-06: Validate ALL explicitly named accounts, never dropping a missing one when another matches.
  const explicitAccSegs=extractExplicitAccountSegments(restore(positive))
  const resolvedExplicitAccounts:LocalNamedCategory[]=[]
  for(const seg of explicitAccSegs){
    const accCheck=categoryMentions(seg,accounts)
    if(!accCheck.matches.length)return {operation:'clarify',reason:`Não identifiquei a conta "${seg}" neste contexto. Nenhum valor geral foi presumido.`}
    if(accCheck.ambiguous)return {operation:'clarify',reason:`Há mais de uma conta compatível com "${seg}". Indique o nome completo para evitar misturar registros.`}
    for(const match of accCheck.matches){
      if(!resolvedExplicitAccounts.some(a=>a.id===match.category.id))resolvedExplicitAccounts.push(match.category)
    }
  }
  if(explicitAccountPhrase&&!accountMentions.matches.length&&!resolvedExplicitAccounts.length)return {operation:'clarify',reason:'Não identifiquei a conta solicitada. Informe o nome completo.'}
  if(accountMentions.ambiguous)return {operation:'clarify',reason:'Há contas com nomes compatíveis. Indique o nome completo.'}
  const distinctAccounts=accountMentions.matches.map(x=>x.category).filter((a,i,arr)=>arr.findIndex(o=>o.id===a.id)===i)
  const activeAccounts=resolvedExplicitAccounts.length?resolvedExplicitAccounts:distinctAccounts
  const isAverage=AVERAGE_OPERATION_RE.test(positive)
  if(mentions.ambiguous && (comparison||percentage||isAverage||/\b(?:com|categoria|da|do)\b/.test(input)))return {operation:'clarify',reason:'Há categorias com nomes compatíveis. Indique o nome completo para evitar misturar registros.'}
  const span=range||periods[0]?.span||monthAt(ref.getFullYear(),ref.getMonth()+1)
  const [first,second]=mentions.matches.map(x=>x.category)
  const [firstAccount,secondAccount]=activeAccounts
  const explicitSegs=extractExplicitCategorySegments(restore(positive))
  const resolvedExplicit:LocalNamedCategory[]=[]
  const mustGuardMissingCat=isAverage||comparison||bothFlowMetrics||rank||/\b(?:origem|por conta|por banco|por categoria|de onde)\b/.test(positive)||percentage||explicitSegs.length>=2||(!range&&periods.length>=2)
  if(explicitSegs.length){
    for(const seg of explicitSegs){
      const segCheck=categoryMentions(seg,allContextCats)
      if(!segCheck.matches.length){
        if(!mustGuardMissingCat)break
        return {operation:'clarify',reason:`Categoria "${seg}" não encontrada neste contexto. Nenhum valor geral foi presumido.`}
      }
      if(segCheck.ambiguous)return {operation:'clarify',reason:`Há mais de uma categoria compatível com "${seg}". Indique o nome completo para evitar misturar registros.`}
      for(const match of segCheck.matches){
        if(!resolvedExplicit.some(c=>c.id===match.category.id))resolvedExplicit.push(match.category)
      }
    }
  }
  const distinctFromMentions=mentions.matches.map(m=>m.category).filter((c,i,arr)=>arr.findIndex(o=>o.id===c.id)===i)
  const activeCats=resolvedExplicit.length?resolvedExplicit:distinctFromMentions
  // R35-01: Check metric compatibility for EVERY resolved category across ALL non-flow, non-comparison operations.
  if(!comparison && !bothFlowMetrics && metric && activeCats.length){
    const incompat=activeCats.find(c=>c.type && c.type !== metric)
    if(incompat){
      const catKind=incompat.type==='income'?'receita':'despesa'
      const reqKind=metric==='income'?'receitas':'despesas'
      return {operation:'clarify',reason:`A categoria "${incompat.name}" é de ${catKind}, incompatível com a consulta de ${reqKind}. Nenhum valor foi presumido.`}
    }
  }
  // R35-05: Reject contradictory category + "sem categoria" combinations in any order/operation.
  const hasBareUncatContradiction=excludeUncatFromNeg && !/\b(?:exceto|excluindo|exclua|excluir|tirando|tirar|retirando|retire|retirar|desconsiderando|desconsidere|ignore|nao\s+inclua|nao\s+considere)\b[^.;]*\bsem\s+categorias?\b/.test(input)
  if((categoryMode==='none' || hasBareUncatContradiction) && activeCats.length>0)return {operation:'clarify',reason:'Critérios contraditórios: não é possível combinar categoria identificada com "sem categoria". Escolha apenas um critério.'}
  if(activeCats.some(c=>exclusions.excludedCategoryIds.includes(c.id))||activeAccounts.some(x=>exclusions.excludedAccountIds.includes(x.id)))return {operation:'clarify',reason:'A consulta inclui uma entidade que também foi excluída. Confirme se deseja retirar essa exclusão.'}
  const inferredDescription = !desc.description && !desc.requestedAttribute && metric && !comparison && !percentage && !bothFlowMetrics && !explicitSegs.length && !explicitAccSegs.length
    ? inferPositiveMarkerDescription(
        restore(positive),
        span,
        transactions,
        context,
        [...activeCats.map(c => c.name), ...activeAccounts.map(a => a.name)]
      )
    : undefined
  const activeDescription = desc.description || inferredDescription
  const base={...exclusions,description:activeDescription,categoryMode,amountPredicate:amountPredicates[0],amountPredicates:amountPredicates.length?amountPredicates:undefined}
  const slice=(m:CertimMetric, period=span, category?:LocalNamedCategory, account?:LocalNamedCategory, multiCats?:readonly LocalNamedCategory[], multiAccs?:readonly LocalNamedCategory[]):CertimSlice=>{
    const useCats=multiCats??(category===undefined&&activeCats.length>=2?activeCats:undefined)
    const useSingle=useCats?.length?undefined:(category===undefined?activeCats[0]:category)
    const useAccs=multiAccs??(account===undefined&&activeAccounts.length>=2?activeAccounts:undefined)
    const useSingleAcc=useAccs?.length?undefined:(account===undefined?activeAccounts[0]:account)
    return {metric:m,span:period,category:useSingle,categories:useCats?.length?useCats:undefined,account:useSingleAcc,accounts:useAccs?.length?useAccs:undefined,...base}
  }
  // R35-03 / R36: Percentage MUST be handled or explicitly rejected BEFORE flow/union/compare/rank.
  const isParticipationPct=percentage&&(/\b(?:participac\w*|proporc\w*|fatia|do total|no total|sobre o total|das despesas|das receitas|represent\w*|correspond\w*|equival\w*|peso)\b/.test(positive)||!comparison)
  if(isParticipationPct){
    let pctMetric:CertimMetric|undefined=metric
    if(!pctMetric && activeCats.length){
      const types=Array.from(new Set(activeCats.map(c=>c.type).filter((t):t is 'income'|'expense'=>t==='income'||t==='expense')))
      if(types.length===1)pctMetric=types[0]
    }
    if(!pctMetric)return {operation:'clarify',reason:'Informe se o percentual solicitado é de receitas ou de despesas.'}
    if(activeAccounts.length>=2 && !activeCats.length)return {operation:'clarify',reason:'Informe uma única conta ou categoria para calcular o percentual com denominador inequívoco.'}
    if(activeCats.length || activeAccounts.length===1){
      return {operation:'percentage',basis,slice:slice(pctMetric,span)}
    }
    return {operation:'clarify',reason:'Informe a categoria ou conta que compõe o numerador e o total de referência.'}
  }
  // R35-04: Combined income + expense + net flow with INDEPENDENT category filters per leg.
  if(bothFlowMetrics&&!rank&&!percentage&&!guarded&&!q05Guard.wantsBalance&&!q05Guard.wantsAvailable&&!q05Guard.wantsCards&&!q05Guard.wantsProjection){
    const validSpans=periods.map(p=>p.span).filter((sp):sp is NonNullable<typeof sp>=>Boolean(sp))
    const uniqueSpans=validSpans.filter((sp,i,arr)=>arr.findIndex(o=>o.start===sp.start&&o.end===sp.end)===i)
    const incCats=activeCats.filter(c=>!c.type||c.type==='income')
    const expCats=activeCats.filter(c=>!c.type||c.type==='expense')
    // If the user explicitly filtered by category and only one metric type exists,
    // keep that filter on the other leg too so unrelated entries never leak in silently.
    const effIncCats=incCats.length?incCats:expCats
    const effExpCats=expCats.length?expCats:incCats
    const spansList=!range&&uniqueSpans.length>=2?uniqueSpans:undefined
    const flowIncomeSlice:CertimSlice={...slice('income',span,effIncCats.length===1?effIncCats[0]:undefined,undefined,effIncCats.length>=2?effIncCats:[]),spans:spansList}
    const flowExpenseSlice:CertimSlice={...slice('expense',span,effExpCats.length===1?effExpCats[0]:undefined,undefined,effExpCats.length>=2?effExpCats:[]),spans:spansList}
    return {operation:'flow',basis,slice:flowExpenseSlice,incomeSlice:flowIncomeSlice,expenseSlice:flowExpenseSlice}
  }
  const origin=/\b(?:origem|por conta|por banco|por categoria|de onde)\b/.test(positive)
  if(isAverage&&!comparison&&!percentage&&!rank){
    if(/\b(?:nessa|dessa|na\s+mesma|da\s+mesma|essa\s+mesma)\s+categoria\b|\bnela\b/.test(positive)&&!activeCats.length){
      return {operation:'clarify',reason:'Não identifiquei a categoria referenciada para calcular a média. Informe o nome da categoria; nenhum valor geral foi presumido.'}
    }
    if(/\b(?:nessa|dessa|na\s+mesma|da\s+mesma|essa\s+mesma)\s+conta\b|\bnele\b/.test(positive)&&!activeAccounts.length){
      return {operation:'clarify',reason:'Não identifiquei a conta referenciada para calcular a média. Informe o nome da conta; nenhum valor geral foi presumido.'}
    }
    let effectiveMetric:CertimMetric|undefined=metric
    if(!effectiveMetric && activeCats.length){
      const types=Array.from(new Set(activeCats.map(c=>c.type).filter((t):t is 'income'|'expense'=>t==='income'||t==='expense')))
      if(types.length===1)effectiveMetric=types[0]
      else return {operation:'clarify',reason:'Informe se a média solicitada é de receitas ou de despesas para calcular corretamente.'}
    }
    if(!effectiveMetric)return {operation:'clarify',reason:'Informe se a média solicitada é de receitas ou de despesas para calcular corretamente.'}
    const validSpans=periods.map(p=>p.span).filter((sp):sp is NonNullable<typeof sp>=>Boolean(sp))
    const uniqueSpans=validSpans.filter((sp,i,arr)=>arr.findIndex(o=>o.start===sp.start&&o.end===sp.end)===i)
    const avgSlice:CertimSlice={
      ...slice(effectiveMetric,span),
      spans:!range&&uniqueSpans.length>=2?uniqueSpans:undefined,
      description:desc.description || (explicitSegs.length||explicitAccSegs.length?undefined:inferredDescription),
    }
    return {operation:'average',basis,slice:avgSlice}
  }
  // R32 F03: Explicit sum/union of 2+ disjoint periods (or 3+ periods without comparison)
  const explicitSum=/\b(?:some|somar|soma|total|junte|agrupe|consolid\w*|acumul\w*)\b/.test(positive)
  if(!comparison&&!range&&periods.length>=2&&metric&&(explicitSum||periods.length>=3)){
    const validSpans=periods.map(p=>p.span).filter((sp):sp is NonNullable<typeof sp>=>Boolean(sp))
    const uniqueSpans=validSpans.filter((sp,i,arr)=>arr.findIndex(o=>o.start===sp.start&&o.end===sp.end)===i)
    if(uniqueSpans.length>=2){
      return {operation:'union',basis,slice:{...slice(metric,uniqueSpans[0]),spans:uniqueSpans},spans:uniqueSpans}
    }
  }
  // R35-02: Comparison preserves aggregate ('average' vs 'sum')!
  if(comparison || (!range&&periods.length===2&&metric&&!detectLocalFinancialIntentGuard(input,categories).isCompound)) {
    if(periods.length>2||activeCats.length>2||activeAccounts.length>2||(!metric&&!/\b(?:receitas?|entradas?)\b/.test(positive)&&!activeCats.length))return {operation:'clarify',reason:'Indique dois valores comparáveis, com a mesma base e contexto.'}
    if(/\b(?:pendentes?|em aberto|a pagar)\b/.test(input)&&/\b(?:realizad[oa]s?|quitad[oa]s?|liquidad[oa]s?)\b/.test(input))return {operation:'clarify',reason:'Não misture bases de pagamento; escolha realizado, pendente ou competência.'}
    const [p1,p2]=periods.map(x=>x.span)
    const cmpCat1=activeCats[0]||first
    const cmpCat2=activeCats[1]||second
    const cmpMetric:CertimMetric|undefined=metric || (isAverage && activeCats.length ? (() => {
      const types=Array.from(new Set(activeCats.map(c=>c.type).filter((t):t is 'income'|'expense'=>t==='income'||t==='expense')))
      return types.length===1?types[0]:undefined
    })() : undefined)
    let slices:[CertimSlice,CertimSlice]|null=null
    if(cmpMetric&&p1&&p2) {
      slices=[slice(cmpMetric,p1,cmpCat1,firstAccount,[],[]),slice(cmpMetric,p2,cmpCat2||cmpCat1,secondAccount||firstAccount,[],[])]
    } else if(cmpMetric&&(cmpCat1&&cmpCat2||firstAccount&&secondAccount)) {
      slices=[slice(cmpMetric,span,cmpCat1,firstAccount,[],[]),slice(cmpMetric,span,cmpCat2||cmpCat1,secondAccount||firstAccount,[],[])]
    } else if(!cmpMetric&&/\b(?:receitas?|entradas?)\b/.test(positive)&&/\b(?:despesas?|gastos?)\b/.test(positive)) {
      const incomeFirst=positive.search(/\b(?:receitas?|entradas?)\b/)<positive.search(/\b(?:despesas?|gastos?)\b/)
      slices=[slice(incomeFirst?'income':'expense',p1||span,cmpCat1,firstAccount,[],[]),slice(incomeFirst?'expense':'income',p2||span,cmpCat2,secondAccount||firstAccount,[],[])]
    }
    if(!slices)return {operation:'clarify',reason:'Indique dois critérios comparáveis. Não presumi o segundo operando.'}
    if(slices[0].metric===slices[1].metric&&slices[0].span.start===slices[1].span.start&&slices[0].span.end===slices[1].span.end&&slices[0].category?.id===slices[1].category?.id&&slices[0].account?.id===slices[1].account?.id)return {operation:'clarify',reason:'Os dois critérios são iguais. Informe outro período, categoria ou métrica.'}
    return {operation:'compare',basis,slices,aggregate:isAverage?'average':'sum',group:/\b(?:por conta|por banco)\b/.test(positive)?'account':/\bpor categoria\b/.test(positive)?'category':undefined}
  }
  if(rank&&metric&&(!/\b(?:e|ou)\s+(?:quanto|qual|receitas?|despesas?|saldo)\b/.test(positive))) {
    const group=/\bcategorias?\b|\bonde\b/.test(positive)?'category':'transaction'
    const dir=resolveSortDirection(positive) || 'max'
    const position=parseOrdinalPosition(positive)
    const limit=parseRequestedLimit(positive) ?? (/\bpodio\b/.test(positive) ? 3 : undefined)
    return {operation:'rank',basis,slice:slice(metric),direction:dir,group,position,limit,requestedAttribute:desc.requestedAttribute}
  }
  if(percentage)return {operation:'clarify',reason:'Informe a categoria ou conta que compõe o numerador e o total de referência.'}
  if(origin&&metric)
    return {operation:'origin',basis:/\b(?:pendentes?|em aberto)\b/.test(positive)?'pending':'realized',slice:slice(metric),group:/\bpor categoria\b/.test(positive)?'category':'account'}
  // R24-05: Explicit inclusion of 2+ distinct categories sums eligible rows by identity (zero double counting).
  if(metric&&!comparison&&!rank&&!origin&&!percentage&&activeCats.length>=2&&!secondAccount){
    return {operation:'category',basis,slice:slice(metric,span,undefined,firstAccount,activeCats)}
  }
  if(metric&&(basis!=='competence'||activeDescription||hasAmountFilter||categoryMode==='none'||categoryMode==='present'||range||hasExclusions(exclusions)||activeAccounts.length||activeCats[0])&&!second)return {operation:'category',basis,slice:slice(metric)}
  if(hasExclusions(exclusions)||activeDescription||hasAmountFilter)return {operation:'clarify',reason:'Não consegui aplicar a exclusão a todos os critérios pedidos. Indique a métrica correspondente.'}
  return null
}

function matchesDescription(value:string, predicate:DescriptionPredicate) {
  return predicate.mode==='prefix'?value.startsWith(predicate.value):predicate.mode==='exact'?value===predicate.value:value.includes(predicate.value)
}
function executeCertimAnalytics(plan:CertimAnalyticsPlan, params:Parameters<typeof solveCertimLocalFallback>[1]):CertimLocalFallbackResult|null {
  const ctx=params.context==='dfl'?'Empresa':'Pessoal'
  const brl=(v:number)=>'R$ '+(v/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})
  const pct=(v:number)=>v.toLocaleString('pt-BR',{maximumFractionDigits:2})+'%'
  if(plan.operation==='clarify')return {title:'Consulta precisa de critérios',lines:[plan.reason,'Nenhum valor foi presumido.']}
  if(plan.operation==='compound'){
    const results=plan.clauses.map(q=>solveCertimLocalFallback(q.text,params,q.inherited))
    const incomplete=results.some(x=>!x||x.title==='Consulta precisa de critérios'||x.title==='Consulta composta incompleta')
    return {title:incomplete?'Consulta composta incompleta':'Consultas com múltiplos temas ('+ctx+')',lines:results.flatMap((r,i)=>r?['**'+r.title+'**',...r.lines,'']:['Não consegui interpretar: '+plan.clauses[i].text,'']),sourceItems:results.flatMap(r=>(r?.sourceItems||[]).map(item=>({...item,scope:r?.title})))}
  }
  const effectiveBasis: 'competence' | 'realized' | 'pending' = plan.basis==='both'?'competence':plan.basis
  const basisLabel=plan.basis==='both'?'realizado e pendente (separados)':plan.basis==='competence'?'competência reconhecida':plan.basis==='pending'?'pendente':'realizado'
  const getBasisRows=(states:ReturnType<typeof getFinancialStateBreakdown>,basis:CertimBasis=plan.basis):FinancialTransactionLike[]=>{
    if(basis==='realized')return states.realized.rows
    if(basis==='pending')return states.pending.rows
    if(basis==='competence')return states.competence.rows
    const seen: Record<string, true> = {}
    const out:FinancialTransactionLike[]=[]
    for(const tx of [...states.realized.rows,...states.pending.rows]){
      const k=String(tx.id||`${tx.date}:${tx.amount}:${(tx as any).description||''}`)
      if(seen[k])continue
      seen[k]=true
      out.push(tx)
    }
    return out
  }
  const matchesSliceRow=(tx:FinancialTransactionLike, slice:CertimSlice)=>{
    const includedIds=slice.categories?.length?new Set(slice.categories.map(c=>c.id)):null
    const matchesIncluded=!includedIds||includedIds.has(tx.category_id||'')
    if(!matchesIncluded)return false
    if(slice.categoryMode==='none'&&tx.category_id)return false
    if(slice.categoryMode==='present'&&!tx.category_id)return false
    const includedAccIds=slice.accounts?.length?new Set(slice.accounts.map(a=>a.id)):null
    if(includedAccIds){if(!includedAccIds.has(tx.account_id||''))return false}
    else if(slice.account&&tx.account_id!==slice.account.id)return false
    if(slice.excludedCategoryIds?.includes(tx.category_id||''))return false
    if(slice.excludedAccountIds?.includes(tx.account_id||''))return false
    const descFolded=words((tx as any).description||'')
    if(slice.excludedDescriptionTerms?.some(term=>descFolded.includes(term)))return false
    if(slice.description&&!matchesDescription(descFolded,slice.description))return false
    const preds=slice.amountPredicates?.length?slice.amountPredicates:slice.amountPredicate?[slice.amountPredicate]:[]
    if(preds.length){
      const cents=Math.round((Number(tx.amount)||0)*100)
      if(!preds.every(p=>matchesAmountPredicate(cents,p)))return false
    }
    return true
  }
  const getStates=(slice:CertimSlice)=>{
    const includedIds=slice.categories?.length?new Set(slice.categories.map(c=>c.id)):null
    const refDate=params.reference||new Date()
    const todayIso=`${refDate.getFullYear()}-${String(refDate.getMonth()+1).padStart(2,'0')}-${String(refDate.getDate()).padStart(2,'0')}`
    return getFinancialStateBreakdown(params.transactions.filter(tx=>
      (slice.metric==='income'?tx.type==='income':isExpenseTransaction(tx))&&matchesSliceRow(tx,slice)
    ),{context:params.context,start:slice.span.start,end:slice.span.end,categoryId:includedIds||slice.categoryMode==='none'?undefined:slice.category?.id,today:todayIso,invoices:params.creditInvoices,paidInvoiceIds:new Set((params.creditInvoices||[]).filter(i=>i.status==='paid').map(i=>String(i.id)))})
  }
  const getLegacyRows=(slice:CertimSlice)=>{
    const includedIds=slice.categories?.length?new Set(slice.categories.map(c=>c.id)):null
    return params.transactions.filter(tx=>{
      if(tx.context!==params.context||tx.transfer_group_id||tx.type==='transfer'||tx.goal_id||(tx.invoice_id&&!tx.credit_card_id))return false
      const matchesMetric=slice.metric==='income'?tx.type==='income':isExpenseTransaction(tx)
      if(!matchesMetric)return false
      const d=String(tx.date||'').slice(0,10)
      if(d<slice.span.start||d>slice.span.end)return false
      if(!includedIds&&slice.categoryMode!=='none'&&slice.category&&tx.category_id!==slice.category.id)return false
      if(!matchesSliceRow(tx,slice))return false
      const st=String(tx.status||'')
      return Boolean(st&&st!=='done'&&st!=='pending')
    })
  }
  const buildLegacyStatusNote=(slices:readonly CertimSlice[])=>{
    const seenKeys:Record<string,true>={}
    const legacyRows=slices.flatMap(getLegacyRows).filter(tx=>{
      const key=String(tx.id||`${tx.date}:${tx.amount}:${tx.description||''}`)
      if(seenKeys[key])return false
      seenKeys[key]=true
      return true
    })
    if(!legacyRows.length)return ''
    return `Atenção: ${legacyRows.length} registro(s) com status legado fora da base canônica (${Array.from(new Set(legacyRows.map(r=>String(r.status)))).join(', ')}): **${brl(legacyRows.reduce((s,r)=>s+Math.round((Number(r.amount)||0)*100),0))}** (fora dos totais acima; não alterado automaticamente).`
  }
  const values=(slice:CertimSlice)=>{const states=getStates(slice);const cents=(row:typeof states.competence)=>Math.round((slice.metric==='income'?row.income:row.expense)*100);const realized=cents(states.realized),pending=cents(states.pending);const basisCents=plan.basis==='both'?realized+pending:cents(states[effectiveBasis]);return {states,cents:basisCents,realized,pending}}
  const proof=(slice:CertimSlice,selected=false)=>{const states=getStates(slice);const rows=selected?getBasisRows(states):states.rows;return rows.map(tx=>({id:tx.id,date:tx.date||undefined,description:(tx as any).description,amount:Number(tx.amount)||0,status:states.realized.rows.includes(tx)?'done':'pending',metric:slice.metric,account:params.accounts?.find(a=>a.id===tx.account_id&&a.context===params.context)?.name}))}
  const descriptionLabel=(slice:CertimSlice)=>slice.description?'Descrição '+(slice.description.mode==='prefix'?'começa com':slice.description.mode==='exact'?'igual a':'contém')+': “'+slice.description.value+'”. ':''
  const amountLabel=(slice:CertimSlice)=>{
    const preds=slice.amountPredicates?.length?slice.amountPredicates:slice.amountPredicate?[slice.amountPredicate]:[]
    return preds.length?'Filtro de valor: '+preds.map(formatAmountPredicate).join(' e ')+'. ':''
  }
  const categoryModeLabel=(slice:CertimSlice)=>slice.categoryMode==='none'?'Categoria: somente sem categoria. ':slice.categoryMode==='present'?'Categoria: excluindo sem categoria. ':''
  const filterLabel=(slice:CertimSlice)=>{
    const labels=[...params.categories.filter(c=>slice.excludedCategoryIds?.includes(c.id)),...(params.accounts||[]).filter(a=>slice.excludedAccountIds?.includes(a.id))].map(x=>x.name).concat((slice.excludedDescriptionTerms||[]).map(term=>`descrição “${term}”`))
    return amountLabel(slice)+categoryModeLabel(slice)+(labels.length?'Exclusões aplicadas: '+labels.join(', ')+'. ':'')
  }
  const footer=(plan.operation==='compare'?plan.slices.map(s=>descriptionLabel(s)+filterLabel(s)).filter(Boolean).join(' '):descriptionLabel(plan.slice)+filterLabel(plan.slice))+'Fonte: Extrato local · '+basisLabel+'. Ausência de registros locais não confirma ausência no servidor.'
  const basisNote='A competência reconhecida inclui compras no cartão ainda não baixadas; pendências fora do cartão não integram essa base. Realizado e pendente são estados, não parcelas para somar à competência.'
  if(plan.operation==='union'){
    const seenIds:Record<string,true>={}
    const seenSource:ReadOnlySourceItem[]=[]
    let totalCents=0
    let realizedCents=0
    let pendingCents=0
    const lines:string[]=[]
    for(const sp of plan.spans){
      const spSlice={...plan.slice,span:sp}
      const res=values(spSlice)
      const spRows=getBasisRows(res.states)
      lines.push(`- ${sp.periodLabel}: **${brl(res.cents)}** (${spRows.length} lançamento(s))`)
      for(const tx of spRows){
        const key=String(tx.id||`${tx.date}:${tx.amount}:${(tx as any).description||''}`)
        if(seenIds[key])continue
        seenIds[key]=true
        const c=Math.round((Number(tx.amount)||0)*100)
        totalCents+=c
        if(res.states.realized.rows.includes(tx)) realizedCents+=c
        else pendingCents+=c
        seenSource.push({id:tx.id,date:tx.date||undefined,description:(tx as any).description,amount:Number(tx.amount)||0,status:res.states.realized.rows.includes(tx)?'done':'pending',metric:plan.slice.metric,account:params.accounts?.find(a=>a.id===tx.account_id&&a.context===params.context)?.name})
      }
    }
    const metricWord=plan.slice.metric==='income'?'receitas':'despesas'
    const legacyNote=buildLegacyStatusNote(plan.spans.map(sp=>({...plan.slice,span:sp})))
    return {
      title:`Soma de ${metricWord} (${ctx} · ${plan.spans.map(s=>s.periodLabel).join(' + ')})`,
      lines:[
        `Total consolidado (${basisLabel}, sem duplicidade e sem períodos intermediários): **${brl(totalCents)}**.`,
        ...lines,
        `Detalhamento por estado: realizado **${brl(realizedCents)}** · pendente **${brl(pendingCents)}**.`,
        ...(legacyNote?[legacyNote]:[]),
        footer,
      ],
      sourceItems:seenSource,
    }
  }
  if(plan.operation==='flow'){
    const baseInc=plan.incomeSlice||{...plan.slice,metric:'income' as const}
    const baseExp=plan.expenseSlice||{...plan.slice,metric:'expense' as const}
    const targetSpans=plan.slice.spans?.length?plan.slice.spans:[plan.slice.span]
    const seenInc:Record<string,true>={}
    const seenExp:Record<string,true>={}
    const seenIncAll:Record<string,true>={}
    const seenExpAll:Record<string,true>={}
    let incCents=0, expCents=0, incReal=0, incPend=0, expReal=0, expPend=0
    let incRealAll=0, incPendAll=0, expRealAll=0, expPendAll=0
    const sourceItems:ReadOnlySourceItem[]=[]
    for(const sp of targetSpans){
      const incStates=getStates({...baseInc,span:sp})
      const expStates=getStates({...baseExp,span:sp})
      for(const tx of incStates.realized.rows){
        const key=String(tx.id||`${tx.date}:${tx.amount}:${(tx as any).description||''}`)
        if(seenIncAll[`r:${key}`])continue
        seenIncAll[`r:${key}`]=true
        incRealAll+=Math.round((Number(tx.amount)||0)*100)
      }
      for(const tx of incStates.pending.rows){
        const key=String(tx.id||`${tx.date}:${tx.amount}:${(tx as any).description||''}`)
        if(seenIncAll[`p:${key}`])continue
        seenIncAll[`p:${key}`]=true
        incPendAll+=Math.round((Number(tx.amount)||0)*100)
      }
      for(const tx of expStates.realized.rows){
        const key=String(tx.id||`${tx.date}:${tx.amount}:${(tx as any).description||''}`)
        if(seenExpAll[`r:${key}`])continue
        seenExpAll[`r:${key}`]=true
        expRealAll+=Math.round((Number(tx.amount)||0)*100)
      }
      for(const tx of expStates.pending.rows){
        const key=String(tx.id||`${tx.date}:${tx.amount}:${(tx as any).description||''}`)
        if(seenExpAll[`p:${key}`])continue
        seenExpAll[`p:${key}`]=true
        expPendAll+=Math.round((Number(tx.amount)||0)*100)
      }
      const incIter=plan.basis==='both'?[...incStates.realized.rows,...incStates.pending.rows]:incStates[effectiveBasis].rows
      const expIter=plan.basis==='both'?[...expStates.realized.rows,...expStates.pending.rows]:expStates[effectiveBasis].rows
      for(const tx of incIter){
        const key=String(tx.id||`${tx.date}:${tx.amount}:${(tx as any).description||''}`)
        if(seenInc[key])continue
        seenInc[key]=true
        const c=Math.round((Number(tx.amount)||0)*100)
        incCents+=c
        if(incStates.realized.rows.includes(tx))incReal+=c; else incPend+=c
        sourceItems.push({id:tx.id,date:tx.date||undefined,description:(tx as any).description,amount:Number(tx.amount)||0,status:incStates.realized.rows.includes(tx)?'done':'pending',metric:'income',account:params.accounts?.find(a=>a.id===tx.account_id&&a.context===params.context)?.name})
      }
      for(const tx of expIter){
        const key=String(tx.id||`${tx.date}:${tx.amount}:${(tx as any).description||''}`)
        if(seenExp[key])continue
        seenExp[key]=true
        const c=Math.round((Number(tx.amount)||0)*100)
        expCents+=c
        if(expStates.realized.rows.includes(tx))expReal+=c; else expPend+=c
        sourceItems.push({id:tx.id,date:tx.date||undefined,description:(tx as any).description,amount:Number(tx.amount)||0,status:expStates.realized.rows.includes(tx)?'done':'pending',metric:'expense',account:params.accounts?.find(a=>a.id===tx.account_id&&a.context===params.context)?.name})
      }
    }
    const netCents=incCents-expCents
    const periodLabel=targetSpans.map(s=>s.periodLabel).join(' + ')
    const legScope=(sl:CertimSlice)=>{
      const names=[sl.category?.name,sl.categories?.map(c=>c.name).join(' + '),sl.account?.name,sl.accounts?.map(a=>a.name).join(' + ')].filter(Boolean)
      return (names.length?'Recorte: '+names.join(' · ')+'. ':'')+filterLabel(sl)
    }
    const legLabels=[legScope(baseInc)?`Entradas — ${legScope(baseInc)}`:'',legScope(baseExp)?`Saídas — ${legScope(baseExp)}`:''].filter(Boolean)
    const stateLines=plan.basis==='both'
      ? [
          `Realizado: entradas **${brl(incReal)}** · saídas **${brl(expReal)}** · resultado **${brl(incReal-expReal)}**.`,
          `Pendente: entradas **${brl(incPend)}** · saídas **${brl(expPend)}** · resultado **${brl(incPend-expPend)}**.`,
        ]
      : plan.basis==='competence'
        ? [
            `Realizado: entradas **${brl(incRealAll)}** · saídas **${brl(expRealAll)}** · resultado **${brl(incRealAll-expRealAll)}**.`,
            `Pendente no período: entradas **${brl(incPendAll)}** · saídas **${brl(expPendAll)}** · resultado **${brl(incPendAll-expPendAll)}** (separado; não somado duas vezes à competência).`,
          ]
        : (plan.basis==='realized' && (incPendAll>0||expPendAll>0))
          ? [`Pendente no período (fora do regime de caixa): entradas **${brl(incPendAll)}** · saídas **${brl(expPendAll)}** (não somado ao caixa realizado).`]
          : []
    return {
      title:`Fluxo do período (${ctx} · ${periodLabel})`,
      lines:[
        `Entradas (${basisLabel}): **${brl(incCents)}**`,
        `Saídas (${basisLabel}): **${brl(expCents)}**`,
        `Resultado (entradas − saídas): **${brl(netCents)}**`,
        ...stateLines,
        ...legLabels,
        footer,
      ],
      sourceItems,
    }
  }
  if(plan.operation==='average'){
    const targetSpans=plan.slice.spans?.length?plan.slice.spans:[plan.slice.span]
    const seenIds:Record<string,true>={}
    const rows:FinancialTransactionLike[]=[]
    const realRows:FinancialTransactionLike[]=[]
    const pendRows:FinancialTransactionLike[]=[]
    const sourceItems:ReadOnlySourceItem[]=[]
    let totalCents=0, realCents=0, pendCents=0
    for(const sp of targetSpans){
      const st=getStates({...plan.slice,span:sp})
      const iterRows=plan.basis==='both'?[...st.realized.rows,...st.pending.rows]:st[effectiveBasis].rows
      for(const tx of iterRows){
        const key=String(tx.id||`${tx.date}:${tx.amount}:${(tx as any).description||''}`)
        if(seenIds[key])continue
        seenIds[key]=true
        const isReal=st.realized.rows.includes(tx)
        const c=Math.round((Number(tx.amount)||0)*100)
        rows.push(tx)
        totalCents+=c
        if(isReal){realRows.push(tx);realCents+=c}else{pendRows.push(tx);pendCents+=c}
        sourceItems.push({id:tx.id,date:tx.date||undefined,description:(tx as any).description,amount:Number(tx.amount)||0,status:isReal?'done':'pending',metric:plan.slice.metric,account:params.accounts?.find(a=>a.id===tx.account_id&&a.context===params.context)?.name})
      }
    }
    const metricWord=plan.slice.metric==='income'?'receitas':'despesas'
    const categoryLabel=plan.slice.categories?.length
      ? plan.slice.categories.map(c=>c.name).join(' + ')
      : plan.slice.category?.name
        ? plan.slice.category.name
        : plan.slice.categoryMode==='none'
          ? 'Sem categoria'
          : plan.slice.categoryMode==='present'
            ? 'Com categoria'
            : ''
    const accountLabel=plan.slice.accounts?.length
      ? plan.slice.accounts.map(a=>`Conta ${a.name}`).join(' + ')
      : plan.slice.account?.name?`Conta ${plan.slice.account.name}`:''
    const scopeParts=[categoryLabel,accountLabel].filter(Boolean)
    const scopeSuffix=scopeParts.length?` · ${scopeParts.join(' · ')}`:''
    const filterNotes:string[]=[]
    if(categoryLabel)filterNotes.push(`categoria: ${categoryLabel}`)
    if(accountLabel)filterNotes.push(`conta: ${accountLabel}`)
    if(plan.slice.excludedCategoryIds?.length){
      const exNames=plan.slice.excludedCategoryIds.map(id=>params.categories.find(c=>c.id===id)?.name||id)
      filterNotes.push(`exceto categoria: ${exNames.join(', ')}`)
    }
    if(plan.slice.excludedAccountIds?.length){
      const exAccNames=plan.slice.excludedAccountIds.map(id=>params.accounts?.find(a=>a.id===id)?.name||id)
      filterNotes.push(`exceto conta: ${exAccNames.join(', ')}`)
    }
    if(plan.slice.description)filterNotes.push(`descrição: "${plan.slice.description.value}"`)
    if(plan.slice.amountPredicates?.length)filterNotes.push(`valor: ${plan.slice.amountPredicates.map(p=>formatAmountPredicate(p)).join(' e ')}`)
    const filterLine=filterNotes.length?`Filtros aplicados: **${filterNotes.join(' · ')}**.`:''
    const periodLabel=targetSpans.map(s=>s.periodLabel).join(' + ')
    const legacyNote=buildLegacyStatusNote(targetSpans.map(sp=>({...plan.slice,span:sp})))
    if(!rows.length){
      return {
        title:`Média de ${metricWord}${scopeSuffix} (${ctx} · ${periodLabel})`,
        lines:[
          `Nenhum lançamento elegível encontrado neste recorte (${basisLabel}) — não há base para calcular a média.`,
          ...(filterLine?[filterLine]:[]),
          ...(legacyNote?[legacyNote]:[]),
          footer,
        ],
        sourceItems:[],
      }
    }
    if(plan.basis==='both'){
      const realLine=realRows.length
        ? `Realizado: **${brl(Math.round(realCents/realRows.length))}** (${realRows.length} lançamento(s) · total ${brl(realCents)} ÷ ${realRows.length}).`
        : 'Realizado: nenhum lançamento elegível — não há base para calcular a média realizada.'
      const pendLine=pendRows.length
        ? `Pendente: **${brl(Math.round(pendCents/pendRows.length))}** (${pendRows.length} lançamento(s) · total ${brl(pendCents)} ÷ ${pendRows.length}).`
        : 'Pendente: nenhum lançamento elegível — não há base para calcular a média pendente.'
      return {
        title:`Média de ${metricWord}${scopeSuffix} (${ctx} · ${periodLabel})`,
        lines:[realLine,pendLine,...(filterLine?[filterLine]:[]),...(legacyNote?[legacyNote]:[]),footer],
        sourceItems,
      }
    }
    const avgCents=Math.round(totalCents/rows.length)
    return {
      title:`Média de ${metricWord}${scopeSuffix} (${ctx} · ${periodLabel})`,
      lines:[
        `Média / ticket médio (${basisLabel}): **${brl(avgCents)}**`,
        `Base do cálculo: **${rows.length}** lançamento(s) elegível(is) · total acumulado: **${brl(totalCents)}** (${brl(totalCents)} ÷ ${rows.length}).`,
        ...(filterLine?[filterLine]:[]),
        ...(legacyNote?[legacyNote]:[]),
        footer,
      ],
      sourceItems,
    }
  }
  if(plan.operation==='compare'){
    const [a,b]=plan.slices.map(values)
    const legacyNote=buildLegacyStatusNote(plan.slices)
    if(plan.aggregate==='average'){
      const countA=a.states[effectiveBasis].rows.length
      const countB=b.states[effectiveBasis].rows.length
      const avgA=countA?Math.round(a.cents/countA):null
      const avgB=countB?Math.round(b.cents/countB):null
      const labelOf=(sl:CertimSlice)=>[sl.category?.name,sl.account?.name].filter(Boolean).join(' · ')||(sl.metric==='income'?'Receitas':'Despesas')
      const operandLines=plan.slices.map((sl,i)=>{
        const v=i?b:a, cnt=i?countB:countA, avg=i?avgB:avgA
        return avg!==null
          ? `${labelOf(sl)} · ${sl.span.periodLabel}: média **${brl(avg)}** (${v.cents?brl(v.cents):'R$ 0,00'} ÷ ${cnt} lançamento(s)).`
          : `${labelOf(sl)} · ${sl.span.periodLabel}: sem lançamentos elegíveis para calcular a média.`
      })
      const diffLine=avgA!==null&&avgB!==null
        ? `Diferença das médias (segundo − primeiro): **${brl(avgB-avgA)}**.`
        : 'Diferença das médias indisponível quando um dos operandos não tem lançamentos.'
      return {
        title:`Comparação de médias (${ctx} · ${basisLabel})`,
        lines:[...operandLines,diffLine,...(legacyNote?[legacyNote]:[]),footer],
        sourceItems:plan.slices.flatMap(sl=>proof(sl,effectiveBasis!=='competence').map(item=>({...item,scope:[sl.metric==='income'?'Receitas':'Despesas',sl.category?.name,sl.account?.name,sl.span.periodLabel].filter(Boolean).join(' · ')}))),
      }
    }
    const diff=b.cents-a.cents
    const breakdown:string[]=[]
    if(plan.group){
      const grouped=new Map<string,{name:string;cents:[number,number]}>()
      for(const [index,operand] of Array.from([a,b].entries())){
        for(const row of operand.states[effectiveBasis].rows){
          const id=(plan.group==='account'?row.account_id:row.category_id)||''
          const name=plan.group==='account'?params.accounts?.find(x=>x.id===id&&x.context===params.context)?.name||'Sem conta identificada':params.categories.find(c=>c.id===id)?.name||'Sem categoria'
          const entry=grouped.get(id)||{name,cents:[0,0] as [number,number]}
          entry.cents[index]+=Math.round((Number(row.amount)||0)*100)
          grouped.set(id,entry)
        }
      }
      breakdown.push('Distribuição por '+(plan.group==='account'?'conta':'categoria')+' (primeiro → segundo):',...Array.from(grouped.values()).map(row=>'- '+row.name+': **'+brl(row.cents[0])+' → '+brl(row.cents[1])+'**. Diferença: '+brl(row.cents[1]-row.cents[0])+'.'))
    }
    return {title:'Comparação ('+ctx+' · '+basisLabel+')',lines:[
      ...plan.slices.flatMap((slice,i)=>{const v=i?b:a;return [([slice.category?.name,slice.account?.name].filter(Boolean).join(' · ')|| (slice.metric==='income'?'Receitas':'Despesas'))+' · '+slice.span.periodLabel+': **'+brl(v.cents)+'** ('+v.states[effectiveBasis].count+' lançamento(s) local(is)).',...(plan.basis==='competence'||plan.basis==='both'?['Realizado: '+brl(v.realized)+' · pendente: '+brl(v.pending)+'.']:[])]}),
      'Diferença (segundo − primeiro): **'+brl(diff)+'**.',
      ...(a.cents>0?['Variação sobre a primeira base: '+pct(diff/a.cents*100)+'.']:['Variação percentual indisponível quando a primeira base é zero.']),
      ...breakdown,...(plan.basis==='competence'?[basisNote]:[]),...(legacyNote?[legacyNote]:[]),footer],sourceItems:plan.slices.flatMap(slice=>proof(slice,effectiveBasis!=='competence').map(item=>({...item,scope:[slice.metric==='income'?'Receitas':'Despesas',slice.category?.name,slice.account?.name,slice.span.periodLabel].filter(Boolean).join(' · ')})))}
  }
  const {slice}=plan, v=values(slice)
  const legacyNote=buildLegacyStatusNote([slice])
  const titleSuffix=' ('+ctx+' · '+slice.span.periodLabel+')'
  const statesLine=(slice.metric==='income'?'Receitas realizadas: ':'Despesas realizadas: ')+'**'+brl(v.realized)+'** · pendentes: **'+brl(v.pending)+'**.'
  if(plan.operation==='percentage'){
    const hasCatFilter=Boolean(slice.category||slice.categories?.length)
    const denomSlice:CertimSlice={...slice,category:undefined,categories:undefined,account:hasCatFilter?slice.account:undefined,accounts:hasCatFilter?slice.accounts:undefined}
    const total=values(denomSlice).cents
    const numLabel=slice.categories?.length?slice.categories.map(c=>c.name).join(' + '):(slice.category?.name||slice.account?.name||slice.accounts?.map(a=>a.name).join(' + '))
    return {title:'Participação percentual'+titleSuffix,lines:[`${numLabel}: **${brl(v.cents)}** de **${brl(total)}** (${basisLabel}).`,total>0?'Participação: **'+pct(v.cents/total*100)+'**.':'Percentual indisponível: base total zero.',statesLine,...(legacyNote?[legacyNote]:[]),footer],sourceItems:proof(slice,effectiveBasis!=='competence')}
  }
  if(plan.operation==='category'){
    if(slice.categories && slice.categories.length>=2){
      const subtotals=slice.categories.map(cat=>{
        const catVal=values({...slice,categories:undefined,category:cat})
        return `- ${cat.name}: **${brl(catVal.cents)}** (${catVal.states[effectiveBasis].count} lançamento(s))`
      })
      const names=slice.categories.map(c=>c.name).join(' + ')
      return {
        title:(slice.metric==='income'?'Receitas':'Despesas')+' em '+names+(slice.account?' · '+slice.account.name:'')+titleSuffix,
        lines:[
          ...(slice.account?['Conta: '+slice.account.name+'.']:[]),
          ...subtotals,
          statesLine,
          (plan.basis==='competence'?'Total combinado por competência (sem dupla contagem): ':'Total combinado ('+basisLabel+', sem dupla contagem): ')+'**'+brl(v.cents)+'**.',
          ...(legacyNote?[legacyNote]:[]),
          footer,
        ],
        sourceItems:proof(slice,plan.basis!=='competence'),
      }
    }
    return {title:(slice.metric==='income'?'Receitas':'Despesas')+(slice.category?' em '+slice.category.name:' do período')+(slice.account?' · '+slice.account.name:'')+titleSuffix,lines:[...(slice.account?['Conta: '+slice.account.name+'.']:[]),statesLine,(plan.basis==='competence'?'Total por competência: ':'Filtro '+basisLabel+': ')+'**'+brl(v.cents)+'**.',...(legacyNote?[legacyNote]:[]),footer],sourceItems:proof(slice,plan.basis!=='competence')}
  }
  if(plan.operation==='origin'){
    const grouped=new Map<string,number>()
    for(const row of getBasisRows(v.states)){
      const name=plan.group==='account'?params.accounts?.find(a=>a.id===row.account_id&&a.context===params.context)?.name||'Sem conta identificada':params.categories.find(c=>c.id===row.category_id)?.name||'Sem categoria'
      grouped.set(name,(grouped.get(name)||0)+Math.round(Number(row.amount||0)*100))
    }
    return {title:'Origem de '+(slice.metric==='income'?'receitas':'despesas')+' · '+basisLabel+titleSuffix,lines:[...Array.from(grouped.entries()).sort((a,b)=>(b[1]-a[1])||a[0].localeCompare(b[0],'pt-BR')).map(([name,cents])=>'- '+name+': **'+brl(cents)+'**.'),'Total '+basisLabel+': **'+brl(v.cents)+'**.',statesLine,...(legacyNote?[legacyNote]:[]),footer],sourceItems:proof(slice,true)}
  }
  const groups=new Map<string,{name:string;cents:number;rows:FinancialTransactionLike[]}>()
  for(const row of getBasisRows(v.states)){
    const key=plan.group==='category'?row.category_id||'':row.id||'row-'+groups.size
    const categoryName=params.categories.find(c=>c.id===row.category_id)?.name
    const name=plan.group==='category'?categoryName||'Sem categoria':[(row as any).description||'Lançamento',categoryName].filter(Boolean).join(' · ')
    const group=groups.get(key)||{name,cents:0,rows:[] as FinancialTransactionLike[]};group.cents+=Math.round(Number(row.amount||0)*100);group.rows.push(row);groups.set(key,group)
  }
  const ranked=Array.from(groups.values()).sort((a,b)=>((plan.direction==='min'?1:-1)*(a.cents-b.cents))||a.name.localeCompare(b.name,'pt-BR'))
  const position=Math.max(1,plan.position||1)
  const dirLabel=plan.direction==='min'?'menor':'maior'
  const sortOrderLabel=plan.direction==='min'?'do menor para o maior':'do maior para o menor'
  const noun=plan.group==='category'?'categoria':'lançamento'
  const label=position===1?(plan.direction==='min'?'Menor ':'Maior ')+noun:`${position}ª ${dirLabel} ${noun}`
  const rankTitle=plan.group==='category'?(slice.metric==='income'?'Receitas por categoria':'Gastos por categoria'):'Lançamento de destaque'
  const target=ranked[position-1]
  const tiedAtTarget=target?ranked.filter(x=>x.cents===target.cents):[]
  const leaderLine=!ranked.length
    ? 'Não há lançamento compatível com o estado e período.'
    : !target
      ? `Não há ${position}ª ${dirLabel} ${noun} neste período (apenas ${ranked.length} elegível(is) na base ${basisLabel}).`
      : tiedAtTarget.length>1
        ? `${label} (empate de ${tiedAtTarget.length} ${noun}(s) em ${brl(target.cents)} · ${basisLabel}): **${tiedAtTarget.map(x=>x.name+' · '+brl(x.cents)).join(' e ')}**.`
        : `${label} · ${basisLabel}: **${target.name+' · '+brl(target.cents)}**.`
  let displayLimit:number
  if(plan.limit==='all'){
    displayLimit=ranked.length
  } else if(typeof plan.limit==='number'){
    displayLimit=Math.min(ranked.length,Math.max(plan.limit,position<=ranked.length?position:plan.limit))
  } else {
    displayLimit=Math.min(ranked.length,Math.max(12,position<=ranked.length?position:12))
  }
  const baseDisplayLimit = displayLimit
  // Never split a tie group across the visual truncation boundary.
  while(displayLimit<ranked.length&&displayLimit>0&&ranked[displayLimit-1].cents===ranked[displayLimit].cents)displayLimit++
  const orderedLines=ranked.slice(0,displayLimit).map((item,idx)=>`- ${idx+1}º ${item.name}: **${brl(item.cents)}** (${item.rows.length})`)
  const requestedNote=typeof plan.limit==='number'&&plan.limit>ranked.length?` · solicitados ${plan.limit}, disponíveis ${ranked.length}`:''
  const tieExpandedNote=displayLimit>baseDisplayLimit?` (incluindo empate na ${baseDisplayLimit}ª posição)`:''
  const orderSummary=ranked.length>0?`Ordenação: ${sortOrderLabel} · exibindo ${Math.min(displayLimit,ranked.length)} de ${ranked.length} elegível(is)${requestedNote}${tieExpandedNote}${displayLimit<ranked.length?' (há mais resultados além desta janela)':''}.`:''
  return {title:rankTitle+titleSuffix,lines:[
    leaderLine,
    ...(orderSummary?[orderSummary]:[]),
    ...orderedLines,
    statesLine,'Total na base '+basisLabel+': **'+brl(v.cents)+'**.',...(legacyNote?[legacyNote]:[]),footer],sourceItems:proof(slice,plan.basis!=='competence')}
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
  },
  inheritedExclusions: CertimExclusions=emptyExclusions
): CertimLocalFallbackResult | null {
  params={...params,categories:scopeFinancialCategories(params.categories,params.context)}
  const availableAccounts=(params.accounts||[]).filter(a=>a.context===params.context&&!a.is_archived)
  const names=protectEntityNames(input,[...params.categories,...availableAccounts])
  const ref = params.reference || new Date()
  const semanticRaw=stripCertimContext(names.masked)
  const semantic=extractDescription(semanticRaw).description ? semanticRaw : resolveCompoundMonthReferences(semanticRaw,ref)
  const normalized=names.restore(semantic)
  const temporal=extractDescription(semantic).input
  if (!normalized || normalized.length > 500) return null
  const ctxLabel = params.context === 'dfl' ? 'Empresa' : 'Pessoal'
  // R29-P0: Never silently answer an explicit request for another context (or both contexts)
  // with the active context's financial records.
  const contextEntities = [
    ...params.categories,
    ...availableAccounts,
    ...((params.creditCards || []).filter((c: any) => c?.context === params.context && typeof c?.name === 'string')),
  ]
  const requestedContext = detectExplicitCertimContext(input, contextEntities)
  if (requestedContext === 'both') {
    return {
      title: 'Contextos misturados',
      lines: [
        `Você mencionou **Empresa** e **Pessoal** na mesma pergunta. Contexto ativo atual: **${ctxLabel}**.`,
        'Para não misturar bases financeiras, consulte um contexto por vez. Nenhum valor foi somado ou exibido.',
      ],
    }
  }
  if (requestedContext && requestedContext !== params.context) {
    const reqLabel = requestedContext === 'dfl' ? 'Empresa' : 'Pessoal'
    return {
      title: 'Contexto diferente',
      lines: [
        `Solicitado: **${reqLabel}** · contexto ativo: **${ctxLabel}**.`,
        `Alterne para **${reqLabel}** no seletor do topo antes de consultar. Nenhum valor de **${ctxLabel}** foi usado.`,
      ],
    }
  }
  const brl = (v: number) =>
    `R$ ${(Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  // GP-F02 + R22: resolve período via scanCertimPeriods (propaga ano à direita e vira ano em consultas futuras).
  if (/\b(?:\d{1,2}\/\d{1,2}\/\d{4}|20\d{2}-\d{2}-\d{2}|dia \d{1,2})\b/.test(temporal) && !findCertimMonth(temporal,ref)) return {
    title: 'Período inválido', lines: ['Informe uma data válida no calendário. Nenhum total foi presumido.'],
  }
  const scannedPeriods = scanCertimPeriods(temporal, ref)
  if (scannedPeriods.some(p => !p.span)) return {title:'Período inválido',lines:['Uma das datas não é válida. Nenhum total foi presumido.']}
  const periods = scannedPeriods.map(p => p.span!).filter((span): span is NonNullable<typeof span> => span !== null)
  const range = !/\b(?:compar|versus|diferen[cç]a)\w*/.test(temporal) ? rangeBetween(temporal,scannedPeriods) : null
  if (range && range.start > range.end) return {title:'Intervalo inválido',lines:['A data inicial é posterior à final. Nenhum total foi presumido.']}
  const requestedState = /\b(?:pendentes?|em aberto|a pagar|por pagar|a receber|a vencer|nao pag[oa]s?|nao recebid[oa]s?|nao quitad[oa]s?|nao liquidad[oa]s?)\b/.test(normalized) ? 'pending' :
    /\b(?:realizad[oa]s?|quitad[oa]s?|pag[oa]s?|liquidad[oa]s?|baixad[oa]s?|(?:regime|base|criterio|visao)\s+(?:(?:de|do)\s+)?caixa)\b/.test(normalized) ? 'realized' : null
  const stateLabel = requestedState === 'pending' ? 'pendente' : 'realizado'
  const resolveExplicitSpan = () => range || scannedPeriods[0]?.span || monthAt(ref.getFullYear(), ref.getMonth() + 1)

  const describeStates = (span: ReturnType<typeof monthAt>, kind: ReadOnlyQuestionKind, categoryId?: string) => {
    const todayIso = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, '0')}-${String(ref.getDate()).padStart(2, '0')}`
    const states = getFinancialStateBreakdown(params.transactions.filter(tx =>
      kind === 'income' ? tx.type === 'income' : kind === 'flow' ? true : isExpenseTransaction(tx)
    ), { context: params.context, start: span.start, end: span.end, categoryId, today: todayIso, invoices:params.creditInvoices, paidInvoiceIds: new Set((params.creditInvoices || []).filter(i => i.status === 'paid').map(i => String(i.id))) })
    const lines = kind === 'income'
      ? [`Receitas realizadas: **${brl(states.realized.income)}** · pendentes: **${brl(states.pending.income)}**.`]
      : kind === 'flow'
        ? [`Realizado: entradas **${brl(states.realized.income)}** · despesas **${brl(states.realized.expense)}**.`,
           `Pendente: entradas **${brl(states.pending.income)}** · despesas **${brl(states.pending.expense)}**.`]
        : [`Despesas realizadas: **${brl(states.realized.expense)}** · pendentes: **${brl(states.pending.expense)}**.`]
    const selected = requestedState ? states[requestedState] : null
    if (selected) lines.unshift('Filtro '+stateLabel+': **'+brl(kind === 'income' ? selected.income : kind === 'flow' ? selected.income-selected.expense : selected.expense)+'** ('+selected.count+' lançamento(s)).')
    return { lines: [...lines, 'Fonte: Extrato local, período e contexto acima. Pendente não é quitado; previsão é consultada separadamente.'],
      sourceItems: (selected?.rows || states.rows).map(tx => ({id:tx.id, date:tx.date || undefined, description:(tx as any).description, amount:Number(tx.amount)||0, status:states.realized.rows.includes(tx) ? 'done' : 'pending'})),
      states }
  }

  // R29-P1/R32-F06: Explicit "sem categoria" filter — route through compileCertimAnalytics
  // whenever exclusions, monetary filters, comparisons, rankings, unions, or flows are present.
  const hasBothIncomeAndExpenseForUncat = /\b(?:receitas?|entradas?|recebi|ganhei)\b/.test(normalized) && /\b(?:despesas?|gastos?|saidas?|gastei)\b/.test(normalized)
  const hasNamedCatForUncat = categoryMentions(normalized, params.categories.filter(c => !c.context || c.context === params.context)).matches.length > 0
  const hasBothStatesForUncat = /\b(?:pendentes?|em aberto|a pagar|por pagar|a receber|a vencer|nao pag[oa]s?|nao recebid[oa]s?|nao quitad[oa]s?|nao liquidad[oa]s?)\b/.test(normalized) && /\b(?:realizad[oa]s?|quitad[oa]s?|pag[oa]s?|liquidad[oa]s?|baixad[oa]s?)\b/.test(normalized)
  const hasStructuredOpForUncat = AVERAGE_OPERATION_RE.test(normalized) || hasBothIncomeAndExpenseForUncat || hasNamedCatForUncat || hasBothStatesForUncat || /\b(?:percentual|percentuais|porcentagem|porcentagens|percentagem|por\s+cento|participac\w*|proporc\w*|fatia|represent\w*|correspond\w*|equival\w*|peso|fluxo|balanco|por categoria|ranking|maior(?:es)?|menor(?:es)?|exceto|excluindo|sem contar|tirando|retirando|compar\w*|versus|vs|some|somar|soma|entre|acima|abaixo|acima de|abaixo de|r\$|reais?|conta|contas)\b|%/.test(normalized)
  if (/\bsem\s+categorias?\b/.test(normalized) && !hasStructuredOpForUncat && !inheritedExclusions.excludeUncategorized && !inheritedExclusions.excludedCategoryIds.length && !inheritedExclusions.excludedAccountIds.length && !inheritedExclusions.excludedDescriptionTerms?.length) {
    const span = resolveExplicitSpan()
    const filterIncome = /\b(?:receitas?|entradas?|recebi|ganhei)\b/.test(normalized)
    const filterExpense = /\b(?:despesas?|gastos?|saidas?|gastei)\b/.test(normalized)
    const onlyIncome = filterIncome && !filterExpense
    const onlyExpense = filterExpense && !filterIncome
    const uncategorized = params.transactions.filter((tx) =>
      tx.context === params.context && !tx.category_id &&
      (onlyIncome ? tx.type === 'income' : onlyExpense ? isExpenseTransaction(tx) : (tx.type === 'income' || isExpenseTransaction(tx)))
    )
    const todayIso = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, '0')}-${String(ref.getDate()).padStart(2, '0')}`
    const states = getFinancialStateBreakdown(uncategorized, {
      context: params.context,
      start: span.start,
      end: span.end,
      today: todayIso,
      invoices: params.creditInvoices,
      paidInvoiceIds: new Set((params.creditInvoices || []).filter(i => i.status === 'paid').map(i => String(i.id))),
    })
    const activeRows = requestedState ? states[requestedState].rows : states.rows
    const inc = states.realized.income
    const exp = states.realized.expense
    const pendInc = states.pending.income
    const pendExp = states.pending.expense
    return {
      title: `Lançamentos sem categoria (${ctxLabel} · ${span.periodLabel})`,
      lines: [
        `Filtro aplicado: **ausência de categoria** (\`category_id\` vazio) · base **${ctxLabel}**.`,
        ...(onlyIncome
          ? [`Receitas realizadas sem categoria: **${brl(inc)}** · pendentes: **${brl(pendInc)}**.`]
          : onlyExpense
            ? [`Despesas realizadas sem categoria: **${brl(exp)}** · pendentes: **${brl(pendExp)}**.`]
            : [
                `Realizado sem categoria: entradas **${brl(inc)}** · despesas **${brl(exp)}**.`,
                `Pendente sem categoria: entradas **${brl(pendInc)}** · despesas **${brl(pendExp)}**.`,
              ]),
        ...(activeRows.length
          ? activeRows.slice(0, 12).map((tx) => `- ${(tx as any).description || 'Lançamento'} · ${formatCivilDateBR(tx.date) || 'sem data'} · ${states.realized.rows.includes(tx) ? 'Realizado' : 'Pendente'}: **${brl(Number(tx.amount) || 0)}**`)
          : ['Nenhum lançamento sem categoria encontrado nesse período e contexto.']),
      ],
      sourceItems: activeRows.map(tx => ({ id: tx.id, date: tx.date || undefined, description: (tx as any).description, amount: Number(tx.amount) || 0, status: states.realized.rows.includes(tx) ? 'done' : 'pending' })),
    }
  }
  const plan=compileCertimAnalytics(normalized,params.categories,(params.accounts||[]).filter(a=>a.context===params.context&&!a.is_archived),ref,inheritedExclusions,params.transactions,params.context)
  if(plan) return executeCertimAnalytics(plan,params)
  const intent = detectLocalFinancialIntentGuard(input, params.categories)
  const { wantsBalance, wantsAvailable, wantsOverdue, wantsCards, wantsProjection, wantsCategory, namedCategory: namedCat, explicitMissingMatch: explicitMissing } = intent

  // R27-04: Explicit query for legacy status records outside canonical 'done' | 'pending'
  if (/\b(?:legad[oa]s?|status\s+legado|fora\s+da\s+base\s+canonica|status\s+completed|completed)\b/.test(normalized)) {
    const hasExplicitPeriod = Boolean(range || periods.length > 0)
    const span = hasExplicitPeriod ? resolveExplicitSpan() : null
    const filterIncome = /\b(?:receitas?|entradas?|recebi|ganhei)\b/.test(normalized)
    const filterExpense = /\b(?:despesas?|gastos?|saidas?|gastei)\b/.test(normalized)
    const onlyIncome = filterIncome && !filterExpense
    const onlyExpense = filterExpense && !filterIncome
    const legacyRows = params.transactions.filter((tx) => {
      if (tx.context !== params.context) return false
      if (tx.transfer_group_id || tx.type === 'transfer' || tx.goal_id || (tx.invoice_id && !tx.credit_card_id)) return false
      if (onlyIncome && tx.type !== 'income') return false
      if (onlyExpense && !isExpenseTransaction(tx)) return false
      const d = String(tx.date || '').slice(0, 10)
      if (span && (d < span.start || d > span.end)) return false
      if (namedCat && tx.category_id !== namedCat.id) return false
      const st = String(tx.status || '')
      return Boolean(st && st !== 'done' && st !== 'pending')
    }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (Math.round((Number(b.amount) || 0) * 100) - Math.round((Number(a.amount) || 0) * 100)))
    const scopeLabel = [ctxLabel, span ? span.periodLabel : 'todos os períodos', namedCat?.name].filter(Boolean).join(' · ')
    if (!legacyRows.length) {
      return {
        title: `Registros com status legado (${scopeLabel})`,
        lines: [
          'Nenhum registro com status legado (fora de `done` / `pending`) foi encontrado nesse recorte.',
          'Registros legados não são somados aos totais realizados/pendentes nem alterados automaticamente.',
        ],
      }
    }
    const incomeCents = legacyRows.filter((r) => r.type === 'income').reduce((s, r) => s + Math.round((Number(r.amount) || 0) * 100), 0)
    const expenseCents = legacyRows.filter((r) => isExpenseTransaction(r)).reduce((s, r) => s + Math.round((Number(r.amount) || 0) * 100), 0)
    const statuses = Array.from(new Set(legacyRows.map((r) => String(r.status)))).join(', ')
    return {
      title: `Registros com status legado (${scopeLabel})`,
      lines: [
        `Encontrados **${legacyRows.length}** registro(s) com status legado (\`${statuses}\`) fora da base canônica \`done | pending\`:`,
        ...(incomeCents > 0 ? [`- Receitas legadas: **${brl(incomeCents / 100)}**`] : []),
        ...(expenseCents > 0 ? [`- Despesas legadas: **${brl(expenseCents / 100)}**`] : []),
        ...legacyRows.map((r) => {
          const catName = params.categories.find((c) => c.id === r.category_id)?.name
          const dateBr = formatCivilDateBR(r.date) || String(r.date || 'sem data')
          return `- ${(r as any).description || 'Lançamento'} · ${dateBr} · status \`${r.status}\` · ${r.type === 'income' ? 'Receita' : 'Despesa'}${catName ? ` · ${catName}` : ''}: **${brl(Number(r.amount) || 0)}**`
        }),
        'Esses registros estão **fora dos totais realizados/pendentes** e não foram alterados automaticamente.',
      ],
    }
  }

  // R23 §5 + R27-03: Canonical overdue / due-today / future obligations authority (shared with Home & Agenda).
  if (wantsOverdue && !wantsBalance && !wantsAvailable && !wantsCards && !wantsProjection) {
    const todayIso = civilISO(ref)
    const rawExplicitSpan = (range || periods.length > 0) ? resolveExplicitSpan() : null
    const isTodayOnlySpan = Boolean(rawExplicitSpan && rawExplicitSpan.start === todayIso && rawExplicitSpan.end === todayIso)
    const explicitSpan = isTodayOnlySpan ? null : rawExplicitSpan
    const known = resolveKnownCommitments(
      params.context,
      params.transactions as any[],
      {
        creditCards: (params.creditCards || []) as any[],
        creditInvoices: (params.creditInvoices || []) as any[],
        debts: params.commitments?.debts as any[],
        loans: params.commitments?.loans as any[],
        financings: params.commitments?.financings as any[],
        subscriptions: params.commitments?.subscriptions as any[],
      },
      ref
    )
    const sourceLabel = (entry: (typeof known.entries)[number]) => {
      if (entry.id.startsWith('tx:')) {
        const txId = entry.id.slice(3)
        const tx = (params.transactions as any[]).find((t) => String(t.id) === txId)
        return tx?.description || 'Lançamento pendente'
      }
      if (entry.id.startsWith('invoice:')) {
        const invId = entry.id.slice(8)
        const inv = (params.creditInvoices || []).find((i: any) => String(i.id) === invId)
        const card = (params.creditCards || []).find((c: any) => c.id === inv?.credit_card_id)
        return `Fatura ${card?.name || 'Cartão'}`
      }
      if (entry.source === 'debt') return 'Recebível'
      if (entry.source === 'loan') return 'Empréstimo'
      if (entry.source === 'financing') return 'Financiamento'
      return 'Obrigação'
    }
    const expenses = known.entries.filter((e) => {
      if (e.direction !== 'expense') return false
      if (explicitSpan && (e.date < explicitSpan.start || e.date > explicitSpan.end)) return false
      if (namedCat) {
        if (!e.id.startsWith('tx:')) return false
        const txId = e.id.slice(3)
        const tx = (params.transactions as any[]).find((t) => String(t.id) === txId)
        if (!tx || tx.category_id !== namedCat.id) return false
      }
      return true
    })
    const overdue = expenses.filter((e) => classifyTemporalStatus({ dueDate: e.date, settled: false, pending: true, today: todayIso }) === 'overdue')
    const dueToday = expenses.filter((e) => classifyTemporalStatus({ dueDate: e.date, settled: false, pending: true, today: todayIso }) === 'due_today')
    const future = expenses.filter((e) => {
      const st = classifyTemporalStatus({ dueDate: e.date, settled: false, pending: true, today: todayIso })
      return st === 'future' || st === 'forming'
    })
    const sum = (list: typeof expenses) => list.reduce((acc, item) => acc + Math.round(item.amount * 100), 0) / 100
    const scopeSuffix = [ctxLabel, explicitSpan?.periodLabel, namedCat?.name].filter(Boolean).join(' · ')
    const lines: string[] = []
    if (overdue.length) {
      lines.push(`**Vencidos (${overdue.length}) · ${brl(sum(overdue))}**`)
      for (const e of overdue) lines.push(`- ${sourceLabel(e)} · venc. ${formatCivilDateBR(e.date)}: **${brl(e.amount)}**`)
    } else {
      lines.push(`Nenhuma obrigação vencida identificada neste recorte (${scopeSuffix}).`)
    }
    if (dueToday.length) {
      lines.push(`**Vencem hoje (${dueToday.length}) · ${brl(sum(dueToday))}**`)
      for (const e of dueToday) lines.push(`- ${sourceLabel(e)} · hoje (${formatCivilDateBR(e.date)}): **${brl(e.amount)}**`)
    }
    if (future.length) {
      lines.push(`**Obrigações futuras (não vencidas · ${future.length}) · ${brl(sum(future))}**`)
      for (const e of future) lines.push(`- ${sourceLabel(e)} · venc. ${formatCivilDateBR(e.date)}: **${brl(e.amount)}**`)
    }
    lines.push(`Fonte: autoridade canônica de compromissos (resolveKnownCommitments) em datas civis · recorte: ${scopeSuffix}.`)
    return { title: `Obrigações e vencimentos (${scopeSuffix})`, lines }
  }

  // Unsupported comparison criteria never fall into a single-metric answer.
  if (/\b(?:compar\w*|versus|vs|diferenca|variacao|cresceu|caiu|aumentou|diminuiu)\b/.test(normalized))
    return {title:'Comparação precisa de critérios',lines:['Informe dois critérios comparáveis, com período, métrica e contexto claros. Nenhum valor foi presumido.']}
  const namedCategories=categoryMentions(normalized,params.categories).matches.map(x=>x.category)
  if(namedCategories.length>1&&wantsCategory)return {title:'Categorias solicitadas',lines:['Identifiquei '+namedCategories.map(x=>x.name).join(' e ')+'. Indique se deseja comparar as categorias ou consultar cada uma.']}
  // R21-01: fast canonical composition when asking balance + operational available together
  if (wantsBalance && wantsAvailable && intent.topics.length === 2 && !wantsCards && !wantsProjection) {
    const activeAccounts = (params.accounts || []).filter((a: any) => a && a.context === params.context && !a.is_archived)
    if (!activeAccounts.length) {
      return {
        title: `Saldo e disponível (${ctxLabel})`,
        lines: [`Nenhuma conta ativa encontrada no contexto ${ctxLabel} neste dispositivo.`],
      }
    }
    const q05Date = findCertimMonth(normalized, ref)
    const todayIso = civilISO(ref)
    if (q05Date && !(q05Date.start === todayIso && q05Date.end === todayIso)) {
      return { title: 'Saldo atual registrado', lines: ['Não há garantia de saldo histórico por data. Retire a data para obter saldo total e disponível hoje.'] }
    }
    const evidence = getAccountBalanceEvidence(activeAccounts, params.transactions, params.context)
    const totalCents = Math.round(evidence.recorded * 100)
    const known = resolveKnownCommitments(
      params.context,
      params.transactions as any[],
      {
        creditCards: (params.creditCards || []) as any[],
        creditInvoices: (params.creditInvoices || []) as any[],
        debts: params.commitments?.debts as any[],
        loans: params.commitments?.loans as any[],
        financings: params.commitments?.financings as any[],
        subscriptions: params.commitments?.subscriptions as any[],
      },
      ref
    )
    const committedCents = known.entries
      .filter((e) => e.direction === 'expense' && e.date <= todayIso)
      .reduce((sum, e) => sum + Math.round(e.amount * 100), 0)
    const availableCents = totalCents - committedCents
    const futureCents = known.entries
      .filter((e) => e.direction === 'expense' && e.date > todayIso)
      .reduce((sum, e) => sum + Math.round(e.amount * 100), 0)
    return {
      title: `Saldo e disponível (${ctxLabel})`,
      lines: [
        `- Saldo total registrado (contas ativas): **${brl(totalCents / 100)}** (${activeAccounts.length} conta${activeAccounts.length === 1 ? '' : 's'}).`,
        `- Compromissos vencidos e de hoje: **${brl(committedCents / 100)}**.`,
        `- Disponível operacional hoje: **${brl(availableCents / 100)}**.`,
        ...(futureCents > 0 ? [`- Faturas e obrigações futuras (não subtraídas do disponível hoje): **${brl(futureCents / 100)}**.`] : []),
        ...(!evidence.reconciled ? [`Atenção: ${evidence.ambiguous.length} pendência(s) com efeito de saldo ambíguo; não presumi liquidação nem apliquei ajustes.`] : []),
        ...activeAccounts.slice(0, 6).map((a: any) => `- ${a.name || 'Conta'}: **${brl(Number(a.balance) || 0)}**`),
      ],
    }
  }
  // Preserve the individual periods in explicit clauses. Never collapse different metrics
  // into one number or silently assign an ambiguous period to another clause.
  if (intent.isCompound) {
    const explicitPeriods = normalized.match(new RegExp(MONTH_PERIOD_PATTERN, 'g')) || []
    if (range) return {title:'Consulta composta com intervalo',lines:['Identifiquei o intervalo '+range.periodLabel+'. Informe uma métrica por consulta para não atribuir datas incorretas.']}
    const sharedPeriod = explicitPeriods.length === 1 ? explicitPeriods[0] : ''
    // Break at semantic separators, not at commas used by numbers.
    const protectedClauses=protectEntityNames(normalized,[...params.categories,...availableAccounts])
    const clauses = protectedClauses.masked.split(/\s+(?:e tambem|alem disso|alem de|junto com|bem como|tambem|e)\s+|[;?]\s*|,(?=\s*[a-z])\s*/).filter(Boolean).map(protectedClauses.restore)
    let results = clauses.length > 1 ? clauses.map(clause => solveCertimLocalFallback(sharedPeriod && !findCertimMonth(clause, ref) && !detectLocalFinancialIntentGuard(clause).wantsBalance && !detectLocalFinancialIntentGuard(clause).wantsAvailable ? `${clause} em ${sharedPeriod}` : clause, params)) : []
    // Some natural queries share one verb ("saldo, receitas e despesas"). A
    // structured intent plan covers each metric once, rather than choosing the first.
    const clauseTopics = new Set(clauses.flatMap(clause=>detectLocalFinancialIntentGuard(clause,params.categories).topics))
    const completeClauses = intent.topics.every(topic=>clauseTopics.has(topic))
    if ((!results.length || !results.every(Boolean) || !completeClauses) && explicitPeriods.length <= 1) {
      const suffix = sharedPeriod ? ` em ${sharedPeriod}` : ''
      const plan = [
        intent.wantsBalance && 'qual meu saldo',
        intent.wantsAvailable && 'quanto esta disponivel',
        intent.wantsReceivables && 'valores a receber',
        intent.wantsCards && `faturas${suffix}`,
        intent.wantsIncome && `quanto recebi${suffix}`,
        intent.wantsExpense && `quanto gastei${suffix}`,
        intent.wantsTopCategory && `gastos por categoria${suffix}`,
        intent.wantsCategory && namedCat && `quanto gastei com ${namedCat.name}${suffix}`,
        intent.wantsProjection && `projecao${suffix}`,
      ].filter((query): query is string => typeof query === 'string')
      if (plan.length === intent.topics.length && !/\b(?:na|pela|da) conta\b/.test(normalized) && !namedCategories.length && !extractDescription(normalized).description && !splitExclusions(normalized).negative.length) results = plan.map(query => solveCertimLocalFallback(query + (requestedState === 'pending' ? ' pendentes' : requestedState === 'realized' ? ' realizadas' : ''), params))
      else results=[]
    }
    if (results.length > 1 && results.every(Boolean)) {
      return {
        title: `Consultas com múltiplos temas (${ctxLabel})`,
        lines: results.flatMap(result => result ? [`**${result.title}**`, ...result.lines, ''] : []),
        sourceItems: results.flatMap(result => (result?.sourceItems || []).map(item=>({...item,scope:result?.title}))),
      }
    }
    return {
      title: `Pergunta com múltiplos temas (${ctxLabel})`,
      lines: [`Identifiquei: **${intent.topics.join(', ')}**.`, 'Não consegui separar as consultas com segurança. Separe os temas e indique o período de cada um.'],
    }
  }

  if (periods.length > 1 && !range && !wantsCards) return {title:'Períodos múltiplos',lines:['Informe qual métrica pertence a cada período. Não reduzi duas datas a um único mês.']}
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
      new Set((params.creditInvoices || []).filter(i=>i.status==='paid').map(i=>String(i.id))),params.creditInvoices)
    const title = `${answer.title} (${ctxLabel} · ${scoped.period.label})`
    const labels = [answer.account && `Conta: ${answer.account}.`, answer.category && `Categoria: ${answer.category}.`].filter(Boolean) as string[]
    return {title,lines:[...labels,answer.detail,...(answer.realizedAmount === undefined ? [] : [
      `Realizado: **${brl(answer.realizedAmount)}** · pendente: **${brl(answer.pendingAmount || 0)}**.`,
      ...(answer.amount === undefined ? [] : [`Por competência: **${brl(answer.amount)}**.`])
    ])],sourceItems:(answer.sourceRecords||answer.records)?.map(item=>({id:item.id,description:item.label,date:item.date,amount:item.amount,status:item.status}))}
  }
  if (/\b(?:na|pela|da) conta\b/.test(normalized) && (intent.wantsExpense || intent.wantsIncome || intent.wantsCategory)) {
    return {title:'Consulta por conta',lines:['Não identifiquei com segurança o nome da conta e o período. Informe a conta e um período válido; não somei outras contas.']}
  }
  // 1a. Disponível operacional hoje (R21-01: mesma autoridade resolveKnownCommitments da Home)
  if (wantsAvailable && !wantsBalance && !wantsCards && !wantsProjection) {
    const activeAccounts = (params.accounts || []).filter(
      (a: any) => a && a.context === params.context && !a.is_archived
    )
    if (!activeAccounts.length) {
      return {
        title: `Disponível operacional (${ctxLabel})`,
        lines: [`Nenhuma conta ativa encontrada no contexto ${ctxLabel} neste dispositivo.`],
      }
    }
    const todayIso = civilISO(ref)
    const evidence = getAccountBalanceEvidence(activeAccounts, params.transactions, params.context)
    const totalCents = Math.round(evidence.recorded * 100)
    const known = resolveKnownCommitments(
      params.context,
      params.transactions as any[],
      {
        creditCards: (params.creditCards || []) as any[],
        creditInvoices: (params.creditInvoices || []) as any[],
        debts: params.commitments?.debts as any[],
        loans: params.commitments?.loans as any[],
        financings: params.commitments?.financings as any[],
        subscriptions: params.commitments?.subscriptions as any[],
      },
      ref
    )
    const committedCents = known.entries
      .filter((e) => e.direction === 'expense' && e.date <= todayIso)
      .reduce((sum, e) => sum + Math.round(e.amount * 100), 0)
    const availableCents = totalCents - committedCents
    const futureCents = known.entries
      .filter((e) => e.direction === 'expense' && e.date > todayIso)
      .reduce((sum, e) => sum + Math.round(e.amount * 100), 0)
    return {
      title: `Disponível operacional (${ctxLabel})`,
      lines: [
        `Disponível operacional hoje: **${brl(availableCents / 100)}** (saldo ${brl(totalCents / 100)} − compromissos vencidos/hoje ${brl(committedCents / 100)}).`,
        ...(futureCents > 0 ? [`Faturas e obrigações futuras (não subtraídas do disponível hoje): **${brl(futureCents / 100)}**.`] : []),
      ],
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
    const requestedAccount = normalized.match(/\b(?:na|da|pela) conta (.+)$/)?.[1]
    const matchedAccounts=requestedAccount?activeAccounts.filter(a=>fold(a.name||'')===requestedAccount):activeAccounts
    if(requestedAccount && matchedAccounts.length!==1) return {title:'Conta não identificada',lines:['Informe o nome exato da conta ativa. Nenhum saldo de outra conta foi presumido.']}
    if(findCertimMonth(normalized,ref))return {title:'Saldo atual registrado',lines:['Não há garantia de saldo histórico por data. Consulte o fluxo do período ou retire a data para obter o saldo atualmente registrado.']}
    const evidence=getAccountBalanceEvidence(matchedAccounts,params.transactions,params.context)
    const totalCents=Math.round(evidence.recorded*100)
    return {
      title: `Saldo em contas (${ctxLabel})`,
      lines: [
        `Saldo atual registrado (contas ativas locais): **${brl(totalCents / 100)}** (${matchedAccounts.length} conta${matchedAccounts.length === 1 ? '' : 's'}).`,
        ...(!evidence.reconciled?['Atenção: '+evidence.ambiguous.length+' pendência(s) com efeito de saldo ambíguo. O saldo registrado precisa de revisão; não presumi liquidação nem apliquei ajustes.']:[]),
        ...matchedAccounts.slice(0, 6).map((a: any) => `- ${a.name || 'Conta'}: **${brl(Number(a.balance) || 0)}**`),
      ],
    }
  }

  // 2. Cartões / Faturas / Limites locais (GP-F01 + R21-02 multi-período com entidade compartilhada)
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
    const allCards = (params.creditCards || []).filter((c: any) => c && c.context === params.context)
    if (!allCards.length) {
      return {
        title: `Cartões e faturas (${ctxLabel})`,
        lines: [`Nenhum cartão cadastrado no contexto ${ctxLabel} neste dispositivo.`],
      }
    }
    // Filter to specifically named card(s) when present in query (exact match > partial match)
    const queryWords = ` ${words(normalized)} `
    const exactCards = allCards.filter((c: any) => {
      const name = words(c.name || '')
      return name.length >= 2 && queryWords.includes(` ${name} `)
    })
    const cards = exactCards.length > 0 ? exactCards : allCards
    const expandMonthRange = (sp: CertimSpan): { spans: CertimSpan[]; truncated: boolean } => {
      const startMonth = sp.start.slice(0, 7)
      const endMonth = sp.end.slice(0, 7)
      if (!/^\d{4}-\d{2}$/.test(startMonth) || !/^\d{4}-\d{2}$/.test(endMonth) || startMonth >= endMonth) {
        return { spans: [sp], truncated: false }
      }
      const isFullYear = sp.start.endsWith('-01-01') && sp.end === `${sp.start.slice(0, 4)}-12-31`
      if (isFullYear) return { spans: [sp], truncated: false }
      const out: CertimSpan[] = []
      let [y, m] = startMonth.split('-').map(Number)
      const [ey, em] = endMonth.split('-').map(Number)
      while (y < ey || (y === ey && m <= em)) {
        if (out.length >= 24) return { spans: out, truncated: true }
        out.push(monthAt(y, m))
        m += 1
        if (m > 12) {
          m = 1
          y += 1
        }
      }
      return { spans: out.length ? out : [sp], truncated: false }
    }
    const expandedRange = range ? expandMonthRange(range) : null
    if (expandedRange?.truncated) {
      return {
        title: `Cartões e faturas (${ctxLabel})`,
        lines: [
          `O intervalo solicitado (${range!.periodLabel}) excede 24 meses.`,
          'Reduza o intervalo para no máximo 24 meses para consultar cada fatura sem truncamento silencioso.',
        ],
      }
    }
    const targetSpans = expandedRange
      ? expandedRange.spans
      : periods.length > 1
        ? periods
        : [resolveExplicitSpan()]
    const todayIso = civilISO(ref)
    const formatCycleTemporal = (cycle: ReturnType<typeof getCardCycleFinancialSnapshot>) => {
      if (cycle.displayAmount <= 0 && cycle.status === 'empty') return ''
      const dueIso = cycle.billingCycle.dueDate
      const status = classifyTemporalStatus({
        dueDate: dueIso,
        settled: cycle.status === 'paid',
        pending: cycle.openAmount > 0,
        today: todayIso,
        forming: Boolean(cycle.billingCycle.closingDate && cycle.billingCycle.closingDate > todayIso),
      })
      const label =
        status === 'paid' ? 'paga'
          : status === 'overdue' ? 'vencida'
            : status === 'due_today' ? 'vence hoje'
              : status === 'forming' ? 'em formação (futura)'
                : status === 'future' ? 'futura'
                  : 'aberta'
      const dueBr = formatCivilDateBR(dueIso)
      return ` · ${label}${dueBr ? ` (venc. ${dueBr})` : ''}`
    }
    // R23 §5: Full-year card invoice query (e.g. "faturas do cartão X em 2027")
    if (targetSpans.length === 1 && /^\d{4}-01-01$/.test(targetSpans[0].start) && targetSpans[0].end === `${targetSpans[0].start.slice(0, 4)}-12-31`) {
      const year = Number(targetSpans[0].start.slice(0, 4))
      const lines: string[] = []
      let yearTotalCents = 0
      let yearOpenCents = 0
      for (const card of cards) {
        const cardItems: string[] = []
        let cardYearCents = 0
        let cardOpenCents = 0
        for (let m = 1; m <= 12; m++) {
          const sp = monthAt(year, m)
          const spanRef = new Date(year, m - 1, 15, 12)
          const cycle = getCardCycleFinancialSnapshot(card, params.transactions as any[], params.creditInvoices as any[], spanRef, ref)
          if (cycle.displayAmount <= 0 && cycle.openAmount <= 0) continue
          const dispCents = Math.round(cycle.displayAmount * 100)
          const openCents = Math.round(cycle.openAmount * 100)
          cardYearCents += dispCents
          cardOpenCents += openCents
          cardItems.push(`  - ${sp.periodLabel}: **${brl(dispCents / 100)}**${openCents > 0 && openCents !== dispCents ? ` (em aberto ${brl(openCents / 100)})` : ''}${formatCycleTemporal(cycle)}`)
        }
        yearTotalCents += cardYearCents
        yearOpenCents += cardOpenCents
        lines.push(`**${card.name || 'Cartão'}** · total em ${year}: **${brl(cardYearCents / 100)}**${cardOpenCents > 0 ? ` · em aberto: **${brl(cardOpenCents / 100)}**` : ''}`)
        if (cardItems.length) lines.push(...cardItems)
        else lines.push(`  - Nenhuma fatura com valor registrada em ${year}.`)
      }
      if (cards.length > 1) {
        lines.push(`Total consolidado em ${year}: **${brl(yearTotalCents / 100)}** (em aberto: **${brl(yearOpenCents / 100)}**).`)
      }
      return { title: `Cartões e faturas (${ctxLabel} · ano de ${year})`, lines }
    }
    if (targetSpans.some((sp) => sp.start !== `${sp.month}-01` || sp.end !== monthAt(Number(sp.month.slice(0,4)),Number(sp.month.slice(5))).end)) {
      return {title:'Faturas por mês',lines:['Selecione um mês completo ou um ano inteiro para consultar o ciclo de faturas.']}
    }
    // R21-02: execute each requested month independently preserving the shared card entity (zero duplication)
    if (targetSpans.length > 1) {
      const uniqueSpans = targetSpans.filter((sp, idx, arr) => arr.findIndex((other) => other.month === sp.month) === idx)
      const seenInvoiceIds: Record<string, true> = {}
      const lines: string[] = []
      for (const sp of uniqueSpans) {
        const [sy, sm] = sp.month.split('-').map(Number)
        const spanRef = new Date(sy, sm - 1, 15, 12)
        lines.push(`**${sp.periodLabel}**`)
        for (const card of cards) {
          const cycle = getCardCycleFinancialSnapshot(card, params.transactions as any[], params.creditInvoices as any[], spanRef, ref)
          if (cycle.invoiceId && seenInvoiceIds[cycle.invoiceId]) continue
          if (cycle.invoiceId) seenInvoiceIds[cycle.invoiceId] = true
          const snap = getCardLimitSnapshot(card, params.transactions as any[], params.creditInvoices as any[], spanRef, ref)
          const closeBr = formatCivilDateBR(cycle.billingCycle.closingDate)
          const closeNote = closeBr ? ` · fech. ${closeBr}` : ''
          lines.push(`- ${card.name || 'Cartão'}: fatura total **${brl(cycle.displayAmount)}** · em aberto **${brl(cycle.openAmount)}**${closeNote}${formatCycleTemporal(cycle)} · comprometido **${brl(snap.committedLimit)}** · disponível **${brl(snap.availableLimit)}**`)
        }
      }
      return {
        title: `Cartões e faturas (${ctxLabel} · ${uniqueSpans.map((s) => s.periodLabel).join(' e ')})`,
        lines,
      }
    }
    const span = targetSpans[0]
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
      `- ${name}: fatura total ${span.periodLabel} **${brl(cycle.displayAmount)}** · em aberto **${brl(cycle.openAmount)}**${formatCycleTemporal(cycle)} · comprometido **${brl(snap.committedLimit)}** · disponível **${brl(snap.availableLimit)}**${snap.futureExposure > 0 ? ` · exposição futura **${brl(snap.futureExposure)}**` : ''}`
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
    if (offset >= 0 && offset <= 12) {
      const model = buildMonthlyCashProjection({
        ...params.commitments,
        context: params.context, now: ref,
        transactions: [...params.transactions], accounts: [...(params.accounts || [])],
        categories: [...params.categories], creditCards: [...(params.creditCards || [])],
        creditInvoices: [...(params.creditInvoices || [])], ...params.commitments,
      }, offset)
      const target = model.points.find(point => point.month === span.month)
      if (target && model.hasFinancialBasis) {
        const openingBalance = typeof (target as any).openingBalance === 'number'
          ? (target as any).openingBalance
          : (offset > 0 ? model.points[offset]?.balance ?? currentBalance : currentBalance)
        const bridge = model.points.slice(1,model.points.indexOf(target)).reduce((a,p)=>({
          knownIncome:a.knownIncome+Math.round(p.knownIncome*100),
          knownExpense:a.knownExpense+Math.round(p.knownExpense*100),
          estimatedIncome:a.estimatedIncome+Math.round(p.estimatedIncome*100),
          estimatedExpense:a.estimatedExpense+Math.round(p.estimatedExpense*100)
        }),{knownIncome:0,knownExpense:0,estimatedIncome:0,estimatedExpense:0})
        const estIncome = typeof (target as any).estimatedIncome === 'number'
          ? (target as any).estimatedIncome
          : Math.max(0, Math.round((target.income - target.knownIncome) * 100) / 100)
        const estExpense = typeof (target as any).estimatedExpense === 'number'
          ? (target as any).estimatedExpense
          : Math.max(0, Math.round((target.expense - target.knownExpense) * 100) / 100)
        const netFlow = (Math.round(target.income * 100) - Math.round(target.expense * 100)) / 100
        return {
          title: `Projeção de caixa (${ctxLabel} · ${span.periodLabel}${offset > 0 ? ' · período futuro' : ''})`,
          lines: [
            `- Saldo atual (hoje): **${brl(currentBalance)}**`,
            ...(activeAccounts.length===0 ? ['Nenhuma conta cadastrada neste contexto: a base é o saldo registrado zero, não saldo bancário verificado.'] : []),
            ...(offset > 0
              ? [`- Saldo projetado ao início de ${span.periodLabel}: **${brl(openingBalance)}**`, `Ponte desde hoje: recebíveis conhecidos ${brl(bridge.knownIncome/100)} − compromissos ${brl(bridge.knownExpense/100)} + entradas estimadas ${brl(bridge.estimatedIncome/100)} − saídas estimadas ${brl(bridge.estimatedExpense/100)}.`]
              : []),
            `- Entradas estimadas em ${span.periodLabel}: **${brl(target.income)}** (conhecidas: ${brl(target.knownIncome)} · residual: ${brl(estIncome)})`,
            `- Saídas estimadas em ${span.periodLabel}: **${brl(target.expense)}** (conhecidas: ${brl(target.knownExpense)} · residual: ${brl(estExpense)})`,
            `- Fluxo líquido de ${span.periodLabel}: **${brl(netFlow)}**`,
            `- Saldo de caixa projetado ao fim de ${span.periodLabel}: **${brl(target.balance)}**`,
            `Reconciliação: saldo inicial do mês (${brl(openingBalance)}) + entradas (${brl(target.income)}) − saídas (${brl(target.expense)}) = ${brl(target.balance)}. Confiança ${model.confidence === 'low' ? 'baixa' : model.confidence === 'medium' ? 'moderada' : 'alta'}; estimativa, não garantia.`,
            ...(offset > 0 && answer.state === 'ready' && answer.count > 0 ? [`- Fluxo já registrado por competência (não somado novamente ao caixa): **${brl(answer.net)}**`] : []),
            ...model.warnings,
          ],
        }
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
    const dir = resolveSortDirection(normalized) || 'max'
    const minRank = dir === 'min'
    const rankedCategories = answer.breakdown?.slice().sort((a,b)=>((minRank?1:-1)*(a.amount-b.amount))||a.name.localeCompare(b.name,'pt-BR'))
    const leaders=rankedCategories?.filter(item=>item.amount===rankedCategories[0].amount).map(item=>item.name).join(' e ')
    const lines = [...states.lines, ...(leaders ? [(minRank?'Menor':'Maior')+' categoria por competência: **'+leaders+'**.'] : [])]
    if (/\b(?:maior|menor) (?:despesa|gasto|receita)\b/.test(normalized) && !/\bcategorias?\b/.test(normalized)) {
      const source=requestedState?states.states[requestedState].rows:states.states.competence.rows
      const ordered=[...source].sort((a,b)=>((minRank?1:-1)*(Number(a.amount)-Number(b.amount)))||String((a as any).description||'').localeCompare(String((b as any).description||''),'pt-BR'))
      if(ordered[0]) {
        const row=ordered[0]
        lines.unshift('Lançamento de destaque ('+(requestedState?stateLabel:'competência')+'): **'+((row as any).description||params.categories.find(c=>c.id===row.category_id)?.name||'Lançamento')+' · '+brl(Number(row.amount))+'**.')
      }
    }
    if (requestedState && kind === 'top-category') {
      const grouped=new Map<string,number>()
      for(const row of states.states[requestedState].rows){const id=row.category_id||'';grouped.set(id,(grouped.get(id)||0)+Math.round(Number(row.amount||0)*100))}
      const ranked=Array.from(grouped).sort((a,b)=>((minRank?1:-1)*(a[1]-b[1]))||(params.categories.find(c=>c.id===a[0])?.name||'Sem categoria').localeCompare(params.categories.find(c=>c.id===b[0])?.name||'Sem categoria','pt-BR'))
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
export function replayCertimContinuation(input: string, priorTurns: readonly string[], reference = new Date(), entities:readonly LocalNamedCategory[]=[]): string {
  if(entities.length && priorTurns.length){
    const protectedNames=protectEntityNames([...priorTurns,input].join(' zzcertimturnseparatorzz '),entities)
    const unwrappedMasked=protectedNames.masked.replace(/certimatom(\d+)token/g,(token)=>{
      const raw=protectedNames.restore(token)
      const pref=raw.match(/^(contas?|categorias?)\s+(.+)$/i)
      return pref?`${pref[1]} ${token}`:token
    })
    const turns=unwrappedMasked.split(' zzcertimturnseparatorzz ')
    const current=turns.pop()||''
    const expanded=replayCertimContinuation(current,turns,reference)
    const restored=expanded===current?input:protectedNames.restore(expanded).replace(/\b(contas?|categorias?)\s+\1\s+/gi,'$1 ')
    return restored
  }
  const resetRe = /^(?:limpar|esquecer|resetar|recomecar|nova\s+consulta|novo\s+assunto|trocando\s+de\s+assunto|zerar)(?:\s+(?:a\s+conversa|o\s+contexto|os?\s+filtros?|tudo|contexto|filtros?))?$/i
  const previous = priorTurns.reduce<string | undefined>((last, turn) => {
    if (resetRe.test(fold(turn.trim()))) return undefined
    return expandCertimContinuation(turn, last, reference)
  }, undefined)
  if (resetRe.test(fold(input.trim()))) return input
  return expandCertimContinuation(input, previous, reference)
}

export function expandCertimContinuation(input: string, previous: string | undefined, reference = new Date()): string {
  const normalized = fold(input)
  // Explicit replacement is not a follow-up to the excluded clause.
  const replacement = normalized.match(/^(?:nao(?: quero| preciso| pedi)?|corrigindo|na verdade)\s+.+?(?:[,;]\s*|\s+)(?:apenas|somente|so|e sim|mas)\s+(.+)$/)
  if(replacement) {
    const selected=replacement[1]
    return findCertimMonth(selected,reference)||!previous?selected:expandCertimContinuation('na verdade '+selected,previous,reference)
  }
  if(!previous)return input
  if(!extractDescription(fold(previous)).description) previous=resolveCompoundMonthReferences(fold(previous),reference)
  const precedingPeriods=scanCertimPeriods(extractDescription(fold(previous)).input,reference)
  const precedingSpans=new Set(precedingPeriods.map(p=>p.span?p.span.start+':'+p.span.end:p.token))
  const antecedent=precedingPeriods[0]?.span
  if(/^(?:e |na verdade|corrigindo)/.test(normalized)&&precedingSpans.size===1&&antecedent&&antecedent.start===antecedent.month+'-01'&&antecedent.end===monthAt(Number(antecedent.month.slice(0,4)),Number(antecedent.month.slice(5))).end&&!extractDescription(normalized).description&&/\b(?:esse|nesse) mes\b/.test(normalized)&&scanCertimPeriods(normalized,reference).length===1) {
    return expandCertimContinuation(normalized.replace(/\b(?:esse|nesse) mes\b/,antecedent.month),previous,reference)
  }
  const clearsExclusions = clearExclusionsPattern.test(normalized)
  const priorExclusions = clearsExclusions ? [] : splitExclusions(fold(previous)).negative
  const newExclusions = clearsExclusions ? [] : splitExclusions(normalized).negative
  const priorDescription = clearsExclusions ? undefined : extractDescription(fold(previous)).description
  const descriptionSuffix = !/\bdescricao\b/.test(normalized) ? descriptionSuffixOf(priorDescription) : ''
  const exclusionSuffix = (priorExclusions.length ? ' exceto '+priorExclusions.join(' e ') : '') + descriptionSuffix
  const isExplicitExclusionReplacement = /^(?:na verdade|corrigindo|correcao|mude para|troque para|refaca para)\b/.test(normalized)
  if(newExclusions.length && /^(?:e |na verdade[, ]*|corrigindo[, ]*|correcao[, ]*|mude para |troque para |refaca para )?(?:exceto|sem|excluindo|exclua|excluir|tirando|tirar|retire|retirar|desconsidere|desconsiderando|ignore|nao inclua|nao considere)\b/.test(normalized)) {
    const basePrev = isExplicitExclusionReplacement ? splitExclusions(fold(previous)).positive.trim() : fold(previous)
    return basePrev+' '+normalized.replace(/^(?:e |na verdade[, ]*|corrigindo[, ]*|correcao[, ]*|mude para |troque para |refaca para )/,'')
  }
  const priorMonth = findCertimMonth(previous, reference)
  const priorPeriods = Array.from(new Map(precedingPeriods.map(p=>[p.span?p.span.start+':'+p.span.end:p.token,p.token])).values())
  const formatPeriodSuffix = () =>
    priorPeriods.length > 1 && /\bcompar\w*\b/.test(fold(previous))
      ? ''
      : priorPeriods.length > 1
        ? (/\b(?:entre|desde|ate)\b/.test(fold(previous)) && !/\bcompar\w*\b/.test(fold(previous)) ? 'entre '+priorPeriods.join(' e ') : priorPeriods.join(' e '))
        : priorMonth
          ? priorMonth.start === `${priorMonth.month}-01` && priorMonth.end === monthAt(Number(priorMonth.month.slice(0,4)),Number(priorMonth.month.slice(5))).end
            ? priorMonth.month.split('-').reverse().join('/')
            : priorMonth.token
          : ''
  const { main: mainNormalized, preserve: preserveClause } = splitPreservationClause(normalized)
  const corrected = mainNormalized.match(/^(?:na verdade|corrigindo|correcao|nao(?:,| quero)?|quis dizer|eu quis dizer|(?:mud[ae]|troqu[ea]|troca|refac[ae]|refaz|ajust[ae]|alter[ea])\s+para|considere)\s*[, :]*\s*(?:quero (?:ver )?)?(?:as |os |o |a )?(.+)$/)
  const candidate = (corrected?.[1] || mainNormalized.replace(/^(?:e|agora)\s+/, '')).replace(/^(?:quero|prefiro|mostre|qual (?:foi |e )?(?:o |a )?)\s*/, '').replace(/\s*,?\s*(?:nao|em vez de) (?:o |a |as |os )?(?:saldo|receitas?|despesas?|gastos?|projecao|faturas?)$/, '').replace(/[?.,;!\s]+$/, '').trim()
  const currentIntent = detectLocalFinancialIntentGuard(candidate)
  if (clearsExclusions && !currentIntent.topics.length && !newExclusions.length) {
    const cleaned = splitExclusions(fold(previous)).positive.trim()
    if (cleaned) return cleaned
  }
  // R28-03 / R35-07: A self-contained new question without a continuation prefix or anaphora
  // MUST NOT inherit prior exclusions, direction, categories, accounts, or filters.
  const isAnaphoric = /\b(?:nela|nele|nessa|nesse|dessa|desse|dela|dele|mesma\s+categoria|mesma\s+conta|mesmo\s+periodo|mesmo\s+mes|mesma\s+base|esse\s+mesmo|essa\s+mesma)\b/.test(mainNormalized)
  const startsWithContinuation = /^(?:e|agora|tambem|na verdade|corrigindo|correcao|nao|quis dizer|eu quis dizer|(?:mud[ae]|troqu[ea]|troca|refac[ae]|refaz|ajust[ae]|alter[ea])\s+para|considere|exceto|sem|tirando|excluindo|exclua|excluir|retire|retirar|desconsiderando|desconsidere|ignore|so|somente|apenas)\b/.test(mainNormalized)
  const isSuperlativeTerm = /\b(?:maior(?:es)?|menor(?:es)?|mais\s+alt[oa]s?|mais\s+baix[oa]s?|mais\s+car[oa]s?|mais\s+barat[oa]s?|mais\s+gast\w*|menos\s+gast\w*|lider|principal|campea|topo|ranking|top|podio)\b/.test(mainNormalized)
  const startsAsStandaloneQuery = !isSuperlativeTerm && /^(?:qual|quais|quanto|mostre|liste|me\s+diga|compare|calcule|some|traga|exiba)\b/.test(mainNormalized)
  const isStandaloneSnapshot = !startsWithContinuation && !newExclusions.length && !isAnaphoric && !preserveClause && (
    (currentIntent.wantsBalance && currentIntent.wantsAvailable) ||
    currentIntent.wantsBalance ||
    currentIntent.wantsAvailable ||
    currentIntent.wantsCards ||
    currentIntent.wantsOverdue ||
    currentIntent.wantsProjection ||
    /\b(?:legad[oa]s?|status\s+completed|completed)\b/.test(mainNormalized) ||
    (currentIntent.topics.length > 0 && Boolean(findCertimMonth(mainNormalized, reference))) ||
    (startsAsStandaloneQuery && (currentIntent.topics.length > 0 || AVERAGE_OPERATION_RE.test(mainNormalized)))
  )
  if (isStandaloneSnapshot) return input

  const priorPosForRank = splitExclusions(fold(previous)).positive
  const preserveBasisClause = preserveClause ? extractBasisClauseFromText(preserveClause) : ''
  const priorBasisClause = extractBasisClauseFromText(priorPosForRank)
  // R35-07A/B: Resolve explicit anaphora references ("nessa categoria", "nela", "nessa conta", "nele", "mesma categoria/conta")
  // directly to the antecedent entity clause while preserving basis, metric, other entity, period, and exclusions.
  if (isAnaphoric) {
    const priorCatSeg = extractExplicitCategorySegments(priorPosForRank)[0]
    const priorAccSeg = extractExplicitAccountSegments(priorPosForRank)[0]
    let resolved = mainNormalized.replace(/[?.,;!\s]+$/, '').trim()
    let replaced = false
    let replacedCat = false
    let replacedAcc = false
    if (priorCatSeg && /\b(?:nessa|dessa|na\s+mesma|da\s+mesma|essa\s+mesma)\s+categoria\b|\bnela\b|\bdela\b/.test(resolved)) {
      resolved = resolved.replace(/\b(?:nessa|dessa|na\s+mesma|da\s+mesma|essa\s+mesma)\s+categoria\b|\bnela\b|\bdela\b/g, `na categoria ${priorCatSeg}`)
      replaced = true
      replacedCat = true
    }
    if (priorAccSeg && /\b(?:nessa|dessa|na\s+mesma|da\s+mesma|essa\s+mesma)\s+conta\b|\bnele\b|\bdele\b/.test(resolved)) {
      resolved = resolved.replace(/\b(?:nessa|dessa|na\s+mesma|da\s+mesma|essa\s+mesma)\s+conta\b|\bnele\b|\bdele\b/g, `na conta ${priorAccSeg}`)
      replaced = true
      replacedAcc = true
    }
    if (replaced) {
      const curMetric = analyticsMetric(resolved)
      const priorMetric = analyticsMetric(priorPosForRank)
      const metricPart = !curMetric && priorMetric ? (priorMetric === 'income' ? ' de receitas' : ' de despesas') : ''
      const keepAccPart = !replacedAcc && priorAccSeg && !/\bconta\b/.test(resolved) ? ` na conta ${priorAccSeg}` : ''
      const keepCatPart = !replacedCat && priorCatSeg && !/\bcategorias?\b/.test(resolved) ? ` na categoria ${priorCatSeg}` : ''
      const curBasis = extractBasisClauseFromText(resolved)
      const keepBasis = curBasis ? '' : (preserveBasisClause || priorBasisClause)
      const basisPart = keepBasis ? ` ${keepBasis}` : ''
      const hasPeriod = Boolean(findCertimMonth(resolved, reference))
      const suffix = !hasPeriod ? formatPeriodSuffix() : ''
      const withPeriod = suffix ? `${resolved}${metricPart}${keepCatPart}${keepAccPart}${basisPart} em ${suffix}` : `${resolved}${metricPart}${keepCatPart}${keepAccPart}${basisPart}`
      return withPeriod.replace(/\s+/g, ' ').trim() + (newExclusions.length ? '' : exclusionSuffix)
    }
  }
  const hasOrdinalOnlyFollowUp = /^(?:(?:e|agora|qual\s+(?:e|foi|seria)|me\s+(?:diga|mostre|informe)|mostre|traga|exiba|ver)\s+)?(?:a\s+|o\s+)?(?:\d{1,2}\s*[ªº°]|primeir[oa]|segund[oa]|terceir[oa]|quart[oa]|quint[oa]|sext[oa]|setim[oa]|oitav[oa]|non[oa]|decim[oa](?:\s+(?:primeir|segund|terceir|quart|quint|sext|setim|oitav|non)[oa])?)(?:\s+(?:categoria|receita|despesa|lancamento|posicao|lugar|colocad[oa]|de\s+receitas?|de\s+despesas?))?\s*\??$/.test(mainNormalized)
  const priorIsRanking = /\b(?:maior(?:es)?|menor(?:es)?|mais\s+alt[oa]s?|mais\s+baix[oa]s?|mais\s+car[oa]s?|mais\s+barat[oa]s?|lider|principal|campea|topo|ranking|top|podio|primeiras?\s+posicoes?|ultimas?\s+posicoes?|por\s+categoria|decrescent\w*|crescent\w*)\b/.test(priorPosForRank)
  const isSuperlativeFollowUp = (isSuperlativeTerm || (hasOrdinalOnlyFollowUp && priorIsRanking)) &&
    !/\b(?:saldo|faturas?|cart(?:ao|oes)|limite)\b/.test(mainNormalized)
  // Carry active group + metric + direction + basis + exclusions + period into subsequent superlative/ordinal queries.
  if (isSuperlativeFollowUp && (priorExclusions.length > 0 || priorDescription || priorMonth || priorIsRanking) && !findCertimMonth(mainNormalized, reference) && !newExclusions.length) {
    const suffix = formatPeriodSuffix()
    const baseQuery = mainNormalized.replace(/^(?:e|agora)\s+/, '').trim()
    const priorPos = priorPosForRank
    const priorMetric = analyticsMetric(priorPos)
    const currentMetric = analyticsMetric(baseQuery)
    const currentDir = resolveSortDirection(baseQuery)
    const priorDir = resolveSortDirection(priorPos)
    const directionClause = !currentDir && priorDir ? (priorDir === 'min' ? ' menor' : ' maior') : ''
    const groupClause = !/\bcategorias?\b|\blancamentos?\b|\btransac(?:ao|oes)\b|\bitens?\b/.test(baseQuery) && /\bcategorias?\b/.test(priorPos) ? ' categoria' : ''
    const metricClause = !currentMetric && priorMetric === 'income' ? ' de receitas' : !currentMetric && priorMetric === 'expense' && groupClause ? ' de despesas' : ''
    const basisClause = !extractBasisClauseFromText(baseQuery) ? (preserveBasisClause || priorBasisClause) : ''
    const basisPart = basisClause ? ` ${basisClause}` : ''
    return (suffix ? `${baseQuery}${directionClause}${groupClause}${metricClause}${basisPart} em ${suffix}` : `${baseQuery}${directionClause}${groupClause}${metricClause}${basisPart}`) + exclusionSuffix
  }
  const basisTermRe = /\b(?:(?:regime|base|criterio|visao)\s+(?:(?:de|do)\s+)?caixa|pendentes?|realizad[oa]s?|quitad[oa]s?|pag[oa]s?|liquidad[oa]s?|baixad[oa]s?|em aberto|a pagar|por pagar|a receber|a vencer|nao pag[oa]s?|nao recebid[oa]s?|nao quitad[oa]s?|nao liquidad[oa]s?)\b/gi
  if (/^(?:(?:e|so|somente|apenas) )?(?:os |as )?(?:(?:em\s+)?(?:regime|base|criterio|visao)\s+(?:(?:de|do)\s+)?caixa|pendentes?|realizad[oa]s?|quitad[oa]s?|pag[oa]s?|liquidad[oa]s?|baixad[oa]s?|em aberto|a pagar|por pagar|a receber|a vencer|nao pag[oa]s?|nao recebid[oa]s?|nao quitad[oa]s?|nao liquidad[oa]s?)$/.test(candidate)) {
    const strippedPrev = fold(previous)
      .replace(basisTermRe, ' ')
      .replace(/\s+\be\s+(?:os|as)?\s*(?=(?:na|no|em|exceto|sem|$))/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    return strippedPrev+' '+candidate
  }
  // R35-07B: Explicit category/account replacement (including ", mantendo …") preserves metric, period, basis,
  // and other valid filters without silently re-including the replaced category/account or leaking "mantendo".
  if (corrected && /^(?:(?:na|pela|da|em|no|do|a|o)\s+)?(?:categorias?|contas?)\s+[a-z0-9]/.test(candidate) && !findCertimMonth(candidate, reference)) {
    const isReplacingCat = /^(?:(?:na|da|em|no|do|a|o)\s+)?categorias?\s+/.test(candidate)
    const isReplacingAcc = /^(?:(?:na|pela|da|em|no|do|a|o)\s+)?contas?\s+/.test(candidate)
    const prevPos = splitExclusions(fold(previous)).positive
    const catClauseRe = /\b(?:na|da|em|no|do|nas|das|nos|dos)\s+categorias?\s+[a-z0-9][a-z0-9\s,+_-]*?(?=\s+(?:na|pela|da|no|do)\s+conta|\s+(?:(?:em|no|na|pelo|pela|por|sob)\s+)?(?:regime|base|criterio|visao)\b|\s+(?:em|no|na)\s+(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez|\d{2}\/\d{2})|\s+(?:acima|abaixo|entre|realizado|pendente|exceto|sem)\b|\s*$)/i
    const accClauseRe = /\b(?:na|pela|da|em|no|do|nas|pelas|das|nos|dos)\s+contas?\s+[a-z0-9][a-z0-9\s,+_-]*?(?=\s+(?:na|da|no|do)\s+categoria|\s+(?:(?:em|no|na|pelo|pela|por|sob)\s+)?(?:regime|base|criterio|visao)\b|\s+(?:em|no|na)\s+(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez|\d{2}\/\d{2})|\s+(?:acima|abaixo|entre|realizado|pendente|exceto|sem)\b|\s*$)/i
    const newClause = candidate.replace(/^(?:a|o)\s+/, '').replace(/^(?:categorias?|contas?)\s+/, (m) => `na ${m}`).trim()
    let rebuilt = prevPos
    if (isReplacingCat && catClauseRe.test(rebuilt)) rebuilt = rebuilt.replace(catClauseRe, newClause)
    else if (isReplacingAcc && accClauseRe.test(rebuilt)) rebuilt = rebuilt.replace(accClauseRe, newClause)
    else rebuilt = `${rebuilt} ${newClause}`.replace(/\s+/g, ' ').trim()
    if (preserveBasisClause && !extractBasisClauseFromText(rebuilt)) rebuilt = `${rebuilt} ${preserveBasisClause}`
    const hasPeriod = Boolean(findCertimMonth(rebuilt, reference))
    const suffix = !hasPeriod ? formatPeriodSuffix() : ''
    return (suffix ? `${rebuilt} em ${suffix}` : rebuilt).replace(/\s+/g, ' ').trim() + (newExclusions.length ? '' : exclusionSuffix)
  }
  const priorIsAverage = AVERAGE_OPERATION_RE.test(priorPosForRank)
  const requestsExplicitTotal = /\b(?:total|soma|somar|somatorio|quanto\s+(?:gastei|recebi|paguei|faturei))\b/.test(normalized)
  if (priorIsAverage && !requestsExplicitTotal && /^(?:e|agora|tambem)\s+/.test(normalized) && !AVERAGE_OPERATION_RE.test(normalized) && !findCertimMonth(candidate, reference) && !/\b(?:saldo|faturas?|cart(?:ao|oes)|limite|projec\w*|previs\w*|maior(?:es)?|menor(?:es)?|ranking|top|podio)\b/.test(normalized)) {
    const suffix = formatPeriodSuffix()
    const priorMetric = analyticsMetric(priorPosForRank)
    const curMetric = analyticsMetric(candidate)
    const baseMetric = curMetric || priorMetric
    const metricWord = baseMetric === 'income' ? 'de receitas' : baseMetric === 'expense' ? 'de despesas' : ''
    const hasCategoryChange = /\b(?:categorias?|sem\s+categorias?)\b/.test(candidate)
    const hasAccountInCur = /\bconta\b/.test(candidate)
    const hasAmountInCur = /\b(?:acima|abaixo|entre|maior\s+que|menor\s+que|igual\s+a|r\$|reais?)\b/.test(candidate)
    const priorAccountClause = !hasAccountInCur ? (priorPosForRank.match(/\b(?:na|pela|da|no|do)\s+conta\s+[a-z0-9][a-z0-9\s-]{1,30}?(?=\s+(?:em|no|na|acima|abaixo|entre|exceto|sem|com)\b|\s*$)/)?.[0] || '') : ''
    const priorAmountClause = !hasAmountInCur ? (priorPosForRank.match(/\b(?:acima\s+de|abaixo\s+de|maior(?:es)?\s+que|menor(?:es)?\s+que|igual\s+a|entre)\s+(?:r\$\s*)?\d[\d.,]*(?:\s+e\s+(?:r\$\s*)?\d[\d.,]*)?/)?.[0] || '') : ''
    const tail = /^(?:as\s+|os\s+|das\s+|dos\s+|de\s+)?(?:receitas?|entradas?|despesas?|gastos?|saidas?)\s*\??$/.test(candidate) ? '' : ` ${candidate.replace(/\?+$/, '').trim()}`
    if (metricWord || hasCategoryChange) {
      const rebuilt = `média ${metricWord}${tail}${priorAccountClause ? ` ${priorAccountClause}` : ''}${priorAmountClause ? ` ${priorAmountClause}` : ''}`.replace(/\s+/g, ' ').trim()
      return (suffix ? `${rebuilt} em ${suffix}` : rebuilt) + exclusionSuffix
    }
  }
  if ((corrected || /^e\s+/.test(normalized)) && currentIntent.topics.length && !findCertimMonth(candidate, reference)) {
    const metric = currentIntent.topics.length === 1 && !currentIntent.wantsTopCategory && !currentIntent.wantsCategory && !/\b(?:maior|menor|mais|menos|compar\w*)\b/.test(candidate) ? currentIntent.wantsIncome ? 'quanto recebi' : currentIntent.wantsExpense ? 'quanto gastei' : currentIntent.wantsTopCategory ? 'gastos por categoria' : null : null
    const topic = metric || candidate
    const suffix = formatPeriodSuffix()
    return (suffix && !currentIntent.wantsBalance ? `${topic} em ${suffix}` : topic)+(exclusionSuffix && !currentIntent.wantsBalance ? exclusionSuffix : '')
  }
  const singleMonth = findCertimMonth(candidate, reference)
  if(corrected&&currentIntent.topics.length&&singleMonth&&exclusionSuffix&&!currentIntent.wantsBalance)return candidate+exclusionSuffix
  if (singleMonth && !currentIntent.topics.length && /^(?:em |no |mes de |no mes de )?[a-z0-9 /-]+$/.test(candidate)) {
    const previousIntent = detectLocalFinancialIntentGuard(previous)
    if (previousIntent.topics.length) {
      // A temporal continuation changes only time. Hoisting a compound's
      // exclusions out of its original operand changes their scope on replay.
      // Keep every operand and predicate in place; the compiler resolves their
      // scope again, independently of previously displayed results.
      const priorText = fold(previous)
      const quotedParts = priorText.split(/(".*?"|“.*?”|'.*?')/g)
      const structuralText = quotedParts.map((part, index) => index % 2 ? 'certimquotedliteral' : part).join('')
      const compound = /\s+(?:e|tambem|alem disso|bem como)\s+(?=(?:qual|quanto|quais|mostre|me diga|compare|calcule|gastei|recebi|ganhei|(?:a )?origem)\b)|[;?]\s*/.test(structuralText)
      if (compound) {
        const periods = scanCertimPeriods(structuralText, reference)
        const keys = new Set(periods.map(p => p.span ? p.span.start + ':' + p.span.end : p.token))
        if (keys.size > 1) return input // a new single period does not resolve distinct prior periods
        const target = singleMonth.start === `${singleMonth.month}-01` && singleMonth.end === monthAt(Number(singleMonth.month.slice(0,4)),Number(singleMonth.month.slice(5))).end ? singleMonth.month.split('-').reverse().join('/') : singleMonth.token
        if (!periods.length) return priorText + ' em ' + target
        return quotedParts.map((part,index)=>index%2?part:part.replace(new RegExp(MONTH_PERIOD_PATTERN,'g'),target)).join('')
      }
      const head = splitExclusions(extractDescription(stripCertimContext(previous)).input).positive.replace(new RegExp(MONTH_PERIOD_PATTERN, 'g'), '').replace(/\s+(?:para|em|no|na|de|do|da|ate|desde)\s*$/g, '').trim()
      if (head) return `${head} em ${singleMonth.start === `${singleMonth.month}-01` && singleMonth.end === monthAt(Number(singleMonth.month.slice(0,4)),Number(singleMonth.month.slice(5))).end ? singleMonth.month.split('-').reverse().join('/') : singleMonth.token}${exclusionSuffix}`
    }
  }
  const period = normalized.match(new RegExp(`^(?:e )?(?:(?:em|no|neste|nesse) )?(mes passado|mes anterior|mes atual|este mes|esse mes|${MONTH_WORDS}(?: de 20\\d{2})?|(?:0?[1-9]|1[0-2])/(?:20\\d{2}|\\d{2}))$`))
  const question = interpretFinancialReadOnlyQuestion(previous, reference)
  if (!question) {
    if (!period) return input
    const prior = splitExclusions(fold(previous)).positive.trim()
    const intent = detectLocalFinancialIntentGuard(previous)
    if (!intent.topics.length && !/resumo|fluxo|balanco/.test(prior)) return input
    const head = prior.replace(new RegExp(`\\s+(?:(?:em|de|do|no) )?(?:mes passado|mes anterior|mes atual|este mes|${MONTH_WORDS}(?: de 20\\d{2})?|(?:0?[1-9]|1[0-2])/(?:20\\d{2}|\\d{2}))$`), '')
    return `${head} em ${period[1]}${exclusionSuffix}`
  }
  if (!period) {
    const [year, month] = question.month.split('-')
    if (/^e (?:as )?(?:receitas?|entradas?)$/.test(normalized)) return `quanto recebi em ${month}/${year}${exclusionSuffix}`
    if (/^e (?:as |os )?(?:despesas?|gastos?)$/.test(normalized)) return `quanto gastei em ${month}/${year}${exclusionSuffix}`
    if (/^e (?:o )?(?:resultado|resumo|quanto sobrou)$/.test(normalized)) return `resumo financeiro em ${month}/${year}${exclusionSuffix}`
    if (/^(?:e (?:a )?|na verdade (?:quero (?:ver )?)?(?:a )?)(?:projecao|previsao)$/.test(normalized)) return `projeção em ${month}/${year}`
    if (/^e (?:por )?categoria$/.test(normalized)) return `gastos por categoria em ${month}/${year}${exclusionSuffix}`
    return input
  }
  const head: Record<ReadOnlyQuestionKind, string> = {
    expense: 'quanto gastei', income: 'quanto recebi', flow: 'resumo financeiro',
    'top-category': 'gastos por categoria', 'category-expense': `quanto gastei com ${question.category || ''}`,
    projection: 'projeção',
  }
  return `${head[question.kind]} em ${period[1]}${exclusionSuffix}`
}

/** R28-01: Single shared semantic authority for both Search (/search) and Chat (/assistant/chat).
 * Ensures identical continuation expansion, intent guarding, period resolution, ranking,
 * cardinality, exclusions isolation, and canonical financial execution across surfaces. */
export function resolveCertimSemanticTurn(
  input: string,
  priorTurns: readonly string[],
  params: Parameters<typeof solveCertimLocalFallback>[1]
) {
  const ref = params.reference || new Date()
  const entities = [
    ...(params.categories || []),
    ...((params.accounts || []).filter((a: any) => !a?.is_archived)),
    ...((params.creditCards || []).filter((c: any) => c?.context === params.context && typeof c?.name === 'string')),
  ]
  // R29-P0 + R30: Check explicit context on the RAW input (masking registered entity names
  // like "Cartão PJ" / "Cartão Empresarial") BEFORE continuation expansion or R430.
  const requestedContext = detectExplicitCertimContext(input, entities)
  if (requestedContext === 'both' || (requestedContext && requestedContext !== params.context)) {
    const blocked = solveCertimLocalFallback(input, params)
    return {
      expandedQuery: input,
      intentGuard: detectLocalFinancialIntentGuard(input, params.categories),
      localQuestion: null,
      localFallback: blocked,
    }
  }
  const expandedQuery = replayCertimContinuation(input, priorTurns, ref, entities)
  const intentGuard = detectLocalFinancialIntentGuard(expandedQuery, params.categories)
  const localQuestion =
    intentGuard.isCompound || intentGuard.wantsProjection
      ? null
      : interpretFinancialReadOnlyQuestion(expandedQuery, ref)
  const localFallback = solveCertimLocalFallback(expandedQuery, params)
  return {
    expandedQuery,
    intentGuard,
    localQuestion,
    localFallback,
  }
}
