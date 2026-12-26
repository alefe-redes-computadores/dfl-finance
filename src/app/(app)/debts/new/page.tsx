'use client'
import PageHeader from '@/components/PageHeader'

import { Suspense, useEffect, useState, useMemo, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createPortal } from 'react-dom'
import { useAuth } from '@/lib/hooks/useAuth'
import { ChevronLeft, AlertTriangle, Check, Loader2, X, Wallet, Calendar, User, FileText, Tag } from 'lucide-react'
import { ContextProvider, useContext_ } from '@/components/ContextToggle'
import IconPicker from '@/components/IconPicker'
import { getDynamicIcon, normalizeIconName } from '@/lib/iconUtils'
import { useToast } from '@/contexts/ToastContext'
import { useLocalData } from '@/hooks/useLocalData'
import { useDebtById } from '@/hooks/useDebtById'
import { db } from '@/lib/db'
import {
  normalizeContactSearch,
} from '@/lib/contactOperations'
import { useSafeDb } from '@/hooks/useSafeDb'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'
import MoneyInput from '@/components/MoneyInput'
import BankLogo from '@/components/BankLogo'
import DatePickerSheet, { formatDateLabel } from '@/components/DatePickerSheet'
import {
  getDebtPaidAmountFromTransactions,
  getDebtStatusFromAmounts,
  isDebtPayment,
} from '@/lib/debtOperations'

