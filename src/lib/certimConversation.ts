/**
 * FIN-04 — Memória conversacional e resolução de referências implícitas do Certim.
 * Motor puro, determinístico, local-first, sem escrita e sem depender de Gemini.
 */

export type CertimMemoryMetric =
  | 'expense'
  | 'income'
  | 'net'
  | 'balance'
  | 'invoices'
  | 'receivables'

export type CertimConversationMemory = {
  lastMetric: CertimMemoryMetric | null
  lastPeriodLabel: string | null
  lastContext: 'dfl' | 'personal'
  turns: number
}

export type CertimResolvedFollowUp = {
  rewrittenQuery: string
  reason: string
  memory: CertimConversationMemory
}

const fold = (value: string) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[?!.,:;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()

export const initialCertimMemory = (
  context: 'dfl' | 'personal'
): CertimConversationMemory => ({
  lastMetric: null,
  lastPeriodLabel: null,
  lastContext: context,
  turns: 0,
})

const metricToQuery = (metric: CertimMemoryMetric, period: string | null): string => {
  switch (metric) {
    case 'balance':
      return 'qual meu saldo'
    case 'invoices':
      return 'faturas em aberto'
    case 'receivables':
      return 'valores a receber'
    case 'income':
      return period ? `quanto recebi ${period}` : 'quanto recebi este mês'
    case 'net':
      return period ? `resumo financeiro ${period}` : 'resumo financeiro este mês'
    case 'expense':
    default:
      return period ? `quanto gastei ${period}` : 'quanto gastei este mês'
  }
}

export function rememberCertimTurn(
  memory: CertimConversationMemory,
  query: string,
  context: 'dfl' | 'personal'
): CertimConversationMemory {
  const q = fold(query)
  let nextMetric = memory.lastMetric
  let nextPeriod = memory.lastPeriodLabel

  if (/\bsaldo\b/.test(q)) nextMetric = 'balance'
  else if (/\bfaturas?\b/.test(q)) nextMetric = 'invoices'
  else if (/\b(receber|quem me deve|devedor)/.test(q)) nextMetric = 'receivables'
  else if (/\b(recebi|receitas?|entradas?|ganhei)\b/.test(q)) nextMetric = 'income'
  else if (/\b(resumo|balanco|resultado|sobra|sobrou)\b/.test(q)) nextMetric = 'net'
  else if (/\b(gastei|gastos?|despesas?)\b/.test(q)) nextMetric = 'expense'

  if (/\bmes passado|mes anterior\b/.test(q)) nextPeriod = 'mês passado'
  else if (/\b(este mes|esse mes|mes atual|neste mes)\b/.test(q)) nextPeriod = 'este mês'

  return {
    lastMetric: nextMetric,
    lastPeriodLabel: nextPeriod,
    lastContext: context,
    turns: memory.turns + 1,
  }
}

/**
 * Resolve perguntas curtas e implícitas ("e no mês passado?", "e as receitas?", "e as faturas?")
 * usando apenas a memória verificável da sessão atual no mesmo contexto.
 */
export function resolveCertimFollowUp(
  memory: CertimConversationMemory,
  input: string,
  context: 'dfl' | 'personal'
): CertimResolvedFollowUp | null {
  if (!memory.lastMetric || memory.lastContext !== context) return null
  const q = fold(input)
  if (!q) return null

  if (/^(?:e )?(?:no |do )?(?:mes passado|mes anterior)$/.test(q)) {
    const rewrittenQuery = metricToQuery(memory.lastMetric, 'mês passado')
    return {
      rewrittenQuery,
      reason: 'Mantendo o tema anterior no mês passado.',
      memory: rememberCertimTurn(memory, rewrittenQuery, context),
    }
  }

  if (/^(?:e )?(?:n?este |n?esse )?mes(?: atual)?$|^e agora$/.test(q)) {
    const rewrittenQuery = metricToQuery(memory.lastMetric, 'este mês')
    return {
      rewrittenQuery,
      reason: 'Mantendo o tema anterior no mês atual.',
      memory: rememberCertimTurn(memory, rewrittenQuery, context),
    }
  }

  if (/^e (?:as )?(?:receitas?|entradas?)$/.test(q)) {
    const rewrittenQuery = metricToQuery('income', memory.lastPeriodLabel)
    return {
      rewrittenQuery,
      reason: 'Trocando para receitas no mesmo período.',
      memory: rememberCertimTurn(memory, rewrittenQuery, context),
    }
  }

  if (/^e (?:as )?(?:despesas?|os gastos?|gastos?)$/.test(q)) {
    const rewrittenQuery = metricToQuery('expense', memory.lastPeriodLabel)
    return {
      rewrittenQuery,
      reason: 'Trocando para despesas no mesmo período.',
      memory: rememberCertimTurn(memory, rewrittenQuery, context),
    }
  }

  if (/^e (?:o )?(?:resultado|resumo|quanto sobrou)$/.test(q)) {
    const rewrittenQuery = metricToQuery('net', memory.lastPeriodLabel)
    return {
      rewrittenQuery,
      reason: 'Mostrando resultado no mesmo período.',
      memory: rememberCertimTurn(memory, rewrittenQuery, context),
    }
  }

  if (/^e (?:as )?faturas?$/.test(q)) {
    const rewrittenQuery = 'faturas em aberto'
    return {
      rewrittenQuery,
      reason: 'Consultando faturas em aberto neste contexto.',
      memory: rememberCertimTurn(memory, rewrittenQuery, context),
    }
  }

  if (/^e (?:quem me deve|(?:os )?(?:valores )?a receber)$/.test(q)) {
    const rewrittenQuery = 'valores a receber'
    return {
      rewrittenQuery,
      reason: 'Consultando valores a receber neste contexto.',
      memory: rememberCertimTurn(memory, rewrittenQuery, context),
    }
  }

  if (/^(?:esquecer|limpar)(?: (?:a )?(?:conversa|memoria|contexto))?$/.test(q)) {
    return {
      rewrittenQuery: '',
      reason: 'Memória da conversa reiniciada neste contexto.',
      memory: initialCertimMemory(context),
    }
  }

  const monthMatch = q.match(
    /^(?:e )?(?:em |no mes de |de )?(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez|(?:0?[1-9]|1[0-2])\/(?:20\d{2}|\d{2}))(?: (?:de )?(20\d{2}))?$/
  )
  if (monthMatch) {
    const period = monthMatch[2] ? `${monthMatch[1]} de ${monthMatch[2]}` : monthMatch[1]
    const rewrittenQuery = metricToQuery(memory.lastMetric, `em ${period}`)
    return {
      rewrittenQuery,
      reason: `Mantendo o tema anterior para ${period}.`,
      memory: rememberCertimTurn(memory, rewrittenQuery, context),
    }
  }

  if (/^(?:comparar?|compare)(?: com)? (?:o )?(mes passado|mes anterior)$/.test(q) && (memory.lastMetric === 'expense' || memory.lastMetric === 'income' || memory.lastMetric === 'net')) {
    const label = memory.lastMetric === 'income' ? 'receitas' : memory.lastMetric === 'net' ? 'resultado' : 'despesas'
    const rewrittenQuery = `comparar ${label} este mes com mes passado`
    return {
      rewrittenQuery,
      reason: `Comparando ${label} entre este mês e o mês passado.`,
      memory: rememberCertimTurn(memory, rewrittenQuery, context),
    }
  }

  const correction = q.match(/^na verdade (?:quero |ver )?(?:as |os )?(receitas?|entradas?|despesas?|gastos?|saldo|faturas?)$/)
  if (correction) {
    const word = correction[1]
    const target: CertimMemoryMetric =
      /^(receita|entrada)/.test(word) ? 'income'
        : /^saldo/.test(word) ? 'balance'
          : /^fatura/.test(word) ? 'invoices'
            : 'expense'
    const rewrittenQuery = metricToQuery(target, memory.lastPeriodLabel)
    return {
      rewrittenQuery,
      reason: 'Ajustando a consulta conforme sua correção.',
      memory: rememberCertimTurn(memory, rewrittenQuery, context),
    }
  }

  if (/^(?:e )?(?:o )?(?:meu )?saldo$/.test(q)) {
    const rewrittenQuery = 'qual meu saldo'
    return {
      rewrittenQuery,
      reason: 'Consultando saldo atual das contas ativas.',
      memory: rememberCertimTurn(memory, rewrittenQuery, context),
    }
  }

  return null
}
