export const isCardExpenseSettled = (
  transaction: { invoice_id?: string | null; affects_balance?: boolean | null; status?: string | null } | null | undefined,
  paidInvoiceIds?: Set<string>
): boolean => {
  if (!transaction) return false
  if (transaction.invoice_id && paidInvoiceIds?.has(String(transaction.invoice_id))) {
    return true
  }
  return transaction.affects_balance === true && transaction.status === 'done'
}
