export type FinanceToastType =
  | 'success'
  | 'error'
  | 'info'
  | 'warning'

export type FinanceToastDetails = { title: string; lines: readonly string[] }

export interface FinanceToastItem {
  id: string
  message: string
  type: FinanceToastType
  details?: FinanceToastDetails
}

export const MAX_VISIBLE_TOASTS = 3

export function normalizeToastMessage(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

const isSyncStatusToast = (message: string) =>
  /\b(?:sincroniza[cç][aã]o|sincronizados?|confirmados?|confirma[cç][aã]o remota|pendente(?:s)?|atualiza[cç][aã]o)\b/i.test(message)

export function enqueueFinanceToast(
  current: FinanceToastItem[],
  incoming: FinanceToastItem
): FinanceToastItem[] {
  const message = normalizeToastMessage(incoming.message)

  if (!message) return current

  const candidate = {
    ...incoming,
    message
  }

  const incomingIsSync = isSyncStatusToast(candidate.message)
  const distinct = current.filter(
    item => {
      if (item.message === candidate.message && item.type === candidate.type) return false
      if (incomingIsSync && isSyncStatusToast(item.message)) return false
      return true
    }
  )

  const combined = [...distinct, candidate]

  if (combined.length <= MAX_VISIBLE_TOASTS) {
    return combined
  }

  const retained = [...combined]

  while (retained.length > MAX_VISIBLE_TOASTS) {
    const removable = retained.findIndex(
      item => item.type === 'success' || item.type === 'info'
    )

    retained.splice(removable >= 0 ? removable : 0, 1)
  }

  // Quando um aviso informativo e descartado para preservar
  // erros e alertas, o estado visual nao mudou.
  // Reutilizar a identidade antiga evita renderizacao inutil.
  if (
    retained.length === current.length &&
    retained.every((item, index) => item === current[index])
  ) {
    return current
  }

  return retained
}

/** ONE TOAST: factual local outcome, never an implicit remote ACK. */
export function localBatchFeedback(total: number, confirmed: number): { message: string; type: FinanceToastType; details: FinanceToastDetails } {
  if (!Number.isSafeInteger(total) || total < 1 || !Number.isSafeInteger(confirmed) || confirmed < 0 || confirmed > total) throw new Error('Invalid batch outcome')
  const remaining = total - confirmed
  return {
    message: remaining ? (confirmed ? `${confirmed} ${confirmed===1?'lido':'lidos'} · ${remaining} ${remaining===1?'não confirmado':'não confirmados'}` : 'Não foi possível confirmar a leitura') : `${confirmed} ${confirmed === 1 ? 'aviso marcado' : 'avisos marcados'} como ${confirmed === 1 ? 'lido' : 'lidos'} neste aparelho`,
    type: remaining ? (confirmed ? 'warning' : 'error') : 'success',
    details: {title:'Resultado da leitura dos avisos',lines:[`${confirmed} de ${total} gravações locais confirmadas.`,...(remaining ? [`${remaining} não confirmadas. Confira os avisos restantes antes de repetir.`] : []),'Esta ação não confirma sincronização remota nem quita compromissos financeiros.']}
  }
}
