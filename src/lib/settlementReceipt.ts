// A settlement receipt represents the saved financial record, not the edit draft
// or a bank-issued proof. It can be regenerated after a remote reconstruction.
export type SettlementRecord = {
  id?: string
  user_id?: string
  context?: string | null
  status?: string | null
  type?: string | null
  amount?: number | null
  date?: string | null
  description?: string | null
  credit_card_id?: string | null
  goal_id?: string | null
  transfer_group_id?: string | null
  affects_balance?: boolean | null
  deleted_at?: string | null
  receipt_url?: string | null
}

export function isSettlementReceiptRecord(record: SettlementRecord | null | undefined, userId: string | undefined, context: string): record is SettlementRecord & { id: string; amount: number } {
  return Boolean(userId && record?.id && record.user_id === userId && record.context === context &&
    record.status === 'done' && record.affects_balance !== false && !record.deleted_at &&
    !record.credit_card_id && !record.goal_id && !record.transfer_group_id &&
    ['income', 'expense', 'sangria'].includes(record.type || '') &&
    typeof record.amount === 'number' && Number.isFinite(record.amount))
}

export function formatSettlementMoney(amount: number) {
  return amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function buildSettlementReceipt(record: SettlementRecord & { id: string; amount: number }) {
  return [
    'DFL FINANCE — COMPROVANTE DE BAIXA FINANCEIRA',
    '',
    `Registro: ${record.id}`,
    `Contexto: ${record.context === 'dfl' ? 'Empresa' : 'Pessoal'}`,
    `Tipo: ${record.type === 'income' ? 'Receita' : record.type === 'sangria' ? 'Sangria' : 'Despesa'}`,
    `Descrição: ${record.description || 'Sem descrição'}`,
    `Valor: ${formatSettlementMoney(record.amount)}`,
    `Data do lançamento: ${record.date || 'Não informada'}`,
    'Situação registrada: Baixado',
    `Anexo documental: ${record.receipt_url ? 'Vinculado' : 'Sem anexo'}`,
    '',
    'Via informativa reconstruída do registro salvo. Não substitui recibo bancário ou nota fiscal.',
  ].join('\n')
}

export function downloadSettlementReceipt(record: SettlementRecord & { id: string; amount: number }) {
  const url = URL.createObjectURL(new Blob([buildSettlementReceipt(record)], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `comprovante-baixa-${record.id}.txt`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
