// src/app/(app)/transactions/new/page.tsx
'use client'

import { settlementAfterDateChange } from '@/lib/financialMetrics'
import { applyAccountCashDelta } from '@/lib/cashOperations'

import { useState, useCallback, useEffect, Suspense, useMemo, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAuth } from '@/lib/hooks/useAuth'
import { useUserSettings } from '@/hooks/useUserSettings'
import { validDefaultAccountId } from '@/lib/defaultAccount'
import {
  ChevronLeft, Tag, Wallet, ChevronDown, ChevronUp, Check,
  Camera, Plus, ArrowRightLeft, Building, HandCoins, X,
  QrCode, ChevronRight, Trash2, Loader2, Paperclip,
  Image as ImageIcon, CreditCard, Calendar, RefreshCw, Users,
  Edit3, FileText, ArrowUp, ArrowDown, Minus
} from 'lucide-react'
import dynamic from 'next/dynamic'
import { addMonths, addWeeks, format, startOfMonth, endOfMonth } from 'date-fns'
import { useLocalSync } from '@/hooks/useLocalSync'
import MoneyInput from '@/components/MoneyInput'
import FinanceActionButton from '@/components/FinanceActionButton'
import BankLogo from '@/components/BankLogo'
import { useToast } from '@/contexts/ToastContext'
import ContextToggle, { useContext_ } from '@/components/ContextToggle'

const ReceiptModal = dynamic(() => import('@/components/ReceiptModal'), { ssr: false })
const CameraCapture = dynamic(() => import('@/components/CameraCapture'), { ssr: false })
const QRCodeScanner = dynamic(() => import('@/components/QRCodeScanner'), { ssr: false })
const IconPicker = dynamic(() => import('@/components/IconPicker'), { ssr: false })
const TransferModal = dynamic(() => import('@/components/TransferModal'), { ssr: false })
const ModalFinancing = dynamic(() => import('@/components/ModalFinancing'), { ssr: false })
const ModalEmprestimo = dynamic(() => import('@/components/ModalEmprestimo'), { ssr: false })
import { getDynamicIcon, normalizeIconName } from '@/lib/iconUtils'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'
import { useLocalData } from '@/hooks/useLocalData'
import { useTransactionsList } from '@/hooks/useTransactionsList'
import { useSafeDb } from '@/hooks/useSafeDb'
import { useSmartSearch, SmartSearchSuggestion } from '@/hooks/useSmartSearch'
import { db } from '@/lib/db'
import { createPortal } from 'react-dom'
import DatePickerSheet, { formatDateLabel } from '@/components/DatePickerSheet'
import {
  reconcileCardInvoiceCycle,
  splitMoneyIntoInstallments,
} from '@/lib/cardOperations'
import {
  filterTransactionCategories,
  findCompatibleCategory,
} from '@/lib/transactionCategoryOperations'
import { analyzeReceiptImage, findReceiptCategoryId, removeReceiptFileQuiet, uploadReceiptFile } from '@/lib/receiptOperations'
import {appendReceiptNotes,receiptItemNotes,removeReceiptNotes,restoreReceiptSuggestion,receiptNeedsReview,receiptMatchesScope,type ReceiptAutofill,type ReceiptOcrData} from '@/lib/receiptOcrDraft'

type TxType = 'income' | 'expense' | 'transfer'
type Repetition = 'once' | 'installments' | 'recurring'
type Frequency = 'weekly' | 'biweekly' | 'monthly' | 'bimonthly' | 'custom'

const CATEGORY_COLORS = [
  '#22c55e', '#ef4444', '#f97316', '#06b6d4',
  '#8b5cf6', '#eab308', '#94a3b8', '#ec4899', '#14b8a6',
]

function createLocalDate(dateString: string): Date {
  return new Date(dateString + 'T12:00:00')
}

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

