'use client'
import { createPortal } from 'react-dom'

import { Suspense, useEffect, useState, useRef, useMemo, useCallback } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import PageHeader from '@/components/PageHeader'
import NotificationGroupPanel from '@/components/NotificationGroupPanel'
import { readReminderGroup } from '@/lib/nativeNotificationScope'
import { useAuth } from '@/lib/hooks/useAuth'
import {
  ChevronLeft, Bell, Check, X, RefreshCw,
  AlertTriangle, Info, CheckCircle, Trash2, Clock3, CheckCheck, RotateCcw
} from 'lucide-react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { useToast } from '@/contexts/ToastContext'
import { useLocalData } from '@/hooks/useLocalData'
import { useSafeDb } from '@/hooks/useSafeDb'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'
import {
  archiveNotificationIds,
  clearAllNotifications,
  isNotificationRead,
  normalizeNotificationReadState,
} from '@/lib/notificationUtils'
import {
  loadNotificationLifecycle,
  saveNotificationLifecycle,
  mergeNotificationLifecycle,
  resolveLifecycleState,
  snoozeNotificationEntry,
  resolveNotificationEntry,
  reopenNotificationEntry,
  type NotificationLifecycleMap,
} from '@/lib/notificationLifecycle'
import { useIsAdmin } from '@/hooks/useAdmin'
import NotificationPreferencesCard from '@/components/NotificationPreferencesCard'
import NotificationCommitmentsPanel from '@/components/NotificationCommitmentsPanel'
import { localBatchFeedback } from '@/lib/toastQueuePolicy'

// SKELETON ATUALIZADO
const NotificationsSkeleton = () => (
  <div className="space-y-2.5 animate-pulse">
    {[1, 2, 3, 4].map((i) => (
      <div key={i} className="bg-white dark:bg-slate-800 rounded-[24px] border border-gray-200/70 dark:border-slate-700 shadow-sm p-2">
        <div className="rounded-[18px] p-3 flex items-start gap-3">
          <div className="w-10 h-10 rounded-[14px] bg-gray-200 dark:bg-slate-700 shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-3/4 bg-gray-200 dark:bg-slate-700 rounded" />
            <div className="h-3 w-1/2 bg-gray-100 dark:bg-slate-700/50 rounded" />
            <div className="h-3 w-24 bg-gray-100 dark:bg-slate-700/50 rounded" />
          </div>
        </div>
      </div>
    ))}
  </div>
)

export default function NotificationsPage() {
  const { user }=useAuth()
  return <Suspense fallback={<NotificationsSkeleton />}><NotificationsContent key={user?.id||'anonymous'}/></Suspense>
}

