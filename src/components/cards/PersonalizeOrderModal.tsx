'use client'

import { createPortal } from 'react-dom'
import { DragDropContext, Droppable, Draggable, type DropResult } from '@hello-pangea/dnd'
import { Check, CreditCard, GripVertical, X } from 'lucide-react'

interface PersonalizeOrderModalProps {
  cards: any[]
  onClose: () => void
  onSave: () => void
  onReorder: (sourceIndex: number, destinationIndex: number) => void
}

export default function PersonalizeOrderModal({
  cards,
  onClose,
  onSave,
  onReorder,
}: PersonalizeOrderModalProps) {
  const handleDragEnd = (result: DropResult) => {
    if (!result.destination) return
    if (result.source.index === result.destination.index) return
    onReorder(result.source.index, result.destination.index)
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[99999] flex items-end justify-center"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        className="relative flex max-h-[85vh] w-full max-w-lg flex-col rounded-t-[32px] bg-white shadow-2xl animate-in slide-in-from-bottom-8 duration-300 dark:bg-[#0E151B]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-shrink-0 justify-center pb-2 pt-4">
          <div className="h-1.5 w-12 rounded-full bg-gray-300 dark:bg-white/20" />
        </div>

        <div className="flex-shrink-0 border-b border-black/5 bg-white px-6 pb-4 pt-2 dark:border-white/[0.08] dark:bg-[#131C24]">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[20px] font-semibold tracking-tight text-slate-900 dark:text-[#F3F5F7]">
                Reordenar cartões
              </h2>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-[#9DB4CA]">
                Arraste para reorganizar a ordem dos cartões
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar personalização"
              title="Fechar personalização"
              className="touch-manipulation rounded-full bg-slate-100 p-2.5 text-slate-500 transition-colors hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 active:scale-95 dark:bg-[#1A252F] dark:text-slate-400 dark:hover:text-slate-200"
            >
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
                    snapshot.isDraggingOver
                      ? 'rounded-[24px] bg-emerald-50/40 p-1 dark:bg-[#50C9A0]/[0.06]'
                      : ''
                  }`}
                >
                  {cards.map((card: any, index: number) => (
                    <Draggable key={card.id} draggableId={card.id} index={index}>
                      {(provided, snapshot) => (
                        <div
                          ref={provided.innerRef}
                          {...provided.draggableProps}
                          className={`flex items-center gap-3 rounded-[20px] border p-3 transition-all ${
                            snapshot.isDragging
                              ? 'scale-[1.02] border-emerald-500/40 bg-white shadow-lg ring-2 ring-emerald-500/20 dark:bg-[#1A252F]'
                              : 'border-black/5 bg-white hover:bg-slate-50 dark:border-white/[0.08] dark:bg-[#131C24] dark:hover:bg-[#1A252F]'
                          }`}
                        >
                          <div
                            {...provided.dragHandleProps}
                            className="shrink-0 cursor-grab rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:text-slate-500 dark:hover:bg-white/10 dark:hover:text-slate-300"
                          >
                            <GripVertical size={18} />
                          </div>

                          <div
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] text-white shadow-sm"
                            style={{ backgroundColor: card.color || '#f97316' }}
                          >
                            <CreditCard size={18} />
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-semibold text-slate-900 dark:text-[#F3F5F7]">
                              {card.name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-[#9DB4CA]">
                              Vence dia {card.due_day}
                            </p>
                          </div>

                          <span className="text-[12px] font-medium text-slate-400 dark:text-slate-500">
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

        <div className="flex-shrink-0 border-t border-black/5 bg-white px-6 pb-6 pt-4 dark:border-white/[0.08] dark:bg-[#131C24]">
          <button
            type="button"
            onClick={onSave}
            aria-label="Salvar personalização"
            title="Salvar personalização"
            className="touch-manipulation flex w-full items-center justify-center gap-2 rounded-[18px] bg-[#0F766E] py-3.5 text-[14px] font-semibold text-white shadow-sm transition-all hover:bg-[#0D655E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 active:scale-[0.98] dark:bg-[#50C9A0] dark:text-[#0E151B]"
          >
            <Check size={18} />
            Salvar ordem
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
