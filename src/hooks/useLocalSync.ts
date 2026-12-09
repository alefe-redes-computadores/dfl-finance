// src/hooks/useLocalSync.ts
'use client'

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { useAuth } from '@/lib/hooks/useAuth'
import { syncFailurePresentation } from '@/lib/syncSafetyPresentation'
import { useToast } from '@/contexts/ToastContext'
import {
  configureSyncEngine,
  getServerSyncSnapshot,
  getSyncQueueDiagnostics,
  getSyncSnapshot,
  processSyncQueue,
  reconcileAccountBalancesFast,
  refreshPendingCount,
  subscribeSyncSnapshot,
  type SyncCycleResult,
} from '@/lib/syncEngine'

const EMPTY_RESULT: SyncCycleResult = {
  success: false,
  pushFailures: 0,
  pendingCount: 0,
  pullSuccess: false,
  pullFailedTables: [],
}

export function useLocalSync() {
  const { user } = useAuth()
  const { showToast } = useToast()
  const ownerRef = useRef(user?.id)
  ownerRef.current = user?.id

  const syncSnapshot = useSyncExternalStore(
    subscribeSyncSnapshot,
    getSyncSnapshot,
    getServerSyncSnapshot
  )

  useEffect(() => {
    configureSyncEngine(user?.id ?? null)
  }, [user?.id])

  const reconcileBalance = useCallback(async () => {
    if (!user?.id || ownerRef.current !== user.id) return false
    configureSyncEngine(user?.id ?? null)
    if (!user?.id || !getSyncSnapshot().isOnline) return false
    return reconcileAccountBalancesFast(user.id)
  }, [user?.id])

  const forceSync = useCallback(async (options?: { silentSuccess?: boolean }): Promise<SyncCycleResult> => {
    if (!user?.id || ownerRef.current !== user.id) return EMPTY_RESULT
    configureSyncEngine(user?.id ?? null)

    if (!user?.id) {
      return EMPTY_RESULT
    }

    if (!getSyncSnapshot().isOnline) {
      showToast('Sem conexão.', 'warning')

      return {
        ...EMPTY_RESULT,
        pendingCount: getSyncSnapshot().pendingCount,
      }
    }

    /*
     * V65 — sincronização solicitada pelo usuário é reconciliação completa.
     * O custo extra é intencional: o botão também recupera snapshots remotos
     * antigos que um cursor incremental já tenha ultrapassado.
     */
    const epoch = getSyncSnapshot().sessionEpoch
    const current = () => ownerRef.current === user.id && getSyncSnapshot().ownerId === user.id && getSyncSnapshot().sessionEpoch === epoch
    const result =
      await processSyncQueue(
        true,
        true
      ).catch((): SyncCycleResult => {
        if (!current()) return EMPTY_RESULT
        showToast(
          'Erro inesperado na sincronização. Seus dados locais foram preservados.',
          'error'
        )
        return {
          ...EMPTY_RESULT,
          pendingCount: getSyncSnapshot().pendingCount,
        }
      })

    if (!current()) return EMPTY_RESULT
    if (!result.success && !result.pullSuccess && result.pendingCount === 0) {
      showToast(
        result.pullFailedTables.length > 0
          ? `Recebimento incompleto em ${result.pullFailedTables.length} tabela(s). Seus dados locais foram preservados.`
          : 'Sincronização não confirmada. Seus dados locais foram preservados.',
        'warning'
      )
    } else if (!result.success && result.pushFailures > 0 && result.pendingCount === 0) {
      showToast('Não foi possível confirmar o envio. Seus dados locais foram preservados.', 'warning')
    } else if (
      result.pendingCount > 0
    ) {
      let diagnostics: Awaited<ReturnType<typeof getSyncQueueDiagnostics>>
      try {
        diagnostics = await getSyncQueueDiagnostics(user.id)
      } catch {
        if (!current()) return EMPTY_RESULT
        showToast('Não foi possível verificar a fila local. Nenhuma limpeza foi solicitada; tente novamente.', 'error')
        return { ...result, success: false }
      }

      if (!current()) return EMPTY_RESULT
      const failed =
        diagnostics.filter(
          (item) =>
            Boolean(
              item.lastError
            )
        )

      if (failed.length > 0) {
        const first =
          failed[0]

        showToast(
          syncFailurePresentation(first.lastError)?.message || 'Alterações locais preservadas; sincronização incompleta.',
          'error'
        )
      } else {
        showToast(
          `${result.pendingCount} item(ns) continuam aguardando sincronização.`,
          'warning'
        )
      }
    } else if (
      result.success && !options?.silentSuccess
    ) {
      showToast(
        'Sincronização concluída.',
        'success'
      )
    }

    return result
  }, [showToast, user?.id])

  const forceFullResync = useCallback(async (): Promise<SyncCycleResult> => {
    if (!user?.id || ownerRef.current !== user.id) return EMPTY_RESULT
    configureSyncEngine(user?.id ?? null)

    if (!user?.id) {
      return EMPTY_RESULT
    }

    if (!getSyncSnapshot().isOnline) {
      showToast('Sem conexão.', 'warning')

      return {
        ...EMPTY_RESULT,
        pendingCount: getSyncSnapshot().pendingCount,
      }
    }

    const epoch = getSyncSnapshot().sessionEpoch
    const current = () => ownerRef.current === user.id && getSyncSnapshot().ownerId === user.id && getSyncSnapshot().sessionEpoch === epoch
    const result =
      await processSyncQueue(
        true,
        true
      ).catch((): SyncCycleResult => {
        if (!current()) return EMPTY_RESULT
        showToast(
          'Erro inesperado na sincronização. Seus dados locais foram preservados.',
          'error'
        )
        return {
          ...EMPTY_RESULT,
          pendingCount: getSyncSnapshot().pendingCount,
        }
      })

    if (!current()) return EMPTY_RESULT
    if (result.success) {
      showToast('Ressincronização completa concluída.', 'success')
      return result
    }

    if (result.pendingCount > 0) {
      showToast(
        `Ressincronização incompleta: ${result.pendingCount} item(ns) ainda aguardando sincronização.`,
        'warning'
      )
      return result
    }

    if (!result.pullSuccess) {
      const pullMessage =
        result.pullFailedTables.length > 0
          ? `${result.pullFailedTables.length} tabela(s) falharam no recebimento.`
          : 'O recebimento remoto não foi concluído.'

      showToast(
        `Ressincronização incompleta: ${pullMessage}`,
        'warning'
      )
      return result
    }

    showToast(
      'Ressincronização incompleta. Algumas operações precisam de nova tentativa.',
      'warning'
    )

    return result
  }, [showToast, user?.id])

  const refreshPendingCountForUser = useCallback(async () => {
    if (ownerRef.current !== user?.id) return
    await refreshPendingCount(user?.id ?? null)
  }, [user?.id])

  const scoped = !!user?.id && syncSnapshot.ownerId === user.id
  const visible = scoped ? syncSnapshot : {...getServerSyncSnapshot(), isOnline:syncSnapshot.isOnline}
  return {
    ...visible,
    lastSuccessfulSyncAt: visible.pendingVerified ? visible.lastSuccessfulSyncAt : null,
    forceSync,
    forceFullResync,
    reconcileBalance,
    refreshPendingCount: refreshPendingCountForUser,
  }
}
