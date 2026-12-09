'use client'

import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import FinanceActionButton from '@/components/FinanceActionButton'
import {
  Plus, X, Zap, Wallet, Check,
  Coffee, ShoppingCart, Car, Home, Smartphone, Utensils, Heart,
  Briefcase, Gamepad2, BookOpen, ChevronRight,
  TrendingUp, PiggyBank, Gift, Repeat, Coins, Shield
} from 'lucide-react'
import { format } from 'date-fns'
import { useAuth } from '@/lib/hooks/useAuth'
import { useUserSettings } from '@/hooks/useUserSettings'
import { validDefaultAccountId } from '@/lib/defaultAccount'
import { useToast } from '@/contexts/ToastContext'
import { useContext_ } from '@/components/ContextToggle'
import { useAccountsList } from '@/hooks/useAccountsList' // ✅ HOOK ESPECÍFICO
import { useLocalData } from '@/hooks/useLocalData'
import { createQuickCashTransaction } from '@/lib/cashOperations'
import { filterTransactionCategories } from '@/lib/transactionCategoryOperations'
import { getDynamicIcon } from '@/lib/iconUtils'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'
import BankLogo from '@/components/BankLogo'
import MoneyInput from '@/components/MoneyInput'

type QuickType = 'expense' | 'income'
type QuickContext = 'dfl' | 'personal'

type Props = {
  onSave?: () => void
  isOpen?: boolean
  onClose?: () => void
  initialType?: QuickType
}