function NewTransactionContent() {
  const { user } = useAuth()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { showToast } = useToast()
  const { vibrate, success, error: hapticError } = useHapticFeedback()
  const { safeAdd, safeUpdate } = useSafeDb()

  const { context: globalContext, appMode } = useContext_()
  const effectiveContext = appMode === 'personal_only' ? 'personal' : globalContext
  const { settings } = useUserSettings()
  const manualAccountRef = useRef(false)
  const [type, setType] = useState<TxType>(searchParams.get('type') === 'income' ? 'income' : 'expense')
  // R411: somente preenchimento inicial mediante escolha explicita na Busca.
  // Nao confirma, nao categoriza e nao grava sem submit do usuario.
  const [amountNum, setAmountNumRaw] = useState(() => {
    if (searchParams.get('intent') !== 'smart') return 0
    const candidate = Number(searchParams.get('amount') || '0')
    return Number.isFinite(candidate) && candidate > 0 && candidate <= 100000000
      ? Math.round(candidate * 100) / 100 : 0
  })
  const [isPaid, setIsPaid] = useState(() =>
    (searchParams.get('intent') !== 'smart' || searchParams.get('paid') !== '0') && (searchParams.get('date') || '') <= format(new Date(),'yyyy-MM-dd')
  )
  const [date, setDateRaw] = useState(() => {
    const value = searchParams.get('intent') === 'smart' ? searchParams.get('date') : null
    if (value && /^20\d{2}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(value)) {
      const parsed = new Date(`${value}T12:00:00`)
      if (!Number.isNaN(parsed.getTime()) && format(parsed, 'yyyy-MM-dd') === value) return value
    }
    return format(new Date(), 'yyyy-MM-dd')
  })
  const [desc, setDescRaw] = useState(() =>
    searchParams.get('intent') === 'smart' ? (searchParams.get('description') || '').slice(0, 160) : ''
  )
  const [notes, setNotes] = useState('')
  const [categoryId, setCategoryIdRaw] = useState('')
  const ocrAppliedRef=useRef<{amount?:ReceiptAutofill<number>;date?:ReceiptAutofill<string>;desc?:ReceiptAutofill<string>;category?:ReceiptAutofill<string>;notes?:string}>({})
  const manualRevision=useRef({amount:0,date:0,desc:0,category:0})
  const setAmountNum=useCallback((value:Parameters<typeof setAmountNumRaw>[0])=>{delete ocrAppliedRef.current.amount;manualRevision.current.amount++;setAmountNumRaw(value)},[])
  const setDate=useCallback((value:Parameters<typeof setDateRaw>[0])=>{delete ocrAppliedRef.current.date;manualRevision.current.date++;setDateRaw(value)},[])
  const setDesc=useCallback((value:Parameters<typeof setDescRaw>[0])=>{delete ocrAppliedRef.current.desc;manualRevision.current.desc++;setDescRaw(value)},[])
  const setCategoryId=useCallback((value:Parameters<typeof setCategoryIdRaw>[0])=>{delete ocrAppliedRef.current.category;manualRevision.current.category++;setCategoryIdRaw(value)},[])
  const receiptFieldsRef=useRef({amountNum,date,desc,categoryId,notes})
  receiptFieldsRef.current={amountNum,date,desc,categoryId,notes}
  const clearReceiptSuggestions=()=>{
    const applied=ocrAppliedRef.current
    ocrAppliedRef.current={}
    const current=receiptFieldsRef.current
    receiptFieldsRef.current={
      amountNum:restoreReceiptSuggestion(current.amountNum,applied.amount),
      date:restoreReceiptSuggestion(current.date,applied.date),
      desc:restoreReceiptSuggestion(current.desc,applied.desc),
      categoryId:restoreReceiptSuggestion(current.categoryId,applied.category),
      notes:applied.notes?removeReceiptNotes(current.notes,applied.notes):current.notes,
    }
    setAmountNumRaw(current=>restoreReceiptSuggestion(current,applied.amount))
    setDateRaw(current=>restoreReceiptSuggestion(current,applied.date))
    setDescRaw(current=>restoreReceiptSuggestion(current,applied.desc))
    setCategoryIdRaw(current=>restoreReceiptSuggestion(current,applied.category))
    if(applied.notes)setNotes(current=>removeReceiptNotes(current,applied.notes!))
  }
  const [accountId, setAccountId] = useState('')
  const [creditCardId, setCreditCardId] = useState('')
  const [contactId, setContactId] = useState('')
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [showDetails, setShowDetails] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [committed,setCommitted]=useState(false)
  // R394: trava sincrona entre eventos do mesmo formulario.
  const submitLockRef = useRef(false)
  const committedFlight = useRef(false)
  const mountedRef = useRef(true)
  const receiptFlight = useRef(false)
  const scope = JSON.stringify([user?.id,effectiveContext,type])
  const scopeRef = useRef(scope)
  const scopeEpochRef=useRef(0)
  if(scopeRef.current!==scope){scopeEpochRef.current++;scopeRef.current=scope}
  const receiptScopeRef=useRef<string|null>(null)
  const receiptEpochRef=useRef<number|null>(null)
  const receiptReadRef=useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      const staged = stagedReceiptUrlRef.current
      if (!submitLockRef.current && !receiptFlight.current && staged && staged !== committedReceiptUrlRef.current) {
        void removeReceiptFileQuiet(staged)
      }
    }
  }, [])

  // NOVO: busca inteligente
  const [showSuggestions, setShowSuggestions] = useState(false)
  const suggestions = useSmartSearch(desc, effectiveContext as 'dfl' | 'personal', type === 'income' ? 'income' : 'expense')

  const applySuggestion = (s: SmartSearchSuggestion) => {
    vibrate([10])
    setDesc(s.description)

    if (s.category_id) {
      const categoryIsValid = (localCategories || []).some(
        (category: any) =>
          category.id === s.category_id &&
          category.type === (type === 'income' ? 'income' : 'expense')
      )

      setCategoryId(categoryIsValid ? s.category_id : '')
    }

    if (s.credit_card_id && type === 'expense') {
      manualAccountRef.current = true
      setCreditCardId(s.credit_card_id)
      setAccountId('')
    } else if (s.account_id) {
      manualAccountRef.current = true
      setAccountId(s.account_id)
      setCreditCardId('')
    }

    setShowSuggestions(false)
  }

  const [receiptUrl, setReceiptUrl] = useState<string | null>(null)
  const stagedReceiptUrlRef = useRef<string | null>(null)
  const committedReceiptUrlRef = useRef<string | null>(null)
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null)
  const [receiptName, setReceiptName] = useState<string>('')
  const [receiptType, setReceiptType] = useState<'image' | 'pdf' | null>(null)
  const [uploading, setUploading] = useState(false)
  const [ocrDraft,setOcrDraft]=useState<ReceiptOcrData|null>(null)
  const ocrScopeRef=useRef(scope)
  const [ocrPath,setOcrPath]=useState<string|null>(null)

  const [installments, setInstallments] = useState(2)

  const [repetition, setRepetition] = useState<Repetition>('once')
  const [frequency, setFrequency] = useState<Frequency>('monthly')
  const [isRefund, setIsRefund] = useState(false)
  const [isReimbursable, setIsReimbursable] = useState(false)

  const [financingId, setFinancingId] = useState<string | null>(null)
  const [loanId, setLoanId] = useState<string | null>(null)

  const [showFinancingModal, setShowFinancingModal] = useState(false)
  const [showLoanModal, setShowLoanModal] = useState(false)
  const [showCustomRecurrenceModal, setShowCustomRecurrenceModal] = useState(false)
  const [customParcels, setCustomParcels] = useState(12)
  const [customInterval, setCustomInterval] = useState(1)

  const [showQRScanner, setShowQRScanner] = useState(false)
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

  const [showCreateCatModal, setShowCreateCatModal] = useState(false)
  const [showIconPicker, setShowIconPicker] = useState(false)
  const [newCatName, setNewCatName] = useState('')
  const [newCatIcon, setNewCatIcon] = useState('Utensils')
  const [newCatColor, setNewCatColor] = useState('#22c55e')
  const [savingCategory, setSavingCategory] = useState(false)

  const [showCreateAccModal, setShowCreateAccModal] = useState(false)
  const [newAccName, setNewAccName] = useState('')
  const [newAccColor, setNewAccColor] = useState('#14b8a6')
  const [savingAccount, setSavingAccount] = useState(false)

  const [showCreateTagModal, setShowCreateTagModal] = useState(false)
  const [newTagName, setNewTagName] = useState('')
  const [newTagColor, setNewTagColor] = useState('#22c55e')
  const [savingTag, setSavingTag] = useState(false)

  const { isOnline } = useLocalSync()

  // DADOS AUXILIARES (useLocalData mantido para joins)
  const { data: accounts } = useLocalData({ table: 'accounts' as any, filters: { context: effectiveContext } })
  const { data: localCategories } = useLocalData({ table: 'categories' as any, filters: { context: effectiveContext, type: type === 'income' ? 'income' : 'expense' } })
  const { data: tags } = useLocalData({ table: 'tags' as any, filters: { context: effectiveContext } })
  const { data: creditCards } = useLocalData({ table: 'credit_cards' as any, filters: { context: effectiveContext, is_archived: false } })
  const { data: contacts } = useLocalData({ table: 'contacts' as any, filters: { context: effectiveContext } })
  const { data: budgets } = useLocalData({ table: 'budgets' as any, filters: { context: effectiveContext } })
  const requestedContactId = searchParams.get('contact_id')

  const validCategories = useMemo(
    () =>
      filterTransactionCategories(
        localCategories || [],
        type,
        effectiveContext
      ),
    [
      localCategories,
      type,
      effectiveContext,
    ]
  )

  const mainCategories = useMemo(() => {
    return validCategories
      .filter((c: any) => !c.parent_id)
      .sort((a: any, b: any) => {
        const orderA = a.order_index ?? 9999
        const orderB = b.order_index ?? 9999
        if (orderA !== orderB) return orderA - orderB
        return (a.name || '').localeCompare(b.name || '')
      })
  }, [validCategories])

  const subcategories = useMemo(() => {
    const subCats = validCategories.filter((c: any) => c.parent_id)
    const subsMap: Record<string, any[]> = {}
    subCats.forEach((sub: any) => {
      if (!subsMap[sub.parent_id]) subsMap[sub.parent_id] = []
      subsMap[sub.parent_id].push(sub)
    })
    return subsMap
  }, [validCategories])

  const allCategoriesFlat = useMemo(
    () => validCategories,
    [validCategories]
  )

  useEffect(() => {
    manualAccountRef.current = false
    setAccountId('')
    setCategoryId('')
    setCreditCardId('')
    setContactId('')
    setSelectedTags([])
    setFinancingId(null)
    setLoanId(null)
    setIsReimbursable(false)
  }, [effectiveContext,setCategoryId])

  useEffect(() => {
    if (manualAccountRef.current || creditCardId || accountId || type === 'transfer') return
    const suggested = validDefaultAccountId(settings, effectiveContext, accounts || [])
    if (suggested) setAccountId(suggested)
  }, [settings, effectiveContext, accounts, accountId, creditCardId, type])

  useEffect(() => {
    if (!requestedContactId) return

    const existsInCurrentContext = (contacts || []).some(
      (contact: any) => contact.id === requestedContactId
    )

    if (existsInCurrentContext) {
      setContactId(requestedContactId)
    }
  }, [contacts, requestedContactId])

  const formatCurrency = (val: number) => `R$ ${(val || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  const handleDateChange = (newDateStr: string) => {
    vibrate([5])
    setDate(newDateStr)
    setIsPaid(current => settlementAfterDateChange(current, newDateStr, format(new Date(), 'yyyy-MM-dd')))
  }

  const isIncome = type === 'income'

  const handleTypeChange = useCallback((nextType: 'income' | 'expense') => {
    if (type === nextType || submitLockRef.current || committedFlight.current || receiptFlight.current || stagedReceiptUrlRef.current) return

    vibrate([10])

    setType(nextType)

    // Categoria é vinculada semanticamente ao tipo da transação.
    // Nunca preservamos uma categoria de Receita em Despesa ou vice-versa.
    setCategoryId('')
    setShowCatModal(false)
    setSelectedParentCat(null)
    setShowSuggestions(false)

    // Campos exclusivamente de despesa não podem sobreviver
    // quando o usuário transforma o lançamento em Receita.
    if (nextType === 'income') {
      setCreditCardId('')
      setFinancingId(null)
      setLoanId(null)
      setIsRefund(false)
    }
  }, [type, vibrate,setCategoryId])

  const themeColor = isIncome ? 'text-emerald-500' : 'text-red-500'
  const toggleBgClass = isPaid ? (isIncome ? 'bg-emerald-500' : 'bg-teal-600') : 'bg-gray-200 dark:bg-slate-700'
  const toggleTracks = isPaid ? 'translate-x-7' : 'translate-x-1'
  const settlementTitle = creditCardId
    ? 'Lançado na fatura'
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
        ? 'Fica pendente e não entra no saldo até você receber.'
        : 'Fica pendente e não reduz o saldo até você pagar.'

  const selectedCat =
    findCompatibleCategory(
      allCategoriesFlat,
      categoryId,
      type,
      effectiveContext
    )
  const selectedAcc = (accounts || []).find((a: any) => a.id === accountId)
  const selectedCard = (creditCards || []).find((c: any) => c.id === creditCardId)
  const selectedContact = (contacts || []).find((c: any) => c.id === contactId)

  const toggleTag = useCallback((id: string) => {
    vibrate([10])
    setSelectedTags((prev) => {
      if (prev.includes(id)) return prev.filter((t) => t !== id)
      if (prev.length >= 5) return prev
      return [...prev, id]
    })
  }, [vibrate])

  const budgetMonthStart = useMemo(
    () => format(startOfMonth(createLocalDate(date)), 'yyyy-MM-dd'),
    [date]
  )
  const budgetMonthEnd = useMemo(
    () => format(endOfMonth(createLocalDate(date)), 'yyyy-MM-dd'),
    [date]
  )

  const { data: budgetTransactions } = useTransactionsList(
    effectiveContext as 'dfl' | 'personal',
    categoryId
      ? { category_id: categoryId, status: 'done', type: 'expense' }
      : undefined,
    budgetMonthStart,
    budgetMonthEnd
  )

  const budgetAlert = useMemo(() => {
    if (!categoryId || amountNum <= 0 || type !== 'expense') return null

    const budget = (budgets || []).find((item: any) => item.category_id === categoryId)
    if (!budget) return null

    const spent = (budgetTransactions || []).reduce(
      (total: number, tx: any) => total + safeNum(tx.amount),
      0
    )
    const limit = safeNum(budget.amount)
    if (limit <= 0) return null

    const projected = spent + amountNum
    const percent = (projected / limit) * 100

    if (projected > limit) {
      return {
        message: `Este lançamento ultrapassa o orçamento “${budget.name}”. Já realizado: ${formatCurrency(spent)}.`,
        type: 'danger' as const,
      }
    }

    if (percent >= 80) {
      return {
        message: `Este lançamento leva o orçamento a ${percent.toFixed(0)}% de ${formatCurrency(limit)}.`,
        type: 'warning' as const,
      }
    }

    return null
  }, [categoryId, amountNum, type, budgets, budgetTransactions])

  const uploadFile = async (file: File) => {
    if (!user?.id || receiptFlight.current || submitLockRef.current || committedFlight.current) return
    receiptFlight.current = true
    const startedScope = scope
    const startedEpoch=scopeEpochRef.current
    const active = () => mountedRef.current && scopeRef.current === startedScope && scopeEpochRef.current===startedEpoch
    const startedRevision={...manualRevision.current}
    const previousReceipt = stagedReceiptUrlRef.current
    setUploading(true)

    try {
      const uploaded = await uploadReceiptFile({ userId: user.id, file })
      if (!active()) { await removeReceiptFileQuiet(uploaded.path); return }
      clearReceiptSuggestions()
      stagedReceiptUrlRef.current = uploaded.path
      receiptScopeRef.current=startedScope
      receiptEpochRef.current=startedEpoch
      receiptReadRef.current=false
      setOcrDraft(null);setOcrPath(null)
      setReceiptPreview(null)
      setReceiptUrl(uploaded.path)
      if (previousReceipt && previousReceipt !== uploaded.path) void removeReceiptFileQuiet(previousReceipt)
      setReceiptName(uploaded.displayName)
      setReceiptType(uploaded.kind)

      if (uploaded.kind === 'image') {
        const reader = new FileReader()
        reader.onload = (event) => { if(active()&&stagedReceiptUrlRef.current===uploaded.path) setReceiptPreview(event.target?.result as string) }
        reader.readAsDataURL(file)
      } else {
        setReceiptPreview(null)
      }

      success()
      showToast('Comprovante anexado.', 'success')

      if (uploaded.kind === 'image' && type === 'expense') {
        try {
          const ocrData = await analyzeReceiptImage(uploaded.url)
          if (!active()) return

          if(stagedReceiptUrlRef.current!==uploaded.path)return
          ocrScopeRef.current=startedScope;setOcrPath(uploaded.path);setOcrDraft(ocrData)
          receiptReadRef.current=true
          const current=receiptFieldsRef.current
          const unchanged=(field:keyof typeof startedRevision)=>manualRevision.current[field]===startedRevision[field]
          const applied=ocrAppliedRef.current
          if (unchanged('amount')&&current.amountNum===0&&typeof ocrData.amount==='number'&&Number.isFinite(ocrData.amount)&&ocrData.amount>0){
            applied.amount={previous:0,value:ocrData.amount};setAmountNumRaw(ocrData.amount)
          }
          if (unchanged('date')&&current.date===format(new Date(),'yyyy-MM-dd')&&typeof ocrData.date==='string'&&ocrData.date){
            applied.date={previous:current.date,value:ocrData.date};setDateRaw(ocrData.date)
          }
          if (unchanged('desc')&&!current.desc.trim()&&typeof ocrData.description==='string'&&ocrData.description.trim()){
            const value=ocrData.description.trim();applied.desc={previous:current.desc,value};setDescRaw(value)
          }
          const extractedNotes=receiptItemNotes(ocrData)
          if(extractedNotes&&!current.notes.includes(extractedNotes)){
            applied.notes=extractedNotes;setNotes(value=>appendReceiptNotes(value,extractedNotes))
          }
          const suggestedCategoryId=findReceiptCategoryId(localCategories||[],ocrData.suggested_category,'expense',effectiveContext as 'dfl'|'personal')
          if(unchanged('category')&&!current.categoryId&&suggestedCategoryId){
            applied.category={previous:current.categoryId,value:suggestedCategoryId};setCategoryIdRaw(suggestedCategoryId)
          }
          vibrate([50, 100, 50])
          const needsReview=receiptNeedsReview(ocrData)
          showToast(needsReview?'Leitura parcial. Confira os dados e o total.':'Sugestões extraídas. Revise antes de salvar.',needsReview?'warning':'success')
        } catch (ocrError) {
          console.error('Erro OCR:', ocrError)
          if(active()) showToast('Comprovante anexado. A leitura automática não ficou disponível.', 'warning')
        }
      }
    } catch {
      if(active()) { hapticError(); showToast('Não foi possível anexar o novo comprovante. Confira o arquivo selecionado.', 'error') }
    } finally {
      receiptFlight.current = false
      if (mountedRef.current) setUploading(false)
      else if (stagedReceiptUrlRef.current && stagedReceiptUrlRef.current !== committedReceiptUrlRef.current) void removeReceiptFileQuiet(stagedReceiptUrlRef.current)
    }
  }

  const handleRemoveReceipt = async () => {
    if (receiptFlight.current || submitLockRef.current || committedFlight.current) return
    receiptFlight.current=true
    setUploading(true)
    vibrate([10])
    const staged=stagedReceiptUrlRef.current
    stagedReceiptUrlRef.current = null
    receiptScopeRef.current=null
    receiptEpochRef.current=null
    receiptReadRef.current=false
    clearReceiptSuggestions()
    setOcrDraft(null);setOcrPath(null)
    setReceiptUrl(null)
    setReceiptPreview(null)
    setReceiptName('')
    setReceiptType(null)
    try { if(staged)await removeReceiptFileQuiet(staged) } finally {receiptFlight.current=false;if(mountedRef.current)setUploading(false)}
    if(mountedRef.current)showToast('Comprovante removido.', 'success')
  }

  const handleCameraCapture = (file: File) => {
    uploadFile(file)
    setShowCamera(false)
  }

  const handleQRResult = (text: string) => {
    let extractedAmount: string | null = null
    let extractedDesc: string | null = null

    if (text.startsWith('000201')) {
      const amountMatch = text.match(/54(\d{2})(\d+)/)
      if (amountMatch) {
        const num = parseFloat(amountMatch[2]) / 100
        extractedAmount = num.toFixed(2).replace('.', ',')
      }
      const nameMatch = text.match(/26(\d{2})([^5]+)/)
      if (nameMatch) extractedDesc = `PIX: ${nameMatch[2].trim()}`
    } else if (text.includes('|') && text.includes('BOLETO')) {
      extractedDesc = text.split('|')[0]?.trim()
    } else {
      extractedDesc = text.length > 30 ? text.substring(0, 30) + '...' : text
    }

    if (extractedAmount) {
      setAmountNum(parseFloat(extractedAmount.replace(',', '.')))
    }
    if (extractedDesc) setDesc(extractedDesc)
    vibrate([10, 50])
  }

  const handleSaveCategory = async () => {
    if (!user?.id) {
      hapticError()
      showToast('Sessão expirada. Entre novamente.', 'error')
      return
    }

    const cleanName = newCatName.trim().replace(/\\s+/g, ' ')
    if (!cleanName) {
      hapticError()
      showToast('Informe o nome da categoria.', 'warning')
      return
    }

    const categoryType = type === 'income' ? 'income' : 'expense'
    const normalizedName = cleanName.toLocaleLowerCase('pt-BR')

    setSavingCategory(true)

    try {
      /*
       * A checagem de duplicidade não usa validCategories porque essa
       * lista omite arquivadas. A base inteira do usuário impede criar
       * uma segunda categoria equivalente escondida no histórico.
       */
      const userCategories = await db.categories
        .where('user_id')
        .equals(user.id)
        .toArray()

      const duplicate = userCategories.find((category: any) =>
        category.context === effectiveContext &&
        category.type === categoryType &&
        String(category.name || '')
          .trim()
          .replace(/\\s+/g, ' ')
          .toLocaleLowerCase('pt-BR') === normalizedName
      )

      if (duplicate) {
        if (duplicate.is_archived === true) {
          const restored = await safeUpdate(
            'categories',
            duplicate.id,
            {
              is_archived: false,
              updated_at: new Date().toISOString(),
            }
          )

          if (!restored.success) {
            throw new Error(restored.error)
          }

          setCategoryId(duplicate.id)
          setShowIconPicker(false)
          setShowCreateCatModal(false)
          setNewCatName('')
          setNewCatIcon('Utensils')
          setNewCatColor('#22c55e')
          success()
          showToast('Categoria restaurada e selecionada.', 'success')
          return
        }

        setCategoryId(duplicate.id)
        setShowIconPicker(false)
        setShowCreateCatModal(false)
        setNewCatName('')
        setNewCatIcon('Utensils')
        setNewCatColor('#22c55e')
        hapticError()
        showToast('Essa categoria já existe. Selecionei a existente.', 'warning')
        return
      }

      const id = crypto.randomUUID()
      const newOrderIndex =
        mainCategories.length > 0
          ? Math.max(...mainCategories.map((category: any) => category.order_index || 0)) + 1
          : 0

      const payload = {
        id,
        user_id: user.id,
        name: cleanName,
        icon: normalizeIconName(newCatIcon) || 'Tag',
        color: newCatColor,
        context: effectiveContext,
        type: categoryType,
        parent_id: null,
        is_default: false,
        is_archived: false,
        order_index: newOrderIndex,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        sync_status: 'pending',
        sync_attempts: 0,
      }

      const res = await safeAdd('categories', payload)
      if (!res.success) throw new Error(res.error)

      setCategoryId(id)
      setShowIconPicker(false)
      setShowCreateCatModal(false)
      setNewCatName('')
      setNewCatIcon('Utensils')
      setNewCatColor('#22c55e')
      success()
      showToast('Categoria criada e selecionada.', 'success')
    } catch (err: any) {
      hapticError()
      showToast(
        err?.message
          ? `Erro ao criar categoria: ${err.message}`
          : 'Não foi possível criar a categoria.',
        'error'
      )
    } finally {
      setSavingCategory(false)
    }
  }

  const handleSaveAccount = async () => {
    if (!user?.id || !newAccName.trim()) return

    const cleanName = newAccName.trim()
    setSavingAccount(true)
    try {
      const id = crypto.randomUUID()
      const payload = {
        id, user_id: user.id, name: cleanName, color: newAccColor, context: effectiveContext,
        balance: 0, is_archived: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        sync_status: 'pending', sync_attempts: 0,
      }

      const res = await safeAdd('accounts', payload)
      if (!res.success) throw new Error(res.error)

      manualAccountRef.current = true
      setAccountId(id)
      setShowCreateAccModal(false)
      setNewAccName('')
      success()
      showToast('Conta criada e selecionada.', 'success')
    } catch (err: any) {
      hapticError()
      showToast(`Erro ao criar conta: ${err.message}`, 'error')
    } finally {
      setSavingAccount(false)
    }
  }

  const handleSaveTag = async () => {
    if (!user?.id || !newTagName.trim()) return

    const cleanName = newTagName.trim()
    const duplicate = (tags || []).some((tag: any) =>
      String(tag.name || '').trim().toLowerCase() === cleanName.toLowerCase()
    )

    if (duplicate) {
      hapticError()
      showToast('Já existe uma tag com este nome.', 'warning')
      return
    }

    setSavingTag(true)
    try {
      const id = crypto.randomUUID()
      const payload = {
        id, user_id: user.id, name: cleanName, color: newTagColor, context: effectiveContext,
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(), sync_status: 'pending', sync_attempts: 0,
      }

      const res = await safeAdd('tags', payload)
      if (!res.success) throw new Error(res.error)

      setSelectedTags((prev) => (prev.length < 5 ? [...prev, id] : prev))
      setShowCreateTagModal(false)
      setNewTagName('')
      success()
      showToast('Tag criada.', 'success')
    } catch (err: any) {
      hapticError()
      showToast(`Erro ao criar tag: ${err.message}`, 'error')
    } finally {
      setSavingTag(false)
    }
  }

  // FUNÇÃO HANDLE SAVE CORRIGIDA (COM VALIDAÇÃO DE CONTA OBRIGATÓRIA)
  const handleSave = useCallback(async () => {
    if (submitLockRef.current || isSubmitting || committedFlight.current || receiptFlight.current) return
    if (!user?.id) { showToast('Sessão expirada. Entre novamente.', 'error'); return }
    if(appMode===null){showToast('Aguarde a confirmação do contexto da conta.','info');return}
    if(receiptUrl&&!receiptMatchesScope(receiptScopeRef.current,receiptEpochRef.current,scopeRef.current,scopeEpochRef.current)){showToast('O contexto do comprovante mudou. Remova ou anexe novamente antes de salvar.','warning');return}
    if(receiptReadRef.current&&repetition!=='once'){showToast('Confirme este comprovante como uma única despesa.','warning');return}
    if (!Number.isFinite(amountNum) || amountNum <= 0) { hapticError(); showToast('Informe um valor maior que zero.', 'warning'); return }

    if (!creditCardId && isPaid && date > format(new Date(),'yyyy-MM-dd')) { showToast('Uma data futura não pode ser registrada como liquidada. Marque como pendente ou ajuste a data.','warning'); return }

    // Conta só é obrigatória quando a movimentação já foi efetivada.
    // Pendências podem existir antes de sabermos em qual conta serão
    // recebidas ou pagas.
    if (!creditCardId && isPaid && !accountId) {
      hapticError()
      showToast(
        isIncome
          ? 'Selecione a conta onde o valor foi recebido.'
          : 'Selecione a conta usada para o pagamento.',
        'warning'
      )
      return
    }

    if (categoryId && !selectedCat) {
      hapticError()
      showToast(
        'Categoria incompatível com o tipo da transação.',
        'warning'
      )
      return
    }

    if (type !== 'income' && type !== 'expense') { showToast('Use a transferência entre contas para este movimento.','warning'); return }
    if (isReimbursable && appMode !== 'full') { showToast('O reembolso entre contextos exige o modo Pessoal + Empresa.','warning');return }
    submitLockRef.current = true
    setIsSubmitting(true)
    try {
    const finalDescription = desc.trim() || selectedCat?.name || 'Transação sem nome'

    let finalNotes = notes
    if (type === 'expense') {
      const flags = []
      if (isRefund) flags.push('[Devolução/Estorno]')
      if (financingId) flags.push('[Financiamento]')
      if (loanId) flags.push('[Empréstimo]')
      if (flags.length > 0) finalNotes = `${flags.join(' ')} ${finalNotes}`.trim()
    }

    let totalParcels = 1
    let recurringGroupId: string | null = null

    if (repetition === 'installments') {
      totalParcels = installments
      recurringGroupId = crypto.randomUUID()
    } else if (repetition === 'recurring') {
      recurringGroupId = crypto.randomUUID()
      switch (frequency) {
        case 'weekly': totalParcels = 52; break
        case 'biweekly': totalParcels = 24; break
        case 'monthly': totalParcels = 12; break
        case 'bimonthly': totalParcels = 6; break
        case 'custom': totalParcels = customParcels; break
        default: totalParcels = 12
      }
    }

    const installmentAmounts =
      repetition === 'installments'
        ? splitMoneyIntoInstallments(
            amountNum,
            totalParcels
          )
        : Array.from(
            { length: totalParcels },
            () => amountNum
          )

      const baseDate = createLocalDate(date)

      await db.transaction(
        'rw',
        [db.accounts,db.credit_cards,db.credit_invoices,db.transactions,db.syncQueue,db.categories,db.contacts,db.tags,db.financings,db.loans],
        async () => {
          const owned = (row: {user_id?:string;context?:string;is_archived?:boolean}|undefined) => !!row && row.user_id===user.id && row.context===effectiveContext && !row.is_archived
          if (accountId && !creditCardId && !owned(await db.accounts.get(accountId))) throw new Error('Selecione uma conta ativa do contexto deste lançamento.')
          if (categoryId) { const row=await db.categories.get(categoryId); if(!owned(row)||row?.type!==type) throw new Error('Selecione uma categoria válida deste contexto.') }
          if (contactId && !owned(await db.contacts.get(contactId))) throw new Error('Contato não pertence ao contexto deste lançamento.')
          for (const tagId of selectedTags) if(!owned(await db.tags.get(tagId))) throw new Error('Uma tag não pertence ao contexto deste lançamento.')
          if (financingId && !owned(await db.financings.get(financingId))) throw new Error('Financiamento não pertence ao contexto deste lançamento.')
          if (loanId && !owned(await db.loans.get(loanId))) throw new Error('Empréstimo não pertence ao contexto deste lançamento.')
          let freshCard: any = null

          if (creditCardId) {
            freshCard =
              await db.credit_cards.get(
                creditCardId
              )

            if (
              !freshCard ||
              freshCard.user_id !== user.id || freshCard.context !== effectiveContext || freshCard.is_archived
            ) {
              throw new Error(
                'Cartão selecionado não está disponível.'
              )
            }
          }
          for (let i = 0; i < totalParcels; i++) {
            const installmentAmount =
              installmentAmounts[i] || 0
          let installmentDate: string

          if (repetition === 'recurring') {
            if (frequency === 'weekly') installmentDate = format(addWeeks(baseDate, i), 'yyyy-MM-dd')
            else if (frequency === 'biweekly') installmentDate = format(addWeeks(baseDate, i * 2), 'yyyy-MM-dd')
            else if (frequency === 'monthly') installmentDate = format(addMonths(baseDate, i), 'yyyy-MM-dd')
            else if (frequency === 'bimonthly') installmentDate = format(addMonths(baseDate, i * 2), 'yyyy-MM-dd')
            else installmentDate = format(addMonths(baseDate, i * customInterval), 'yyyy-MM-dd')
          } else {
            installmentDate = format(addMonths(baseDate, i), 'yyyy-MM-dd')
          }

          const todayIso = format(new Date(), 'yyyy-MM-dd')
          const isFutureOccurrence = installmentDate > todayIso
          const occurrenceIsSettled =
            !creditCardId &&
            isPaid &&
            !isFutureOccurrence

          const txId = crypto.randomUUID()
          const payload: any = {
            id: txId,
            user_id: user.id,
            type,
            amount: installmentAmount,
            description: finalDescription,
            category_id: categoryId || null,
            account_id: creditCardId ? null : (accountId || null),
            credit_card_id: creditCardId || null,

            /*
             * Compra no cartão é obrigação da fatura.
             * O saldo da conta só será alterado quando a fatura
             * for liquidada.
             */
            affects_balance:
              creditCardId
                ? false
                : occurrenceIsSettled,

            contact_id: contactId || null,
            tag_ids: selectedTags.length > 0 ? selectedTags : null,
            date: installmentDate,
            status:
              creditCardId
                ? 'pending'
                : occurrenceIsSettled
                  ? 'done'
                  : 'pending',
            context: effectiveContext,
            receipt_url: i === 0 ? receiptUrl : null,
            notes: finalNotes || null,
            recurring_group_id: recurringGroupId,

            /*
             * Parcelamento e recorrência passam a ter contratos
             * distinguíveis sem coluna nova:
             *
             * - parcelamento possui total_installments;
             * - recorrência possui grupo + índice da ocorrência,
             *   mas total_installments permanece null.
             */
            installment_index:
              repetition === 'once'
                ? 1
                : i + 1,

            total_installments:
              repetition === 'installments'
                ? totalParcels
                : repetition === 'recurring'
                  ? null
                  : 1,
            financing_id: financingId,
            loan_id: loanId,
            is_reimbursable: isReimbursable,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            sync_status: 'pending',
            sync_attempts: 0,
          }

          const res = await safeAdd('transactions', payload)
          if (!res.success) throw new Error(res.error)

          if (
            accountId &&
            !creditCardId &&
            occurrenceIsSettled
          ) {
            await applyAccountCashDelta(user.id, accountId,
              type === 'income' ? installmentAmount : -installmentAmount,
              effectiveContext)

          }

          if (freshCard) {
            await reconcileCardInvoiceCycle({
              userId: user.id,
              card: freshCard,
              transactionDate:
                installmentDate,
            })
          }

          if (isReimbursable && i === 0) {
             const otherContext = effectiveContext === 'dfl' ? 'personal' : 'dfl'
             const reimbTxId = crypto.randomUUID()

             const reimbResult = await safeAdd('transactions', {
               id: reimbTxId, user_id: user.id, type: type === 'expense' ? 'income' : 'expense', amount: installmentAmount,
               description: `Reembolso: ${finalDescription}`, date: installmentDate, status: 'pending', context: otherContext,
               category_id: null, linked_transaction_id: txId, is_reimbursable: true,
               created_at: new Date().toISOString(), updated_at: new Date().toISOString(), sync_status: 'pending', sync_attempts: 0,
             })
             if (!reimbResult.success) throw new Error(reimbResult.error || 'Erro ao criar reembolso vinculado')

             const linkResult = await safeUpdate('transactions', txId, { linked_transaction_id: reimbTxId })
             if (!linkResult.success) throw new Error(linkResult.error || 'Erro ao vincular reembolso')
          }
        }
      })

      committedFlight.current = true
      committedReceiptUrlRef.current = receiptUrl
      stagedReceiptUrlRef.current = null
      if (!mountedRef.current) return
      setCommitted(true)
      success()
      const transactionLabel = type === 'income' ? 'Receita' : 'Despesa'
      showToast(
        totalParcels > 1 ? `${totalParcels} lançamentos registrados neste aparelho.` : `${transactionLabel} registrada neste aparelho.`,
        'success',
        {title:'Gravação local concluída',lines:[`${totalParcels} ${totalParcels===1?'lançamento confirmado':'lançamentos confirmados'} no armazenamento local.`,isOnline?'A confirmação remota será verificada pela sincronização.':'Sem conexão: confirmação remota pendente.',...(isReimbursable?['Reembolso vinculado criado no lote local.']:[])]}
      )
      router.replace('/transactions')
    } catch (e: any) {
      if(mountedRef.current) { if(!committedFlight.current)hapticError(); showToast(committedFlight.current?'Lançamento já registrado. Retorne às transações para conferir.':`Erro ao salvar transação: ${e.message}`,committedFlight.current?'warning':'error') }
    } finally {
      submitLockRef.current = false
      if (mountedRef.current) setIsSubmitting(false)
      if (!mountedRef.current && !committedFlight.current && stagedReceiptUrlRef.current) void removeReceiptFileQuiet(stagedReceiptUrlRef.current)
    }
  }, [isSubmitting, user, amountNum, type, categoryId, desc, repetition, installments, frequency, creditCardId, isRefund, isPaid, accountId, contactId, selectedTags, receiptUrl, notes, financingId, loanId, isReimbursable, isOnline, router, showToast, effectiveContext, customInterval, customParcels, success, hapticError, safeAdd, safeUpdate, date, selectedCat, isIncome, appMode])

  const AttachmentIcon = useMemo(() => {
    if (uploading) return <Loader2 size={20} className="animate-spin text-teal-600" />
    if (receiptUrl) {
      if (receiptType === 'pdf') return <Paperclip size={20} className="text-teal-600 dark:text-teal-400" />
      return <ImageIcon size={20} className="text-teal-600 dark:text-teal-400" />
    }
    return <Camera size={20} className="text-gray-700 dark:text-gray-300" />
  }, [uploading, receiptUrl, receiptType])

  return (
    <div aria-busy={isSubmitting} className="mx-auto min-h-full w-full max-w-2xl bg-[#F7F6F2] pb-28 dark:bg-[#0E151B]">

      {/* HEADER */}
      <div className="app-topbar border-b border-black/[0.06] bg-[#F7F6F2]/95 px-4 pb-3 pt-3 backdrop-blur-xl dark:border-white/[0.07] dark:bg-[#0E151B]/95">
        <div className="flex items-center justify-between gap-2.5">
          <button
            onClick={() => { if (isSubmitting) return; vibrate([5]); router.replace('/transactions'); }}
            disabled={isSubmitting}
            className="h-10 w-10 flex items-center justify-center rounded-[14px] border border-black/5 dark:border-white/10 bg-white dark:bg-[#131C24] active:scale-[0.98] transition-transform shrink-0 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            type="button" aria-label="Voltar para transações" title="Voltar para transações">
            <ChevronLeft size={20} className="text-gray-700 dark:text-gray-300" />
          </button>

          <div className="flex-1 min-w-0 text-center">
            <h1 className="font-semibold text-[15px] min-[360px]:text-[18px] text-gray-900 dark:text-[#F3F5F7] capitalize leading-tight">
              {isIncome ? 'Nova receita' : 'Nova despesa'}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 min-[360px]:gap-2 shrink-0">
            <button
              disabled={isSubmitting || uploading}
              onClick={() => { setShowQRScanner(true); vibrate([10]) }}
              className="h-10 w-10 flex items-center justify-center rounded-[14px] border border-black/5 dark:border-white/10 bg-white dark:bg-[#131C24] active:scale-[0.98] transition-transform touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              type="button" aria-label="Ler QR Code" title="Ler QR Code">
              <QrCode size={18} className="text-gray-700 dark:text-gray-300" />
            </button>

            <button
              disabled={isSubmitting || uploading}
              onClick={() => { setShowReceiptModal(true); vibrate([10]) }}
              className="h-10 w-10 flex items-center justify-center rounded-[14px] border border-black/5 dark:border-white/10 bg-white dark:bg-[#131C24] active:scale-[0.98] transition-transform touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              type="button" aria-label="Adicionar comprovante" title="Adicionar comprovante">
              {AttachmentIcon}
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex justify-center">
          <fieldset disabled={isSubmitting||uploading||!!receiptUrl} className="w-full"><ContextToggle /></fieldset>
        </div>
      </div>

      {/* CORPO DO FORMULÁRIO - COM pb-40 PARA O BOTÃO FICAR VISÍVEL */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-3 pb-40">
        <fieldset disabled={isSubmitting||committed} className="min-w-0 space-y-3">

          {/* HERO UNIFICADO: TIPO + VALOR (AV01 — sem caixas aninhadas) */}
          <div className="rounded-[24px] border border-black/[0.06] bg-white p-4 shadow-sm dark:border-white/[0.07] dark:bg-[#131C24]">
            <div className="grid grid-cols-2 gap-1 rounded-[16px] bg-[#F7F6F2] p-1 dark:bg-[#0E151B]/75">
              <button
                type="button"
                disabled={uploading||!!receiptUrl}
                onClick={() => handleTypeChange('expense')}
                aria-pressed={type === 'expense'}
                className={`flex h-10 items-center justify-center gap-2 rounded-[12px] text-[13px] font-semibold transition-all active:scale-[0.98] ${
                  type === 'expense'
                    ? 'bg-red-500/10 text-red-600 shadow-sm dark:bg-red-500/15 dark:text-red-400'
                    : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
                }`}
              >
                <ArrowDown size={16} />
                Despesa
              </button>

              <button
                type="button"
                disabled={uploading||!!receiptUrl}
                onClick={() => handleTypeChange('income')}
                aria-pressed={type === 'income'}
                className={`flex h-10 items-center justify-center gap-2 rounded-[12px] text-[13px] font-semibold transition-all active:scale-[0.98] ${
                  type === 'income'
                    ? 'bg-emerald-500/12 text-emerald-700 shadow-sm dark:bg-emerald-500/15 dark:text-[#50C9A0]'
                    : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
                }`}
              >
                <ArrowUp size={16} />
                Receita
              </button>
            </div>

            <div className="mt-4 text-center">
              <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-500 dark:text-[#9DB4CA] mb-1.5">
                Valor {isIncome ? 'da receita' : 'da despesa'}
              </p>

              <div className="flex max-w-full min-w-0 justify-center items-center gap-1.5">
                <span className={`shrink-0 text-xl font-semibold opacity-55 ${themeColor}`}>R$</span>
                <MoneyInput
                  value={amountNum}
                  onChange={(num) => setAmountNum(num)}
                  ariaLabel="Valor da transação em reais"
                  className={`min-w-0 w-full max-w-[16rem] text-[clamp(2rem,9.5vw,2.75rem)] font-bold tracking-tight outline-none bg-transparent ${themeColor} text-center placeholder:text-gray-300 dark:placeholder:text-gray-700`}
                  placeholder="0,00"
                  // O teclado monetário abre somente ao tocar no valor.
                />
              </div>

              {type === 'expense' && budgetAlert && (
                <div
                  className={`mt-3 max-w-sm mx-auto rounded-[14px] p-3 text-[12px] font-semibold ${
                    budgetAlert.type === 'danger'
                      ? 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800/50'
                      : 'bg-orange-50 dark:bg-orange-900/20 text-orange-700 dark:text-orange-400 border border-orange-200 dark:border-orange-800/50'
                  }`}
                >
                  {budgetAlert.message}
                </div>
              )}
            </div>
          </div>

          {/* COMPROVANTE */}
          {uploading ? (
            <div className="bg-white dark:bg-slate-800 rounded-[20px] border border-gray-200/70 dark:border-slate-700 shadow-sm p-4 flex items-center gap-3">
              <Loader2 size={20} className="animate-spin text-teal-700" />
              <span className="text-[13px] font-semibold text-gray-600 dark:text-gray-300">
                Enviando comprovante...
              </span>
            </div>
          ) : receiptUrl ? (
            <div className="bg-white dark:bg-slate-800 rounded-[20px] border border-gray-200/70 dark:border-slate-700 shadow-sm p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {receiptPreview ? (
                  <div className="w-12 h-12 rounded-[16px] overflow-hidden bg-gray-200 dark:bg-slate-600 shrink-0 border border-gray-200 dark:border-slate-600">
                    <img src={receiptPreview} alt="Preview" className="w-full h-full object-cover" />
                  </div>
                ) : (
                  <div className={`w-12 h-12 rounded-[16px] flex items-center justify-center shrink-0 ${receiptType === 'pdf' ? 'bg-red-50 dark:bg-red-900/20 text-red-500' : 'bg-blue-50 dark:bg-blue-900/20 text-blue-500'}`}>
                    {receiptType === 'pdf' ? <Paperclip size={22} /> : <ImageIcon size={22} />}
                  </div>
                )}

                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-gray-900 dark:text-gray-100 truncate">
                    {receiptName}
                  </p>
                  <p className="text-[12px] text-gray-400 dark:text-gray-500 mt-0.5">
                    Comprovante anexado
                  </p>
                </div>
              </div>

              <button
                onClick={handleRemoveReceipt}
                className="h-11 w-11 rounded-full flex items-center justify-center text-gray-400 hover:text-red-500 bg-gray-50 dark:bg-slate-700/50 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors active:scale-[0.98] touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
               type="button" aria-label="Remover comprovante" title="Remover comprovante">
                <Trash2 size={16} />
              </button>
            </div>
          ) : null}

          {receiptUrl&&!receiptMatchesScope(receiptScopeRef.current,receiptEpochRef.current,scope,scopeEpochRef.current)&&<p role="alert" className="text-xs text-amber-700 dark:text-amber-300">O contexto mudou. Remova ou anexe novamente o comprovante antes de salvar.</p>}
          {ocrDraft&&ocrPath===receiptUrl&&ocrScopeRef.current===scope&&receiptMatchesScope(receiptScopeRef.current,receiptEpochRef.current,scope,scopeEpochRef.current)&&!uploading&&<section className="rounded-[20px] border border-teal-200 bg-teal-50/70 p-4 dark:border-teal-900 dark:bg-teal-950/25" aria-label="Sugestões da leitura do cupom">
            <p className="text-[12px] font-bold text-teal-700 dark:text-teal-300">Leitura do comprovante</p>
            {ocrDraft.description&&<p className="mt-1 break-words text-sm font-semibold">{ocrDraft.description}</p>}
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Total lido: {ocrDraft.amount&&ocrDraft.amount>0?ocrDraft.amount.toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'não identificado'} · {ocrDraft.date||'data não identificada'}</p>
            {ocrDraft.merchant_legal_name&&<p className="mt-1 break-words text-xs text-slate-500 dark:text-slate-400">{ocrDraft.merchant_legal_name}</p>}
            {ocrDraft.discount_total!=null&&<p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Desconto impresso: {ocrDraft.discount_total.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</p>}
            {Boolean(ocrDraft.items?.length)&&<details className="mt-3"><summary className="cursor-pointer text-xs font-semibold">{ocrDraft.items?.length} itens identificados · nas observações</summary><p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5">{receiptItemNotes(ocrDraft)}</p></details>}
            {receiptNeedsReview(ocrDraft)&&<p className="mt-2 text-xs text-amber-700 dark:text-amber-300">Leitura parcial. Confira os dados e o total no comprovante original.</p>}
            {Boolean(ocrDraft.amount&&amountNum!==ocrDraft.amount)&&<p className="mt-2 text-xs text-amber-700 dark:text-amber-300">O valor do formulário é diferente do total lido. Confira antes de salvar.</p>}
            {Boolean(ocrDraft.date&&date!==ocrDraft.date)&&<p className="mt-2 text-xs text-amber-700 dark:text-amber-300">A data do formulário é diferente da data lida. Confira antes de salvar.</p>}
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Campos já preenchidos foram preservados. Confira as sugestões antes de salvar; nenhum lançamento foi criado automaticamente.</p>
          </section>}

          {/* FORMULÁRIO PRINCIPAL (AV01 — superfícies tonais sem caixas pesadas) */}
          <div className="bg-white dark:bg-[#131C24] rounded-[24px] border border-black/[0.06] dark:border-white/[0.07] shadow-sm p-4 sm:p-5 space-y-4">
            {/* Descrição */}
            <div>
              <label className="text-[11px] font-medium uppercase tracking-[0.04em] text-gray-500 dark:text-[#9DB4CA] ml-1 mb-1.5 block">
                Descrição
              </label>
              <div className="rounded-[16px] bg-[#F7F6F2] dark:bg-[#0E151B]/65 border border-transparent focus-within:border-emerald-500/45 px-4 py-3 flex items-center gap-3 transition-colors relative">
                <Edit3 size={18} className="text-gray-400 shrink-0" />
                <input
                  type="text"
                  value={desc}
                  onChange={(e) => { setDesc(e.target.value); setShowSuggestions(true) }}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                  placeholder={selectedCat ? selectedCat.name : 'Nome ou descrição'}
                  className="flex-1 bg-transparent text-[15px] font-semibold outline-none text-gray-800 dark:text-[#F3F5F7] placeholder:text-gray-400 dark:placeholder:text-gray-500"
                />

                {showSuggestions && suggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-2 bg-white dark:bg-[#1A252F] border border-black/10 dark:border-white/10 rounded-[16px] shadow-lg overflow-hidden z-20">
                    {suggestions.map((s, i) => (
                      <button
                        key={i}
                        type="button"
                        onMouseDown={() => applySuggestion(s)}
                        className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#F7F6F2] dark:hover:bg-white/[0.05] border-b border-black/5 dark:border-white/[0.06] last:border-0"
                      >
                        <span className="text-[13px] font-semibold text-gray-800 dark:text-[#F3F5F7] truncate">
                          {s.description}
                        </span>
                        <span className="text-[12px] font-semibold text-gray-400 shrink-0 ml-2">
                          R$ {s.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Status financeiro */}
            <div
              className={`rounded-[16px] border px-4 py-3 ${
                !creditCardId && !isPaid
                  ? isIncome
                    ? 'border-emerald-200/80 bg-emerald-50/55 dark:border-emerald-500/20 dark:bg-emerald-500/10'
                    : 'border-amber-200/80 bg-amber-50/60 dark:border-amber-500/20 dark:bg-amber-500/10'
                  : 'border-transparent bg-[#F7F6F2] dark:bg-[#0E151B]/65'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p
                    className={`text-[14px] font-semibold ${
                      !creditCardId && !isPaid
                        ? isIncome
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                        : 'text-gray-800 dark:text-gray-200'
                    }`}
                  >
                    {settlementTitle}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-4 text-gray-500 dark:text-gray-400">
                    {settlementDescription}
                  </p>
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
                      if(!isPaid && date > format(new Date(),'yyyy-MM-dd')) { showToast('Data futura: mantenha como pendente até a baixa.','info'); return }
                      setIsPaid(!isPaid)
                    }}
                    className={`relative h-8 w-14 shrink-0 rounded-full shadow-inner transition-all duration-300 active:scale-[0.98] ${toggleBgClass}`}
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

            {/* Categoria */}
            <div>
              <label className="text-[11px] font-medium uppercase tracking-[0.04em] text-gray-500 dark:text-[#9DB4CA] ml-1 mb-1.5 block">
                Categoria
              </label>
              <button
                type="button"
                onClick={() => { vibrate([5]); setShowCatModal(true); }}
                className="w-full rounded-[16px] bg-[#F7F6F2] dark:bg-[#0E151B]/65 border border-transparent hover:border-black/[0.06] dark:hover:border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between transition-colors active:scale-[0.98]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {selectedCat ? (() => {
                    const IconComp = getDynamicIcon(selectedCat.icon)
                    return (
                      <div
                        className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0"
                        style={{ backgroundColor: `${selectedCat.color}20`, color: selectedCat.color }}
                      >
                        <IconComp size={18} />
                      </div>
                    )
                  })() : (
                    <div className="w-9 h-9 rounded-[12px] bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center text-gray-500 dark:text-[#9DB4CA] shrink-0">
                      <Tag size={17} />
                    </div>
                  )}

                  <div className="text-left min-w-0">
                    <span className={`text-[14px] font-semibold block whitespace-normal break-words [overflow-wrap:anywhere] ${selectedCat ? 'text-gray-900 dark:text-[#F3F5F7]' : 'text-gray-500 dark:text-gray-400'}`}>
                      {selectedCat ? selectedCat.name : 'Selecionar categoria'}
                    </span>
                  </div>
                </div>
                <ChevronRight size={17} className="text-gray-400 shrink-0" />
              </button>
            </div>

            {/* Cartão de crédito */}
            {!isIncome && (creditCards || []).length > 0 && (
              <div>
                <label className="text-[11px] font-medium uppercase tracking-[0.04em] text-gray-500 dark:text-[#9DB4CA] ml-1 mb-1.5 block">
                  Cartão de crédito
                </label>
                <button
                  type="button"
                  onClick={() => { vibrate([5]); setShowCardModal(true); }}
                  className="w-full rounded-[16px] bg-[#F7F6F2] dark:bg-[#0E151B]/65 border border-transparent hover:border-black/[0.06] dark:hover:border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between transition-colors active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${selectedCard ? 'text-white' : 'bg-black/[0.04] dark:bg-white/[0.06] text-gray-500 dark:text-[#9DB4CA]'}`}
                      style={selectedCard ? { backgroundColor: selectedCard.color || '#f97316' } : {}}
                    >
                      <CreditCard size={17} />
                    </div>

                    <div className="text-left min-w-0">
                      <span className={`text-[14px] font-semibold block whitespace-normal break-words [overflow-wrap:anywhere] ${selectedCard ? 'text-gray-900 dark:text-[#F3F5F7]' : 'text-gray-500 dark:text-gray-400'}`}>
                        {selectedCard ? selectedCard.name : 'Nenhum cartão'}
                      </span>
                    </div>
                  </div>

                  {selectedCard ? (
                    <div
                      onClick={(e) => { e.stopPropagation(); vibrate([10]); setCreditCardId('') }}
                      className="h-8 w-8 rounded-full flex items-center justify-center bg-white dark:bg-[#131C24] text-gray-400 hover:text-red-500"
                    >
                      <X size={14} />
                    </div>
                  ) : (
                    <ChevronRight size={17} className="text-gray-400 shrink-0" />
                  )}
                </button>
              </div>
            )}

            {/* Conta */}
            {!creditCardId && (
              <div>
                <label className="text-[11px] font-medium uppercase tracking-[0.04em] text-gray-500 dark:text-[#9DB4CA] ml-1 mb-1.5 block">
                  {isPaid ? 'Conta' : 'Conta prevista (opcional)'}
                </label>
                <button
                  type="button"
                  onClick={() => { vibrate([5]); setShowAccModal(true); }}
                  className="w-full rounded-[16px] bg-[#F7F6F2] dark:bg-[#0E151B]/65 border border-transparent hover:border-black/[0.06] dark:hover:border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between transition-colors active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-[12px] bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center text-gray-500 dark:text-[#9DB4CA] shrink-0">
                      <Wallet size={17} />
                    </div>

                    <div className="text-left min-w-0">
                      <span className={`text-[14px] font-semibold block whitespace-normal break-words [overflow-wrap:anywhere] ${selectedAcc ? 'text-gray-900 dark:text-[#F3F5F7]' : 'text-gray-500 dark:text-gray-400'}`}>
                        {selectedAcc ? selectedAcc.name : isPaid ? 'Selecionar conta' : 'Opcional'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {selectedAcc && <BankLogo color={selectedAcc.color} name={selectedAcc.bank || selectedAcc.name} size="sm" />}
                    <ChevronRight size={17} className="text-gray-400" />
                  </div>
                </button>
              </div>
            )}

            {/* Fornecedor / Cliente */}
            {(contacts || []).length > 0 && (
              <div>
                <label className="text-[11px] font-medium uppercase tracking-[0.04em] text-gray-500 dark:text-[#9DB4CA] ml-1 mb-1.5 block">
                  Fornecedor / Cliente
                </label>
                <button
                  type="button"
                  onClick={() => { vibrate([5]); setShowContactModal(true); }}
                  className="w-full rounded-[16px] bg-[#F7F6F2] dark:bg-[#0E151B]/65 border border-transparent hover:border-black/[0.06] dark:hover:border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between transition-colors active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-[12px] bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center text-gray-500 dark:text-[#9DB4CA] shrink-0">
                      <Users size={17} />
                    </div>

                    <div className="text-left min-w-0">
                      <span className={`text-[14px] font-semibold block whitespace-normal break-words [overflow-wrap:anywhere] ${selectedContact ? 'text-gray-900 dark:text-[#F3F5F7]' : 'text-gray-500 dark:text-gray-400'}`}>
                        {selectedContact ? selectedContact.name : 'Nenhum'}
                      </span>
                    </div>
                  </div>

                  {selectedContact ? (
                    <div
                      onClick={(e) => { e.stopPropagation(); vibrate([10]); setContactId('') }}
                      className="h-8 w-8 rounded-full flex items-center justify-center bg-white dark:bg-[#131C24] text-gray-400 hover:text-red-500"
                    >
                      <X size={14} />
                    </div>
                  ) : (
                    <ChevronRight size={17} className="text-gray-400 shrink-0" />
                  )}
                </button>
              </div>
            )}
          </div>

          <button type="button" onClick={() => { vibrate([5]); setShowDatePicker(true) }}
            className="flex min-h-12 w-full items-center justify-between gap-3 rounded-[18px] border border-black/[0.06] bg-white px-4 text-left text-[13px] font-semibold text-slate-800 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-white/[0.07] dark:bg-[#131C24] dark:text-[#F3F5F7]"
            aria-label={`Data do lançamento: ${formatDateLabel(date)}. Alterar data`}>
            <span className="flex min-w-0 items-center gap-2.5"><Calendar size={17} className="shrink-0 text-emerald-600 dark:text-[#50C9A0]"/> Data: {formatDateLabel(date)}</span>
            <ChevronRight size={17} className="shrink-0 text-slate-400"/>
          </button>

          {/* MAIS OPÇÕES */}
          <div>
            <button
              type="button"
              aria-expanded={showDetails}
              aria-controls="dfl-transaction-advanced"
              onClick={() => { vibrate([5]); setShowDetails(!showDetails) }}
              className="w-full rounded-[20px] bg-white dark:bg-[#131C24] border border-black/[0.06] dark:border-white/[0.07] shadow-sm px-4 py-3 text-[13px] font-semibold text-emerald-700 dark:text-[#50C9A0] flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
            >
              <span className="flex-1 text-left"><span className="block font-semibold">Informações complementares</span><span className="block text-[10px] font-medium text-slate-500 dark:text-[#9DB4CA]">Recorrência, observações e vínculos</span></span>
              {showDetails ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>

            <div id="dfl-transaction-advanced" hidden={!showDetails} aria-hidden={!showDetails} {...(!showDetails ? { inert: true } : {})} className={showDetails ? 'mt-3' : 'hidden'}>
              <div className="space-y-3">
                <div className="bg-white dark:bg-[#131C24] rounded-[24px] border border-black/[0.06] dark:border-white/[0.07] shadow-sm p-4 sm:p-5 space-y-4">
                  {/* Observações */}
                  <div>
                    <label className="text-[11px] font-medium uppercase tracking-[0.04em] text-gray-500 dark:text-[#9DB4CA] ml-1 mb-1.5 block">
                      Observações
                    </label>
                    <div className="rounded-[16px] bg-[#F7F6F2] dark:bg-[#0E151B]/65 border border-transparent focus-within:border-emerald-500/45 px-4 py-3 flex items-start gap-3 transition-colors">
                      <FileText size={18} className="text-gray-400 shrink-0 mt-0.5" />
                      <textarea
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Observações adicionais..."
                        rows={2}
                        className="flex-1 bg-transparent text-[14px] font-medium outline-none text-gray-800 dark:text-gray-200 placeholder:text-gray-400 resize-none"
                      />
                    </div>
                  </div>

                  {/* Repetição */}
                  <div>
                    <label className="text-[12px] font-semibold text-gray-500 dark:text-gray-400 ml-1 mb-1 block">
                      Repetição da transação
                    </label>
                    <div className="rounded-[16px] bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 p-1.5">
                      <div className="flex gap-1.5 mb-4">
                        {[{ key: 'once', label: 'Única' }, { key: 'installments', label: 'Parcelar' }, { key: 'recurring', label: 'Recorrente' }].map((opt) => (
                          <button
                            key={opt.key}
                            onClick={() => { vibrate([5]); setRepetition(opt.key as Repetition) }}
                            className={`flex-1 h-10 rounded-[14px] text-[12px] font-bold transition-all active:scale-[0.98] ${
                              repetition === opt.key
                                ? 'bg-white dark:bg-slate-800 shadow-sm text-teal-600 dark:text-teal-400'
                                : 'text-gray-500 dark:text-gray-400'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      {repetition === 'installments' && (
                        <div className="rounded-[16px] border border-gray-200/70 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-800">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <span className="text-[13px] font-semibold text-gray-700 dark:text-gray-300">Quantidade de parcelas</span>
                              <p className="mt-0.5 text-[11px] text-gray-400">{formatCurrency(amountNum / Math.max(installments, 1))} por parcela</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button type="button" onClick={() => { vibrate([5]); setInstallments((value) => Math.max(2, value - 1)) }} className="flex h-9 w-9 items-center justify-center rounded-[13px] bg-gray-100 text-gray-600 active:scale-[0.95] dark:bg-slate-700 dark:text-gray-300"><Minus size={16} /></button>
                              <span className="min-w-[44px] text-center text-[15px] font-bold text-gray-900 dark:text-gray-100">{installments}x</span>
                              <button type="button" onClick={() => { vibrate([5]); setInstallments((value) => Math.min(60, value + 1)) }} className="flex h-9 w-9 items-center justify-center rounded-[13px] bg-teal-50 text-teal-700 active:scale-[0.95] dark:bg-teal-900/25 dark:text-teal-400"><Plus size={16} /></button>
                            </div>
                          </div>
                        </div>
                      )}

                      {repetition === 'recurring' && (
                        <div className="flex flex-col gap-3">
                          <div className="flex flex-wrap gap-2">
                            {[{ key: 'weekly', label: 'Semanal' }, { key: 'biweekly', label: 'Quinzenal' }, { key: 'monthly', label: 'Mensal' }, { key: 'bimonthly', label: 'Bimestral' }, { key: 'custom', label: 'Personalizar' }].map((f) => (
                              <button
                                key={f.key}
                                onClick={() => {
                                  vibrate([5])
                                  setFrequency(f.key as Frequency)
                                  if (f.key === 'custom') setShowCustomRecurrenceModal(true)
                                }}
                                className={`px-4 py-2.5 rounded-[14px] text-[12px] font-bold transition-all active:scale-[0.98] ${
                                  frequency === f.key
                                    ? 'bg-teal-50 dark:bg-teal-900/20 border border-teal-200 dark:border-teal-700 text-teal-700 dark:text-teal-400'
                                    : 'bg-white dark:bg-slate-800 text-gray-600 dark:text-gray-400 border border-gray-200/70 dark:border-slate-700'
                                }`}
                              >
                                {f.label}
                              </button>
                            ))}
                          </div>

                          {frequency === 'custom' && (
                            <div className="bg-teal-50 dark:bg-teal-900/10 p-3 rounded-[16px] text-center">
                              <p className="text-[12px] font-semibold text-teal-700 dark:text-teal-400">
                                {customParcels} lançamentos, a cada {customInterval} mês(es).
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Tags */}
                <button
                  onClick={() => { vibrate([5]); setShowTagModal(true) }}
                  className="w-full bg-white dark:bg-slate-800 rounded-[20px] border border-gray-200/70 dark:border-slate-700 shadow-sm p-5 flex items-center justify-between active:scale-[0.98] transition-transform"
                >
                  <div className="flex items-center gap-4">
                    <Tag size={18} className="text-gray-400" />
                    <span className="text-[14px] font-semibold text-gray-800 dark:text-gray-200">
                      {selectedTags.length > 0 ? `${selectedTags.length} tag(ns) selecionada(s)` : 'Tags'}
                    </span>
                  </div>
                  <Plus size={18} className="text-teal-600 dark:text-teal-400" />
                </button>

                {/* Opções de despesa */}
                {!isIncome && (
                  <div className="bg-white dark:bg-slate-800 rounded-[20px] border border-gray-200/70 dark:border-slate-700 shadow-sm p-2 space-y-2">
                    <div className="rounded-[18px] bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 px-4 py-3 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-orange-50 dark:bg-orange-900/20 flex items-center justify-center shrink-0">
                          <RefreshCw size={14} className="text-orange-500" />
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[13px] font-semibold text-gray-800 dark:text-gray-200">É um reembolso</span>
                          <span className="text-[12px] text-gray-400">Pago com recurso PF/PJ</span>
                        </div>
                      </div>
                      <button
                        onClick={() => { vibrate([5]); setIsReimbursable(!isReimbursable) }}
                        className={`w-12 h-6 rounded-full relative transition-all duration-300 shadow-inner ${isReimbursable ? 'bg-orange-500' : 'bg-gray-200 dark:bg-slate-700'}`}
                      >
                        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-transform duration-300 shadow-sm ${isReimbursable ? 'translate-x-7' : 'translate-x-1'}`} />
                      </button>
                    </div>

                    <div className="rounded-[18px] bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 px-4 py-3 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-blue-50 dark:bg-blue-900/20 flex items-center justify-center shrink-0">
                          <ArrowRightLeft size={14} className="text-blue-500" />
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[13px] font-semibold text-gray-800 dark:text-gray-200">Estorno / Devolução</span>
                          <span className="text-[12px] text-gray-400">Despesa anulada</span>
                        </div>
                      </div>
                      <button
                        onClick={() => { vibrate([5]); setIsRefund(!isRefund) }}
                        className={`w-12 h-6 rounded-full relative transition-all duration-300 shadow-inner ${isRefund ? 'bg-blue-500' : 'bg-gray-200 dark:bg-slate-700'}`}
                      >
                        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-transform duration-300 shadow-sm ${isRefund ? 'translate-x-7' : 'translate-x-1'}`} />
                      </button>
                    </div>

                    <div
                      className="rounded-[18px] bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 px-4 py-3 flex items-center justify-between cursor-pointer active:bg-gray-100 dark:active:bg-slate-800 transition-colors"
                      onClick={() => { vibrate([5]); setShowFinancingModal(true) }}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-purple-50 dark:bg-purple-900/20 flex items-center justify-center shrink-0">
                          <Building size={14} className="text-purple-500" />
                        </div>
                        <span className="text-[13px] font-semibold text-gray-800 dark:text-gray-200">Vincular financiamento</span>
                      </div>
                      <button className={`w-12 h-6 rounded-full transition-all duration-300 shadow-inner ${financingId ? 'bg-purple-500' : 'bg-gray-200 dark:bg-slate-700'}`}>
                        <div className={`w-4 h-4 bg-white rounded-full transition-transform mt-1 shadow-sm ${financingId ? 'translate-x-7' : 'translate-x-1'}`} />
                      </button>
                    </div>

                    <div
                      className="rounded-[18px] bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 px-4 py-3 flex items-center justify-between cursor-pointer active:bg-gray-100 dark:active:bg-slate-800 transition-colors"
                      onClick={() => { vibrate([5]); setShowLoanModal(true) }}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-amber-50 dark:bg-amber-900/20 flex items-center justify-center shrink-0">
                          <HandCoins size={14} className="text-amber-500" />
                        </div>
                        <span className="text-[13px] font-semibold text-gray-800 dark:text-gray-200">Vincular empréstimo</span>
                      </div>
                      <button className={`w-12 h-6 rounded-full transition-all duration-300 shadow-inner ${loanId ? 'bg-amber-500' : 'bg-gray-200 dark:bg-slate-700'}`}>
                        <div className={`w-4 h-4 bg-white rounded-full transition-transform mt-1 shadow-sm ${loanId ? 'translate-x-7' : 'translate-x-1'}`} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </fieldset>
      </div>

      {/* CTA em fluxo: não sobrepõe campos ou teclado. */}
      <div className="shrink-0 bg-[#F7F6F2] dark:bg-[#0E151B] px-4 pt-2 pb-[max(1.25rem,var(--safe-area-bottom))]">
        <FinanceActionButton tone={isIncome?'income':'expense'} busy={isSubmitting} disabled={isSubmitting||uploading||committed} onClick={()=>{vibrate([10,50]);void handleSave()}} icon={<Check size={20}/>} label={committed?'Registro salvo neste aparelho':isIncome?'Adicionar receita':'Adicionar despesa'} busyLabel={isIncome?'Registrando receita…':'Registrando despesa…'}/>
      </div>

      {/* ============================================================
          TODOS OS MODAIS COM PORTAL E Z-INDEX CORRETO
          ============================================================ */}

      {/* MODAL CATEGORIA */}
      {showCatModal && createPortal(
        <div className="app-overlay z-[150000] flex items-end justify-center overscroll-contain" onClick={() => setShowCatModal(false)}>
          <div className="relative flex max-h-[min(82dvh,calc(100dvh-var(--safe-area-top)-12px))] w-full max-w-lg flex-col overflow-hidden rounded-t-[24px] bg-white shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-bottom-8 duration-300 dark:bg-slate-800" onClick={(e) => e.stopPropagation()}>
            <div className="shrink-0 px-6 pt-3">
              <div className="app-sheet-handle" />
              <div className="flex items-center justify-between gap-3 pb-4 pt-1">
                <div className="min-w-0">
                  <h3 className="font-bold text-[20px] text-gray-800 dark:text-gray-100">Selecionar categoria</h3>
                  <p className="mt-0.5 text-[11px] font-medium text-gray-400">
                    {type === 'income' ? 'Categorias de receita' : 'Categorias de despesa'}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button type="button" aria-label="Criar categoria" onClick={() => { setShowCatModal(false); setShowCreateCatModal(true); vibrate([10]) }} className="text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30 p-2.5 rounded-full active:scale-[0.95] transition-transform"><Plus size={20} /></button>
                  <button type="button" aria-label="Fechar categorias" onClick={() => setShowCatModal(false)} className="text-gray-400 bg-gray-100 dark:bg-slate-700 p-2.5 rounded-full active:scale-95"><X size={20} /></button>
                </div>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-1 custom-scrollbar">
              <div className="space-y-2">
              {mainCategories.map((cat: any) => {
                const IconComp = getDynamicIcon(cat.icon)
                const subCount = subcategories[cat.id]?.length || 0
                const isActive = cat.id === categoryId
                return (
                  <button key={cat.id} onClick={() => { vibrate([5]); setCategoryId(cat.id); setSelectedParentCat(cat); subCount > 0 ? setShowSubCatModal(true) : setShowCatModal(false) }} className={`w-full p-4 flex items-center gap-4 rounded-[20px] transition-transform active:scale-[0.98] ${isActive ? 'bg-teal-50 dark:bg-teal-900/30 border border-teal-100 dark:border-teal-800/50' : 'bg-gray-50 dark:bg-slate-700/40 border border-transparent hover:bg-gray-100 dark:hover:bg-slate-700'}`}>
                    <div className="w-12 h-12 rounded-[16px] flex items-center justify-center shadow-sm" style={{ backgroundColor: `${cat.color}20`, color: cat.color }}><IconComp size={22} /></div>
                    <span className={`flex-1 text-left text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>{cat.name}</span>
                    {subCount > 0 && <span className="text-[12px] text-gray-400 font-bold mr-2">{subCount}</span>}
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                    {subCount > 0 && <ChevronRight size={18} className="text-gray-300 dark:text-gray-600" />}
                  </button>
                )
              })}
              {mainCategories.length === 0 && (
                <div className="py-10 text-center">
                  <Tag size={26} className="mx-auto mb-3 text-gray-300 dark:text-slate-600" />
                  <p className="text-[14px] font-semibold text-gray-600 dark:text-gray-300">
                    Nenhuma categoria {type === 'income' ? 'de receita' : 'de despesa'}
                  </p>
                  <p className="mt-1 text-[12px] text-gray-400">
                    Toque em + para criar a primeira.
                  </p>
                </div>
              )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL SUBCATEGORIA */}
      {showSubCatModal && selectedParentCat && createPortal(
        <div className="app-overlay z-[150000] flex items-end justify-center overscroll-contain" onClick={() => setShowSubCatModal(false)}>
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-right-8 duration-300 max-h-[min(82dvh,calc(100dvh-var(--safe-area-top)-12px))] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center gap-3 mb-6 sticky top-0 bg-white dark:bg-slate-800 py-2 z-10">
              <button onClick={() => { vibrate([5]); setShowSubCatModal(false) }} className="p-2.5 -ml-2 bg-gray-100 dark:bg-slate-700 rounded-full active:scale-95 transition-transform"><ChevronLeft size={20} /></button>
              <div>
                <h3 className="font-bold text-[20px] text-gray-800 dark:text-gray-100">Subcategorias</h3>
                <p className="text-[12px] text-gray-400">{selectedParentCat.name}</p>
              </div>
              <button onClick={() => setShowSubCatModal(false)} className="text-gray-400 bg-gray-100 dark:bg-slate-700 p-2 rounded-full active:scale-95"><X size={20} /></button>
            </div>
            <div className="space-y-2 pb-6">
              {(subcategories[selectedParentCat.id] || []).map((sub: any) => {
                const SubIcon = getDynamicIcon(sub.icon)
                const isActive = sub.id === categoryId
                return (
                  <button key={sub.id} onClick={() => { vibrate([5]); setCategoryId(sub.id); setShowSubCatModal(false); setShowCatModal(false) }} className={`w-full p-4 flex items-center gap-4 rounded-[20px] transition-transform active:scale-[0.98] ${isActive ? 'bg-teal-50 dark:bg-teal-900/30 border border-teal-100 dark:border-teal-800/50' : 'bg-gray-50 dark:bg-slate-700/40 border border-transparent hover:bg-gray-100 dark:hover:bg-slate-700'}`}>
                    <div className="w-12 h-12 rounded-[16px] flex items-center justify-center shadow-sm" style={{ backgroundColor: `${sub.color}20`, color: sub.color }}><SubIcon size={22} /></div>
                    <span className={`flex-1 text-left text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>{sub.name}</span>
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                  </button>
                )
              })}
              <button onClick={() => { vibrate([5]); setShowSubCatModal(false); setShowCatModal(false) }} className="w-full p-4 mt-2 flex items-center justify-center gap-2 rounded-[20px] bg-white dark:bg-slate-800 text-teal-600 dark:text-teal-400 font-bold active:scale-[0.98] transition-transform border border-teal-100 dark:border-teal-800/50 shadow-sm">
                Usar categoria principal "{selectedParentCat.name}"
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL CONTA */}
      {showAccModal && createPortal(
        <div className="app-overlay z-[150000] flex items-end justify-center overscroll-contain" onClick={() => setShowAccModal(false)}>
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-bottom-8 duration-300 max-h-[min(82dvh,calc(100dvh-var(--safe-area-top)-12px))] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center justify-between mb-4 sticky top-0 bg-white dark:bg-slate-800 py-2 z-10">
              <h3 className="font-bold text-[20px] text-gray-800 dark:text-gray-100">Contas</h3>
              <div className="flex gap-2">
                <button onClick={() => { setShowAccModal(false); setShowCreateAccModal(true); vibrate([10]) }} className="text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30 p-2.5 rounded-full active:scale-[0.95] transition-transform"><Plus size={20} /></button>
                <button onClick={() => setShowAccModal(false)} className="text-gray-400 bg-gray-100 dark:bg-slate-700 p-2.5 rounded-full active:scale-95"><X size={20} /></button>
              </div>
            </div>
            <div className="space-y-2 pb-10">
              {(accounts || []).map(acc => {
                const isActive = acc.id === accountId
                return (
                  <button key={acc.id} onClick={() => { vibrate([5]); manualAccountRef.current = true; setAccountId(acc.id); setShowAccModal(false) }} className={`w-full p-4 flex items-center gap-4 rounded-[20px] transition-transform active:scale-[0.98] ${isActive ? 'bg-teal-50 dark:bg-teal-900/30 border border-teal-100 dark:border-teal-800/50' : 'bg-gray-50 dark:bg-slate-700/40 border border-transparent hover:bg-gray-100 dark:hover:bg-slate-700'}`}>
                    <BankLogo color={acc.color} name={acc.bank || acc.name} size="md" />
                    <span className={`flex-1 text-left text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>{acc.name}</span>
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                  </button>
                )
              })}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL CARTÃO */}
      {showCardModal && createPortal(
        <div className="app-overlay z-[150000] flex items-end justify-center overscroll-contain" onClick={() => setShowCardModal(false)}>
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-bottom-8 duration-300 max-h-[min(82dvh,calc(100dvh-var(--safe-area-top)-12px))] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center justify-between mb-4 sticky top-0 bg-white dark:bg-slate-800 py-2 z-10">
              <h3 className="font-bold text-[20px] text-gray-800 dark:text-gray-100">Cartão de crédito</h3>
              <button onClick={() => setShowCardModal(false)} className="text-gray-400 bg-gray-100 dark:bg-slate-700 p-2.5 rounded-full active:scale-95"><X size={20} /></button>
            </div>
            <div className="space-y-2 pb-6">
              {(creditCards || []).map(card => {
                const isActive = card.id === creditCardId
                return (
                  <button key={card.id} onClick={() => { vibrate([5]); manualAccountRef.current = true; setCreditCardId(card.id); setAccountId(''); setShowCardModal(false) }} className={`w-full p-4 flex items-center gap-4 rounded-[20px] transition-transform active:scale-[0.98] ${isActive ? 'bg-teal-50 dark:bg-teal-900/30 border border-teal-100 dark:border-teal-800/50' : 'bg-gray-50 dark:bg-slate-700/40 border border-transparent hover:bg-gray-100 dark:hover:bg-slate-700'}`}>
                    <div className="w-12 h-12 rounded-[16px] flex items-center justify-center text-white shadow-sm" style={{ backgroundColor: card.color || '#f97316' }}><CreditCard size={22} /></div>
                    <span className={`flex-1 text-left text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>{card.name}</span>
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                  </button>
                )
              })}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL CONTATO */}
      {showContactModal && createPortal(
        <div className="app-overlay z-[150000] flex items-end justify-center overscroll-contain" onClick={() => setShowContactModal(false)}>
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-bottom-8 duration-300 max-h-[min(82dvh,calc(100dvh-var(--safe-area-top)-12px))] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center justify-between mb-4 sticky top-0 bg-white dark:bg-slate-800 py-2 z-10">
              <h3 className="font-bold text-[20px] text-gray-800 dark:text-gray-100">Contatos</h3>
              <button onClick={() => setShowContactModal(false)} className="text-gray-400 bg-gray-100 dark:bg-slate-700 p-2.5 rounded-full active:scale-95"><X size={20} /></button>
            </div>
            <div className="space-y-2 pb-6">
              {(contacts || []).map((contact) => {
                const isActive = contact.id === contactId
                const IconComp = getDynamicIcon(contact.icon || 'user')
                return (
                  <button key={contact.id} onClick={() => { vibrate([5]); setContactId(contact.id); setShowContactModal(false) }} className={`w-full p-4 flex items-center gap-4 rounded-[20px] transition-transform active:scale-[0.98] ${isActive ? 'bg-teal-50 dark:bg-teal-900/30 border border-teal-100 dark:border-teal-800/50' : 'bg-gray-50 dark:bg-slate-700/40 border border-transparent hover:bg-gray-100 dark:hover:bg-slate-700'}`}>
                    <div className="w-12 h-12 rounded-[16px] flex items-center justify-center shadow-sm" style={{ backgroundColor: `${contact.color}20`, color: contact.color }}><IconComp size={22} /></div>
                    <div className="flex-1 text-left">
                      <p className={`text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>{contact.name}</p>
                      <p className="text-[12px] text-gray-400 mt-0.5">{contact.type === 'supplier' ? 'Fornecedor' : contact.type === 'customer' ? 'Cliente' : 'Ambos'}</p>
                    </div>
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                  </button>
                )
              })}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL TAGS */}
      {showTagModal && createPortal(
        <div className="app-overlay z-[150000] flex items-end justify-center overscroll-contain" onClick={() => setShowTagModal(false)}>
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-bottom-8 duration-300 max-h-[min(82dvh,calc(100dvh-var(--safe-area-top)-12px))] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center justify-between mb-4 sticky top-0 bg-white dark:bg-slate-800 py-2 z-10">
              <h3 className="font-bold text-[20px] text-gray-800 dark:text-gray-100">Tags</h3>
              <div className="flex gap-2">
                <button onClick={() => { setShowTagModal(false); setShowCreateTagModal(true); vibrate([10]) }} className="text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30 p-2.5 rounded-full active:scale-[0.95] transition-transform"><Plus size={20} /></button>
                <button onClick={() => setShowTagModal(false)} className="text-gray-400 bg-gray-100 dark:bg-slate-700 p-2.5 rounded-full active:scale-95"><X size={20} /></button>
              </div>
            </div>
            <div className="space-y-2 pb-6">
              {(tags || []).map((tag) => {
                const isActive = selectedTags.includes(tag.id)
                return (
                  <button key={tag.id} onClick={() => toggleTag(tag.id)} className={`w-full p-4 flex items-center gap-4 rounded-[20px] transition-transform active:scale-[0.98] ${isActive ? 'bg-teal-50 dark:bg-teal-900/30 border border-teal-100 dark:border-teal-800/50' : 'bg-gray-50 dark:bg-slate-700/40 border border-transparent hover:bg-gray-100 dark:hover:bg-slate-700'}`}>
                    <div className="w-5 h-5 rounded-full shadow-sm" style={{ backgroundColor: tag.color }} />
                    <span className={`flex-1 text-left text-[15px] font-bold ${isActive ? 'text-teal-700 dark:text-teal-400' : 'text-gray-800 dark:text-gray-200'}`}>{tag.name}</span>
                    {isActive && <Check size={20} className="text-teal-700 dark:text-teal-400" />}
                  </button>
                )
              })}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAIS EXTERNOS */}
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
      {showQRScanner && <QRCodeScanner onClose={() => setShowQRScanner(false)} onResult={handleQRResult} />}
      {showFinancingModal && <ModalFinancing isOpen={showFinancingModal} onClose={() => setShowFinancingModal(false)} onSave={(id) => setFinancingId(id)} />}
      {showLoanModal && <ModalEmprestimo isOpen={showLoanModal} onClose={() => setShowLoanModal(false)} onSave={(id) => setLoanId(id)} />}
      <IconPicker
        isOpen={showIconPicker}
        onClose={() =>
          setShowIconPicker(false)
        }
        selectedIcon={newCatIcon}
        onSelect={(iconName) => {
          setNewCatIcon(
            normalizeIconName(iconName) ||
              'Tag'
          )
          setShowIconPicker(false)
        }}
      />

      {/* MODAIS DE CRIAÇÃO */}
      {showCreateCatModal && createPortal(
        <div className="app-overlay z-[150000] flex items-end justify-center overscroll-contain" onClick={() => setShowCreateCatModal(false)}>
          <div className="relative flex max-h-[min(82dvh,calc(100dvh-var(--safe-area-top)-12px))] w-full max-w-lg flex-col overflow-hidden rounded-t-[24px] bg-white dark:bg-slate-800 animate-in slide-in-from-bottom-4" onClick={(e) => e.stopPropagation()}>
            <div className="shrink-0 px-6 pt-3">
              <div className="app-sheet-handle" />
              <div className="flex items-center justify-between pb-4 pt-1">
              <h3 className="font-bold text-xl text-gray-800 dark:text-gray-100">Nova Categoria</h3>
              <button type="button" onClick={() => setShowCreateCatModal(false)} className="text-gray-400 p-2.5 bg-gray-100 dark:bg-slate-700 rounded-full active:scale-[0.95] transition-transform"><X size={20} /></button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-1 custom-scrollbar">
            <div className="space-y-4">
              <input type="text" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="Nome da categoria" className="w-full rounded-[16px] bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 px-4 py-3 text-[14px] font-semibold outline-none text-gray-800 dark:text-gray-200" />
              <button onClick={() => setShowIconPicker(true)} className="flex items-center gap-3 rounded-[16px] bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 px-4 py-3 w-full text-left active:scale-[0.98] transition-transform">
                <div className="w-12 h-12 rounded-[16px] flex items-center justify-center shadow-sm" style={{ backgroundColor: `${newCatColor}20`, color: newCatColor }}>{(() => { const I = getDynamicIcon(newCatIcon); return <I size={24} /> })()}</div>
                <span className="flex-1">
                  <span className="block text-[15px] font-bold text-gray-800 dark:text-white">Ícone selecionado</span>
                  <span className="mt-0.5 block text-[11px] font-medium text-gray-400">{newCatIcon}</span>
                </span>
                <ChevronDown size={20} className="text-gray-400" />
              </button>
              <div className="rounded-[16px] bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 p-4">
                <p className="text-[12px] font-semibold text-gray-500 dark:text-gray-400 mb-3">Cor</p>
                <div className="flex flex-wrap gap-3">{CATEGORY_COLORS.map((c) => (<button key={c} onClick={() => { setNewCatColor(c); vibrate([10]) }} className={`w-10 h-10 rounded-full transition-transform active:scale-90 ${newCatColor === c ? 'scale-125 border-4 border-white dark:border-slate-800 shadow-md' : 'hover:scale-110'}`} style={{ backgroundColor: c }} />))}</div>
              </div>
              <button type="button" onClick={handleSaveCategory} disabled={savingCategory || !newCatName.trim()} className="w-full bg-teal-600 text-white py-4 rounded-[20px] font-bold text-[16px] shadow-lg shadow-teal-600/30 disabled:opacity-50 flex justify-center items-center active:scale-[0.98] transition-transform mt-6">
                {savingCategory ? <Loader2 size={24} className="animate-spin" /> : 'Salvar Categoria'}
              </button>
            </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showCreateAccModal && createPortal(
        <div className="app-overlay z-[150000] flex items-end justify-center overscroll-contain" onClick={() => setShowCreateAccModal(false)}>
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 max-h-[min(82dvh,calc(100dvh-var(--safe-area-top)-12px))] overflow-y-auto animate-in slide-in-from-bottom-4" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center justify-between mb-6 sticky top-0 bg-white dark:bg-slate-800 py-2 z-10">
              <h3 className="font-bold text-xl text-gray-800 dark:text-gray-100">Nova Conta</h3>
              <button onClick={() => setShowCreateAccModal(false)} className="text-gray-400 p-2.5 bg-gray-100 dark:bg-slate-700 rounded-full active:scale-[0.95] transition-transform"><X size={20} /></button>
            </div>
            <div className="space-y-4">
              <input type="text" value={newAccName} onChange={(e) => setNewAccName(e.target.value)} placeholder="Nome da conta" className="w-full rounded-[16px] bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 px-4 py-3 text-[14px] font-semibold outline-none text-gray-800 dark:text-gray-200" />
              <div className="rounded-[16px] bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 p-4">
                <p className="text-[12px] font-semibold text-gray-500 dark:text-gray-400 mb-3">Cor</p>
                <div className="flex flex-wrap gap-3">{CATEGORY_COLORS.map((c) => (<button key={c} onClick={() => { setNewAccColor(c); vibrate([10]) }} className={`w-10 h-10 rounded-full transition-transform active:scale-90 ${newAccColor === c ? 'scale-125 border-4 border-white dark:border-slate-800 shadow-md' : 'hover:scale-110'}`} style={{ backgroundColor: c }} />))}</div>
              </div>
              <button onClick={handleSaveAccount} disabled={savingAccount || !newAccName.trim()} className="w-full bg-teal-600 text-white py-4 rounded-[20px] font-bold text-[16px] shadow-lg shadow-teal-600/30 disabled:opacity-50 flex justify-center items-center active:scale-[0.98] transition-transform mt-6">
                {savingAccount ? <Loader2 size={24} className="animate-spin" /> : 'Salvar Conta'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showCreateTagModal && createPortal(
        <div className="app-overlay z-[150000] flex items-end justify-center overscroll-contain" onClick={() => setShowCreateTagModal(false)}>
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 max-h-[min(82dvh,calc(100dvh-var(--safe-area-top)-12px))] overflow-y-auto animate-in slide-in-from-bottom-4" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center justify-between mb-6 sticky top-0 bg-white dark:bg-slate-800 py-2 z-10">
              <h3 className="font-bold text-xl text-gray-800 dark:text-gray-100">Nova Tag</h3>
              <button onClick={() => setShowCreateTagModal(false)} className="text-gray-400 p-2.5 bg-gray-100 dark:bg-slate-700 rounded-full active:scale-[0.95] transition-transform"><X size={20} /></button>
            </div>
            <div className="space-y-4">
              <input type="text" value={newTagName} onChange={(e) => setNewTagName(e.target.value)} placeholder="Nome da tag" className="w-full rounded-[16px] bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 px-4 py-3 text-[14px] font-semibold outline-none text-gray-800 dark:text-gray-200" />
              <div className="rounded-[16px] bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 p-4">
                <p className="text-[12px] font-semibold text-gray-500 dark:text-gray-400 mb-3">Cor</p>
                <div className="flex flex-wrap gap-3">{CATEGORY_COLORS.map((c) => (<button key={c} onClick={() => { setNewTagColor(c); vibrate([10]) }} className={`w-10 h-10 rounded-full transition-transform active:scale-90 ${newTagColor === c ? 'scale-125 border-4 border-white dark:border-slate-800 shadow-md' : 'hover:scale-110'}`} style={{ backgroundColor: c }} />))}</div>
              </div>
              <button onClick={handleSaveTag} disabled={savingTag || !newTagName.trim()} className="w-full bg-teal-600 text-white py-4 rounded-[20px] font-bold text-[16px] shadow-lg shadow-teal-600/30 disabled:opacity-50 flex justify-center items-center active:scale-[0.98] transition-transform mt-6">
                {savingTag ? <Loader2 size={24} className="animate-spin" /> : 'Salvar Tag'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showCustomRecurrenceModal && createPortal(
        <div className="app-overlay z-[150000] flex items-end justify-center overscroll-contain" onClick={() => setShowCustomRecurrenceModal(false)}>
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-800 rounded-t-[24px] p-6 animate-in slide-in-from-bottom-4 shadow-[0_-8px_30px_rgba(0,0,0,0.12)]" onClick={(e) => e.stopPropagation()}>
            <div className="app-sheet-handle" />
            <div className="flex items-center justify-between mb-6">
              <h3 className="font-bold text-xl text-gray-800 dark:text-gray-100">Recorrência</h3>
              <button onClick={() => setShowCustomRecurrenceModal(false)} className="text-gray-400 p-2.5 bg-gray-100 dark:bg-slate-700 rounded-full active:scale-[0.95] transition-transform"><X size={20} /></button>
            </div>
            <div className="space-y-4">
              <div className="rounded-[18px] border border-gray-200 bg-gray-50 p-4 dark:border-slate-700 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[12px] font-semibold text-gray-500 dark:text-gray-400">Lançamentos</p>
                    <p className="mt-0.5 text-[11px] text-gray-400">Quantas vezes criar</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setCustomParcels((value) => Math.max(1, value - 1))} className="flex h-9 w-9 items-center justify-center rounded-[13px] bg-white text-gray-600 shadow-sm active:scale-[0.95] dark:bg-slate-800 dark:text-gray-300"><Minus size={16} /></button>
                    <span className="min-w-[42px] text-center text-[15px] font-bold text-gray-900 dark:text-gray-100">{customParcels}</span>
                    <button type="button" onClick={() => setCustomParcels((value) => Math.min(120, value + 1))} className="flex h-9 w-9 items-center justify-center rounded-[13px] bg-teal-50 text-teal-700 active:scale-[0.95] dark:bg-teal-900/25 dark:text-teal-400"><Plus size={16} /></button>
                  </div>
                </div>
              </div>
              <div className="rounded-[18px] border border-gray-200 bg-gray-50 p-4 dark:border-slate-700 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[12px] font-semibold text-gray-500 dark:text-gray-400">Intervalo</p>
                    <p className="mt-0.5 text-[11px] text-gray-400">Meses entre lançamentos</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setCustomInterval((value) => Math.max(1, value - 1))} className="flex h-9 w-9 items-center justify-center rounded-[13px] bg-white text-gray-600 shadow-sm active:scale-[0.95] dark:bg-slate-800 dark:text-gray-300"><Minus size={16} /></button>
                    <span className="min-w-[42px] text-center text-[15px] font-bold text-gray-900 dark:text-gray-100">{customInterval}</span>
                    <button type="button" onClick={() => setCustomInterval((value) => Math.min(24, value + 1))} className="flex h-9 w-9 items-center justify-center rounded-[13px] bg-teal-50 text-teal-700 active:scale-[0.95] dark:bg-teal-900/25 dark:text-teal-400"><Plus size={16} /></button>
                  </div>
                </div>
              </div>
              <button onClick={() => { setShowCustomRecurrenceModal(false); vibrate([10]) }} className="w-full bg-teal-600 text-white py-4 rounded-[20px] font-bold text-[16px] shadow-lg shadow-teal-600/30 mt-4 active:scale-[0.98] transition-transform">
                Confirmar
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  )
}

function NewTransactionRoute() {
  const params=useSearchParams()
  const router=useRouter()
  const { user }=useAuth()
  const { effectiveContext }=useContext_()
  if(params.get('type')==='transfer') return <TransferModal key={user?.id||'anonymous'} isOpen context={effectiveContext} onClose={()=>router.replace('/transactions')}/>
  return <NewTransactionContent key={user?.id||'anonymous'}/>
}

// EXPORTAÇÃO CORRETA
export default function NewTransactionPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-[#F7F6F2] dark:bg-[#0E151B]">
        <div className="w-8 h-8 border-4 border-teal-500 border-t-transparent rounded-full animate-spin" />
      </div>
    }>
      <NewTransactionRoute />
    </Suspense>
  )
}
