// src/app/(app)/cards/page.tsx
'use client'

import { useEffect, useState, useRef, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import ContextualCommandBar from '@/components/ContextualCommandBar'
import { useAuth } from '@/lib/hooks/useAuth'
import {
  ChevronLeft,
  Plus,
  CreditCard,
  RefreshCw,
  ChevronRight,
  Receipt,
  Settings2,
  GripVertical,
  Check,
  X,
} from 'lucide-react'
import ContextToggle, { useContext_ } from '@/components/ContextToggle'
import PageHeader from '@/components/PageHeader'
import CertimContextualCard from '@/components/CertimContextualCard'
import { useCardsList } from '@/hooks/useCardsList'
import { useLocalData } from '@/hooks/useLocalData'
import { format, addMonths, subMonths } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { createPortal } from 'react-dom'
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd'
import { useToast } from '@/contexts/ToastContext'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'
import {
  getCardCycleFinancialSnapshot,
  getCardOutstandingExposure,
} from '@/lib/cardOperations'

// ========== CHAVE PARA LOCALSTORAGE ==========
const STORAGE_KEY_PREFIX = 'dfl_cards_order'

const CardsSkeleton = () => (
  <div className="space-y-4 animate-pulse pt-2">
    {[1, 2, 3].map((i) => (
      <div
        key={i}
        className="bg-white dark:bg-slate-800 rounded-[24px] p-2 shadow-sm border border-gray-200/70 dark:border-slate-700"
      >
        <div className="h-[180px] rounded-[18px] bg-gray-200 dark:bg-slate-700 mb-2" />
        <div className="px-2 pb-2">
          <div className="flex justify-between mb-3">
            <div className="h-4 w-20 bg-gray-200 dark:bg-slate-700 rounded" />
            <div className="h-4 w-20 bg-gray-200 dark:bg-slate-700 rounded" />
          </div>
          <div className="h-2.5 w-full bg-gray-200 dark:bg-slate-700 rounded-full" />
        </div>
      </div>
    ))}
  </div>
)

export default function CardsPage() {
  const router = useRouter()
  const { user } = useAuth()
  const { effectiveContext, appMode } = useContext_()
  const { showToast } = useToast()
  const { success } = useHapticFeedback()

  const [currentDate, setCurrentDate] = useState(new Date())
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  // ========== PERSONALIZAÇÃO DA ORDEM (ITENS DA LISTA) ==========
  const [showPersonalizeModal, setShowPersonalizeModal] = useState(false)
  const [cardOrder, setCardOrder] = useState<string[]>([])

  const { data: localCards, loading: cardsLoading } = useCardsList(effectiveContext)

  const { data: localTransactions, loading: txLoading, reload: reloadTransactions } = useLocalData({
    table: 'transactions' as any,
    filters: { context: effectiveContext },
  })

  const { data: localInvoices, loading: invoicesLoading } = useLocalData({
    table: 'credit_invoices' as any,
    filters: { context: effectiveContext },
  })

  const containerRef = useRef<HTMLDivElement>(null)
  const pullStartY = useRef(0)
  const isPulling = useRef(false)

  // ========== CARREGAR ORDEM SALVA ==========
  useEffect(() => {
    try {
      const saved = localStorage.getItem(
        `${STORAGE_KEY_PREFIX}_${effectiveContext}`
      )
      if (saved) {
        const parsed = JSON.parse(saved)
        if (parsed.order && Array.isArray(parsed.order)) {
          setCardOrder(parsed.order)
        }
      }
    } catch (e) {
      console.warn('Erro ao carregar ordem de cartões:', e)
    }
  }, [effectiveContext])

  // ========== SALVAR ORDEM ==========
  const saveOrder = useCallback((order: string[]) => {
    setCardOrder(order)
    try {
      localStorage.setItem(
        `${STORAGE_KEY_PREFIX}_${effectiveContext}`,
        JSON.stringify({ order })
      )
    } catch (e) {
      console.warn('Erro ao salvar ordem de cartões:', e)
    }
  }, [effectiveContext])

  // ========== HANDLER DO DRAG & DROP ==========
  const handleDragEnd = (result: DropResult) => {
    if (!result.destination) return

    const sourceIndex = result.source.index
    const destIndex = result.destination.index

    if (sourceIndex === destIndex) return

    const visibleCards = getVisibleCards()
    const newItems = Array.from(visibleCards)
    const [removed] = newItems.splice(sourceIndex, 1)
    newItems.splice(destIndex, 0, removed)

    const newOrder = newItems.map(item => item.id)
    saveOrder(newOrder)
  }

  const openPersonalize = () => {
    setShowPersonalizeModal(true)
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(5)
  }

  const handleSavePersonalize = () => {
    setShowPersonalizeModal(false)
    success()
    showToast('Ordem dos cartões atualizada.', 'success')
  }

  const handleTouchStart = useCallback(
    (e: TouchEvent) => {
      if (window.scrollY > 10 || cardsLoading) return
      pullStartY.current = e.touches[0].clientY
      isPulling.current = true
    },
    [cardsLoading]
  )

  const handleTouchMove = useCallback(
    (e: TouchEvent) => {
      if (!isPulling.current || refreshing) return
      const pullDistance = e.touches[0].clientY - pullStartY.current

      if (pullDistance > 60) {
        setRefreshing(true)
        isPulling.current = false
        if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(10)
        reloadTransactions().finally(() => setTimeout(() => setRefreshing(false), 600))
      }
    },
    [refreshing, reloadTransactions]
  )

  const handleTouchEnd = useCallback(() => {
    isPulling.current = false
  }, [])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    container.addEventListener('touchstart', handleTouchStart, { passive: true })
    container.addEventListener('touchmove', handleTouchMove, { passive: true })
    container.addEventListener('touchend', handleTouchEnd, { passive: true })

    return () => {
      container.removeEventListener('touchstart', handleTouchStart)
      container.removeEventListener('touchmove', handleTouchMove)
      container.removeEventListener('touchend', handleTouchEnd)
    }
  }, [handleTouchStart, handleTouchMove, handleTouchEnd])

  useEffect(() => {
    if (!user?.id) return
    if (!cardsLoading && !txLoading && !invoicesLoading) {
      setLoading(false)
    }
  }, [
    user?.id,
    cardsLoading,
    txLoading,
    invoicesLoading,
  ])

  const monthLabel = format(currentDate, 'MMM yyyy', { locale: ptBR })

  const cardsWithInvoice = useMemo(
    () =>
      (localCards || []).map(
        (card: any) => {
          const cycle =
            getCardCycleFinancialSnapshot(
              card,
              localTransactions || [],
              localInvoices || [],
              currentDate
            )

          const exposure =
            getCardOutstandingExposure(
              card,
              localTransactions || []
            )

          return {
            ...card,
            faturaAtual:
              cycle.displayAmount,
            faturaAberta:
              cycle.openAmount,
            invoiceStatus:
              cycle.status,
            billingCycle:
              cycle.billingCycle,
            usedLimit:
              exposure,
          }
        }
      ),
    [
      localCards,
      localTransactions,
      localInvoices,
      currentDate,
    ]
  )

  const totalInvoices =
    cardsWithInvoice.reduce(
      (sum: number, card: any) =>
        sum +
        Number(
          card.faturaAtual || 0
        ),
      0
    )

  const formatCurrency = (val: number) =>
    `R$ ${(val || 0).toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`

  const getLimitPercent = (used: number, limit: number) => {
    if (!limit || limit <= 0) return 0
    return Math.min((used / limit) * 100, 100)
  }

  const getLimitColor = (percent: number) => {
    if (percent >= 90) return { bar: 'bg-red-500', text: 'text-red-600 dark:text-red-400' }
    if (percent >= 75) return { bar: 'bg-orange-500', text: 'text-orange-600 dark:text-orange-400' }
    if (percent >= 50) return { bar: 'bg-amber-400', text: 'text-amber-600 dark:text-amber-400' }
    return { bar: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400' }
  }

  const getBrandLogo = (brand: string | null) => {
    if (!brand) return <CreditCard size={20} className="opacity-80" />

    const b = brand.toLowerCase()

    if (b === 'visa') return <span className="text-xl font-bold italic tracking-tighter">VISA</span>
    if (b === 'mastercard') {
      return (
        <div className="flex">
          <div className="w-5 h-5 bg-red-500 rounded-full mix-blend-multiply opacity-90" />
          <div className="w-5 h-5 bg-yellow-500 rounded-full mix-blend-multiply -ml-2 opacity-90" />
        </div>
      )
    }
    if (b === 'elo') return <span className="text-sm font-bold tracking-tight">elo</span>
    if (b === 'amex') {
      return (
        <span className="text-[10px] font-bold bg-blue-500 text-white px-1 py-0.5 rounded">
          AMEX
        </span>
      )
    }
    if (b === 'hipercard') {
      return <span className="text-xs font-bold text-red-100 italic">HIPER</span>
    }

    return <span className="text-sm font-bold opacity-80">{brand}</span>
  }

  // ========== APLICAR ORDEM PERSONALIZADA ==========
  const getVisibleCards = useCallback(() => {
    return cardsWithInvoice
  }, [cardsWithInvoice])

  const [visibleCardLimit, setVisibleCardLimit] = useState(12)

  const sortedCards = useMemo(() => {
    const visible = getVisibleCards()
    if (cardOrder.length === 0) return visible

    return [...visible].sort((a, b) => {
      const idxA = cardOrder.indexOf(a.id)
      const idxB = cardOrder.indexOf(b.id)
      if (idxA === -1 && idxB === -1) return 0
      if (idxA === -1) return 1
      if (idxB === -1) return -1
      return idxA - idxB
    })
  }, [getVisibleCards, cardOrder])

  // ========== MODAL DE PERSONALIZAÇÃO (REORDENAR CARTÕES) ==========
  const PersonalizeOrderModal = () => {
    if (!showPersonalizeModal) return null

    const visibleCards = getVisibleCards()
    const orderedItems = cardOrder.length > 0
      ? [...visibleCards].sort((a, b) => {
          const idxA = cardOrder.indexOf(a.id)
          const idxB = cardOrder.indexOf(b.id)
          if (idxA === -1 && idxB === -1) return 0
          if (idxA === -1) return 1
          if (idxB === -1) return -1
          return idxA - idxB
        })
      : visibleCards

    return createPortal(
      <div className="fixed inset-0 z-[99999] flex items-end justify-center" onClick={() => setShowPersonalizeModal(false)}>
        <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
        <div
          className="relative w-full max-w-lg bg-white dark:bg-slate-900 rounded-t-[32px] shadow-2xl flex flex-col max-h-[85vh] animate-in slide-in-from-bottom-8 duration-300"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex-shrink-0 flex justify-center pt-4 pb-2">
            <div className="w-12 h-1.5 rounded-full bg-gray-300 dark:bg-slate-700" />
          </div>

          <div className="flex-shrink-0 bg-white dark:bg-slate-800 px-6 pt-2 pb-4 border-b border-gray-100 dark:border-slate-700/50">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-bold text-[20px] text-gray-800 dark:text-gray-100 tracking-tight">
                  Reordenar Cartões
                </h2>
                <p className="text-[11px] font-medium text-gray-400 dark:text-gray-500 mt-0.5">
                  Arraste para reorganizar a ordem dos cartões
                </p>
              </div>
              <button
                onClick={() => setShowPersonalizeModal(false)}
                className="p-2.5 bg-gray-50 dark:bg-slate-700 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-full transition-colors active:scale-95 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
               type="button" aria-label="Fechar personalização" title="Fechar personalização">
                <X size={20} />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-4">
            <DragDropContext onDragEnd={handleDragEnd}>
              <Droppable droppableId="cards">
                {(provided, snapshot) => (
                  <div
                    {...provided.droppableProps}
                    ref={provided.innerRef}
                    className={`space-y-2 transition-colors duration-200 ${
                      snapshot.isDraggingOver ? 'bg-teal-50/30 dark:bg-teal-900/10 rounded-[24px] p-1' : ''
                    }`}
                  >
                    {orderedItems.map((card: any, index: number) => (
                      <Draggable key={card.id} draggableId={card.id} index={index}>
                        {(provided, snapshot) => (
                          <div
                            ref={provided.innerRef}
                            {...provided.draggableProps}
                            className={`flex items-center gap-3 p-3 rounded-[20px] transition-all ${
                              snapshot.isDragging
                                ? 'bg-white dark:bg-slate-800 shadow-lg ring-2 ring-teal-500/30 scale-[1.02]'
                                : 'bg-white dark:bg-slate-800 hover:bg-gray-50 dark:hover:bg-slate-700/50'
                            } border border-gray-100 dark:border-slate-700/50`}
                          >
                            <div
                              {...provided.dragHandleProps}
                              className="shrink-0 p-1.5 rounded-full cursor-grab text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700"
                            >
                              <GripVertical size={18} />
                            </div>

                            <div
                              className="w-10 h-10 rounded-[12px] flex items-center justify-center text-white shadow-sm shrink-0"
                              style={{ backgroundColor: card.color || '#f97316' }}
                            >
                              <CreditCard size={18} />
                            </div>

                            <div className="flex-1 min-w-0">
                              <p className="text-[14px] font-semibold text-gray-900 dark:text-gray-100 truncate">
                                {card.name}
                              </p>
                              <p className="text-[11px] text-gray-400 dark:text-gray-500">
                                Vence dia {card.due_day}
                              </p>
                            </div>

                            <span className="text-[12px] font-medium text-gray-400 dark:text-gray-500">
                              #{index + 1}
                            </span>
                          </div>
                        )}
                      </Draggable>
                    ))}
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>
            </DragDropContext>
          </div>

          <div className="flex-shrink-0 bg-white dark:bg-slate-800 px-6 pt-4 pb-6 border-t border-gray-100 dark:border-slate-700/50">
            <button
              onClick={handleSavePersonalize}
              className="w-full py-3.5 rounded-[20px] bg-teal-600 hover:bg-teal-700 text-white font-bold text-[14px] shadow-lg shadow-teal-600/20 transition-all active:scale-[0.98] flex items-center justify-center gap-2 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
             type="button" aria-label="Salvar personalização" title="Salvar personalização">
              <Check size={18} />
              Guardar Ordem
            </button>
          </div>
        </div>
      </div>,
      document.body
    )
  }

  return (
    <div
      ref={containerRef}
      className="mx-auto min-h-full max-w-2xl bg-[#F7F6F2] font-sans pb-8 transition-colors duration-300 dark:bg-[#0E151B]"
    >
      {refreshing && (
        <div className="fixed top-0 left-0 right-0 z-50 flex justify-center pt-6 pointer-events-none">
          <div className="bg-white dark:bg-slate-800 shadow-sm rounded-full px-4 py-2 flex items-center gap-2 animate-in slide-in-from-top-2 duration-300 border border-gray-200/70 dark:border-slate-700">
            <RefreshCw size={16} className="animate-spin text-teal-600" />
            <span className="text-xs font-semibold text-teal-600">Atualizando...</span>
          </div>
        </div>
      )}

      <PageHeader
        variant="internal"
        title="Cartões"
        subtitle={appMode === 'personal_only' ? 'Visão pessoal' : 'Visão global'}
        onBack={() => router.push('/more')}
        backLabel="Voltar para Mais opções"
        certimHref="/search"
        rightSlot={
          <>
            <button
              onClick={() => router.push('/cards/new')}
              className="flex h-10 w-10 items-center justify-center rounded-[14px] bg-[#0F766E] text-white transition active:scale-95 dark:bg-[#50C9A0] dark:text-[#0E151B]"
              type="button" aria-label="Adicionar cartão" title="Adicionar cartão">
              <Plus size={19} />
            </button>
            <button
              onClick={openPersonalize}
              className="flex h-10 w-10 items-center justify-center rounded-[14px] border border-black/5 bg-white text-slate-600 transition active:scale-95 dark:border-white/10 dark:bg-[#131C24] dark:text-slate-300"
              type="button" aria-label="Personalizar cartões" title="Personalizar cartões">
              <Settings2 size={18} />
            </button>
          </>
        }
      />

      <div className="mx-auto w-full max-w-2xl px-4 pt-3">
        <ContextualCommandBar scope="cards" />

        {!loading && cardsWithInvoice.length > 0 && (() => {
          const highCard = cardsWithInvoice.find((c: any) => Number(c.limit || 0) > 0 && (Number(c.usedLimit || 0) / Number(c.limit)) >= 0.8)
          return (
            <CertimContextualCard
              className="mb-3"
              form={highCard ? 'priority' : 'silent'}
              title={highCard ? `Limite próximo do teto em ${highCard.name}` : undefined}
              evidence={highCard ? `Uso atual acima de 80% do limite informado. Consulte compras e faturas antes de novos lançamentos.` : undefined}
              actionLabel={highCard ? 'Ver fatura' : undefined}
              onAction={highCard ? () => router.push(`/cards/details?id=${highCard.id}`) : undefined}
            />
          )
        })()}

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <ContextToggle />
          </div>

          <div className="flex items-center gap-1.5 rounded-[18px] border border-black/5 bg-white px-1.5 py-1 shrink-0 dark:border-white/10 dark:bg-[#131C24]">
              <button
                onClick={() => setCurrentDate(subMonths(currentDate, 1))}
                className="h-11 w-11 rounded-[14px] flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-white dark:hover:bg-slate-800 active:scale-[0.98] touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
               type="button" aria-label="Ver mês anterior" title="Ver mês anterior">
                <ChevronLeft size={16} />
              </button>
              <span className="min-w-[78px] text-center text-[13px] font-semibold text-gray-800 dark:text-gray-200 capitalize">
                {monthLabel}
              </span>
              <button
                onClick={() => setCurrentDate(addMonths(currentDate, 1))}
                className="h-11 w-11 rounded-[14px] flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-white dark:hover:bg-slate-800 active:scale-[0.98] touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
               type="button" aria-label="Ver próximo mês" title="Ver próximo mês">
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </div>

      <div className="mx-auto w-full max-w-2xl space-y-3 px-4 pt-3">
        {!loading && cardsWithInvoice.length > 0 && (
          <div className="bg-white dark:bg-slate-900 rounded-[20px] border border-gray-200/70 dark:border-slate-800 shadow-sm p-4 animate-in fade-in slide-in-from-top-4 duration-500">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12px] font-semibold text-gray-500 dark:text-gray-400 ml-1 mb-1">
                  Faturas do mês
                </p>
                <p className="text-[24px] leading-none font-bold text-gray-900 dark:text-gray-100 tracking-tight">
                  {formatCurrency(totalInvoices)}
                </p>
                <p className="text-[12px] text-gray-400 dark:text-gray-500 mt-2">
                  Total de {cardsWithInvoice.length}{' '}
                  {cardsWithInvoice.length === 1 ? 'cartão' : 'cartões'}
                </p>
              </div>
              <div className="w-12 h-12 rounded-[18px] bg-indigo-50 dark:bg-indigo-900/20 flex items-center justify-center shrink-0">
                <Receipt size={20} className="text-indigo-600 dark:text-indigo-400" />
              </div>
            </div>
          </div>
        )}

        {loading ? (
          <CardsSkeleton />
        ) : cardsWithInvoice.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center animate-in fade-in duration-300">
            <div className="w-16 h-16 bg-white dark:bg-slate-800 rounded-full border border-gray-200/70 dark:border-slate-700 shadow-sm flex items-center justify-center mb-4">
              <CreditCard size={28} className="opacity-30 text-gray-500" />
            </div>
            <h3 className="font-semibold text-[15px] text-gray-800 dark:text-gray-200 mb-1">
              Nenhum cartão
            </h3>
            <p className="text-gray-400 dark:text-gray-500 text-[12px] mb-6 max-w-[250px]">
              Adicione cartões para acompanhar faturas e limites.
            </p>
            <button
              onClick={() => router.push('/cards/new')}
              className="bg-teal-600 hover:bg-teal-700 text-white px-6 py-3 rounded-[20px] font-bold text-[14px] shadow-lg shadow-teal-600/20 active:scale-[0.98] transition-all"
            >
              Adicionar Cartão
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {sortedCards.slice(0, visibleCardLimit).map((card: any, index: number) => {
              const limitPercent = getLimitPercent(
                card.usedLimit || 0,
                Number(card.limit_amount) || 0
              )
              const limitColor = getLimitColor(limitPercent)
              const available =
                (Number(card.limit_amount) || 0) -
                (card.usedLimit || 0)
              const isNearLimit = limitPercent >= 90
              const cardBgColor = card.color || '#334155'

              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => router.push(`/cards/details?id=${card.id}`)}
                  className="w-full overflow-hidden rounded-[20px] border border-gray-200/70 bg-white text-left shadow-sm transition-all active:scale-[0.985] dark:border-slate-800 dark:bg-slate-900"
                  style={{ animationDelay: `${index * 50}ms` }}
                >
                  <div className="flex items-center gap-3 px-4 pt-4">
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] text-white shadow-sm"
                      style={{ backgroundColor: cardBgColor }}
                    >
                      <CreditCard size={20} />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-[15px] font-semibold text-gray-900 dark:text-gray-100">
                          {card.name}
                        </p>
                        <span className="shrink-0 text-gray-400 dark:text-gray-500">
                          {getBrandLogo(card.flag || card.brand)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-gray-400 dark:text-gray-500">
                        {card.institution || 'Cartão de crédito'}
                        {card.last_four ? ` · •••• ${card.last_four}` : ''}
                      </p>
                    </div>

                    <ChevronRight size={17} className="shrink-0 text-gray-300 dark:text-slate-600" />
                  </div>

                  <div className="grid grid-cols-2 gap-3 px-4 py-4">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-gray-400 dark:text-gray-500">
                        {card.invoiceStatus === 'paid'
                          ? 'Fatura paga'
                          : card.invoiceStatus === 'overdue'
                            ? 'Fatura vencida'
                            : 'Fatura do ciclo'}
                      </p>
                      <p className="mt-1 text-[20px] font-bold tracking-tight text-gray-900 dark:text-gray-100">
                        {formatCurrency(card.faturaAtual)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-gray-400 dark:text-gray-500">
                        Disponível
                      </p>
                      <p className={`mt-1 text-[15px] font-semibold ${available > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                        {formatCurrency(available)}
                      </p>
                    </div>
                  </div>

                  <div className="px-4 pb-4">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-700 ${limitColor.bar}`}
                        style={{ width: `${limitPercent}%` }}
                      />
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-3 text-[11px] font-medium">
                      <span className="text-gray-400 dark:text-gray-500">
                        Fecha dia {card.closing_day} · Vence dia {card.due_day}
                      </span>
                      <span className={limitColor.text}>
                        {isNearLimit ? 'Próximo ao limite' : `${limitPercent.toFixed(0)}% usado`}
                      </span>
                    </div>
                  </div>
                </button>
              )
            })}

            {sortedCards.length > visibleCardLimit && (
              <div className="rounded-2xl border border-gray-200 bg-white p-3 text-center dark:border-slate-700 dark:bg-slate-900">
                <p role="status" className="mb-2 text-xs text-gray-500 dark:text-slate-400">
                  {Math.min(visibleCardLimit, sortedCards.length)} de {sortedCards.length} cartões exibidos
                </p>
                <button
                  type="button"
                  onClick={() => setVisibleCardLimit(current => current + 12)}
                  className="min-h-11 w-full rounded-xl bg-gray-950 px-4 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:bg-white dark:text-gray-950"
                >
                  Mostrar mais cartões
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ✅ MODAL DE REORDENAÇÃO (ITENS DA LISTA) */}
      <PersonalizeOrderModal />
    </div>
  )
}