const COLORS = ['#14b8a6', '#ef4444', '#f97316', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899', '#eab308', '#64748b', '#000000']
const CONTEXTS: Array<'dfl' | 'personal'> = ['dfl', 'personal']

function NewDebtContent() {
  const { user } = useAuth()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { context } = useContext_()
  const { showToast } = useToast()
  const { vibrate, success, error: errorHaptic } = useHapticFeedback()
  const { safeAdd, safeUpdate } = useSafeDb()

  const rawEditId = searchParams?.get('edit')
  const editId = useMemo(() => rawEditId?.trim() || null, [rawEditId])

  const { debt: localDebt, loading: debtLoading, notFound: debtNotFound } = useDebtById(editId)

  const [saving, setSaving] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [shakeTick, setShakeTick] = useState(0)
  const saveLockRef = useRef(false)
  const [initialized, setInitialized] = useState(false)

  const [personName, setPersonName] = useState('')
  const [amountNum, setAmountNum] = useState<number>(0)
  const [dueDate, setDueDate] = useState('')
  const [description, setDescription] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [accountId, setAccountId] = useState('')
  const [color, setColor] = useState('#14b8a6')
  const [icon, setIcon] = useState('User')
  const [debtContext, setDebtContext] = useState<'dfl' | 'personal'>('dfl')

  const [showCatModal, setShowCatModal] = useState(false)
  const [showAccModal, setShowAccModal] = useState(false)
  const [showIconModal, setShowIconModal] = useState(false)
  const [showDueDatePicker, setShowDueDatePicker] = useState(false)

  const { data: localCategories } = useLocalData({
    table: 'categories' as any,
    filters: {
      context: debtContext,
      type: 'income',
    },
  })

  const { data: localAccounts } = useLocalData({
    table: 'accounts' as any,
    filters: { context: debtContext },
  })

  useEffect(() => {
    if (!editId) {
      setDebtContext(context as 'dfl' | 'personal')
      setInitialized(true)
      return
    }

    if (debtLoading) return

    if (debtNotFound) {
      showToast('Registro não encontrado para edição.', 'warning')
      router.replace('/debts')
      return
    }

    if (localDebt && !initialized) {
      setPersonName(localDebt.person_name || '')
      const parsedAmount = Number(localDebt.total_amount)
      setAmountNum(isNaN(parsedAmount) ? 0 : parsedAmount)
      setDueDate(localDebt.due_date || '')
      setDescription(localDebt.description || '')
      setCategoryId(localDebt.category_id || '')
      setAccountId(localDebt.account_id || '')
      setColor(localDebt.color || '#14b8a6')
      setIcon(normalizeIconName(localDebt.icon) || 'User')
      setDebtContext((localDebt.context as 'dfl' | 'personal') || 'dfl')
      setInitialized(true)
    }
  }, [editId, debtLoading, debtNotFound, localDebt, context, router, showToast, initialized])

  const handleSave = async () => {
    if (saveLockRef.current) return
    setSubmitted(true)
    if (!user?.id || !personName.trim() || amountNum <= 0 || isNaN(amountNum)) {
      setShakeTick((t) => t + 1)
      errorHaptic()
      showToast('Preencha nome e um valor válido.', 'warning')
      return
    }

    saveLockRef.current = true
    setSaving(true)

    const now = new Date().toISOString()
    const finalAmount = Number(amountNum)

    const payload = {
      person_name: personName.trim(),
      total_amount: finalAmount,
      due_date: dueDate || null,
      description: description || null,
      category_id: categoryId || null,
      account_id: accountId || null,
      color,
      icon: normalizeIconName(icon) || 'User',
      context: debtContext,
      updated_at: now,
    }

    try {
      if (editId) {
        await db.transaction('rw', db.debts, db.transactions, db.syncQueue, async () => {
          const paymentTransactions = await db.transactions
            .where('[user_id+debt_id]')
            .equals([user.id, editId])
            .and(isDebtPayment)
            .toArray()

          const paidAmountCents =
            Math.round(
              getDebtPaidAmountFromTransactions(
                editId,
                paymentTransactions
              ) * 100
            )

          const finalAmountCents = Math.round(finalAmount * 100)

          if (
            paymentTransactions.length > 0 &&
            localDebt &&
            debtContext !== localDebt.context
          ) {
            throw new Error(
              'Não é possível alterar o contexto de um empréstimo que já possui recebimentos.'
            )
          }

          if (finalAmountCents < paidAmountCents) {
            throw new Error(
              'O valor total não pode ser menor que o valor já recebido.'
            )
          }

          const nextStatus =
            localDebt?.status === 'cancelled'
              ? 'cancelled'
              : getDebtStatusFromAmounts(
                  finalAmountCents,
                  paidAmountCents
                )

          const result = await safeUpdate('debts', editId, {
            ...payload,
            paid_amount: paidAmountCents / 100,
            status: nextStatus,
          })

          if (!result.success) {
            throw new Error(result.error || 'Falha ao atualizar débito')
          }
        })

        success()
        showToast('Valor a receber atualizado!', 'success')
      } else {
        const id = crypto.randomUUID()

        const contactCandidates =
          (
            await db.contacts
              .where('user_id')
              .equals(user.id)
              .toArray()
          ).filter(
            (contact) =>
              contact.context ===
              debtContext
          )


        const normalizedDebtPerson = normalizeContactSearch(String(payload.person_name || ''))


        const exactContacts = contactCandidates.filter(


          (contact) => normalizeContactSearch(contact.name) === normalizedDebtPerson


        )


        const matchedContactForDebt = exactContacts.length === 1 ? exactContacts[0] : null



        const fullPayload = {
          id,
          user_id: user.id,
          ...payload,
          contact_id: matchedContactForDebt?.id || null,
          status: 'pending',
          paid_amount: 0,
          created_at: now,
          sync_status: 'pending',
          sync_attempts: 0,
        }

        await db.transaction('rw', db.debts, db.syncQueue, async () => {
          const result = await safeAdd('debts', fullPayload)
          if (!result.success) {
            throw new Error(result.error || 'Falha ao criar débito')
          }
        })
        success()
        showToast('Valor a receber registrado!', 'success')
      }

      router.replace('/debts')
    } catch (err: any) {
      errorHaptic()
      showToast(`Erro: ${err?.message || 'Erro desconhecido ao salvar'}`, 'error')
    } finally {
      saveLockRef.current = false
      setSaving(false)
    }
  }

  if (editId && debtLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F6F2] dark:bg-[#0E151B]">
        <Loader2 className="animate-spin text-teal-600" size={40} />
      </div>
    )
  }

  if (editId && debtNotFound && !debtLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F7F6F2] dark:bg-[#0E151B] p-6">
        <div className="w-16 h-16 rounded-full bg-red-50 dark:bg-red-900/20 flex items-center justify-center mb-4">
          <AlertTriangle size={32} className="text-red-500" />
        </div>
        <h2 className="text-xl font-bold text-gray-800 dark:text-gray-200 mb-2">Registro não encontrado</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 text-center max-w-xs mb-6">
          O valor a receber que você está tentando editar pode ter sido excluído ou você não tem permissão.
        </p>
        <button
          onClick={() => router.replace('/debts')}
          className="px-6 py-3 bg-teal-600 hover:bg-teal-700 text-white rounded-full font-semibold transition-colors active:scale-95"
        >
          Voltar para listagem
        </button>
      </div>
    )
  }

  if (editId && !initialized) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F6F2] dark:bg-[#0E151B]">
        <Loader2 className="animate-spin text-teal-600" size={40} />
      </div>
    )
  }

  const selectedCat = (localCategories || []).find((c: any) => c.id === categoryId) as any
  const selectedAcc = (localAccounts || []).find((a: any) => a.id === accountId) as any
  const IconComp = getDynamicIcon(icon)
  const SelectedCategoryIcon = getDynamicIcon(selectedCat?.icon)

  return (
    <div className="min-h-screen bg-[#F7F6F2] dark:bg-[#0E151B] transition-colors duration-300">
      <div className="mx-auto flex min-h-screen max-w-md flex-col px-4 pb-32">
        <PageHeader
          variant="form"
          title={editId ? 'Editar valor a receber' : 'Novo valor a receber'}
          onBack={() => { vibrate([5]); router.replace('/debts') }}
          className="-mx-4 mb-4"
        />

        <main className="space-y-3">
          <section className="app-form-section">
            <label className="app-form-label">
              Contexto
            </label>
            <div className="grid grid-cols-2 gap-2 rounded-full bg-gray-100 p-1 dark:bg-slate-700/50">
              {CONTEXTS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    vibrate([5])

                    if (c !== debtContext) {
                      setDebtContext(c)
                      setCategoryId('')
                      setAccountId('')
                    }
                  }}
                  className={`rounded-full py-3 text-[13px] font-bold transition-all active:scale-95 ${
                    debtContext === c
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'text-gray-500 dark:text-gray-400'
                  }`}
                >
                  {c === 'dfl' ? 'Empresa' : 'Pessoal'}
                </button>
              ))}
            </div>
          </section>

          <section className="app-form-section">
            <label className="app-form-label">
              Nome
            </label>
            <div className="flex items-center gap-3">
              <User size={18} className="shrink-0 text-gray-400 dark:text-gray-500" />
              <input
                type="text"
                value={personName}
                onChange={(e) => setPersonName(e.target.value)}
                placeholder="Ex: João Silva"
                className="app-input text-[15px] font-semibold"
              />
            </div>
          </section>

          <section className="app-form-section">
            <label htmlFor="debt-amount" className="app-form-label">
              Valor
              <span className="app-field-required-mark" aria-hidden="true">*</span>
            </label>
            <div className="flex items-start gap-2">
              <span className="pt-2 text-[16px] font-semibold text-gray-400">R$</span>
              <div className="min-w-0 flex-1">
                <MoneyInput
                  id="debt-amount"
                  required
                  invalid={submitted && (amountNum <= 0 || isNaN(amountNum))}
                  error={submitted && (amountNum <= 0 || isNaN(amountNum)) ? 'Informe um valor maior que zero.' : undefined}
                  shake={submitted && (amountNum <= 0 || isNaN(amountNum)) && shakeTick > 0}
                  value={amountNum}
                  onChange={(num) => {
                    setAmountNum(isNaN(num) ? 0 : num)
                  }}
                  placeholder="0,00"
                  className="w-full bg-transparent text-[28px] font-bold tracking-tight text-gray-800 outline-none placeholder:text-gray-300 focus-visible:ring-2 focus-visible:ring-teal-500/20 focus-visible:ring-offset-0 dark:text-gray-200 dark:placeholder:text-gray-600"
                />
              </div>
            </div>
          </section>

          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="app-form-section">
              <label className="app-form-label">
                Vencimento
              </label>
              <div className="flex items-center gap-2">
                <Calendar size={16} className="shrink-0 text-gray-400 dark:text-gray-500" />
                <button
                  type="button"
                  onClick={() => { vibrate([5]); setShowDueDatePicker(true) }}
                  className="app-input flex min-h-10 flex-1 items-center justify-between gap-2 text-left text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
                  aria-label="Escolher vencimento"
                >
                  <span className="min-w-0 truncate">{dueDate ? formatDateLabel(dueDate) : 'Selecionar data'}</span>
                  <Calendar size={16} className="shrink-0 text-gray-400" />
                </button>
                {dueDate && (
                  <button type="button" onClick={() => setDueDate('')} aria-label="Remover vencimento" className="rounded-full p-2 text-gray-400 focus-visible:ring-2 focus-visible:ring-teal-500/40">
                    <X size={15} />
                  </button>
                )}
              </div>
            </div>

            <div className="app-form-section">
              <label className="app-form-label">
                Descrição
              </label>
              <div className="flex items-center gap-2">
                <FileText size={16} className="shrink-0 text-gray-400 dark:text-gray-500" />
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Detalhes..."
                  className="app-input font-semibold"
                />
              </div>
            </div>
          </section>

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => {
                vibrate([5])
                setShowCatModal(true)
              }}
              className="flex w-full items-center justify-between rounded-[28px] border border-gray-100 bg-white p-4 shadow-sm transition-transform active:scale-[0.98] dark:border-slate-700/50 dark:bg-slate-800"
            >
              <div className="flex items-center gap-3">
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-gray-50 text-gray-400 shadow-sm dark:bg-slate-700/50 dark:text-gray-500"
                  style={selectedCat ? { backgroundColor: `${selectedCat.color || '#14b8a6'}20`, color: selectedCat.color || '#14b8a6' } : undefined}
                >
                  {selectedCat ? <SelectedCategoryIcon size={20} /> : <Tag size={18} />}
                </div>
                <div className="text-left">
                  <span className="block text-[11px] font-bold uppercase tracking-[0.2em] text-gray-400 dark:text-gray-500">
                    Categoria
                  </span>
                  <span className="text-[15px] font-semibold text-gray-800 dark:text-gray-200">
                    {selectedCat ? selectedCat.name : 'Geral'}
                  </span>
                </div>
              </div>
              <ChevronLeft size={18} className="rotate-180 text-gray-300 dark:text-gray-600" />
            </button>

            <button
              type="button"
              onClick={() => {
                vibrate([5])
                setShowAccModal(true)
              }}
              className="flex w-full items-center justify-between rounded-[28px] border border-gray-100 bg-white p-4 shadow-sm transition-transform active:scale-[0.98] dark:border-slate-700/50 dark:bg-slate-800"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-gray-50 text-gray-400 shadow-sm dark:bg-slate-700/50 dark:text-gray-500">
                  {selectedAcc
                    ? <BankLogo name={selectedAcc.bank || selectedAcc.name} color={selectedAcc.color} size="md" />
                    : <Wallet size={18} />}
                </div>
                <div className="text-left">
                  <span className="block text-[11px] font-bold uppercase tracking-[0.2em] text-gray-400 dark:text-gray-500">
                    Conta de recebimento previsto
                  </span>
                  <span className="text-[15px] font-semibold text-gray-800 dark:text-gray-200">
                    {selectedAcc ? selectedAcc.name : 'Nenhuma'}
                  </span>
                </div>
              </div>
              <ChevronLeft size={18} className="rotate-180 text-gray-300 dark:text-gray-600" />
            </button>
          </div>

          <p className="px-1 text-[11px] font-medium leading-5 text-gray-500 dark:text-gray-400">
            Apenas registrar este valor não movimenta o saldo da conta. O dinheiro entra no caixa quando o recebimento for efetivado.
          </p>

          <section className="app-form-section">
            <label className="app-form-label">
              Cor
            </label>
            <div className="flex flex-wrap gap-3 pt-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    vibrate([5])
                    setColor(c)
                  }}
                  className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-shadow active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${
                    color === c
                      ? 'ring-2 ring-teal-400 ring-offset-2 ring-offset-white dark:ring-offset-slate-800'
                      : 'ring-1 ring-black/5 dark:ring-white/10'
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={`Selecionar cor ${c}`}
                  aria-pressed={color === c}
                >
                  {color === c && <Check size={16} className="text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]" />}
                </button>
              ))}
            </div>
          </section>

          <button
            type="button"
            onClick={() => {
              vibrate([5])
              setShowIconModal(true)
            }}
            className="flex w-full items-center justify-between rounded-[28px] border border-gray-100 bg-white p-4 shadow-sm transition-transform active:scale-[0.98] dark:border-slate-700/50 dark:bg-slate-800"
          >
            <div className="flex items-center gap-3">
              <div
                className="flex h-11 w-11 items-center justify-center rounded-[16px] shadow-sm"
                style={{ backgroundColor: `${color}20`, color }}
              >
                <IconComp size={20} />
              </div>
              <div className="text-left">
                <span className="block text-[11px] font-bold uppercase tracking-[0.2em] text-gray-400 dark:text-gray-500">
                  Ícone
                </span>
                <span className="text-[15px] font-semibold text-gray-800 dark:text-gray-200">
                  {icon}
                </span>
              </div>
            </div>
            <ChevronLeft size={18} className="rotate-180 text-gray-300 dark:text-gray-600" />
          </button>
        </main>

        <div className="fixed bottom-0 left-0 right-0 z-20 bg-gradient-to-t from-gray-50 via-gray-50/95 to-transparent px-4 pb-4 pt-8 dark:from-slate-900 dark:via-slate-900/95">
          <button
            type="button"
            onClick={() => {
              vibrate([10, 50])
              handleSave()
            }}
            disabled={saving}
            className="mx-auto flex w-full max-w-md items-center justify-center gap-2 rounded-[18px] bg-teal-600 py-4 text-[16px] font-bold text-white shadow-lg shadow-teal-600/25 transition-transform active:scale-[0.98] disabled:opacity-50"
          >
            {saving ? <Loader2 size={22} className="animate-spin" /> : <Check size={22} />}
            {editId ? 'Atualizar valor a receber' : 'Registrar valor a receber'}
          </button>
        </div>
      </div>

      {showCatModal && createPortal(
        <div className="fixed inset-0 z-[99999] flex items-end justify-center" onClick={() => setShowCatModal(false)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity" />
          <div
            className="app-sheet-panel relative h-[70dvh] max-w-lg overflow-y-auto p-5 animate-in slide-in-from-bottom-8 duration-300"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-6 h-1.5 w-12 rounded-full bg-gray-200 dark:bg-slate-700" />
            <div className="sticky top-0 mb-4 flex items-center justify-between bg-white py-2 dark:bg-slate-800">
              <h3 className="text-[20px] font-bold text-gray-800 dark:text-gray-100">Selecionar Categoria</h3>
              <button type="button" onClick={() => setShowCatModal(false)} className="rounded-full bg-gray-100 p-2 text-gray-400 active:scale-95 dark:bg-slate-700">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-2 pb-10">
              <button
                type="button"
                onClick={() => {
                  vibrate([5])
                  setCategoryId('')
                  setShowCatModal(false)
                }}
                className={`flex w-full items-center gap-4 rounded-[20px] border p-4 transition-transform active:scale-[0.98] ${
                  !categoryId
                    ? 'border-teal-100 bg-teal-50 dark:border-teal-800/50 dark:bg-teal-900/30'
                    : 'border-transparent bg-gray-50 dark:bg-slate-700/40 hover:bg-gray-100 dark:hover:bg-slate-700'
                }`}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-[16px] bg-white text-gray-400 shadow-sm dark:bg-slate-800">
                  <Tag size={20} />
                </div>
                <span className={`flex-1 text-left text-[15px] font-bold ${!categoryId ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>
                  Geral
                </span>
                {!categoryId && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
              </button>

              {(localCategories || []).map((cat: any) => {
                const CatIconComp = getDynamicIcon(cat.icon)
                const isActive = cat.id === categoryId

                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      vibrate([5])
                      setCategoryId(cat.id)
                      setShowCatModal(false)
                    }}
                    className={`flex w-full items-center gap-4 rounded-[20px] border p-4 transition-transform active:scale-[0.98] ${
                      isActive
                        ? 'border-teal-100 bg-teal-50 dark:border-teal-800/50 dark:bg-teal-900/30'
                        : 'border-transparent bg-gray-50 dark:bg-slate-700/40 hover:bg-gray-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-[16px] text-white shadow-sm" style={{ backgroundColor: cat.color || '#14b8a6' }}>
                      <CatIconComp size={20} />
                    </div>
                    <span className={`flex-1 text-left text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>
                      {cat.name}
                    </span>
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                  </button>
                )
              })}
            </div>
          </div>
        </div>,
        document.body
      )}

      {showAccModal && createPortal(
        <div className="fixed inset-0 z-[99999] flex items-end justify-center" onClick={() => setShowAccModal(false)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity" />
          <div
            className="app-sheet-panel relative h-[70dvh] max-w-lg overflow-y-auto p-5 animate-in slide-in-from-bottom-8 duration-300"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-6 h-1.5 w-12 rounded-full bg-gray-200 dark:bg-slate-700" />
            <div className="sticky top-0 mb-4 flex items-center justify-between bg-white py-2 dark:bg-slate-800">
              <h3 className="text-[20px] font-bold text-gray-800 dark:text-gray-100">Contas</h3>
              <button type="button" onClick={() => setShowAccModal(false)} className="rounded-full bg-gray-100 p-2 text-gray-400 active:scale-95 dark:bg-slate-700">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-2 pb-10">
              <button
                type="button"
                onClick={() => {
                  vibrate([5])
                  setAccountId('')
                  setShowAccModal(false)
                }}
                className={`flex w-full items-center gap-4 rounded-[20px] border p-4 transition-transform active:scale-[0.98] ${
                  !accountId
                    ? 'border-teal-100 bg-teal-50 dark:border-teal-800/50 dark:bg-teal-900/30'
                    : 'border-transparent bg-gray-50 dark:bg-slate-700/40 hover:bg-gray-100 dark:hover:bg-slate-700'
                }`}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-[16px] bg-white text-gray-400 shadow-sm dark:bg-slate-800">
                  <Wallet size={20} />
                </div>
                <span className={`flex-1 text-left text-[15px] font-bold ${!accountId ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>
                  Nenhuma (Apenas registro)
                </span>
                {!accountId && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
              </button>

              {(localAccounts || []).map((acc: any) => {
                const isActive = acc.id === accountId

                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      vibrate([5])
                      setAccountId(acc.id)
                      setShowAccModal(false)
                    }}
                    className={`flex w-full items-center gap-4 rounded-[20px] border p-4 transition-transform active:scale-[0.98] ${
                      isActive
                        ? 'border-teal-100 bg-teal-50 dark:border-teal-800/50 dark:bg-teal-900/30'
                        : 'border-transparent bg-gray-50 dark:bg-slate-700/40 hover:bg-gray-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    <BankLogo name={acc.bank || acc.name} color={acc.color} size="lg" />
                    <span className={`flex-1 text-left text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>
                      {acc.name}
                    </span>
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                  </button>
                )
              })}
            </div>
          </div>
        </div>,
        document.body
      )}

      <DatePickerSheet
        isOpen={showDueDatePicker}
        value={dueDate}
        onChange={setDueDate}
        onClose={() => setShowDueDatePicker(false)}
        title="Vencimento do valor a receber"
      />

      <IconPicker
        isOpen={showIconModal}
        onClose={() => setShowIconModal(false)}
        selectedIcon={icon}
        onSelect={(i) => {
          setIcon(i)
          vibrate([5])
        }}
      />
    </div>
  )
}

export default function NewDebtPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F7F6F2] dark:bg-[#0E151B]">
          <Loader2 className="animate-spin text-teal-600" size={28} />
        </div>
      }
    >
      <ContextProvider>
        <NewDebtContent />
      </ContextProvider>
    </Suspense>
  )
}
