import { Capacitor } from '@capacitor/core'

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
  paid_date?: string | null
  description?: string | null
  credit_card_id?: string | null
  goal_id?: string | null
  transfer_group_id?: string | null
  affects_balance?: boolean | null
  deleted_at?: string | null
  receipt_url?: string | null
  sync_status?: string | null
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

export function settlementSyncLabel(status?: string | null): string {
  return status === 'synced' ? 'Confirmado no servidor' : status === 'failed' ? 'Salvo localmente · falha no envio' : status === 'pending' ? 'Salvo localmente · envio pendente' : 'Salvo localmente · confirmação não informada'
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
    `Data de baixa registrada: ${record.paid_date || 'Não informada separadamente'}`,
    'Situação registrada: Baixado',
    `Sincronização: ${settlementSyncLabel(record.sync_status)}`,
    `Anexo documental: ${record.receipt_url ? 'Vinculado' : 'Sem anexo'}`,
    '',
    'Via informativa reconstruída do registro salvo. Não substitui recibo bancário ou nota fiscal.',
  ].join('\n')
}

export async function downloadSettlementReceipt(record: SettlementRecord & { id: string; amount: number }) {
  const filename = `comprovante-baixa-${record.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.txt`
  if (Capacitor.isNativePlatform()) {
    const [{Filesystem, Directory, Encoding}, {Share}] = await Promise.all([
      import('@capacitor/filesystem'), import('@capacitor/share'),
    ])
    const written = await Filesystem.writeFile({
      directory: Directory.Cache, path: filename, data: buildSettlementReceipt(record), encoding: Encoding.UTF8,
    })
    // The system chooser is necessary on Android; a blob anchor is unreliable in WebView.
    await Share.share({title: 'Comprovante de baixa', files: [written.uri], dialogTitle: 'Salvar ou compartilhar comprovante'})
    return 'Comprovante disponibilizado ao sistema de compartilhamento.'
  }
  const url = URL.createObjectURL(new Blob([buildSettlementReceipt(record)], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return 'Exportação iniciada; confira os downloads do navegador.'
}
