// src/app/(app)/transactions/details/page.tsx
'use client'

import { useEffect, useState, useCallback, Suspense, useMemo, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAuth } from '@/lib/hooks/useAuth'
import {
  ChevronLeft, Copy, Trash2, Calendar, Edit3, Tag, Wallet, RefreshCw, Check, Loader2,
  ChevronRight, ArrowRightLeft, Building, HandCoins, Plus, X, Camera, QrCode, Paperclip,
  Image as ImageIcon, CreditCard, ChevronUp, ChevronDown, Users, FileText, Clock,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import { format } from 'date-fns'
import TransferMovementDetails from '@/components/TransferMovementDetails'
import BankLogo from '@/components/BankLogo'

const ReceiptModal = dynamic(() => import('@/components/ReceiptModal'), { ssr: false })
const CameraCapture = dynamic(() => import('@/components/CameraCapture'), { ssr: false })
const QRCodeScanner = dynamic(() => import('@/components/QRCodeScanner'), { ssr: false })
const ModalFinancing = dynamic(() => import('@/components/ModalFinancing'), { ssr: false })
const ModalEmprestimo = dynamic(() => import('@/components/ModalEmprestimo'), { ssr: false })
import { useToast } from '@/contexts/ToastContext'
import { useContext_ } from '@/components/ContextToggle'
import { getDynamicIcon } from '@/lib/iconUtils'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'
import { useTransactionById } from '@/hooks/useTransactionById'
import { useLocalData } from '@/hooks/useLocalData'
import { db } from '@/lib/db'
import { assertTransactionUnchanged } from '@/lib/financialRevision'
import { useSafeDb } from '@/hooks/useSafeDb'
import Skeleton from '@/components/Skeleton'
import DatePickerSheet, { formatDateLabel } from '@/components/DatePickerSheet'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { reconcileCardInvoiceCycle } from '@/lib/cardOperations'
import {
  getTransactionSeriesKind,
  hasTransactionSeries,
  propagatePendingTransactionSeriesUpdate,
  type TransactionSeriesScope,
} from '@/lib/transactionSeriesOperations'
import {
  filterTransactionCategories,
  findCompatibleCategory,
} from '@/lib/transactionCategoryOperations'
import { analyzeReceiptImage, removeReceiptFileQuiet, resolveReceiptUrl, uploadReceiptFile } from '@/lib/receiptOperations'
import { getReceiptStoragePath } from '@/lib/receiptPresentation'

const safeNum = (val: any): number => {
  if (val === null || val === undefined || val === '') return 0
  if (typeof val === 'number') return isNaN(val) ? 0 : val
  const parsed = typeof val === 'number'
    ? val
    : (() => {
        const raw = String(val ?? '').trim().replace(/[^0-9,.-]+/g, '')
        if (!raw) return Number.NaN
        const normalized = raw.includes(',')
          ? raw.replace(/\./g, '').replace(',', '.')
          : raw
        return Number(normalized)
      })()
  return isNaN(parsed) ? 0 : parsed
}

const TransactionSkeleton = () => (
  <div className="animate-pulse px-4 pt-5 space-y-4">
    <div className="rounded-[30px] bg-white dark:bg-slate-900 border border-black/5 dark:border-white/10 p-5">
      <div className="h-4 w-16 bg-gray-200 dark:bg-slate-700 rounded mb-4" />
      <div className="h-12 w-48 bg-gray-200 dark:bg-slate-700 rounded mx-auto" />
    </div>
    <div className="rounded-[22px] bg-white dark:bg-slate-900 border border-black/5 dark:border-white/10 overflow-hidden space-y-4 p-5">
      <div className="h-6 w-24 bg-gray-200 dark:bg-slate-700 rounded" />
      <div className="h-14 bg-gray-100 dark:bg-slate-700/50 rounded-2xl" />
      <div className="h-14 bg-gray-100 dark:bg-slate-700/50 rounded-2xl" />
      <div className="h-14 bg-gray-100 dark:bg-slate-700/50 rounded-2xl" />
    </div>
  </div>
)

function EditTransactionContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const id = searchParams.get('id')
  const { user } = useAuth()
  const { context, appMode } = useContext_()
  const effectiveContext = appMode === 'personal_only' ? 'personal' : context
  const { showToast } = useToast()
  const { vibrate, success, error: hapticError } = useHapticFeedback()

  const { safeAdd, safeUpdate, safeDelete } = useSafeDb()

  // HOOK ESPECÍFICO POR ID
  const { data: tx, loading, notFound } = useTransactionById(id)

  // TODOS OS HOOKS E USECALLBACK PRIMEIRO, ANTES DE QUALQUER RETURN CONDICIONAL
  const [saving, setSaving] = useState(false)
  const saveFlight = useRef(false)
  const committedFlight = useRef(false)
  const mountedRef = useRef(true)
  const receiptFlight=useRef(false)
  const loadedTransaction = useRef<any>(null)
  const [saved, setSaved] = useState(false)
  const [isNew, setIsNew] = useState(false)

  const [accounts, setAccounts] = useState<any[]>([])
  const [localCategories, setLocalCategories] = useState<any[]>([])
  const [subcategories, setSubcategories] = useState<Record<string, any[]>>({})
  const [tags, setTags] = useState<any[]>([])
  const [creditCards, setCreditCards] = useState<any[]>([])
  const [contacts, setContacts] = useState<any[]>([])

  const [amountInput, setAmountInput] = useState('')
  const [isPaid, setIsPaid] = useState(false)
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [description, setDescription] = useState('')
  const [notes, setNotes] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [accountId, setAccountId] = useState('')
  const [creditCardId, setCreditCardId] = useState('')
  const [contactId, setContactId] = useState('')
  const [txType, setTxType] = useState<
    | 'income'
    | 'expense'
    | 'transfer'
    | 'sangria'
    | 'loan_payment'
    | 'financing_installment'
  >('expense')

  const [showDetails, setShowDetails] = useState(false)
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [isRefund, setIsRefund] = useState(false)
  const [isReimbursable, setIsReimbursable] = useState(false)

  const [receiptUrl, setReceiptUrl] = useState<string | null>(null)
  const originalReceiptUrlRef = useRef<string | null>(null)
  const stagedReceiptUrlRef = useRef<string | null>(null)
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null)
  const [receiptName, setReceiptName] = useState<string>('')
  const [receiptType, setReceiptType] = useState<'image' | 'pdf' | null>(null)
  const [uploading, setUploading] = useState(false)

  const [financingId, setFinancingId] = useState<string | null>(null)
  const [loanId, setLoanId] = useState<string | null>(null)

  const [showCatModal, setShowCatModal] = useState(false)
  const [showSubCatModal, setShowSubCatModal] = useState(false)
  const [selectedParentCat, setSelectedParentCat] = useState<any>(null)
  const [showAccModal, setShowAccModal] = useState(false)
  const [showCardModal, setShowCardModal] = useState(false)
  const [showContactModal, setShowContactModal] = useState(false)
  const [showTagModal, setShowTagModal] = useState(false)
  const [showReceiptModal, setShowReceiptModal] = useState(false)
  const [showCamera, setShowCamera] = useState(false)
  const [showDatePicker, setShowDatePicker] = useState(false)
  const [showFinancingModal, setShowFinancingModal] = useState(false)
  const [showLoanModal, setShowLoanModal] = useState(false)

  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [linkedGoalName, setLinkedGoalName] = useState<string | null>(null)
  const [showEditScopeModal, setShowEditScopeModal] = useState(false)

  const txGoalId = (tx as any)?.goal_id
  useEffect(() => {
    if (!txGoalId) {
      setLinkedGoalName(null)
      return
    }
    let active = true
    db.goals.get(String(txGoalId)).then((g: any) => {
      if (active) setLinkedGoalName(g?.name || null)
    }).catch(() => {
      if (active) setLinkedGoalName(null)
    })
    return () => { active = false }
  }, [txGoalId])

  const [confirmRequest, setConfirmRequest] = useState<{
    title: string
    description: string
    confirmLabel?: string
    resolve: (value: boolean) => void
  } | null>(null)

  const requestConfirm = useCallback((title: string, description: string, confirmLabel = 'Confirmar') =>
    new Promise<boolean>((resolve) => {
      setConfirmRequest({ title, description, confirmLabel, resolve })
    }), [])

  const resolveConfirm = useCallback((value: boolean) => {
    if (!confirmRequest) return
    confirmRequest.resolve(value)
    setConfirmRequest(null)
  }, [confirmRequest])

  const [initialized, setInitialized] = useState(!id || id === 'new')

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (!saveFlight.current && !receiptFlight.current && stagedReceiptUrlRef.current) {
        void removeReceiptFileQuiet(stagedReceiptUrlRef.current)
      }
    }
  }, [])

  // useMemo (hook) também no topo
  const categories = useMemo(
    () =>
      filterTransactionCategories(
        localCategories || [],
        txType,
        tx?.context ||
          effectiveContext
      ).filter(
        (category: any) =>
          !category.parent_id
      ),
    [
      localCategories,
      txType,
      tx?.context,
      effectiveContext,
    ]
  )

  // MOVIDOS PARA O TOPO (antes de qualquer return condicional)
  const toggleTag = useCallback((tagId: string) => {
    vibrate([10])
    setSelectedTags((prev) => {
      if (prev.includes(tagId)) return prev.filter((t) => t !== tagId)
      if (prev.length >= 5) return prev
      return [...prev, tagId]
    })
  }, [vibrate])

  const handleSave = useCallback(async (
    seriesScope: TransactionSeriesScope = 'single'
  ) => {
    if (saveFlight.current || committedFlight.current || receiptFlight.current) return
    if (!user?.id) { showToast('Sessão expirada. Entre novamente.', 'error'); return }
    if (!isNew && (tx?.type === 'transfer' || tx?.transfer_group_id)) {
      hapticError()
      showToast('Transferências devem ser corrigidas como um movimento completo. As duas contas foram preservadas.', 'warning')
      return
    }
    setSaving(true)

    const rawAmount = Math.round(parseFloat(amountInput.replace(/\./g, '').replace(',', '.')) * 100) / 100
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      hapticError()
      showToast('Informe um valor válido.', 'warning')
      setSaving(false)
      return
    }

    if (!creditCardId && isPaid && !accountId) {
      hapticError()
      showToast(
        txType === 'income'
          ? 'Selecione a conta onde o valor foi recebido.'
          : 'Selecione a conta usada para o pagamento.',
        'warning'
      )
      setSaving(false)
      return
    }

    const selectedCat =
      findCompatibleCategory(
        [
          ...categories,
          ...Object.values(
            subcategories
          ).flat(),
        ] as any[],
        categoryId,
        txType,
        tx?.context ||
          effectiveContext
      )
    if (categoryId && !selectedCat) {
      hapticError()
      showToast(
        'A categoria selecionada não é compatível com este tipo de transação.',
        'warning'
      )
      setSaving(false)
      return
    }

    const finalDescription = description.trim() || selectedCat?.name || 'Transação sem nome'

    // Remove flags antigas antes de reconstruí-las para não duplicar a cada edição.
    let finalNotes = notes
      .replace(/\[(Devolução\/Estorno|Financiamento|Empréstimo)\]\s*/g, '')
      .trim()

    if (txType === 'expense') {
      const flags = []
      if (isRefund) flags.push('[Devolução/Estorno]')
      if (financingId) flags.push('[Financiamento]')
      if (loanId) flags.push('[Empréstimo]')
      if (flags.length > 0) finalNotes = `${flags.join(' ')} ${finalNotes}`.trim()
    }

    /*
     * Uma movimentação done + account_id + affects_balance=false
     * representa um lançamento de controle cujo efeito no saldo é
     * administrado pelo fluxo de origem (ex.: liquidação de fatura).
     * Não podemos reaplicar/reverter esse saldo pela tela genérica.
     */
    const isManagedSettlement =
      !isNew &&
      tx?.status === 'done' &&
      tx?.affects_balance === false &&
      Boolean(tx?.account_id)

    if (isManagedSettlement) {
      hapticError()
      showToast(
        'Esta movimentação é controlada pelo fluxo que a originou e não pode ser alterada por esta tela.',
        'warning'
      )
      setSaving(false)
      return
    }

    const existingPaidCardPurchase =
      !isNew &&
      Boolean(tx?.credit_card_id) &&
      tx?.type === 'expense' &&
      tx?.affects_balance === true

    if (existingPaidCardPurchase) {
      hapticError()
      showToast(
        'Esta compra pertence a uma fatura já paga. Para preservar o saldo e o histórico da fatura, ela não pode ser editada por esta tela.',
        'warning'
      )
      setSaving(false)
      return
    }

    const payloadAffectsBalance =
      creditCardId ? false : isPaid

    const payloadStatus =
      creditCardId
        ? 'pending'
        : isPaid
          ? 'done'
          : 'pending'

    const payload: any = {
      user_id: user.id,
      amount: rawAmount,
      status: payloadStatus,
      date,
      description: finalDescription,
      category_id: categoryId || null,
      account_id: creditCardId ? null : (accountId || null),
      credit_card_id: creditCardId || null,
      affects_balance: payloadAffectsBalance,
      contact_id: contactId || null,
      tag_ids: selectedTags.length > 0 ? selectedTags : null,
      notes: finalNotes || null,
      type: txType,
      receipt_url: receiptUrl,
      financing_id: financingId,
      loan_id: loanId,
      ...(txType === 'financing_installment'
        ? {
            paid: payloadStatus === 'done',
            paid_date:
              payloadStatus === 'done'
                ? (tx?.paid_date || date)
                : null,
          }
        : {}),
      is_reimbursable: isReimbursable,
      context: isNew ? effectiveContext : (tx?.context || effectiveContext),
      updated_at: new Date().toISOString(),
    }

    const requireSuccess = (result: any, fallback: string) => {
      if (!result?.success) throw new Error(result?.error || fallback)
      return result
    }

    saveFlight.current = true
    try {
      await db.transaction(
        'rw',
        [
          db.accounts,
          db.credit_cards,
          db.credit_invoices,
          db.financings,
          db.transactions,
          db.syncQueue,
        ],
        async () => {
        if (!isNew) assertTransactionUnchanged(loadedTransaction.current, await db.transactions.get(id!), user.id)
        if (payload.account_id) {
          const account = await db.accounts.get(payload.account_id)
          if (!account || account.user_id !== user.id || account.context !== payload.context || account.is_archived) throw new Error('Escolha uma conta ativa do contexto desta transação.')
        }
        // 1) Reverte exatamente o efeito financeiro antigo.
        if (
          !isNew &&
          tx?.status === 'done' &&
          tx?.affects_balance !== false &&
          tx?.account_id
        ) {
          const oldAcc = await db.accounts.get(tx.account_id)
          if (!oldAcc) throw new Error('Conta original da transação não encontrada')

          const revertedBalance =
            tx.type === 'income'
              ? safeNum(oldAcc.balance) - safeNum(tx.amount)
              : safeNum(oldAcc.balance) + safeNum(tx.amount)

          requireSuccess(
            await safeUpdate('accounts', tx.account_id, { balance: revertedBalance }),
            'Erro ao reverter saldo antigo'
          )
        }

        // 2) Aplica exatamente o novo efeito financeiro.
        if (
          payload.status === 'done' &&
          payload.affects_balance !== false &&
          payload.account_id
        ) {
          const newAcc = await db.accounts.get(payload.account_id)
          if (!newAcc) throw new Error('Conta selecionada não encontrada')

          const updatedBalance =
            txType === 'income'
              ? safeNum(newAcc.balance) + rawAmount
              : safeNum(newAcc.balance) - rawAmount

          requireSuccess(
            await safeUpdate('accounts', payload.account_id, { balance: updatedBalance }),
            'Erro ao aplicar novo saldo'
          )
        }

        let primaryId = id as string

        if (isNew) {
          primaryId = crypto.randomUUID()
          const fullPayload = {
            id: primaryId,
            ...payload,
            created_at: new Date().toISOString(),
            sync_status: 'pending',
            sync_attempts: 0,
          }

          requireSuccess(
            await safeAdd('transactions', fullPayload),
            'Erro ao criar transação'
          )
        } else {
          requireSuccess(
            await safeUpdate('transactions', primaryId, payload),
            'Erro ao atualizar transação'
          )
        }

        const cardReferences = [
          !isNew && tx?.credit_card_id && tx?.date
            ? {
                cardId: tx.credit_card_id,
                date: tx.date,
              }
            : null,
          payload.credit_card_id && payload.date
            ? {
                cardId: payload.credit_card_id,
                date: payload.date,
              }
            : null,
        ].filter(Boolean) as Array<{
          cardId: string
          date: string
        }>

        const uniqueCardReferences =
          new Map<string, {
            cardId: string
            date: string
          }>()

        for (const reference of cardReferences) {
          uniqueCardReferences.set(
            `${reference.cardId}:${reference.date}`,
            reference
          )
        }

        for (const reference of Array.from(uniqueCardReferences.values())) {
          const freshCard =
            await db.credit_cards.get(
              reference.cardId
            )

          if (!freshCard) continue

          if (freshCard.user_id !== user.id) {
            throw new Error(
              'Cartão da transação não pertence ao usuário atual.'
            )
          }

          await reconcileCardInvoiceCycle({
            userId: user.id,
            card: freshCard,
            transactionDate:
              reference.date,
          })
        }

        if (financingId && txType === 'financing_installment') {
          const financing = await db.financings.get(financingId)
          if (!financing || financing.user_id !== user.id) {
            throw new Error('Financiamento vinculado não encontrado.')
          }

          const installments = await db.transactions
            .where('[user_id+financing_id]')
            .equals([user.id, financingId])
            .toArray()

          const linked = installments.filter(
            (item) => item.type === 'financing_installment'
          )
          const paidCents = linked.reduce(
            (sum, item) =>
              item.paid === true || item.status === 'done'
                ? sum + Math.round(Number(item.amount || 0) * 100)
                : sum,
            0
          )
          const totalCents = Math.max(
            0,
            Math.round(Number(financing.total_amount || 0) * 100)
          )
          const remainingCents = Math.max(0, totalCents - paidCents)
          const nextPending = linked
            .filter((item) => item.paid !== true && item.status !== 'done')
            .sort((a, b) =>
              String(a.due_date || a.date).localeCompare(
                String(b.due_date || b.date)
              )
            )[0]

          requireSuccess(
            await safeUpdate('financings', financingId, {
              remaining_amount: remainingCents / 100,
              next_due_date: nextPending?.due_date || nextPending?.date || null,
              current_installment: nextPending
                ? Number(nextPending.installment_number || nextPending.number || 1)
                : Number(financing.installments_count || financing.total_installments || 0),
              status: remainingCents <= 0 ? 'paid' : 'active',
              updated_at: new Date().toISOString(),
            }),
            'Erro ao atualizar progresso do financiamento'
          )
        }

        const otherContext = payload.context === 'dfl' ? 'personal' : 'dfl'
        const linkedId = !isNew ? tx?.linked_transaction_id : null
        const existingLinked = linkedId ? await db.transactions.get(linkedId) : null

        if (isReimbursable) {
          const linkedPayload: any = {
            user_id: user.id,
            type: txType === 'expense' ? 'income' : 'expense',
            amount: rawAmount,
            description: `Reembolso: ${finalDescription}`,
            date,
            context: otherContext,
            category_id: null,
            linked_transaction_id: primaryId,
            is_reimbursable: true,
          }

          if (existingLinked) {
            // Se o reembolso já afetou saldo, recalcula esse efeito antes de alterar valor/tipo.
            if (existingLinked.status === 'done' && existingLinked.account_id) {
              const linkedAcc = await db.accounts.get(existingLinked.account_id)
              if (!linkedAcc) throw new Error('Conta do reembolso vinculado não encontrada')

              const revertedLinked =
                existingLinked.type === 'income'
                  ? safeNum(linkedAcc.balance) - safeNum(existingLinked.amount)
                  : safeNum(linkedAcc.balance) + safeNum(existingLinked.amount)

              const reappliedLinked =
                linkedPayload.type === 'income'
                  ? revertedLinked + rawAmount
                  : revertedLinked - rawAmount

              requireSuccess(
                await safeUpdate('accounts', existingLinked.account_id, { balance: reappliedLinked }),
                'Erro ao recalcular saldo do reembolso vinculado'
              )
            }

            requireSuccess(
              await safeUpdate('transactions', existingLinked.id, linkedPayload),
              'Erro ao atualizar reembolso vinculado'
            )

            // Garante o vínculo nos dois sentidos.
            requireSuccess(
              await safeUpdate('transactions', primaryId, {
                linked_transaction_id: existingLinked.id,
                is_reimbursable: true,
              }),
              'Erro ao manter vínculo do reembolso'
            )
          } else {
            const reimbTxId = crypto.randomUUID()

            requireSuccess(
              await safeAdd('transactions', {
                id: reimbTxId,
                ...linkedPayload,
                status: 'pending',
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                sync_status: 'pending',
                sync_attempts: 0,
              }),
              'Erro ao criar reembolso vinculado'
            )

            requireSuccess(
              await safeUpdate('transactions', primaryId, {
                linked_transaction_id: reimbTxId,
                is_reimbursable: true,
              }),
              'Erro ao vincular reembolso'
            )
          }
        } else if (existingLinked) {
          // Se o par ainda é apenas uma pendência automática, pode ser removido.
          // Se já virou movimentação efetiva, preserva o histórico e apenas desfaz o vínculo.
          if (existingLinked.status === 'pending' && !existingLinked.account_id) {
            requireSuccess(
              await safeDelete('transactions', existingLinked.id),
              'Erro ao remover reembolso pendente'
            )
          } else {
            requireSuccess(
              await safeUpdate('transactions', existingLinked.id, {
                linked_transaction_id: null,
                is_reimbursable: false,
              }),
              'Erro ao desvincular reembolso realizado'
            )
          }

          requireSuccess(
            await safeUpdate('transactions', primaryId, {
              linked_transaction_id: null,
              is_reimbursable: false,
            }),
            'Erro ao remover vínculo da transação'
          )
        }
      })

      let seriesPropagation = {
        updated: 0,
        preservedRealized: 0,
      }

      if (
        !isNew &&
        tx &&
        tx.recurring_group_id &&
        seriesScope !== 'single'
      ) {
        seriesPropagation =
          await propagatePendingTransactionSeriesUpdate({
            userId: user.id,
            source: tx,
            scope: seriesScope,
            patch: {
              type: txType,
              amount: rawAmount,
              description:
                finalDescription,
              category_id:
                categoryId || null,
              account_id:
                creditCardId
                  ? null
                  : accountId || null,
              credit_card_id:
                creditCardId || null,
              contact_id:
                contactId || null,
              tag_ids:
                selectedTags.length > 0
                  ? selectedTags
                  : null,
              notes:
                finalNotes || null,
              financing_id:
                financingId,
              loan_id:
                loanId,
            },
          })
      }

      committedFlight.current = true
      const originalReceiptUrl = originalReceiptUrlRef.current
      originalReceiptUrlRef.current = receiptUrl
      stagedReceiptUrlRef.current = null
      if (originalReceiptUrl && originalReceiptUrl !== receiptUrl) {
        await removeReceiptFileQuiet(originalReceiptUrl)
      }
      if (!mountedRef.current) return
      setSaved(true)

      vibrate([10, 50])
      setSaved(true)

      const baseMessage =
        `${txType === 'transfer' ? 'Transferência' : txType === 'income' ? 'Receita' : 'Despesa'} ${isNew ? 'adicionada' : 'atualizada'}.`

      const scopeMessage =
        seriesPropagation.updated > 0
          ? ` ${seriesPropagation.updated} ocorrência(s) pendente(s) da série também foram atualizadas.`
          : ''

      const historyMessage =
        seriesPropagation.preservedRealized > 0
          ? ` ${seriesPropagation.preservedRealized} ocorrência(s) já realizadas foram preservadas no histórico.`
          : ''

      showToast(
        `${baseMessage} Neste aparelho.`,
        'success',
        {title:'Registro local confirmado',lines:[baseMessage,...[scopeMessage,historyMessage].map(s=>s.trim()).filter(Boolean),'A confirmação remota depende da sincronização.']}
      )
      router.replace('/transactions')
    } catch (err: any) {
      hapticError()
      if(mountedRef.current)showToast(committedFlight.current?'Registro já salvo. Retorne às transações para conferir.':`Erro ao salvar transação: ${err.message}`,committedFlight.current?'warning':'error')
    } finally {
      saveFlight.current = false
      if(mountedRef.current)setSaving(false)
      if(!mountedRef.current&&!committedFlight.current&&stagedReceiptUrlRef.current)void removeReceiptFileQuiet(stagedReceiptUrlRef.current)
    }
  }, [user, amountInput, categoryId, subcategories, description, notes, isRefund, financingId, loanId, txType, creditCardId, isPaid, accountId, contactId, selectedTags, receiptUrl, isReimbursable, isNew, tx, effectiveContext, date, vibrate, showToast, router, safeAdd, safeUpdate, safeDelete, id, hapticError, categories])

  // CARREGA DADOS AUXILIARES (useEffect também deve estar antes dos returns)
  useEffect(() => {
    if (!user?.id) return

    const loadAuxData = async () => {
      try {
        const [accData, catData, tagData, cardsData, contactsData] = await Promise.all([
          db.table('accounts').where('user_id').equals(user.id).toArray(),
          db.table('categories').where('user_id').equals(user.id).toArray(),
          db.table('tags').where('user_id').equals(user.id).toArray(),
          db.table('credit_cards').where('user_id').equals(user.id).toArray(),
          db.table('contacts').where('user_id').equals(user.id).toArray(),
        ])

        const transactionContext = tx?.context || effectiveContext

        setAccounts(accData.filter((a: any) => a.context === transactionContext))
        setCreditCards(cardsData.filter((c: any) => c.context === transactionContext))
        setContacts(contactsData.filter((c: any) => c.context === transactionContext))
        setTags(tagData.filter((t: any) => t.context === transactionContext))

        const allCats =
          filterTransactionCategories(
            catData,
            txType,
            transactionContext
          )

        const mainCats =
          allCats.filter(
            (c: any) =>
              !c.parent_id
          )

        const subCats =
          allCats.filter(
            (c: any) =>
              c.parent_id
          )
        const subsMap: Record<string, any[]> = {}
        subCats.forEach((sub: any) => {
          if (!subsMap[sub.parent_id]) subsMap[sub.parent_id] = []
          subsMap[sub.parent_id].push(sub)
        })
        setLocalCategories(mainCats)
        setSubcategories(subsMap)
      } catch (err) {
        console.error('Erro ao carregar dados auxiliares:', err)
      }
    }

    loadAuxData()
  }, [user, effectiveContext, txType, tx?.context])

  // A new ID must not inherit the previous form or its financial revision.
  useEffect(() => { loadedTransaction.current = null; setInitialized(false); setSaved(false) }, [id])

  // HIDRATAÇÃO DO FORMULÁRIO QUANDO O ITEM CHEGAR (useEffect)
  useEffect(() => {
    if (id && id !== 'new' && tx?.id === id && !initialized) {
      loadedTransaction.current = JSON.parse(JSON.stringify(tx))
      setTxType(tx.type || 'expense')
      setIsPaid(tx.status === 'done')
      setDate(tx.date || format(new Date(), 'yyyy-MM-dd'))
      setDescription(tx.description || '')
      setNotes(tx.notes || '')
      setCategoryId(tx.category_id || '')
      setAccountId(tx.account_id || '')
      setCreditCardId(tx.credit_card_id || '')
      setContactId(tx.contact_id || '')
      setSelectedTags(Array.isArray(tx.tag_ids) ? tx.tag_ids : [])
      setIsReimbursable(tx.is_reimbursable || false)
      setIsRefund(tx.notes?.includes('[Devolução/Estorno]') || false)
      setFinancingId(tx.financing_id || null)
      setLoanId(tx.loan_id || null)

      const amountSafe = Number(tx.amount) || 0
      setAmountInput(amountSafe.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))

      originalReceiptUrlRef.current = tx.receipt_url || null
      stagedReceiptUrlRef.current = null

      if (tx.receipt_url) {
        setReceiptUrl(tx.receipt_url)
        const receiptPath = getReceiptStoragePath(tx.receipt_url)
        const isPdf = receiptPath.toLowerCase().includes('.pdf')
        setReceiptType(isPdf ? 'pdf' : 'image')
        setReceiptName('Comprovante')
        if (!isPdf) {
          void resolveReceiptUrl(tx.receipt_url).then((url) => {
            if (url) setReceiptPreview(url)
          })
        }
      }

      setInitialized(true)
      setIsNew(false)
    }

    if ((!id || id === 'new') && !initialized) {
      const paramType = searchParams.get('type')
      if (paramType === 'income') {
        setTxType('income')
        setIsPaid(true)
      } else {
        setTxType('expense')
        setIsPaid(false)
      }
      setIsNew(true)
      setInitialized(true)
    }
  }, [id, tx, initialized, searchParams])

  // SÓ AGORA, DEPOIS DE TODOS OS HOOKS E USECALLBACK, PODEMOS TER RETURNS CONDICIONAIS

  // TRATAMENTO DE LOADING
  if (id && id !== 'new' && loading) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F7F6F2] dark:bg-[#0E151B] transition-colors">
        <div className="app-topbar">
          <div className="flex items-center justify-between">
            <div className="h-10 w-10 bg-gray-200 dark:bg-slate-700 rounded-full animate-pulse" />
            <div className="h-6 w-32 bg-gray-200 dark:bg-slate-700 rounded animate-pulse" />
            <div className="h-10 w-10 bg-gray-200 dark:bg-slate-700 rounded-full animate-pulse" />
          </div>
        </div>
        <TransactionSkeleton />
      </div>
    )
  }

  // TRATAMENTO DE NÃO ENCONTRADO
  if (id && id !== 'new' && notFound) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F7F6F2] dark:bg-[#0E151B] px-4">
        <div className="w-20 h-20 rounded-full bg-red-50 dark:bg-red-900/20 flex items-center justify-center mb-4">
          <Trash2 size={32} className="text-red-500" />
        </div>
        <h2 className="text-xl font-bold text-gray-800 dark:text-gray-200 mb-2">Transação não encontrada</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 text-center max-w-xs mb-6">
          A transação que você está tentando editar pode ter sido excluída ou você não tem permissão para acessá-la.
        </p>
        <button
          onClick={() => router.push('/transactions')}
          className="px-6 py-3 bg-teal-600 hover:bg-teal-700 text-white rounded-full font-semibold transition-colors active:scale-95"
        >
          Voltar para listagem
        </button>
      </div>
    )
  }

  // SKELETON ENQUANTO NÃO INICIALIZADO
  if (!initialized) {
    return (
      <div className="mx-auto min-h-full w-full max-w-2xl bg-[#F7F6F2] pb-28 transition-colors duration-300 dark:bg-[#0E151B]">
        <div className="flex-1 px-4 pt-6">
          <Skeleton count={6} />
        </div>
      </div>
    )
  }

  // ====================================================================
  // A PARTIR DAQUI, FUNÇÕES E JSX QUE NÃO SÃO HOOKS
  // ====================================================================

  const handleDateChange = (newDateStr: string) => {
    setDate(newDateStr)
    const selected = new Date(newDateStr + 'T12:00:00')
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    selected.setHours(0, 0, 0, 0)
    setIsPaid(selected <= today)
  }

  const uploadFile = async (file: File) => {
    if (!user?.id||receiptFlight.current||saveFlight.current||committedFlight.current)return
    receiptFlight.current=true
    const previous=stagedReceiptUrlRef.current
    setUploading(true)

    try {
      const uploaded = await uploadReceiptFile({ userId: user.id, file })
      if(!mountedRef.current){await removeReceiptFileQuiet(uploaded.path);return}
      stagedReceiptUrlRef.current = uploaded.path
      if(previous&&previous!==uploaded.path)void removeReceiptFileQuiet(previous)
      setReceiptUrl(uploaded.path)
      setReceiptName(uploaded.displayName)
      setReceiptType(uploaded.kind)

      if (uploaded.kind === 'image') {
        const reader = new FileReader()
        reader.onload = (event) => {if(mountedRef.current&&stagedReceiptUrlRef.current===uploaded.path)setReceiptPreview(event.target?.result as string)}
        reader.readAsDataURL(file)
      } else {
        setReceiptPreview(null)
      }

      success()
      showToast('Comprovante anexado.', 'success')

      if (uploaded.kind === 'image') {
        try {
          await analyzeReceiptImage(uploaded.url)
          if(!mountedRef.current)return
          showToast(
            'Leitura concluída. Os dados atuais do lançamento foram preservados.',
            'success'
          )
        } catch (ocrError) {
          console.error('Erro OCR:', ocrError)
        }
      }
    } catch {
      if(mountedRef.current){showToast('Não foi possível anexar o novo comprovante. Confira o arquivo selecionado.', 'error');hapticError()}
    } finally {
      receiptFlight.current=false
      if(mountedRef.current)setUploading(false)
      else if(stagedReceiptUrlRef.current)void removeReceiptFileQuiet(stagedReceiptUrlRef.current)
    }
  }

  const handleRemoveReceipt = async () => {
    if(receiptFlight.current||saveFlight.current||committedFlight.current)return
    receiptFlight.current=true
    setUploading(true)
    vibrate([10])
    const staged=stagedReceiptUrlRef.current
    stagedReceiptUrlRef.current = null
    setReceiptUrl(null)
    setReceiptPreview(null)
    setReceiptName('')
    setReceiptType(null)
    try{if(staged)await removeReceiptFileQuiet(staged)}finally{receiptFlight.current=false;if(mountedRef.current)setUploading(false)}
    if(mountedRef.current)showToast('Comprovante será removido ao salvar.', 'success')
  }

  const handleCameraCapture = (file: File) => {
    uploadFile(file)
    setShowCamera(false)
  }

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/\D/g, '')
    const num = Number(raw) / 100
    setAmountInput(num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  }

  const seriesKind =
    getTransactionSeriesKind(tx)

  const hasSeries =
    hasTransactionSeries(tx)

  const hasInstallments =
    seriesKind === 'installments'

  const confirmDelete = async (mode: 'single' | 'future' | 'all') => {
    if (!user?.id || saveFlight.current || committedFlight.current || receiptFlight.current) return
    saveFlight.current = true
    setSaving(true)
    setShowDeleteModal(false)

    const requireSuccess = (result: any, fallback: string) => {
      if (!result?.success) throw new Error(result?.error || fallback)
      return result
    }

    try {
      let idsToDelete: string[] = []

      if (mode === 'single' || !hasSeries) {
        idsToDelete = [id as string]
      } else if (mode === 'future' && tx?.recurring_group_id) {
        // recurring_group_id não é índice no Dexie v5; filter evita WhereClause inválida.
        const futureTxs = await db.transactions
          .filter((item: any) =>
            item.user_id === user.id &&
            item.recurring_group_id === tx.recurring_group_id &&
            item.date >= tx.date
          )
          .toArray()
        idsToDelete = futureTxs.map((item: any) => item.id)
      } else if (mode === 'all' && tx?.recurring_group_id) {
        const allTxs = await db.transactions
          .filter((item: any) =>
            item.user_id === user.id &&
            item.recurring_group_id === tx.recurring_group_id
          )
          .toArray()
        idsToDelete = allTxs.map((item: any) => item.id)
      }

      idsToDelete = Array.from(new Set(idsToDelete.filter(Boolean)))
      const deleteSet = new Set(idsToDelete)

      await db.transaction(
        'rw',
        db.accounts,
        db.credit_cards,
        db.credit_invoices,
        db.transactions,
        db.syncQueue,
        async () => {
        if (id && tx) assertTransactionUnchanged(loadedTransaction.current, await db.transactions.get(id), user.id)
        const affectedCardReferences =
          new Map<string, {
            cardId: string
            date: string
          }>()

        for (const txId of idsToDelete) {
          const txRecord: any = await db.transactions.get(txId)
          if (!txRecord) continue
          if (txRecord.user_id !== user.id) throw new Error('Transação não pertence ao usuário.')
          if (txRecord.type === 'transfer' || txRecord.transfer_group_id) {
            throw new Error('A exclusão de uma perna de transferência não é permitida. Preserve o movimento completo.')
          }

          if (txRecord.goal_id) {
            const linkedGoal: any = await db.goals.get(txRecord.goal_id)
            const goalLabel = linkedGoal?.name ? `"${linkedGoal.name}"` : 'vinculada'
            throw new Error(
              `Esta movimentação pertence à meta ${goalLabel}. Para manter o saldo reservado íntegro, faça o ajuste ou retirada pela tela da própria meta.`
            )
          }

          const isManagedSettlement =
            txRecord.status === 'done' &&
            txRecord.affects_balance === false &&
            Boolean(txRecord.account_id)

          if (isManagedSettlement) {
            throw new Error(
              'Esta movimentação é controlada pelo fluxo que a originou e não pode ser excluída por esta tela.'
            )
          }

          const isPaidCardPurchase =
            Boolean(txRecord.credit_card_id) &&
            txRecord.type === 'expense' &&
            txRecord.affects_balance === true

          if (isPaidCardPurchase) {
            throw new Error(
              'Uma das compras selecionadas pertence a uma fatura já paga e não pode ser excluída por esta tela.'
            )
          }

          if (
            txRecord.credit_card_id &&
            txRecord.date
          ) {
            affectedCardReferences.set(
              `${txRecord.credit_card_id}:${txRecord.date}`,
              {
                cardId: txRecord.credit_card_id,
                date: txRecord.date,
              }
            )
          }

          // Trata o par de reembolso sem apagar histórico financeiro já efetivado.
          if (txRecord.linked_transaction_id && !deleteSet.has(txRecord.linked_transaction_id)) {
            const linked: any = await db.transactions.get(txRecord.linked_transaction_id)

            if (linked) {
              if (linked.status === 'pending' && !linked.account_id) {
                requireSuccess(
                  await safeDelete('transactions', linked.id),
                  'Erro ao remover reembolso pendente vinculado'
                )
              } else {
                requireSuccess(
                  await safeUpdate('transactions', linked.id, {
                    linked_transaction_id: null,
                    is_reimbursable: false,
                  }),
                  'Erro ao preservar/desvincular reembolso realizado'
                )
              }
            }
          }

          if (
            txRecord.status === 'done' &&
            txRecord.affects_balance !== false &&
            txRecord.account_id
          ) {
            const acc = await db.accounts.get(txRecord.account_id)
            if (!acc) throw new Error('Conta vinculada à transação não encontrada')

            const newBalance =
              txRecord.type === 'income'
                ? safeNum(acc.balance) - safeNum(txRecord.amount)
                : safeNum(acc.balance) + safeNum(txRecord.amount)

            requireSuccess(
              await safeUpdate('accounts', txRecord.account_id, { balance: newBalance }),
              'Erro ao reverter saldo da transação'
            )
          }

          requireSuccess(
            await safeDelete('transactions', txId),
            'Erro ao excluir transação'
          )
        }

        for (
          const reference of
            Array.from(affectedCardReferences.values())
        ) {
          const freshCard =
            await db.credit_cards.get(
              reference.cardId
            )

          if (!freshCard) continue

          if (freshCard.user_id !== user.id) {
            throw new Error(
              'Cartão da transação não pertence ao usuário atual.'
            )
          }

          await reconcileCardInvoiceCycle({
            userId: user.id,
            card: freshCard,
            transactionDate:
              reference.date,
          })
        }
      })

      committedFlight.current = true
      if(!mountedRef.current)return
      setSaved(true)
      success()
      showToast('Exclusão registrada neste aparelho.', 'success',{title:'Exclusão local concluída',lines:['Os registros selecionados foram tratados pelo lote local.','A confirmação remota depende da sincronização.']})
      router.replace('/transactions')
    } catch (err: any) {
      hapticError()
      if(mountedRef.current)showToast(committedFlight.current?'Exclusão já registrada. Confira as transações.':`Erro ao excluir transação: ${err.message}`,committedFlight.current?'warning':'error')
    } finally {
      saveFlight.current=false
      if(mountedRef.current)setSaving(false)
    }
  }

  const isIncome = txType === 'income'
  const isTransfer = txType === 'transfer' || Boolean(tx?.transfer_group_id)
  const colorClass = isIncome ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
  const toggleBgClass = isPaid ? (isIncome ? 'bg-emerald-500' : 'bg-teal-600') : 'bg-gray-200 dark:bg-slate-700'
  const toggleTracks = isPaid ? 'translate-x-7' : 'translate-x-1'
  const settlementTitle = creditCardId
    ? 'Lançado no cartão'
    : isPaid
      ? isIncome
        ? 'Recebido'
        : 'Pago'
      : isIncome
        ? 'A receber'
        : 'A pagar'
  const settlementDescription = creditCardId
    ? 'A compra já faz parte da fatura do cartão.'
    : isPaid
      ? isIncome
        ? 'O valor entra no saldo da conta selecionada.'
        : 'O valor reduz o saldo da conta selecionada.'
      : isIncome
        ? 'Pendente até o recebimento. Ainda não entra no saldo.'
        : 'Pendente até o pagamento. Ainda não reduz o saldo.'

  const selectedCat =
    findCompatibleCategory(
      [
        ...categories,
        ...Object.values(
          subcategories
        ).flat(),
      ] as any[],
      categoryId,
      txType,
      tx?.context ||
        effectiveContext
    )
  const selectedAcc = (accounts || []).find((a) => a.id === accountId)
  const selectedCard = (creditCards || []).find((c) => c.id === creditCardId)
  const selectedContact = (contacts || []).find((c) => c.id === contactId)

  const isParcelado = tx?.recurring_group_id && tx?.total_installments && tx.total_installments > 1
  const parcelaLabel = isParcelado ? `${tx.installment_index || 1}/${tx.total_installments}` : null

  if (isTransfer && id && !isNew) return <TransferMovementDetails key={id} transactionId={id} />

  if (tx && tx.goal_id && !isNew) {
    const isContribution = tx.type === 'income'
    const goalAmount = Number(tx.amount || 0).toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
    const formattedDate = tx.date
      ? new Date(`${String(tx.date).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR', {
          day: '2-digit',
          month: 'long',
          year: 'numeric',
        })
      : '—'
    return (
      <div className="max-w-md mx-auto min-h-screen bg-[#F7F6F2] dark:bg-[#0E151B] font-sans pb-28 px-4">
        <div className="app-topbar -mx-4 px-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="Voltar"
              onClick={() => router.replace('/transactions')}
              className="h-10 w-10 rounded-full flex items-center justify-center text-gray-800 dark:text-gray-200 active:scale-95 transition-transform"
            >
              <ChevronLeft size={22} />
            </button>
            <h1 className="text-[18px] font-bold text-gray-900 dark:text-white">
              {isContribution ? 'Contribuição de meta' : 'Retirada de meta'}
            </h1>
            <div className="w-10" />
          </div>
        </div>

        <section className="mt-4 rounded-3xl border border-[#0F766E]/20 bg-white p-6 shadow-sm dark:border-[#50C9A0]/25 dark:bg-[#131C24]">
          <span className="inline-flex items-center rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F766E] dark:bg-[#50C9A0]/15 dark:text-[#50C9A0]">
            Reserva virtual · Sem movimentação de caixa
          </span>
          <p className="mt-4 text-3xl font-bold tabular-nums text-[#0F766E] dark:text-[#50C9A0]">
            R$ {goalAmount}
          </p>
          <p className="mt-1 text-sm font-medium text-gray-700 dark:text-gray-200">
            {tx.description || (isContribution ? 'Contribuição para meta' : 'Retirada de meta')}
          </p>

          <dl className="mt-5 space-y-3 border-t border-gray-100 pt-4 text-sm dark:border-white/10">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-gray-500 dark:text-gray-400">Meta vinculada</dt>
              <dd className="text-right font-semibold text-gray-900 dark:text-white">
                {linkedGoalName || 'Meta financeira'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-gray-500 dark:text-gray-400">Tipo</dt>
              <dd className="font-semibold text-gray-900 dark:text-white">
                {isContribution ? 'Contribuição' : 'Retirada'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-gray-500 dark:text-gray-400">Data</dt>
              <dd className="font-semibold text-gray-900 dark:text-white">{formattedDate}</dd>
            </div>
          </dl>

          <p className="mt-5 rounded-2xl bg-[#F7F6F2] p-3.5 text-xs leading-5 text-gray-600 dark:bg-[#0E151B] dark:text-gray-300">
            Esta movimentação não entra em receitas, despesas, saldo em caixa ou orçamento realizado. Para ajustar ou remover esta reserva mantendo o histórico consistente, gerencie diretamente pela meta.
          </p>

          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => router.push(`/goals/details?id=${encodeURIComponent(String(tx.goal_id))}`)}
              className="w-full min-h-12 rounded-2xl bg-[#0F766E] px-4 text-sm font-semibold text-white active:scale-[0.98] dark:bg-[#50C9A0] dark:text-[#0E151B]"
            >
              Gerenciar meta
            </button>
            <button
              type="button"
              onClick={() => router.replace('/transactions')}
              className="w-full min-h-11 rounded-2xl border border-black/10 px-4 text-sm font-semibold text-gray-700 active:scale-[0.98] dark:border-white/15 dark:text-gray-200"
            >
              Voltar ao extrato
            </button>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="max-w-md mx-auto min-h-screen bg-[#F7F6F2] dark:bg-[#0E151B] font-sans pb-36 relative transition-colors duration-300">
      {/* HEADER */}
      <div className="app-topbar">
        <div className="flex items-center justify-between">
          <button
            onClick={() => {
              vibrate([5])
              router.replace('/transactions')
            }}
            className="h-10 w-10 rounded-full flex items-center justify-center text-gray-800 dark:text-gray-200 active:scale-95 transition-transform"
          >
            <ChevronLeft size={22} />
          </button>

          <div className="text-center">
            <h1 className="text-[18px] font-bold text-gray-900 dark:text-white">
              {isTransfer
                ? 'Transferência'
                : isNew
                  ? `Nova ${isIncome ? 'receita' : 'despesa'}`
                  : `Editar ${isIncome ? 'receita' : 'despesa'}`}
            </h1>
            {hasSeries && (
              <span className="mt-1 inline-flex items-center rounded-full bg-gray-100 dark:bg-slate-800 px-2.5 py-1 text-[10px] font-semibold text-gray-500 dark:text-gray-400">
                {seriesKind === 'installments'
                  ? `Parcela ${parcelaLabel || ''}`
                  : `Recorrência ${tx?.installment_index || ''}`}
              </span>
            )}
          </div>

          <div className="w-10 flex justify-end">
            {!isNew && (
              <button
                type="button"
                aria-label="Excluir movimentação"
                onClick={() => {
                  vibrate([10])
                  setShowDeleteModal(true)
                }}
                className="h-10 w-10 rounded-full flex items-center justify-center text-red-500 active:scale-95 transition-transform"
              >
                <Trash2 size={19} />
              </button>
            )}
          </div>
        </div>
      </div>

      {isTransfer && (
        <div className="mx-5 mb-3 rounded-[18px] border border-blue-200/70 bg-blue-50/80 px-4 py-3 dark:border-blue-900/50 dark:bg-blue-500/10">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[13px] bg-blue-100 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
              <ArrowRightLeft size={17} />
            </div>
            <div className="min-w-0">
              <p className="text-[12px] font-bold text-blue-800 dark:text-blue-300">
                Movimento de transferência
              </p>
              <p className="mt-0.5 text-[10px] leading-4 text-blue-700/70 dark:text-blue-300/60">
                Este registro faz parte de uma transferência entre contas. Ele não é uma despesa nem uma receita e permanece ligado ao outro lado do movimento.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* FORMULÁRIO COMPLETO */}
      <div className="px-4 pt-3 space-y-3 animate-in fade-in slide-in-from-bottom-4 duration-300">
        {/* HERO VALOR */}
        <section className="rounded-[30px] bg-white dark:bg-slate-900 border border-black/5 dark:border-white/10 px-5 pt-5 pb-6 shadow-[0_6px_24px_rgba(15,23,42,0.04)] dark:shadow-none">
          <div className="flex items-center justify-between mb-4">
            <span className="text-[12px] font-semibold text-gray-400 dark:text-gray-500">
              Valor
            </span>

            <div
              className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-semibold ${
                isIncome
                  ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400'
                  : 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400'
              }`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-current" />
              {isIncome ? 'Entrada' : 'Saída'}
            </div>
          </div>

          <div className="flex items-end justify-center gap-2">
            <span className={`text-[20px] font-medium mb-2 ${isIncome ? 'text-emerald-400' : 'text-rose-300'}`}>
              R$
            </span>
            <input
              type="text"
              inputMode="numeric"
              value={amountInput}
              onChange={handleAmountChange}
              placeholder="0,00"
              autoFocus={isNew}
              className={`bg-transparent outline-none text-center text-[44px] leading-none font-bold tracking-tight w-full max-w-[220px] placeholder:text-gray-300 dark:placeholder:text-slate-700 ${colorClass}`}
            />
          </div>
        </section>

        {/* ESSENCIAIS */}
        <section className="rounded-[22px] bg-white dark:bg-slate-900 border border-black/5 dark:border-white/10 overflow-hidden">
          <div className="px-5 pt-4 pb-2">
            <h2 className="text-[13px] font-semibold text-gray-400 dark:text-gray-500">Essenciais</h2>
          </div>

          <div
            className={`px-5 py-4 ${
              !creditCardId && !isPaid
                ? isIncome
                  ? 'bg-emerald-50/35 dark:bg-emerald-500/[0.03]'
                  : 'bg-amber-50/40 dark:bg-amber-500/[0.03]'
                : ''
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                    !creditCardId && !isPaid
                      ? isIncome
                        ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400'
                        : 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400'
                      : isIncome
                        ? 'bg-emerald-50 text-emerald-500 dark:bg-emerald-500/10 dark:text-emerald-400'
                        : 'bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-400'
                  }`}
                >
                  {!creditCardId && !isPaid ? (
                    <Clock size={18} />
                  ) : (
                    <Check size={18} />
                  )}
                </div>

                <div className="min-w-0">
                  <p
                    className={`text-[15px] font-semibold ${
                      !creditCardId && !isPaid
                        ? isIncome
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                        : 'text-gray-900 dark:text-white'
                    }`}
                  >
                    {settlementTitle}
                  </p>
                  <p className="mt-0.5 text-[12px] leading-4 text-gray-400 dark:text-gray-500">
                    {settlementDescription}
                  </p>
                </div>
              </div>

              {!creditCardId && (
                <button
                  type="button"
                  aria-label={
                    isPaid
                      ? 'Marcar como pendente'
                      : isIncome
                        ? 'Marcar como recebido'
                        : 'Marcar como pago'
                  }
                  onClick={() => {
                    vibrate([5])
                    setIsPaid(!isPaid)
                  }}
                  className={`relative h-8 w-14 shrink-0 rounded-full shadow-inner transition-all duration-300 active:scale-95 ${toggleBgClass}`}
                >
                  <div
                    className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-300 ${toggleTracks}`}
                  />
                </button>
              )}
            </div>

            {!creditCardId && !isPaid && isIncome && (
              <button
                type="button"
                onClick={() => {
                  vibrate([5])
                  router.push('/debts/new')
                }}
                className="mt-3 w-full rounded-[13px] border border-emerald-200/80 bg-white/80 px-3 py-2 text-left text-[11px] font-semibold text-emerald-700 transition-colors active:bg-emerald-50 dark:border-emerald-500/15 dark:bg-slate-900/60 dark:text-emerald-400"
              >
                É fiado ou aceita pagamento parcial? Use “Quem me deve”.
              </button>
            )}
          </div>

          <div className="mx-5 border-t border-black/5 dark:border-white/10" />

          <div className="px-5 py-4 flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400 dark:text-slate-500 shrink-0">
              <Edit3 size={17} />
            </div>
            <div className="flex-1">
              <label className="block text-[12px] font-medium text-gray-400 dark:text-gray-500 mb-1">Descrição</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={selectedCat ? selectedCat.name : 'Nome da transação'}
                className="w-full bg-transparent outline-none text-[16px] font-semibold text-gray-900 dark:text-white placeholder:text-gray-300 dark:placeholder:text-slate-600"
              />
            </div>
          </div>

          <div className="mx-5 border-t border-black/5 dark:border-white/10" />

          <div className="px-5 py-4 flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400 dark:text-slate-500 shrink-0">
              <Calendar size={17} />
            </div>
            <div className="flex-1">
              <label className="block text-[12px] font-medium text-gray-400 dark:text-gray-500 mb-1">Data</label>
              <button
                type="button"
                onClick={() => { vibrate([5]); setShowDatePicker(true) }}
                className="flex w-full items-center justify-between gap-3 text-left active:scale-[0.99]"
              >
                <span className="text-[15px] font-semibold text-gray-900 dark:text-white">{formatDateLabel(date)}</span>
                <ChevronRight size={17} className="text-gray-300 dark:text-slate-600" />
              </button>
            </div>
          </div>
        </section>

        {/* VÍNCULOS */}
        <section className="rounded-[22px] bg-white dark:bg-slate-900 border border-black/5 dark:border-white/10 overflow-hidden">
          <div className="px-5 pt-4 pb-2">
            <h2 className="text-[13px] font-semibold text-gray-400 dark:text-gray-500">Vínculos</h2>
          </div>

          <button
            onClick={() => {
              vibrate([5])
              setShowCatModal(true)
            }}
            className="w-full px-5 py-4 flex items-center justify-between active:scale-[0.995] transition-transform"
          >
            <div className="flex items-center gap-3 min-w-0">
              {selectedCat ? (() => {
                const IconComp = getDynamicIcon(selectedCat.icon)
                return (
                  <div
                    className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: `${selectedCat.color}20`, color: selectedCat.color }}
                  >
                    <IconComp size={17} />
                  </div>
                )
              })() : (
                <div className="w-10 h-10 rounded-2xl bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400 dark:text-slate-500 shrink-0">
                  <Tag size={17} />
                </div>
              )}

              <div className="text-left min-w-0">
                <p className="text-[12px] font-medium text-gray-400 dark:text-gray-500">Categoria</p>
                <p className={`text-[15px] font-semibold truncate ${selectedCat ? 'text-gray-900 dark:text-white' : 'text-gray-400'}`}>
                  {selectedCat ? selectedCat.name : 'Selecionar'}
                </p>
              </div>
            </div>
            <ChevronRight size={18} className="text-gray-300 dark:text-slate-600" />
          </button>

          {!creditCardId && <div className="mx-5 border-t border-black/5 dark:border-white/10" />}

          {!creditCardId && (
            <button
              onClick={() => {
                vibrate([5])
                setShowAccModal(true)
              }}
              className="w-full px-5 py-4 flex items-center justify-between active:scale-[0.995] transition-transform"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400 dark:text-slate-500 shrink-0">
                  <Wallet size={17} />
                </div>
                <div className="text-left min-w-0">
                  <p className="text-[12px] font-medium text-gray-400 dark:text-gray-500">
                    {isPaid ? 'Conta' : 'Conta prevista (opcional)'}
                  </p>
                  <p className={`text-[15px] font-semibold truncate ${selectedAcc ? 'text-gray-900 dark:text-white' : 'text-gray-400'}`}>
                    {selectedAcc ? selectedAcc.name : isPaid ? 'Selecionar' : 'Opcional'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {selectedAcc && <BankLogo color={selectedAcc.color} name={selectedAcc.name} size="sm" />}
                <ChevronRight size={18} className="text-gray-300 dark:text-slate-600" />
              </div>
            </button>
          )}

          {!isIncome && (creditCards || []).length > 0 && (
            <>
              <div className="mx-5 border-t border-black/5 dark:border-white/10" />
              <button
                onClick={() => {
                  vibrate([5])
                  setShowCardModal(true)
                }}
                className="w-full px-5 py-4 flex items-center justify-between active:scale-[0.995] transition-transform"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${selectedCard ? 'text-white' : 'bg-gray-100 dark:bg-slate-800 text-gray-400 dark:text-slate-500'}`}
                    style={selectedCard ? { backgroundColor: selectedCard.color || '#f97316' } : {}}
                  >
                    <CreditCard size={17} />
                  </div>

                  <div className="text-left min-w-0">
                    <p className="text-[12px] font-medium text-gray-400 dark:text-gray-500">Cartão de crédito</p>
                    <p className={`text-[15px] font-semibold truncate ${selectedCard ? 'text-gray-900 dark:text-white' : 'text-gray-400'}`}>
                      {selectedCard ? selectedCard.name : 'Nenhum'}
                    </p>
                  </div>
                </div>

                {selectedCard ? (
                  <div
                    onClick={(e) => {
                      e.stopPropagation()
                      vibrate([10])
                      setCreditCardId('')
                    }}
                    className="h-8 w-8 rounded-full bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400 hover:text-red-500"
                  >
                    <X size={14} />
                  </div>
                ) : (
                  <ChevronRight size={18} className="text-gray-300 dark:text-slate-600" />
                )}
              </button>
            </>
          )}

          {(contacts || []).length > 0 && (
            <>
              <div className="mx-5 border-t border-black/5 dark:border-white/10" />
              <button
                onClick={() => {
                  vibrate([5])
                  setShowContactModal(true)
                }}
                className="w-full px-5 py-4 flex items-center justify-between active:scale-[0.995] transition-transform"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400 dark:text-slate-500 shrink-0">
                    <Users size={17} />
                  </div>
                  <div className="text-left min-w-0">
                    <p className="text-[12px] font-medium text-gray-400 dark:text-gray-500">Fornecedor / cliente</p>
                    <p className={`text-[15px] font-semibold truncate ${selectedContact ? 'text-gray-900 dark:text-white' : 'text-gray-400'}`}>
                      {selectedContact ? selectedContact.name : 'Nenhum'}
                    </p>
                  </div>
                </div>

                {selectedContact ? (
                  <div
                    onClick={(e) => {
                      e.stopPropagation()
                      vibrate([10])
                      setContactId('')
                    }}
                    className="h-8 w-8 rounded-full bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400 hover:text-red-500"
                  >
                    <X size={14} />
                  </div>
                ) : (
                  <ChevronRight size={18} className="text-gray-300 dark:text-slate-600" />
                )}
              </button>
            </>
          )}

          <div className="mx-5 border-t border-black/5 dark:border-white/10" />

          {uploading ? (
            <div className="px-5 py-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-teal-50 dark:bg-teal-500/10 flex items-center justify-center text-teal-600 dark:text-teal-400">
                <Loader2 size={17} className="animate-spin" />
              </div>
              <div>
                <p className="text-[15px] font-semibold text-gray-900 dark:text-white">Enviando comprovante</p>
                <p className="text-[12px] text-gray-400 dark:text-gray-500">Aguarde um instante</p>
              </div>
            </div>
          ) : receiptUrl ? (
            <div className="px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {receiptPreview ? (
                  <div className="w-12 h-12 rounded-2xl overflow-hidden bg-gray-100 dark:bg-slate-800 border border-black/5 dark:border-white/10 shrink-0">
                    <img src={receiptPreview} alt="Comprovante" className="w-full h-full object-cover" />
                  </div>
                ) : (
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${receiptType === 'pdf' ? 'bg-red-50 text-red-500 dark:bg-red-500/10 dark:text-red-400' : 'bg-blue-50 text-blue-500 dark:bg-blue-500/10 dark:text-blue-400'}`}>
                    {receiptType === 'pdf' ? <Paperclip size={18} /> : <ImageIcon size={18} />}
                  </div>
                )}

                <div className="min-w-0">
                  <p className="text-[12px] font-medium text-gray-400 dark:text-gray-500">Comprovante</p>
                  <p className="text-[15px] font-semibold text-gray-900 dark:text-white truncate">
                    {receiptName || 'Comprovante anexado'}
                  </p>
                </div>
              </div>

              <button
                onClick={() => {
                  vibrate([10])
                  handleRemoveReceipt()
                }}
                className="h-9 w-9 rounded-full bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400 hover:text-red-500 active:scale-95 transition-all shrink-0"
              >
                <Trash2 size={15} />
              </button>
            </div>
          ) : (
            <button
              onClick={() => {
                vibrate([5])
                setShowReceiptModal(true)
              }}
              className="w-full px-5 py-4 flex items-center gap-3 text-left active:scale-[0.995] transition-transform"
            >
              <div className="w-10 h-10 rounded-2xl bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400 dark:text-slate-500 shrink-0">
                <Camera size={17} />
              </div>
              <div>
                <p className="text-[15px] font-semibold text-gray-900 dark:text-white">Anexar comprovante</p>
                <p className="text-[12px] text-gray-400 dark:text-gray-500">Imagem, câmera ou PDF</p>
              </div>
            </button>
          )}
        </section>

        {isPaid && (
          <section
            data-testid="settlement-receipt-card"
            className="rounded-[24px] border border-[#0F766E]/15 bg-[#0F766E]/[0.04] px-5 py-4 dark:border-[#50C9A0]/20 dark:bg-[#50C9A0]/[0.06]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12px] font-semibold text-[#0F766E] dark:text-[#50C9A0]">
                  Comprovante de baixa financeira
                </p>
                <p className="mt-0.5 text-[11px] leading-4 text-gray-600 dark:text-gray-300">
                  Gerado automaticamente a partir do registro baixado (distinto de anexo documental por upload).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const amtNum = Number(String(amountInput || '0').replace(/\./g, '').replace(',', '.')) || 0
                  const lines = [
                    'DFL FINANCE — COMPROVANTE DE BAIXA FINANCEIRA',
                    '--------------------------------------------',
                    `ID do registro: ${id || '—'}`,
                    `Contexto: ${effectiveContext === 'dfl' ? 'Empresa' : 'Pessoal'}`,
                    `Tipo: ${txType === 'income' ? 'Receita' : txType === 'transfer' ? 'Transferência' : 'Despesa'}`,
                    `Descrição: ${description || '—'}`,
                    `Valor: R$ ${amtNum.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                    `Data: ${date || '—'}`,
                    `Situação: Baixado / Realizado`,
                    `Anexo documental: ${receiptUrl ? 'Sim' : 'Não'}`,
                    `Emitido em: ${new Date().toLocaleString('pt-BR')}`,
                    '',
                    'Observação: comprovante informativo local, não substitui recibo bancário ou nota fiscal.',
                  ].join('\n')
                  const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' })
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement('a')
                  a.href = url
                  a.download = `comprovante-baixa-${String(id || 'registro').slice(0, 8)}.txt`
                  a.click()
                  setTimeout(() => URL.revokeObjectURL(url), 1000)
                }}
                className="shrink-0 rounded-xl bg-[#0F766E] px-3 py-2 text-[11px] font-semibold text-white active:scale-95 dark:bg-[#50C9A0] dark:text-[#0E151B]"
              >
                Baixar .txt
              </button>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-[#0F766E]/10 pt-2.5 text-[10px] dark:border-[#50C9A0]/15">
              <div><dt className="text-gray-400">Registro</dt><dd className="font-mono font-semibold text-gray-700 dark:text-gray-200">{String(id || '—').slice(0, 8)}</dd></div>
              <div><dt className="text-gray-400">Contexto</dt><dd className="font-semibold text-gray-700 dark:text-gray-200">{effectiveContext === 'dfl' ? 'Empresa' : 'Pessoal'}</dd></div>
              <div><dt className="text-gray-400">Situação</dt><dd className="font-semibold text-[#0F766E] dark:text-[#50C9A0]">Baixado / Realizado</dd></div>
              <div><dt className="text-gray-400">Anexo</dt><dd className="font-semibold text-gray-700 dark:text-gray-200">{receiptUrl ? 'Vinculado' : 'Sem anexo'}</dd></div>
            </dl>
          </section>
        )}

        {/* AVANÇADO */}
        <section className="space-y-3">
          <button
            onClick={() => {
              vibrate([5])
              setShowDetails(!showDetails)
            }}
            className="mx-auto flex items-center justify-center gap-1.5 rounded-full bg-white dark:bg-slate-900 border border-black/5 dark:border-white/10 px-5 py-3 text-[13px] font-semibold text-gray-600 dark:text-gray-300 active:scale-95 transition-transform"
          >
            {showDetails ? 'Ocultar opções avançadas' : 'Mais opções'}
            {showDetails ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          <div className={`overflow-hidden transition-all duration-300 ease-in-out ${showDetails ? 'max-h-[1200px] opacity-100' : 'max-h-0 opacity-0'}`}>
            <div className="rounded-[22px] bg-white dark:bg-slate-900 border border-black/5 dark:border-white/10 overflow-hidden">
              <div className="px-5 pt-4 pb-2">
                <h2 className="text-[13px] font-semibold text-gray-400 dark:text-gray-500">Opções avançadas</h2>
              </div>

              <div className="px-5 py-4 flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400 dark:text-slate-500 shrink-0 mt-0.5">
                  <FileText size={17} />
                </div>
                <div className="flex-1">
                  <label className="block text-[12px] font-medium text-gray-400 dark:text-gray-500 mb-1">Observações</label>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Observações adicionais..."
                    rows={3}
                    className="w-full bg-transparent outline-none text-[15px] font-medium text-gray-900 dark:text-white placeholder:text-gray-400 resize-none"
                  />
                </div>
              </div>

              <div className="mx-5 border-t border-black/5 dark:border-white/10" />

              <button
                onClick={() => {
                  vibrate([5])
                  setShowTagModal(true)
                }}
                className="w-full px-5 py-4 flex items-center justify-between active:scale-[0.995] transition-transform"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400 dark:text-slate-500 shrink-0">
                    <Tag size={17} />
                  </div>
                  <div className="text-left">
                    <p className="text-[12px] font-medium text-gray-400 dark:text-gray-500">Tags</p>
                    <p className={`text-[15px] font-semibold ${selectedTags.length > 0 ? 'text-gray-900 dark:text-white' : 'text-gray-400'}`}>
                      {selectedTags.length > 0 ? `${selectedTags.length} selecionada(s)` : 'Nenhuma tag'}
                    </p>
                  </div>
                </div>
                <ChevronRight size={18} className="text-gray-300 dark:text-slate-600" />
              </button>

              {!isIncome && (
                <>
                  <div className="mx-5 border-t border-black/5 dark:border-white/10" />
                  <div className="px-5 py-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-orange-50 text-orange-500 dark:bg-orange-500/10 dark:text-orange-400 flex items-center justify-center shrink-0">
                        <RefreshCw size={17} />
                      </div>
                      <div>
                        <p className="text-[15px] font-semibold text-gray-900 dark:text-white">Reembolsável</p>
                        <p className="text-[12px] text-gray-400 dark:text-gray-500">Gasto será devolvido por PF/PJ</p>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        vibrate([5])
                        setIsReimbursable(!isReimbursable)
                      }}
                      className={`w-14 h-8 rounded-full relative transition-all duration-300 shadow-inner ${isReimbursable ? 'bg-orange-500' : 'bg-gray-200 dark:bg-slate-700'}`}
                    >
                      <div className={`absolute top-1 w-6 h-6 bg-white rounded-full transition-transform duration-300 shadow-sm ${isReimbursable ? 'translate-x-7' : 'translate-x-1'}`} />
                    </button>
                  </div>

                  <div className="mx-5 border-t border-black/5 dark:border-white/10" />
                  <div className="px-5 py-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-500 dark:bg-blue-500/10 dark:text-blue-400 flex items-center justify-center shrink-0">
                        <ArrowRightLeft size={17} />
                      </div>
                      <div>
                        <p className="text-[15px] font-semibold text-gray-900 dark:text-white">Estorno / devolução</p>
                        <p className="text-[12px] text-gray-400 dark:text-gray-500">Marcar no extrato</p>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        vibrate([5])
                        setIsRefund(!isRefund)
                      }}
                      className={`w-14 h-8 rounded-full relative transition-all duration-300 shadow-inner ${isRefund ? 'bg-blue-500' : 'bg-gray-200 dark:bg-slate-700'}`}
                    >
                      <div className={`absolute top-1 w-6 h-6 bg-white rounded-full transition-transform duration-300 shadow-sm ${isRefund ? 'translate-x-7' : 'translate-x-1'}`} />
                    </button>
                  </div>

                  <div className="mx-5 border-t border-black/5 dark:border-white/10" />
                  <button
                    onClick={() => {
                      vibrate([5])
                      setShowFinancingModal(true)
                    }}
                    className="w-full px-5 py-4 flex items-center justify-between active:scale-[0.995] transition-transform"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-purple-50 text-purple-500 dark:bg-purple-500/10 dark:text-purple-400 flex items-center justify-center shrink-0">
                        <Building size={17} />
                      </div>
                      <div className="text-left">
                        <p className="text-[12px] font-medium text-gray-400 dark:text-gray-500">Financiamento</p>
                        <p className={`text-[15px] font-semibold ${financingId ? 'text-gray-900 dark:text-white' : 'text-gray-400'}`}>
                          {financingId ? 'Vinculado' : 'Nenhum'}
                        </p>
                      </div>
                    </div>

                    {financingId ? (
                      <div
                        onClick={(e) => {
                          e.stopPropagation()
                          vibrate([10])
                          setFinancingId(null)
                        }}
                        className="h-8 w-8 rounded-full bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400 hover:text-red-500"
                      >
                        <X size={14} />
                      </div>
                    ) : (
                      <ChevronRight size={18} className="text-gray-300 dark:text-slate-600" />
                    )}
                  </button>

                  <div className="mx-5 border-t border-black/5 dark:border-white/10" />
                  <button
                    onClick={() => {
                      vibrate([5])
                      setShowLoanModal(true)
                    }}
                    className="w-full px-5 py-4 flex items-center justify-between active:scale-[0.995] transition-transform"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-500 dark:bg-amber-500/10 dark:text-amber-400 flex items-center justify-center shrink-0">
                        <HandCoins size={17} />
                      </div>
                      <div className="text-left">
                        <p className="text-[12px] font-medium text-gray-400 dark:text-gray-500">Empréstimo</p>
                        <p className={`text-[15px] font-semibold ${loanId ? 'text-gray-900 dark:text-white' : 'text-gray-400'}`}>
                          {loanId ? 'Vinculado' : 'Nenhum'}
                        </p>
                      </div>
                    </div>

                    {loanId ? (
                      <div
                        onClick={(e) => {
                          e.stopPropagation()
                          vibrate([10])
                          setLoanId(null)
                        }}
                        className="h-8 w-8 rounded-full bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400 hover:text-red-500"
                      >
                        <X size={14} />
                      </div>
                    ) : (
                      <ChevronRight size={18} className="text-gray-300 dark:text-slate-600" />
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* FAB DE SALVAR */}
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 w-full max-w-[96px] flex justify-center z-40 pointer-events-none">
        <button
          onClick={() => {
            vibrate([10, 50])
            if (
              !isNew &&
              hasSeries
            ) {
              setShowEditScopeModal(
                true
              )
            } else {
              handleSave(
                'single'
              )
            }
          }}
          disabled={saving || saved || uploading}
          aria-busy={saving}
          aria-label={saving?'Salvando alterações':'Salvar alterações'}
          className={`w-[70px] h-[70px] rounded-full flex items-center justify-center text-white pointer-events-auto transition-all duration-300 shadow-[0_10px_30px_rgba(15,118,110,0.28)] ${
            saved
              ? 'bg-emerald-500'
              : isIncome?'bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98]':'bg-rose-600 hover:bg-rose-700 active:scale-[0.98]'
          }`}
        >
          {saving ? (
            <Loader2 className="animate-spin" size={30} />
          ) : (
            <Check size={32} className={saved ? 'animate-in zoom-in duration-300' : ''} />
          )}
        </button>
      </div>

      {/* ESCOPO DE EDIÇÃO DA SÉRIE */}
      {showEditScopeModal && (
        <div
          className="fixed inset-0 z-[620] flex items-end justify-center"
          onClick={() =>
            setShowEditScopeModal(
              false
            )
          }
        >
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />

          <div
            className="relative w-full max-w-lg rounded-t-[24px] bg-white p-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] dark:bg-slate-800"
            onClick={(event) =>
              event.stopPropagation()
            }
          >
            <div className="mx-auto mb-6 h-1.5 w-12 rounded-full bg-gray-200 dark:bg-slate-700" />

            <div className="mb-5 flex items-center justify-between">
              <div>
                <h3 className="text-[20px] font-bold text-gray-900 dark:text-gray-100">
                  Atualizar série
                </h3>
                <p className="mt-1 text-[12px] text-gray-500 dark:text-gray-400">
                  Escolha até onde aplicar as alterações.
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  setShowEditScopeModal(
                    false
                  )
                }
                className="rounded-full bg-gray-100 p-2.5 text-gray-400 active:scale-95 dark:bg-slate-700"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setShowEditScopeModal(
                    false
                  )
                  handleSave('single')
                }}
                className="w-full rounded-[20px] bg-gray-50 p-4 text-left active:scale-[0.98] dark:bg-slate-700/50"
              >
                <p className="text-[14px] font-bold text-gray-900 dark:text-gray-100">
                  Apenas esta ocorrência
                </p>
                <p className="mt-1 text-[11px] leading-4 text-gray-500 dark:text-gray-400">
                  Altera somente o lançamento aberto.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowEditScopeModal(
                    false
                  )
                  handleSave('future')
                }}
                className="w-full rounded-[20px] bg-amber-50 p-4 text-left active:scale-[0.98] dark:bg-amber-500/10"
              >
                <p className="text-[14px] font-bold text-amber-700 dark:text-amber-300">
                  Esta e as próximas
                </p>
                <p className="mt-1 text-[11px] leading-4 text-amber-700/70 dark:text-amber-300/70">
                  Atualiza esta ocorrência e propaga os novos dados às próximas que ainda não foram realizadas.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowEditScopeModal(
                    false
                  )
                  handleSave('all')
                }}
                className="w-full rounded-[20px] bg-teal-50 p-4 text-left active:scale-[0.98] dark:bg-teal-500/10"
              >
                <p className="text-[14px] font-bold text-teal-700 dark:text-teal-300">
                  Toda a série
                </p>
                <p className="mt-1 text-[11px] leading-4 text-teal-700/70 dark:text-teal-300/70">
                  Atualiza as ocorrências pendentes da série. Lançamentos já realizados permanecem intactos no histórico.
                </p>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE DELETE */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-[600] flex items-end justify-center" onClick={() => setShowDeleteModal(false)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity" />
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-bottom-8 duration-300" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold text-[20px] text-gray-800 dark:text-gray-100">
                {tx?.goal_id ? 'Movimentação vinculada' : hasSeries ? 'Excluir série' : 'Excluir movimentação'}
              </h3>
              <button type="button" aria-label="Fechar" onClick={() => setShowDeleteModal(false)} className="text-gray-400 bg-gray-100 dark:bg-slate-700 p-2.5 rounded-full active:scale-95"><X size={20} /></button>
            </div>
            {tx?.goal_id ? (
              <div className="space-y-4 pb-6">
                <p className="text-[14px] font-medium text-gray-600 dark:text-gray-300 leading-relaxed">
                  Esta movimentação faz parte de uma meta financeira e <strong>não pode ser excluída diretamente pelo extrato</strong>.
                </p>
                <div className="rounded-[18px] border border-[#0F766E]/20 bg-[#0F766E]/5 p-4 dark:border-[#50C9A0]/25 dark:bg-[#50C9A0]/10">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#0F766E] dark:text-[#50C9A0]">Meta vinculada</p>
                  <p className="mt-1 text-[15px] font-semibold text-gray-900 dark:text-gray-100">
                    {linkedGoalName || 'Meta financeira'}
                  </p>
                  <p className="mt-0.5 text-[12px] font-medium text-gray-600 dark:text-gray-300">
                    {tx?.type === 'income' ? 'Contribuição' : 'Retirada'} virtual de R$ {Number(tx?.amount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
                <p className="text-[12px] leading-relaxed text-gray-500 dark:text-gray-400">
                  Para ajustar esta reserva mantendo o histórico e os valores consistentes, acesse a própria meta.
                </p>
                <div className="flex flex-col gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowDeleteModal(false)
                      router.push(`/goals/details?id=${encodeURIComponent(String(tx.goal_id))}`)
                    }}
                    className="w-full min-h-12 px-4 rounded-[18px] bg-[#131C24] text-white font-semibold text-[15px] active:scale-[0.98] dark:bg-[#50C9A0] dark:text-[#0E151B]"
                  >
                    Gerenciar meta
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDeleteModal(false)}
                    className="w-full min-h-11 px-4 rounded-[18px] bg-gray-100 text-gray-700 font-semibold text-[14px] active:scale-[0.98] dark:bg-slate-700 dark:text-gray-200"
                  >
                    Voltar à movimentação
                  </button>
                </div>
              </div>
            ) : (
            <>
            <p className="text-[14px] font-medium text-gray-500 dark:text-gray-400 mb-6 leading-relaxed">
              {!hasSeries ? (
                <>Excluir <strong>{tx?.description || 'esta movimentação'}</strong> (R$ {Number(tx?.amount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})? Esta ação é permanente; o saldo e os vínculos serão recalculados imediatamente.</>
              ) : seriesKind === 'installments' ? (
                <>
                  Esta transação faz parte de um parcelamento de <strong>{tx?.total_installments}</strong> parcelas. Como deseja prosseguir?
                </>
              ) : (
                <>
                  Esta transação faz parte de uma série recorrente. Como deseja prosseguir?
                </>
              )}
            </p>
            {!hasSeries ? (
              <div className="flex gap-3 pb-6">
                <button type="button" onClick={() => setShowDeleteModal(false)} className="flex-1 min-h-12 px-4 bg-gray-100 dark:bg-slate-700 text-gray-700 dark:text-gray-200 rounded-[18px] font-semibold text-[15px] active:scale-[0.98]">
                  Cancelar
                </button>
                <button type="button" onClick={() => { vibrate([10, 40]); confirmDelete('single'); }} className="flex-1 min-h-12 px-4 bg-red-600 text-white rounded-[18px] font-semibold text-[15px] active:scale-[0.98]">
                  Confirmar exclusão
                </button>
              </div>
            ) : (
              <div className="space-y-3 pb-6">
                <button type="button" onClick={() => { vibrate([10]); confirmDelete('single'); }} className="w-full p-4 bg-gray-50 dark:bg-slate-700/50 rounded-[20px] text-left hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors active:scale-[0.98]">
                  <p className="font-bold text-[15px] text-gray-800 dark:text-gray-200">Apenas esta ocorrência</p>
                  <p className="text-[12px] font-medium text-gray-500 mt-0.5">As demais ocorrências continuam existindo.</p>
                </button>
                <button type="button" onClick={() => { vibrate([10]); confirmDelete('future'); }} className="w-full p-4 bg-orange-50 dark:bg-orange-900/20 rounded-[20px] text-left hover:bg-orange-100 dark:hover:bg-orange-900/30 transition-colors active:scale-[0.98]">
                  <p className="font-bold text-[15px] text-orange-600 dark:text-orange-400">Esta e as próximas</p>
                  <p className="text-[12px] font-medium text-orange-600/70 dark:text-orange-400/70 mt-0.5">Exclui esta ocorrência e as seguintes da série.</p>
                </button>
                <button type="button" onClick={() => { vibrate([10, 50]); confirmDelete('all'); }} className="w-full p-4 bg-red-50 dark:bg-red-900/20 rounded-[20px] text-left hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors active:scale-[0.98]">
                  <p className="font-bold text-[15px] text-red-600 dark:text-red-400">Toda a série</p>
                  <p className="text-[12px] font-medium text-red-600/70 dark:text-red-400/70 mt-0.5">Exclui todas as ocorrências desta série.</p>
                </button>
              </div>
            )}
            </>
            )}
          </div>
        </div>
      )}

      {/* MODAIS (mantidos com lógica intacta) */}
      {showReceiptModal && (
        <ReceiptModal
          isOpen={showReceiptModal}
          onClose={() => setShowReceiptModal(false)}
          onCamera={() => setShowCamera(true)}
          onFileSelect={uploadFile}
        />
      )}
      {showCamera && <CameraCapture isOpen={showCamera} onClose={() => setShowCamera(false)} onCapture={handleCameraCapture} />}
      <DatePickerSheet
        isOpen={showDatePicker}
        value={date}
        onChange={handleDateChange}
        onClose={() => setShowDatePicker(false)}
        title="Data da transação"
      />
      {showFinancingModal && <ModalFinancing isOpen={showFinancingModal} onClose={() => setShowFinancingModal(false)} onSave={(id) => setFinancingId(id)} />}
      {showLoanModal && <ModalEmprestimo isOpen={showLoanModal} onClose={() => setShowLoanModal(false)} onSave={(id) => setLoanId(id)} />}

      {/* Modal Categorias */}
      {showCatModal && (
        <div className="fixed inset-0 z-[600] flex items-end justify-center" onClick={() => setShowCatModal(false)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity" />
          <div className="relative flex max-h-[82dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[24px] bg-white shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-bottom-8 duration-300 dark:bg-slate-800" onClick={(e) => e.stopPropagation()}>
            <div className="shrink-0 px-6 pt-3">
              <div className="app-sheet-handle" />
              <div className="flex items-center justify-between gap-3 pb-4 pt-1">
                <div>
                  <h3 className="font-bold text-[20px] text-gray-800 dark:text-gray-100">Categorias</h3>
                  <p className="mt-0.5 text-[11px] font-medium text-gray-400">
                    {txType === 'income' ? 'Categorias de receita' : 'Categorias de despesa'}
                  </p>
                </div>
                <button type="button" aria-label="Fechar categorias" onClick={() => setShowCatModal(false)} className="text-gray-400 bg-gray-100 dark:bg-slate-700 p-2.5 rounded-full active:scale-95"><X size={20} /></button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-1 custom-scrollbar">
              <div className="space-y-2">
              {categories.map((cat) => {
                const IconComp = getDynamicIcon(cat.icon)
                const subCount = subcategories[cat.id]?.length || 0
                const isActive = cat.id === categoryId
                return (
                  <button key={cat.id} onClick={() => { vibrate([5]); setCategoryId(cat.id); setSelectedParentCat(cat); subCount > 0 ? setShowSubCatModal(true) : setShowCatModal(false); }} className={`w-full p-4 flex items-center gap-4 rounded-[20px] transition-transform active:scale-[0.98] ${isActive ? 'bg-teal-50 dark:bg-teal-900/30 border border-teal-100 dark:border-teal-800/50' : 'bg-gray-50 dark:bg-slate-700/40 border border-transparent'}`}>
                    <div className="w-12 h-12 rounded-[16px] flex items-center justify-center shadow-sm" style={{ backgroundColor: `${cat.color}20`, color: cat.color }}><IconComp size={22} /></div>
                    <span className={`flex-1 text-left text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>{cat.name}</span>
                    {subCount > 0 && <span className="text-[12px] text-gray-400 font-bold mr-2">{subCount}</span>}
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                    {subCount > 0 && <ChevronRight size={18} className="text-gray-300" />}
                  </button>
                )
              })}
              {categories.length === 0 && (
                <div className="py-10 text-center">
                  <Tag size={26} className="mx-auto mb-3 text-gray-300 dark:text-slate-600" />
                  <p className="text-[14px] font-semibold text-gray-600 dark:text-gray-300">Nenhuma categoria compatível.</p>
                </div>
              )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Subcategorias */}
      {showSubCatModal && selectedParentCat && (
        <div className="fixed inset-0 z-[610] flex items-end justify-center" onClick={() => setShowSubCatModal(false)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity" />
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-right-8 duration-300 max-h-[82dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center gap-3 mb-6 sticky top-0 bg-white dark:bg-slate-800 py-2 z-10">
              <button onClick={() => { vibrate([5]); setShowSubCatModal(false); }} className="p-2 -ml-2 bg-gray-100 dark:bg-slate-700 rounded-full active:scale-95"><ChevronLeft size={20} /></button>
              <div>
                <h3 className="font-bold text-[20px] text-gray-800 dark:text-gray-100">Subcategorias</h3>
                <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest">{selectedParentCat.name}</p>
              </div>
            </div>
            <div className="space-y-2 pb-6">
              {(subcategories[selectedParentCat.id] || [])
                .filter(
                  (sub: any) =>
                    sub.type ===
                      (txType === 'income'
                        ? 'income'
                        : 'expense') &&
                    sub.context ===
                      (tx?.context ||
                        effectiveContext)
                )
                .map((sub: any) => {
                const SubIcon = getDynamicIcon(sub.icon)
                const isActive = sub.id === categoryId
                return (
                  <button key={sub.id} onClick={() => { vibrate([5]); setCategoryId(sub.id); setShowSubCatModal(false); setShowCatModal(false); }} className={`w-full p-4 flex items-center gap-4 rounded-[20px] transition-transform active:scale-[0.98] ${isActive ? 'bg-teal-50 dark:bg-teal-900/30 border border-teal-100 dark:border-teal-800/50' : 'bg-gray-50 dark:bg-slate-700/40 border border-transparent hover:bg-gray-100'}`}>
                    <div className="w-12 h-12 rounded-[16px] flex items-center justify-center shadow-sm" style={{ backgroundColor: `${sub.color}20`, color: sub.color }}><SubIcon size={22} /></div>
                    <span className={`flex-1 text-left text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>{sub.name}</span>
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                  </button>
                )
              })}
              <button onClick={() => { vibrate([5]); setShowSubCatModal(false); setShowCatModal(false); }} className="w-full p-4 mt-2 flex items-center justify-center gap-2 rounded-[20px] bg-white dark:bg-slate-800 text-teal-600 dark:text-teal-400 font-bold active:scale-[0.98] transition-transform border border-teal-100 dark:border-teal-800/50 shadow-sm">
                Usar categoria principal "{selectedParentCat.name}"
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Conta */}
      {showAccModal && (
        <div className="fixed inset-0 z-[600] flex items-end justify-center" onClick={() => setShowAccModal(false)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity" />
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-bottom-8 duration-300 max-h-[82dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center justify-between mb-4 sticky top-0 bg-white dark:bg-slate-800 py-2 z-10">
              <h3 className="font-bold text-[20px] text-gray-800 dark:text-gray-100">Contas</h3>
              <button onClick={() => setShowAccModal(false)} className="text-gray-400 bg-gray-100 dark:bg-slate-700 p-2 rounded-full active:scale-95"><X size={20} /></button>
            </div>
            <div className="space-y-2 pb-6">
              {accounts.map(acc => {
                const isActive = acc.id === accountId
                return (
                  <button key={acc.id} onClick={() => { vibrate([5]); setAccountId(acc.id); setShowAccModal(false); }} className={`w-full p-4 flex items-center gap-4 rounded-[20px] transition-transform active:scale-[0.98] ${isActive ? 'bg-teal-50 dark:bg-teal-900/30 border border-teal-100 dark:border-teal-800/50' : 'bg-gray-50 dark:bg-slate-700/40 border border-transparent'}`}>
                    <BankLogo color={acc.color} name={acc.name} size="md" />
                    <span className={`flex-1 text-left text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>{acc.name}</span>
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal Cartão */}
      {showCardModal && (
        <div className="fixed inset-0 z-[600] flex items-end justify-center" onClick={() => setShowCardModal(false)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity" />
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-bottom-8 duration-300 max-h-[82dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center justify-between mb-4 sticky top-0 bg-white dark:bg-slate-800 py-2 z-10">
              <h3 className="font-bold text-[20px] text-gray-800 dark:text-gray-100">Cartão de Crédito</h3>
              <button onClick={() => setShowCardModal(false)} className="text-gray-400 bg-gray-100 dark:bg-slate-700 p-2 rounded-full active:scale-95"><X size={20} /></button>
            </div>
            <div className="space-y-2 pb-6">
              {creditCards.map(card => {
                const isActive = card.id === creditCardId
                return (
                  <button key={card.id} onClick={() => { vibrate([5]); setCreditCardId(card.id); setAccountId(''); setShowCardModal(false); }} className={`w-full p-4 flex items-center gap-4 rounded-[20px] transition-transform active:scale-[0.98] ${isActive ? 'bg-teal-50 dark:bg-teal-900/30 border border-teal-100 dark:border-teal-800/50' : 'bg-gray-50 dark:bg-slate-700/40 border border-transparent'}`}>
                    <div className="w-12 h-12 rounded-[16px] flex items-center justify-center text-white shadow-sm" style={{ backgroundColor: card.color || '#f97316' }}><CreditCard size={22} /></div>
                    <span className={`flex-1 text-left text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>{card.name}</span>
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal Contato */}
      {showContactModal && (
        <div className="fixed inset-0 z-[600] flex items-end justify-center" onClick={() => setShowContactModal(false)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity" />
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-bottom-8 duration-300 max-h-[82dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center justify-between mb-4 sticky top-0 bg-white dark:bg-slate-800 py-2 z-10">
              <h3 className="font-bold text-[20px] text-gray-800 dark:text-gray-100">Contatos</h3>
              <button onClick={() => setShowContactModal(false)} className="text-gray-400 bg-gray-100 dark:bg-slate-700 p-2 rounded-full active:scale-95"><X size={20} /></button>
            </div>
            <div className="space-y-2 pb-6">
              {contacts.map((contact) => {
                const isActive = contact.id === contactId
                const IconComp = getDynamicIcon(contact.icon || 'user')
                return (
                  <button key={contact.id} onClick={() => { vibrate([5]); setContactId(contact.id); setShowContactModal(false); }} className={`w-full p-4 flex items-center gap-4 rounded-[20px] transition-transform active:scale-[0.98] ${isActive ? 'bg-teal-50 dark:bg-teal-900/30 border border-teal-100 dark:border-teal-800/50' : 'bg-gray-50 dark:bg-slate-700/40 border border-transparent'}`}>
                    <div className="w-12 h-12 rounded-[16px] flex items-center justify-center shadow-sm" style={{ backgroundColor: `${contact.color}20`, color: contact.color }}><IconComp size={22} /></div>
                    <div className="flex-1 text-left">
                      <p className={`text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>{contact.name}</p>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mt-0.5">{contact.type === 'supplier' ? 'Fornecedor' : contact.type === 'customer' ? 'Cliente' : 'Ambos'}</p>
                    </div>
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmRequest)}
        title={confirmRequest?.title || 'Confirmar ação'}
        description={confirmRequest?.description || ''}
        confirmLabel={confirmRequest?.confirmLabel}
        onCancel={() => resolveConfirm(false)}
        onConfirm={() => resolveConfirm(true)}
      />

      {/* Modal Tags */}
      {showTagModal && (
        <div className="fixed inset-0 z-[600] flex items-end justify-center" onClick={() => setShowTagModal(false)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity" />
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-bottom-8 duration-300 max-h-[82dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center justify-between mb-4 sticky top-0 bg-white dark:bg-slate-800 py-2 z-10">
              <h3 className="font-bold text-[20px] text-gray-800 dark:text-gray-100">Tags</h3>
              <button onClick={() => setShowTagModal(false)} className="text-gray-400 bg-gray-100 dark:bg-slate-700 p-2 rounded-full active:scale-95"><X size={20} /></button>
            </div>
            <div className="space-y-2 pb-6">
              {tags.map((tag) => {
                const isActive = selectedTags.includes(tag.id)
                return (
                  <button key={tag.id} onClick={() => toggleTag(tag.id)} className={`w-full p-4 flex items-center gap-4 rounded-[20px] transition-transform active:scale-[0.98] ${isActive ? 'bg-teal-50 dark:bg-teal-900/30 border border-teal-100 dark:border-teal-800/50' : 'bg-gray-50 dark:bg-slate-700/40 border border-transparent'}`}>
                    <div className="w-5 h-5 rounded-full shadow-sm" style={{ backgroundColor: tag.color }} />
                    <span className={`flex-1 text-left text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>{tag.name}</span>
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function ScopedEditTransaction(){
  const params=useSearchParams()
  const {user}=useAuth()
  return <EditTransactionContent key={JSON.stringify([user?.id,params.get('id')])}/>
}

export default function EditTransactionPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-[#F7F6F2] dark:bg-[#0E151B]">
        <div className="w-8 h-8 border-4 border-teal-500 border-t-transparent rounded-full animate-spin" />
      </div>
    }>
      <ScopedEditTransaction />
    </Suspense>
  )
}