export default function FAB({
  onSave,
  isOpen = false,
  onClose,
  initialType = 'expense',
}: Props) {
  const { user } = useAuth()
  const { effectiveContext, appMode } = useContext_()
  const { settings } = useUserSettings()
  const manualAccountRef = useRef(false)
  const { showToast } = useToast()
  const { vibrate, success, error: hapticError } = useHapticFeedback()

  const [showModal, setShowModal] = useState(isOpen)
  const [showAccModal, setShowAccModal] = useState(false)
  const savingRef = useRef(false)
  const completedRef = useRef(false)
  const ownerRef = useRef(user?.id)
  ownerRef.current = user?.id
  const operationId = useRef<string | null>(null)

  const [quickType, setQuickType] = useState<QuickType>(initialType)
  const [quickContext, setQuickContext] = useState<QuickContext>('dfl')
  const [amount, setAmount] = useState<number>(0)
  const [category, setCategory] = useState('')
  const [accountId, setAccountId] = useState('')
  const [saving, setSaving] = useState(false)


  // ✅ HOOK ESPECÍFICO
  const { data: allAccounts } = useAccountsList(quickContext)

  useEffect(() => {
    if (savingRef.current) return
    setShowModal(isOpen)

    if (isOpen) {
      completedRef.current = false
      setQuickType(initialType)
      setQuickContext(effectiveContext)
      setAmount(0)
      setCategory('')
      manualAccountRef.current = false
      setAccountId('')
      operationId.current = crypto.randomUUID()
      setShowAccModal(false)
    }
  }, [isOpen, initialType, effectiveContext])

  const accounts = useMemo(() => {
    return (allAccounts || [])
      .filter((a: any) => !a.is_archived && (a?.context ?? 'dfl') === quickContext)
      .sort((a: any, b: any) => String(a?.name ?? '').localeCompare(String(b?.name ?? '')))
  }, [allAccounts, quickContext])

  useEffect(() => {
    if (!showModal || manualAccountRef.current || accountId) return
    const suggested = validDefaultAccountId(settings, quickContext, accounts)
    if (suggested) setAccountId(suggested)
  }, [showModal, settings, quickContext, accounts, accountId])

  const selectedAccount = useMemo(() => {
    return accounts.find((a: any) => a?.id === accountId) ?? null
  }, [accounts, accountId])

  const { data: allCategories } = useLocalData({
    table: 'categories', filters: { context: quickContext }, orderBy: 'order_index', orderDir: 'asc',
  })
  const cats = useMemo(() => filterTransactionCategories(allCategories, quickType, quickContext),
    [allCategories, quickType, quickContext])
  useEffect(() => { setCategory('') }, [quickType, quickContext])

  useEffect(() => {
    if (!accountId) return
    const exists = accounts.some((a: any) => a?.id === accountId)
    if (!exists) setAccountId('')
  }, [accounts, accountId])

  const resetForm = useCallback(() => {
    setAmount(0)
    setCategory('')
    manualAccountRef.current = false
    setAccountId('')
    setSaving(false)
    operationId.current = null
  }, [])

  const closeAll = useCallback(() => {
    if (savingRef.current) return
    setShowAccModal(false)
    setShowModal(false)
    onClose?.()
  }, [onClose])

  const save = async () => {
    if (savingRef.current || completedRef.current) return
    if(appMode===null||appMode==='personal_only'&&quickContext!=='personal'){showToast('Confirme o contexto da conta.','warning');return}
    if (!user?.id) {
      hapticError()
      showToast('Faça login para salvar.', 'warning')
      return
    }

    if (!Number.isFinite(amount) || Number(amount) <= 0) {
      hapticError()
      showToast('Informe um valor válido.', 'warning')
      return
    }

    try {
      setSaving(true)

      savingRef.current = true
      operationId.current ??= crypto.randomUUID()
      await createQuickCashTransaction({
        operationId: operationId.current, userId: user.id, context: quickContext,
        type: quickType, amount: Number(amount), accountId, categoryId: category || null,
        date: format(new Date(), 'yyyy-MM-dd'),
      })
      completedRef.current = true

    } catch (err: any) {
      if (process.env.NODE_ENV !== 'production') console.error('FAB save error:', err)
      hapticError()
      showToast(`Erro ao salvar: ${err?.message || 'erro inesperado'}`, 'error')
      return
    } finally {
      savingRef.current = false
      setSaving(false)
    }

    // The ledger is already committed. A UI callback must never report it as a failed save.
    if(ownerRef.current!==user.id)return
    setShowAccModal(false)
    setShowModal(false)
    resetForm()
    try {
      success()
      showToast(`${quickType === 'income' ? 'Receita' : 'Despesa'} registrada neste aparelho.`, 'success',{title:'Registro local concluído',lines:['Lançamento registrado com sua identidade única.','A confirmação remota depende da sincronização.']})
      onClose?.()
      onSave?.()
    } catch {
      showToast('Lançamento salvo. Reabra a tela para atualizar o resumo.', 'warning')
    }
  }

  return (
    <>
      {showModal && (
        <div
          className="fixed inset-0 z-[600] flex items-end justify-center"
          onClick={closeAll}
        >
          <div className="app-overlay" />

          <div
            role="dialog"
            aria-modal="true"
            aria-label="Ação rápida"
            aria-busy={saving}
            className="app-sheet-panel max-h-[90dvh] overflow-y-auto p-6 pb-[max(1.5rem,var(--safe-area-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-1.5 bg-gray-200 dark:bg-slate-600 rounded-full mx-auto mb-6" />

            <div className="flex items-center justify-between mb-8">
              <h2 className="font-bold text-xl text-gray-800 dark:text-gray-100 tracking-tight">
                Ação rápida
              </h2>
              <button
                type="button"
                onClick={closeAll}
                disabled={saving}
                aria-label="Fechar ação rápida"
                className="app-icon-action"
              >
                <X size={20} />
              </button>
            </div>

            <fieldset disabled={saving} className="min-w-0">
            <div className="grid grid-cols-2 gap-3 mb-6">
              <div className="flex bg-gray-50 dark:bg-slate-700 p-1 rounded-full border border-gray-100 dark:border-slate-600">
                <button
                  type="button"
                  onClick={() => {
                    setQuickType('expense')
                    vibrate([10])
                  }}
                  className={`flex-1 py-2.5 rounded-full font-bold text-[13px] transition-all active:scale-[0.95] ${
                    quickType === 'expense'
                      ? 'bg-white dark:bg-slate-800 text-red-500 shadow-sm'
                      : 'text-gray-500'
                  }`}
                >
                  Despesa
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setQuickType('income')
                    vibrate([10])
                  }}
                  className={`flex-1 py-2.5 rounded-full font-bold text-[13px] transition-all active:scale-[0.95] ${
                    quickType === 'income'
                      ? 'bg-white dark:bg-slate-800 text-emerald-500 shadow-sm'
                      : 'text-gray-500'
                  }`}
                >
                  Receita
                </button>
              </div>

              <div className="flex bg-gray-50 dark:bg-slate-700 p-1 rounded-full border border-gray-100 dark:border-slate-600">
                {(appMode === 'personal_only' ? ['personal'] as const : ['dfl', 'personal'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      manualAccountRef.current = false
                      setQuickContext(c)
                      setAccountId('')
                      vibrate([10])
                    }}
                    className={`flex-1 py-2.5 rounded-full font-bold text-[13px] transition-all active:scale-[0.95] ${
                      quickContext === c
                        ? 'bg-teal-700 text-white shadow-sm'
                        : 'text-gray-500'
                    }`}
                  >
                    {c === 'dfl' ? 'Empresa' : 'Pessoal'}
                  </button>
                ))}
              </div>
            </div>

            <div className="mb-6">
              <div className="flex items-center gap-3 bg-gray-50 dark:bg-slate-700/50 rounded-[24px] p-5 border border-gray-100 dark:border-slate-700">
                <span className="text-2xl text-gray-400 font-medium">R$</span>
                <MoneyInput
                  value={Number.isFinite(amount) ? amount : 0}
                  onChange={(n) => setAmount(Number(n) || 0)}
                  className="text-4xl font-bold bg-transparent outline-none w-full text-gray-800 dark:text-gray-100 placeholder:text-gray-300"
                  placeholder="0,00"
                />
              </div>
            </div>

            <div className="mb-6">
              <label className="text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-3 block ml-2">
                {quickType === 'income' ? 'Conta de recebimento' : 'Conta de pagamento'}
              </label>
              <button
                type="button"
                onClick={() => {
                  setShowAccModal(true)
                  vibrate([10])
                }}
                className="w-full bg-gray-50 dark:bg-slate-700/50 p-4 rounded-[24px] border border-gray-100 dark:border-slate-700 flex items-center justify-between hover:bg-gray-100 transition-colors active:scale-[0.98]"
              >
                <div className="flex items-center gap-3">
                  {selectedAccount ? (
                    <BankLogo
                      color={selectedAccount.color}
                      name={selectedAccount.name}
                      size="md"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-[14px] bg-white dark:bg-slate-600 flex items-center justify-center shadow-sm">
                      <Wallet size={20} className="text-gray-400" />
                    </div>
                  )}
                  <span
                    className={`font-bold text-[15px] ${
                      selectedAccount
                        ? 'text-gray-800 dark:text-gray-200'
                        : 'text-gray-400'
                    }`}
                  >
                    {selectedAccount ? selectedAccount.name : 'Selecionar conta'}
                  </span>
                </div>
                <ChevronRight size={20} className="text-gray-300 dark:text-gray-600" />
              </button>
            </div>

            <div className="mb-8">
              <label className="text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-3 block ml-2">
                Categoria
              </label>

              <div className="grid grid-cols-4 gap-3">
                {cats.map((c) => {
                  const Icon = getDynamicIcon(c.icon)
                  const selected = category === c.id

                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setCategory(selected ? '' : c.id)
                        vibrate([5])
                      }}
                      className={`flex flex-col items-center gap-2 p-3 rounded-[20px] transition-all active:scale-95 ${
                        selected
                          ? 'bg-teal-50 dark:bg-teal-500/15 border border-teal-500/60 dark:border-teal-400/45 shadow-[0_0_0_3px_rgba(20,184,166,0.08)] ring-1 ring-teal-500/15'
                          : 'bg-gray-50 dark:bg-slate-700/50 hover:bg-gray-100 border border-transparent'
                      }`}
                    >
                      <div
                        className="w-10 h-10 rounded-[14px] flex items-center justify-center"
                        style={{ backgroundColor: `${c.color}20`, color: c.color }}
                      >
                        <Icon size={20} />
                      </div>
                      <span
                        className={`text-[10px] font-bold truncate w-full text-center ${
                          selected
                            ? 'text-teal-800 dark:text-teal-300'
                            : 'text-gray-600 dark:text-gray-400'
                        }`}
                      >
                        {c.name}
                      </span>
                      {selected && (
                        <span className="sr-only">Selecionada</span>
                      )}
                    </button>
                  )
                })}


              </div>
            </div>

            {(!amount || !selectedAccount) && (
              <p className="mb-3 text-center text-xs text-gray-500 dark:text-gray-400" role="status">
                {!amount ? 'Informe o valor do lançamento.' : 'Selecione a conta para salvar.'}
              </p>
            )}
            <FinanceActionButton tone={quickType} busy={saving} disabled={!Number.isFinite(amount)||Number(amount)<=0||!selectedAccount} onClick={()=>{vibrate([10,50]);void save()}} icon={<Zap size={22}/>} label="Salvar lançamento" busyLabel={quickType==='income'?'Registrando receita…':'Registrando despesa…'}/>
            </fieldset>
          </div>
        </div>
      )}

      {showAccModal && (
        <div
          className="fixed inset-0 z-[610] flex items-end justify-center"
          onClick={() => setShowAccModal(false)}
        >
          <div className="app-overlay" />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Escolha a conta"
            className="relative w-full max-w-md bg-white dark:bg-slate-800 rounded-t-[32px] p-6 max-h-[70vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-6 sticky top-0 bg-white dark:bg-slate-800 py-2">
              <h3 className="font-bold text-xl text-gray-800 dark:text-gray-100">
                Escolha a conta
              </h3>
              <button
                type="button"
                onClick={() => setShowAccModal(false)}
                aria-label="Fechar contas"
                className="p-2 bg-gray-100 dark:bg-slate-700 rounded-full active:scale-95"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3">
              {accounts.length === 0 ? (
                <p className="text-gray-400 text-sm font-medium text-center py-10">
                  Nenhuma conta encontrada neste contexto.
                </p>
              ) : (
                accounts.map((acc: any) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      manualAccountRef.current = true
                      setAccountId(acc.id)
                      setShowAccModal(false)
                      vibrate([10])
                    }}
                    className={`w-full p-4 flex items-center gap-4 rounded-[20px] transition-colors border active:scale-[0.98] ${
                      acc.id === accountId
                        ? 'bg-teal-50 dark:bg-teal-900/30 border-teal-200 dark:border-teal-800'
                        : 'bg-white dark:bg-slate-800 border-gray-100 dark:border-slate-700 hover:bg-gray-50'
                    }`}
                  >
                    <BankLogo color={acc.color} name={acc.name} size="md" />

                    <div className="text-left flex-1 min-w-0">
                      <p className="font-bold text-[15px] text-gray-800 dark:text-gray-200 truncate">
                        {acc.name}
                      </p>
                      <p className="text-xs font-medium text-gray-500 mt-0.5">
                        R$ {Number(acc.balance || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </p>
                    </div>

                    {acc.id === accountId && <Check size={20} className="text-teal-600" />}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}


    </>
  )
}