function NotificationsContent() {
  const router = useRouter()
  const params = useSearchParams()
  const group = useMemo(() => readReminderGroup('/notifications?' + params.toString()), [params])
  const { user } = useAuth()
  const { showToast } = useToast()
  const { success: hapticSuccess, error: hapticError, vibrate } = useHapticFeedback()
  const { isAdmin, loading: adminLoading } = useIsAdmin()
  
  const { safeDelete, safeUpdate } = useSafeDb()
  
  const [loading, setLoading] = useState(true)
  const [loadingPulse, setLoadingPulse] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [showClearAllSheet, setShowClearAllSheet] = useState(false)
  const [tab, setTab] = useState<'commitments' | 'notices' | 'preferences'>('commitments')
  const [filter, setFilter] = useState<'all' | 'unread' | 'critical' | 'snoozed' | 'resolved'>('all')
  const [lifecycleMap, setLifecycleMap] = useState<NotificationLifecycleMap>(() => loadNotificationLifecycle(user?.id))
  const [notifications, setNotifications] = useState<any[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [processing, setProcessing] = useState(false)

  useEffect(() => {
    setLifecycleMap(loadNotificationLifecycle(user?.id))
    if (!user?.id || typeof window === 'undefined') return
    const storageKey = `dfl_notif_lifecycle_v1_${user.id}`
    const onStorage = (event: StorageEvent) => {
      if (event.key !== storageKey) return
      setLifecycleMap((prev) =>
        mergeNotificationLifecycle(prev, loadNotificationLifecycle(user.id))
      )
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [user?.id])

  const handleSnooze = useCallback((id: string) => {
    const latest = mergeNotificationLifecycle(lifecycleMap, loadNotificationLifecycle(user?.id))
    const next = snoozeNotificationEntry(latest, id, 24)
    setLifecycleMap(next)
    saveNotificationLifecycle(user?.id, next)
    vibrate([8])
    showToast('Notificação adiada por 24 horas.', 'info')
  }, [lifecycleMap, user?.id, vibrate, showToast])

  const handleResolve = useCallback((id: string) => {
    const latest = mergeNotificationLifecycle(lifecycleMap, loadNotificationLifecycle(user?.id))
    const next = resolveNotificationEntry(latest, id)
    setLifecycleMap(next)
    saveNotificationLifecycle(user?.id, next)
    vibrate([10])
    showToast('Notificação marcada como resolvida.', 'success')
  }, [lifecycleMap, user?.id, vibrate, showToast])

  const handleReopen = useCallback((id: string) => {
    const latest = mergeNotificationLifecycle(lifecycleMap, loadNotificationLifecycle(user?.id))
    const next = reopenNotificationEntry(latest, id)
    setLifecycleMap(next)
    saveNotificationLifecycle(user?.id, next)
    vibrate([8])
    showToast('Notificação reaberta.', 'info')
  }, [lifecycleMap, user?.id, vibrate, showToast])
  const readFlight = useRef(false)
  const readOwner = useRef(user?.id)
  readOwner.current = user?.id

  const { data: localNotifications, reload: reloadNotifications } = useLocalData({
    table: 'notifications' as any,
    filters: { user_id: user?.id },
  })

  const loadNotifications = useCallback(async () => {
    if (!user?.id) return
    setLoading(true)
    setLoadingPulse(true)

    try {
      await reloadNotifications()
    } catch (err) {
      console.error('Erro ao carregar notificações:', err)
    } finally {
      setLoading(false)
      setLoadingPulse(false)
    }
  }, [user?.id, reloadNotifications])

  const containerRef = useRef<HTMLDivElement>(null)
  const pullStartY = useRef(0)
  const isPulling = useRef(false)

  const handleTouchStart = useCallback((e: TouchEvent) => {
    if (window.scrollY > 10 || loading) return
    pullStartY.current = e.touches[0].clientY
    isPulling.current = true
  }, [loading])

  const handleTouchMove = useCallback((e: TouchEvent) => {
    if (!isPulling.current || refreshing) return
    const pullDistance = e.touches[0].clientY - pullStartY.current
    if (pullDistance > 60) {
      setRefreshing(true)
      isPulling.current = false
      loadNotifications().finally(() => {
        setTimeout(() => setRefreshing(false), 400)
      })
    }
  }, [refreshing, loadNotifications])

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
    if (user?.id) {
      loadNotifications()
    }
  }, [user?.id, loadNotifications])

  useEffect(() => {
    if (localNotifications) {
      const mapped = localNotifications.map((n: any) => (normalizeNotificationReadState(n)))
      setNotifications(mapped)
      const unread = mapped.filter((n: any) => !isNotificationRead(n)).length
      setUnreadCount(unread)
    }
  }, [localNotifications])

  const readNotices = useCallback(async (ids: string[], collective: boolean) => {
    const owner = user?.id
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)))
    if (!owner || readFlight.current || processing || !uniqueIds.length) return
    readFlight.current = true
    setProcessing(true)
    const confirmed = new Set<string>()
    try {
      for (const id of uniqueIds) {
        if (readOwner.current !== owner) break
        const result = await safeUpdate('notifications', id, { is_read:true, read:true, updated_at:new Date().toISOString() })
        if (!result.success) break
        confirmed.add(id)
      }
    } catch {
      // Do not roll back successful writes or report unconfirmed records as read.
    } finally {
      readFlight.current = false
      if (readOwner.current === owner) {
        setProcessing(false)
        const updated = notifications.map(n=>confirmed.has(n.id)?{...n,is_read:true,read:true}:n)
        setNotifications(updated)
        setUnreadCount(updated.filter(n=>!isNotificationRead(n)).length)
        const outcome = localBatchFeedback(uniqueIds.length, confirmed.size)
        if (confirmed.size === uniqueIds.length) { hapticSuccess(); vibrate([10]) }
        else hapticError()
        if (collective || confirmed.size !== uniqueIds.length) showToast(outcome.message,outcome.type,outcome.details)
        await loadNotifications()
      }
    }
  }, [user?.id, processing, notifications, safeUpdate, loadNotifications, showToast, hapticSuccess, hapticError, vibrate])

  const markAsRead = useCallback(async (id: string) => { await readNotices([id],false) }, [readNotices])
  const markAllAsRead = useCallback(async () => {
    await readNotices(notifications.filter(n=>!isNotificationRead(n)).map(n=>n.id),true)
  }, [notifications,readNotices])

  const handleClearAll = useCallback(() => {
    if (!user?.id) return

    if (!isAdmin) {
      showToast('Apenas administradores podem limpar todas as notificações.', 'warning')
      return
    }

    setShowClearAllSheet(true)
  }, [user?.id, isAdmin, showToast])

  const confirmClearAll = useCallback(async () => {
    if (!user?.id || processing) return

    setProcessing(true)
    try {
      const result = await clearAllNotifications(user.id)
      if (!result.success) {
        throw new Error(result.error)
      }

      setNotifications([])
      setUnreadCount(0)

      hapticSuccess()
      vibrate([20, 10])
      showToast('Todas as notificações foram removidas!', 'success')
    } catch (err: any) {
      hapticError()
      showToast(`Erro ao limpar notificações: ${err.message}`, 'error')
    } finally {
      setProcessing(false)
    }
  }, [
    user?.id,
    processing,
    hapticSuccess,
    hapticError,
    vibrate,
    showToast,
  ])


  const deleteNotification = useCallback(async (id: string) => {
      if (!user) return
      try {
      // 1. Atualização Otimista
      const filteredList = notifications.filter(n => n.id !== id)
      setNotifications(filteredList)
      setUnreadCount(filteredList.filter((n: any) => !isNotificationRead(n)).length)

      // 2. Tombstone remoto: impede geradores determinísticos
      // de ressuscitarem este alerta após o usuário dispensá-lo.
      await archiveNotificationIds(user.id, [id])

      // 3. Remoção Real do DB
      const result = await safeDelete('notifications', id)
      
      if (!result.success) throw new Error(result.error)
      
      // MATADOR DE ZUMBI: Se houver Service Worker, avisamos ele aqui
      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.ready
        // Isso limpa tags de notificações pendentes ligadas a esse ID
        registration.getNotifications({ tag: id }).then(nots => {
          nots.forEach(n => n.close())
        })
      }
      
      hapticSuccess()
      vibrate([10])
    } catch (err: any) {
      console.error('Erro ao deletar:', err)
      hapticError()
      await loadNotifications()
    }
  }, [user, notifications, safeDelete, loadNotifications, hapticSuccess, hapticError, vibrate])


  const getSeverityIcon = (severity: string) => {
    switch (severity) {
      case 'critical': return <AlertTriangle size={18} className="text-red-500" />
      case 'warning': return <Info size={18} className="text-orange-500" />
      case 'success': return <CheckCircle size={18} className="text-emerald-500" />
      default: return <Info size={18} className="text-blue-500" />
    }
  }

  const getSeverityBg = (severity: string) => {
    switch (severity) {
      case 'critical': return 'bg-red-50 dark:bg-red-900/20'
      case 'warning': return 'bg-orange-50 dark:bg-orange-900/20'
      case 'success': return 'bg-emerald-50 dark:bg-emerald-900/20'
      default: return 'bg-blue-50 dark:bg-blue-900/20'
    }
  }

  const filteredNotifications = useMemo(() => {
    const nowMs = Date.now()
    const filtered = notifications.filter((n: any) => {
      const state = resolveLifecycleState(lifecycleMap[n.id], nowMs)
      if (filter === 'snoozed') return state === 'snoozed'
      if (filter === 'resolved') return state === 'resolved'
      if (state !== 'active') return false
      if (filter === 'unread') return !isNotificationRead(n)
      if (filter === 'critical') return n.severity === 'critical'
      return true
    })
    return filtered.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  }, [notifications, filter, lifecycleMap])

  return (
    <div
      ref={containerRef}
      className="max-w-md mx-auto min-h-screen bg-[#F7F6F2] dark:bg-[#0E151B] pb-28 font-sans transition-colors duration-300"
    >
      {loadingPulse && (
        <div className="fixed top-20 right-4 z-50">
          <div className="w-3 h-3 bg-teal-500 rounded-full animate-pulse shadow-[0_0_8px_rgba(20,184,166,0.5)]" />
        </div>
      )}

      {refreshing && (
        <div className="fixed top-0 left-0 right-0 z-50 flex justify-center pt-6 pointer-events-none">
          <div className="bg-white dark:bg-slate-800 shadow-sm rounded-full px-4 py-2 flex items-center gap-2 animate-in slide-in-from-top-2 duration-300 border border-gray-200/70 dark:border-slate-700">
            <RefreshCw size={16} className="animate-spin text-teal-600" />
            <span className="text-[12px] font-semibold text-teal-600">Atualizando...</span>
          </div>
        </div>
      )}

      {/* HEADER UNIFICADO */}
      <PageHeader
        variant="internal"
        title="Notificações"
        subtitle="Compromissos, avisos e preferências"
        onBack={() => router.push('/more')}
        rightSlot={
          <div className="flex items-center gap-2 shrink-0">
            {tab === 'notices' && isAdmin && (
              <button
                onClick={handleClearAll}
                disabled={processing}
                aria-label="Limpar notificações"
                className="h-10 w-10 rounded-[14px] border border-red-200/70 dark:border-red-900/40 bg-red-50 dark:bg-red-900/20 text-red-500 dark:text-red-400 flex items-center justify-center hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors active:scale-[0.98]"
              >
                <Trash2 size={16} />
              </button>
            )}

            {tab === 'notices' && unreadCount > 0 && (
              <button
                disabled={processing}
                onClick={markAllAsRead}
                className="h-10 px-3 rounded-[14px] border border-black/5 dark:border-white/10 bg-white dark:bg-[#131C24] text-[12px] font-semibold text-teal-700 dark:text-teal-400 hover:bg-gray-100 dark:hover:bg-slate-700/50 transition-colors active:scale-[0.98]"
              >
                Marcar todas
              </button>
            )}
          </div>
        }
      />
      <div className="relative z-10 bg-[#F7F6F2] dark:bg-[#0E151B] px-4 pt-3 pb-3 border-b border-black/5 dark:border-white/[0.07]">
        <div>
          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-slate-900" role="group" aria-label="Seções de notificações">{([['commitments', 'Compromissos'], ['notices', 'Avisos'], ['preferences', 'Preferências']] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)} className={`min-h-11 rounded-xl px-1 text-[11px] font-semibold ${tab === key ? 'bg-white shadow-sm text-slate-900 dark:bg-slate-700 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}>{label}</button>)}</div>
          {tab === 'notices' && <div className="mt-3 flex gap-2 overflow-x-auto pb-0.5 scrollbar-hide">
            {[
              { key: 'all', label: 'Todas' },
              { key: 'unread', label: 'Não lidas' },
              { key: 'critical', label: 'Críticas' },
            ].map(f => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key as any)}
                className={`h-10 px-3.5 rounded-[18px] border whitespace-nowrap shrink-0 text-[13px] font-semibold transition-colors active:scale-[0.98] ${
                  filter === f.key
                    ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 border-transparent shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-gray-600 dark:text-gray-300 border-gray-200/70 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700'
                }`}
              >
                {f.label}
                {f.key === 'unread' && unreadCount > 0 && (
                  <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-white/20 dark:bg-gray-900/10">
                    {unreadCount}
                  </span>
                )}
              </button>
            ))}
          </div>}
        </div>
      </div>

      <div className="px-4 pt-3">
        {group && <NotificationGroupPanel group={group} onClose={() => router.replace('/notifications')} />}
        {tab === 'commitments' && !group && <NotificationCommitmentsPanel />}
        {tab === 'preferences' && <NotificationPreferencesCard />}
        {tab === 'notices' && <>
        {loading ? (
          <NotificationsSkeleton />
        ) : filteredNotifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center animate-in fade-in duration-300">
            <div className="w-16 h-16 bg-white dark:bg-slate-800 rounded-full border border-gray-200/70 dark:border-slate-700 shadow-sm flex items-center justify-center mb-4">
              <Bell size={28} className="text-gray-400 dark:text-gray-500" />
            </div>
            <h3 className="font-semibold text-[16px] text-gray-800 dark:text-gray-100 mb-1">
              {filter === 'unread' ? 'Nenhuma notificação não lida' : 'Nenhuma notificação'}
            </h3>
            <p className="text-gray-400 dark:text-gray-500 text-[12px] max-w-[250px]">
              {filter === 'critical'
                ? 'Nenhuma notificação crítica no momento.'
                : 'Você está em dia com todas as novidades!'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 animate-in fade-in duration-300">
            {filteredNotifications.map((notif: any) => {
              const isUnread = !isNotificationRead(notif)
              return (
                <div
                  key={notif.id}
                  className={`bg-white dark:bg-slate-800 rounded-[24px] border shadow-sm p-2 transition-all ${
                    isUnread
                      ? 'border-teal-200/80 dark:border-teal-800/50'
                      : 'border-gray-200/70 dark:border-slate-700'
                  }`}
                >
                  <div className="rounded-[18px] p-3 hover:bg-gray-50 dark:hover:bg-slate-700/50 transition-colors">
                    <div className="flex items-start gap-3">
                      <div className={`w-10 h-10 rounded-[14px] flex items-center justify-center flex-shrink-0 ${getSeverityBg(notif.severity)}`}>
                        {getSeverityIcon(notif.severity)}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-semibold text-[14px] text-gray-900 dark:text-gray-100 truncate">
                            {notif.title}
                          </p>
                          {isUnread && (
                            <span className="w-2 h-2 rounded-full bg-teal-500 shrink-0" />
                          )}
                        </div>

                        {notif.subtitle && (
                          <p className="text-[12px] text-gray-400 dark:text-gray-500 mt-0.5">
                            {notif.subtitle}
                          </p>
                        )}

                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] text-gray-400 dark:text-gray-500">
                            {format(new Date(notif.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                          </span>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {resolveLifecycleState(lifecycleMap[notif.id]) === 'active' ? (
                              <>
                                {isUnread && (
                                  <button
                                    type="button"
                                    aria-label="Marcar notificação como lida"
                                    disabled={processing}
                                    onClick={() => markAsRead(notif.id)}
                                    className="inline-flex h-8 items-center gap-1 rounded-full bg-teal-50 px-2.5 text-[11px] font-semibold text-teal-700 transition-colors hover:bg-teal-100 active:scale-[0.95] disabled:opacity-50 dark:bg-teal-900/25 dark:text-teal-300 dark:hover:bg-teal-900/40"
                                  >
                                    <Check size={13} aria-hidden="true" />
                                    <span>Ler</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  aria-label="Adiar notificação por 24 horas"
                                  onClick={() => handleSnooze(notif.id)}
                                  className="inline-flex h-8 items-center gap-1 rounded-full bg-amber-50 px-2.5 text-[11px] font-semibold text-amber-800 transition-colors hover:bg-amber-100 active:scale-[0.95] dark:bg-amber-900/25 dark:text-amber-300 dark:hover:bg-amber-900/40"
                                >
                                  <Clock3 size={13} aria-hidden="true" />
                                  <span>Adiar 24h</span>
                                </button>
                                <button
                                  type="button"
                                  aria-label="Marcar notificação como resolvida"
                                  onClick={() => handleResolve(notif.id)}
                                  className="inline-flex h-8 items-center gap-1 rounded-full bg-emerald-50 px-2.5 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 active:scale-[0.95] dark:bg-emerald-900/25 dark:text-emerald-300 dark:hover:bg-emerald-900/40"
                                >
                                  <CheckCheck size={13} aria-hidden="true" />
                                  <span>Resolver</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                aria-label="Reabrir notificação"
                                onClick={() => handleReopen(notif.id)}
                                className="inline-flex h-8 items-center gap-1 rounded-full bg-sky-50 px-2.5 text-[11px] font-semibold text-sky-700 transition-colors hover:bg-sky-100 active:scale-[0.95] dark:bg-sky-900/25 dark:text-sky-300 dark:hover:bg-sky-900/40"
                              >
                                <RotateCcw size={13} aria-hidden="true" />
                                <span>Reabrir</span>
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label="Dispensar notificação"
                              onClick={() => deleteNotification(notif.id)}
                              className="inline-flex h-8 items-center gap-1 rounded-full bg-gray-100 px-2.5 text-[11px] font-semibold text-gray-600 transition-colors hover:bg-red-50 hover:text-red-600 active:scale-[0.95] dark:bg-slate-700/70 dark:text-gray-300 dark:hover:bg-red-900/25 dark:hover:text-red-400"
                            >
                              <X size={13} aria-hidden="true" />
                              <span>Dispensar</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
        </>}
      </div>
      {showClearAllSheet &&
        createPortal(
          <div
            className="fixed inset-0 z-[99999] flex items-end justify-center bg-black/50 backdrop-blur-sm"
            onClick={() => setShowClearAllSheet(false)}
          >
            <div
              className="w-full max-w-lg rounded-t-[32px] bg-white p-6 pb-[calc(env(safe-area-inset-bottom)+24px)] shadow-2xl dark:bg-slate-900"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="mx-auto mb-6 h-1.5 w-11 rounded-full bg-slate-200 dark:bg-slate-700" />
              <div className="mb-6 text-center">
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-500 dark:bg-red-950/30">
                  <Trash2 size={24} />
                </div>
                <h2 className="text-[18px] font-bold text-slate-900 dark:text-slate-100">
                  Limpar todas as notificações?
                </h2>
                <p className="mx-auto mt-2 max-w-[320px] text-[13px] leading-relaxed text-slate-500 dark:text-slate-400">
                  As notificações deste usuário serão removidas do aparelho e da conta.
                </p>
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowClearAllSheet(false)}
                  className="flex-1 rounded-[20px] bg-slate-100 px-4 py-3.5 text-[14px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setShowClearAllSheet(false)
                    await confirmClearAll()
                  }}
                  className="flex-1 rounded-[20px] bg-red-500 px-4 py-3.5 text-[14px] font-bold text-white"
                >
                  Limpar
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

    </div>
  )
}