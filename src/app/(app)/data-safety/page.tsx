'use client'
import PageHeader from '@/components/PageHeader'
import { useCallback, useEffect, useRef, useState } from 'react'
import { liveQuery } from 'dexie'
import { useRouter } from 'next/navigation'
import { AlertTriangle, CheckCircle2, Clock, Download, FileSearch, ShieldCheck } from 'lucide-react'
import IntegratedHealthPanel from '@/components/IntegratedHealthPanel'
import { useAuth } from '@/lib/hooks/useAuth'
import { useContext_ } from '@/components/ContextToggle'
import { useToast } from '@/contexts/ToastContext'
import { useLocalSync } from '@/hooks/useLocalSync'
import { type LocalSyncQueue } from '@/lib/db'
import { readQueueSnapshot } from '@/lib/syncEngine'
import { supabase } from '@/lib/supabase'
import { syncSafetyStatus } from '@/lib/syncSafetyPresentation'
import {
  isConversationalReviewItem,
  readDispositionReceipts,
  resolveConversationalReviewItem,
  type SyncDispositionReceipt,
} from '@/lib/syncQueueDisposition'
import { createRecoveryBackup, downloadRecoveryBackup, validateRecoveryBackup, type RecoveryBackup } from '@/lib/recoveryBackup'

type LocalQueueState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | {
      status: 'ready'
      items: LocalSyncQueue[]
      hasFinancialOutbox: boolean
      outboxId: string | null
      dispositions: SyncDispositionReceipt[]
      dispositionsError: string | null
    }

type BatchProofState = {
  count: number
  items: Array<{ batch_id: string; created_at: string; result?: {status?:string; versions?:Record<string,string|null>} }>
  error: string | null
} | null

export default function DataSafetyPage() {
  const router = useRouter(), { user } = useAuth(), { context, appMode } = useContext_(), { showToast } = useToast()
  const { forceSync, isSyncing, isOnline, lastSuccessfulSyncAt, lastSyncError, pendingVerified } = useLocalSync()
  const input = useRef<HTMLInputElement>(null)
  const proofSequence = useRef(0)
  const remoteProofSequence = useRef(0)
  const activeUserIdRef = useRef<string | null>(null)
  const [busy, setBusy] = useState(false), [preview, setPreview] = useState<RecoveryBackup | null>(null)
  const [proofLimit,setProofLimit]=useState(12)
  const [batchProof, setBatchProof] = useState<BatchProofState>(null)
  const [queueState, setQueueState] = useState<LocalQueueState>({ status: 'loading' })
  const [showPendingDetails, setShowPendingDetails] = useState(false)
  const [showDispositions, setShowDispositions] = useState(false)
  const [confirmDismissId, setConfirmDismissId] = useState<string | null>(null)
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const effectiveContext = appMode === 'personal_only' ? 'personal' : context

  useEffect(() => {
    activeUserIdRef.current = user?.id ?? null
    return () => { activeUserIdRef.current = null }
  }, [user?.id])

  const loadRemoteProof = useCallback(async (uid: string) => {
    const seq = ++remoteProofSequence.current
    const alive = () => seq === remoteProofSequence.current && activeUserIdRef.current === uid
    const remoteRequest = Promise.resolve(supabase.from('finance_sync_batches')
      .select('batch_id, created_at, result', { count: 'exact' }).eq('user_id', uid).eq('result->>status','committed')
      .order('created_at', { ascending: false }).order('batch_id',{ascending:false}).limit(proofLimit))
      .then(res => ({ok:!res.error,res}))
      .catch(() => ({ok:false,res:{data:null,count:null,error:new Error('network')}}))
    const publishRemote = remoteRequest.then(remoteRes => {
    if (!alive()) return
    if (!remoteRes.ok || remoteRes.res.count == null) {
      setBatchProof({ count: 0, items: [], error: 'Não foi possível consultar lotes no servidor agora.' })
      return
    }
    setBatchProof({
      count: remoteRes.res.count,
      items: (remoteRes.res.data || []) as NonNullable<BatchProofState>['items'],
      error: null,
    })
    })
    await publishRemote
  }, [proofLimit])

  const loadSyncProof = useCallback(async (uid: string) => {
    const seq = ++proofSequence.current
    const alive = () => seq === proofSequence.current && activeUserIdRef.current === uid
    try {
      const [queue,dispRes] = await Promise.all([readQueueSnapshot(uid),readDispositionReceipts(uid)])
      if (alive()) setQueueState({status:'ready',items:queue.items,hasFinancialOutbox:queue.hasOutbox,outboxId:queue.outboxId,
        dispositions:dispRes.ok?dispRes.rows:[],dispositionsError:dispRes.ok?null:dispRes.error})
    } catch {
      if (alive()) setQueueState({status:'error',error:'Não foi possível conferir a fila local e a caixa de saída financeira.'})
    }
  }, [])

  useEffect(() => {
    if (!user?.id) {
      setQueueState({ status: 'loading' })
      setBatchProof(null)
      setConfirmDismissId(null)
      return
    }
    setQueueState({ status: 'loading' })
    setBatchProof(null)
    setConfirmDismissId(null)
  }, [user?.id])

  useEffect(() => {
    if (!user?.id) return
    const uid=user.id
    const subscription=liveQuery(() => readQueueSnapshot(uid)).subscribe({next:()=>void loadSyncProof(uid),error:()=>void loadSyncProof(uid)})
    return ()=>subscription.unsubscribe()
  }, [user?.id,loadSyncProof])

  useEffect(() => {
    if (user?.id && isOnline) void loadRemoteProof(user.id)
  }, [user?.id,isOnline,lastSuccessfulSyncAt,loadRemoteProof])

  const retryPendingSync = async () => {
    if (!user?.id || isSyncing || !isOnline) return
    await forceSync()
    await Promise.all([loadSyncProof(user.id),loadRemoteProof(user.id)])
  }

  const dismissInvalidConversationalOp = async (op: LocalSyncQueue) => {
    const uid = user?.id
    if (!uid || !op.id || resolvingId) return
    setResolvingId(op.id)
    try {
      const result = await resolveConversationalReviewItem({
        userId: uid,
        queueId: op.id,
        expectedRevision: op.revision ?? 0,
        expectedLastError: op.last_error ?? '',
        getCurrentUserId: () => activeUserIdRef.current,
      })
      setConfirmDismissId(null)
      if (result.status === 'resolved') {
        showToast('Pendência conversacional encerrada com comprovante preservado. Registros financeiros intactos.', 'success')
      } else if (result.status === 'already_resolved') {
        showToast('Esta pendência já havia sido encerrada com comprovante registrado.', 'info')
      } else {
        showToast(result.message, 'warning')
      }
      if (activeUserIdRef.current === uid) {
        await loadSyncProof(uid)
      }
    } catch {
      showToast('Falha ao registrar o comprovante de baixa. A pendência foi preservada na fila.', 'error')
    } finally {
      setResolvingId(null)
    }
  }

  const exportBackup = async () => {
    if (!user?.id || busy) return
    setBusy(true)
    try {
      downloadRecoveryBackup(await createRecoveryBackup(user.id, effectiveContext))
      showToast('Backup completo gerado. Guarde o arquivo em local privado.', 'success')
    } catch (error: any) {
      showToast(error.message || 'Não foi possível gerar o backup.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const inspect = async (file?: File) => {
    if (!file || !user?.id) return
    try {
      setPreview(validateRecoveryBackup(JSON.parse(await file.text()), user.id, effectiveContext))
    } catch (error: any) {
      showToast(error.message || 'Backup inválido.', 'error')
    } finally {
      if (input.current) input.current.value = ''
    }
  }

  const pendingOps = queueState.status === 'ready' ? queueState.items : []
  const convReviewOps = pendingOps.filter(isConversationalReviewItem)
  const actionableOps = pendingOps.filter((op) => !isConversationalReviewItem(op))
  const hasFinancialOutbox = queueState.status === 'ready' ? queueState.hasFinancialOutbox : false
  const queueVerifiedEmpty = queueState.status === 'ready' && pendingOps.length === 0 && !hasFinancialOutbox

  const safety = syncSafetyStatus({
    online: isOnline,
    pending: queueState.status === 'ready' ? actionableOps.length : 0,
    hasOutbox: hasFinancialOutbox,
    lastSuccess: lastSuccessfulSyncAt,
    lastError: lastSyncError,
    pendingVerified: queueState.status === 'ready' ? pendingVerified : false,
  })

  const remoteHistoryVerified = Boolean(batchProof && !batchProof.error)
  const remoteConfirmed = queueVerifiedEmpty && remoteHistoryVerified && safety.kind === 'verified'

  const statusHeadline =
    queueState.status === 'loading'
      ? 'Verificando fila local…'
      : queueState.status === 'error'
        ? 'Leitura local indisponível — não foi possível comprovar a sincronização'
        : hasFinancialOutbox
          ? 'Lote financeiro em processamento local'
          : actionableOps.length > 0
            ? 'Confirmação remota pendente'
            : convReviewOps.length > 0
              ? 'Dados financeiros sem pendência acionável · revisão conversacional aberta'
              : remoteHistoryVerified
                ? 'Fila local vazia · histórico remoto consultado'
                : batchProof?.error
                  ? 'Fila vazia verificada · servidor indisponível para comprovar lotes'
                  : 'Fila vazia verificada · aguardando comprovação remota desta sessão'

  return <main className="mx-auto min-h-[100dvh] max-w-md bg-[#F7F6F2] px-4 pb-32 dark:bg-[#0E151B]">
    <PageHeader
      variant="internal"
      title="Diagnóstico e integridade"
      subtitle="Saúde, disponibilidade e proteção"
      onBack={() => router.back()}
      certimHref="/search"
      className="-mx-4 mb-3"
    />
    <section className="rounded-3xl border border-black/5 bg-white p-5 dark:border-white/10 dark:bg-[#131C24]" aria-label="Lotes confirmados no servidor">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Segurança dos dados</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Fila local e recibos de confirmação do servidor.</p>
        </div>
        <ShieldCheck size={20} className="shrink-0 text-[#0F766E] dark:text-[#50C9A0]" />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-black/5 bg-[#F7F6F2]/70 p-4 dark:border-white/10 dark:bg-[#0E151B]/60">
        <div>
          <p className="text-2xl font-bold tabular-nums text-[#0F766E] dark:text-[#50C9A0]">
            {batchProof ? (batchProof.error ? '—' : batchProof.count) : '…'}
          </p>
          <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">Lotes confirmados</p>
        </div>
        <div>
          <p className={`text-2xl font-bold tabular-nums ${
            queueState.status !== 'ready'
              ? 'text-slate-500 dark:text-slate-400'
              : pendingOps.length > 0 || hasFinancialOutbox
                ? 'text-[#B45309] dark:text-[#E9B65F]'
                : 'text-[#0F766E] dark:text-[#50C9A0]'
          }`}>
            {queueState.status === 'loading' ? '…' : queueState.status === 'error' ? '—' : pendingOps.length}
          </p>
          <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {queueState.status === 'error' ? 'Leitura indisponível' : 'Operações na fila local'}
          </p>
        </div>
      </div>

      {queueState.status === 'ready' && queueState.outboxId && <p className="mt-3 break-all text-xs text-slate-600 dark:text-slate-300">Identificador do lote ativo: {queueState.outboxId}</p>}
      {queueState.status === 'ready' && queueState.dispositions.length > 0 && <p className="mt-3 text-xs text-amber-800 dark:text-amber-300">{queueState.dispositions.length} operação(ões) com baixa manual preservada. Baixa não equivale a confirmação remota.</p>}
      {queueState.status === 'ready' && (pendingOps.length > 0 || hasFinancialOutbox) && (
        <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] font-semibold">
          <span className={`rounded-full px-2.5 py-1 ${
            actionableOps.length > 0
              ? 'bg-amber-100 text-[#B45309] dark:bg-amber-500/20 dark:text-[#E9B65F]'
              : 'bg-emerald-50 text-[#0F766E] dark:bg-emerald-500/15 dark:text-[#50C9A0]'
          }`}>
            Acionáveis: {actionableOps.length}
          </span>
          <span className={`rounded-full px-2.5 py-1 ${
            convReviewOps.length > 0
              ? 'bg-amber-100 text-[#B45309] dark:bg-amber-500/20 dark:text-[#E9B65F]'
              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
          }`}>
            Revisão conversacional: {convReviewOps.length}
          </span>
          {hasFinancialOutbox && (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[#B45309] dark:bg-amber-500/20 dark:text-[#E9B65F]">
              Lote ativo
            </span>
          )}
        </div>
      )}

      <div className="mt-3 space-y-1.5 text-xs">
        <p className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
          {queueState.status === 'error'
            ? <AlertTriangle size={15} className="shrink-0 text-[#B45309] dark:text-[#E9B65F]" />
            : <CheckCircle2 size={15} className="shrink-0 text-[#0F766E] dark:text-[#50C9A0]" />}
          {queueState.status === 'error' ? queueState.error : queueState.status === 'loading' ? 'Conferindo registros locais' : 'Fila local conferida neste aparelho'}
        </p>
        <p className={`flex items-center gap-2 ${
          remoteConfirmed ? 'text-slate-700 dark:text-slate-200' : 'text-[#B45309] dark:text-[#E9B65F]'
        }`}>
          {remoteConfirmed
            ? <CheckCircle2 size={15} className="shrink-0 text-[#0F766E] dark:text-[#50C9A0]" />
            : queueState.status === 'error'
              ? <AlertTriangle size={15} className="shrink-0" />
              : <Clock size={15} className="shrink-0" />}
          {statusHeadline}
        </p>
        {remoteHistoryVerified && <p>Histórico remoto consultado: {batchProof?.count} lote(s) com recibo de confirmação. Fila vazia não comprova, por si só, uma operação específica.</p>}
      </div>

      {queueState.status === 'error' && (
        <button
          type="button"
          onClick={() => user?.id && void loadSyncProof(user.id)}
          className="mt-3 h-11 w-full rounded-xl bg-[#0F766E] text-xs font-semibold text-white transition hover:opacity-95 dark:bg-[#50C9A0] dark:text-[#0E151B]"
        >
          Tentar verificar fila novamente
        </button>
      )}

      {queueState.status === 'ready' && pendingOps.length > 0 && (
        <div className="mt-4 rounded-2xl border border-amber-200/80 bg-amber-50 p-3.5 dark:border-amber-500/30 dark:bg-amber-950/30">
          <p className="text-xs font-semibold text-[#B45309] dark:text-[#E9B65F]">
            {pendingOps.length} {pendingOps.length === 1 ? 'registro precisa' : 'registros precisam'} de atenção
          </p>
          <p className="mt-1 text-[11px] leading-4 text-amber-800/85 dark:text-amber-200/85">
            Seus dados locais estão preservados. A confirmação na nuvem ainda não foi concluída.
          </p>
          <button
            type="button"
            onClick={() => setShowPendingDetails((v) => !v)}
            className="mt-3 h-11 w-full rounded-xl bg-[#0F766E] text-xs font-semibold text-white transition hover:opacity-95 dark:bg-[#50C9A0] dark:text-[#0E151B]"
          >
            {showPendingDetails ? 'Ocultar registros pendentes' : 'Ver registros pendentes'}
          </button>
          <button
            type="button"
            disabled={isSyncing || !isOnline}
            onClick={() => void retryPendingSync()}
            className="mt-2 h-10 w-full rounded-xl text-xs font-semibold text-[#0F766E] disabled:opacity-50 dark:text-[#50C9A0]"
          >
            {isSyncing ? 'Sincronizando…' : 'Tentar sincronizar novamente'}
          </button>
          {showPendingDetails && (
            <ul className="mt-3 space-y-2 border-t border-amber-200/70 pt-2.5 dark:border-amber-500/20">
              {pendingOps.map((op, idx) => {
                const errMsg = String(op.last_error || '')
                const isConvReview = isConversationalReviewItem(op)
                const needsReview = isConvReview || /DFL_REVIEW_REQUIRED|DFL_LEGACY_REVIEW|sem propriet[aá]rio v[aá]lido/i.test(errMsg)
                return (
                  <li key={op.id ?? `${op.table}-${idx}`} className="rounded-xl bg-white/80 p-2.5 text-[11px] dark:bg-[#0E151B]/60">
                    <div className="flex items-center justify-between gap-2 font-semibold text-slate-800 dark:text-slate-100">
                      <span>{op.table} · {op.operation}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                        needsReview
                          ? 'bg-amber-100 text-[#B45309] dark:bg-amber-500/20 dark:text-[#E9B65F]'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                      }`}>
                        {needsReview ? 'Precisa de revisão' : 'Aguardando'}
                      </span>
                    </div>
                    {op.record_id && (
                      <p className="mt-0.5 font-mono text-[10px] text-slate-500">ID: {String(op.record_id).slice(0, 8)}</p>
                    )}
                    {errMsg && (
                      <p className="mt-1 text-[10px] text-rose-700 dark:text-rose-300">{errMsg}</p>
                    )}
                    {isConvReview && (
                      <div className="mt-2 space-y-1.5">
                        <p className="text-[10px] text-slate-600 dark:text-slate-300">
                          Operação conversacional preservada; ao encerrar, um comprovante recuperável é salvo neste aparelho.
                        </p>
                        {confirmDismissId === String(op.id) ? (
                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              disabled={resolvingId === op.id}
                              onClick={() => void dismissInvalidConversationalOp(op)}
                              className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-[10px] font-semibold text-white disabled:opacity-50"
                            >
                              {resolvingId === op.id ? 'Salvando comprovante…' : 'Confirmar baixa com comprovante'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDismissId(null)}
                              className="rounded-lg border border-black/10 px-2.5 py-1.5 text-[10px] font-semibold text-slate-600 dark:border-white/15 dark:text-slate-300"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDismissId(String(op.id))}
                            className="text-[10px] font-semibold text-[#0F766E] underline underline-offset-2 dark:text-[#50C9A0]"
                          >
                            Resolver com comprovante persistente
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {queueState.status === 'ready' && queueState.dispositionsError && (
        <p className="mt-3 text-[11px] text-amber-700 dark:text-amber-300">{queueState.dispositionsError}</p>
      )}
      {queueState.status === 'ready' && queueState.dispositions.length > 0 && (
        <div className="mt-3 rounded-2xl border border-black/5 bg-[#F7F6F2]/70 p-3 dark:border-white/10 dark:bg-[#0E151B]/50">
          <button
            type="button"
            onClick={() => setShowDispositions((v) => !v)}
            className="flex w-full items-center justify-between text-left text-[11px] font-semibold text-slate-700 dark:text-slate-200"
          >
            <span>Comprovantes de baixa manual ({queueState.dispositions.length})</span>
            <span className="text-[#0F766E] dark:text-[#50C9A0]">{showDispositions ? 'Ocultar' : 'Ver'}</span>
          </button>
          {showDispositions && (
            <ul className="mt-2 space-y-1.5 border-t border-black/5 pt-2 dark:border-white/10">
              {queueState.dispositions.slice(0, 10).map((disp) => (
                <li key={disp.id} className="text-[10px] text-slate-600 dark:text-slate-300">
                  <span className="font-semibold">{disp.table} · {disp.operation}</span>{' '}
                  <span className="font-mono text-slate-400">({String(disp.record_id).slice(0, 8)})</span>
                  <div className="text-slate-400">{new Date(disp.decided_at).toLocaleString('pt-BR')}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {batchProof?.error ? (
        <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">{batchProof.error}</p>
      ) : batchProof && batchProof.items.length > 0 ? (
        <div className="mt-4 border-t border-black/5 pt-3 dark:border-white/10"><p className="text-xs text-slate-500">Recibos exibidos: {batchProof.items.length} de {batchProof.count}</p><ul className="mt-2 space-y-2">
          {batchProof.items.map((item) => (
            <li key={item.batch_id} className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <details className="min-w-0 flex-1">
                <summary className="cursor-pointer font-medium break-words">{Array.from(new Set(Object.keys(item.result?.versions || {}).map(key=>key.split('/')[0]))).join(' · ') || 'Origem não indicada'} · {Object.keys(item.result?.versions || {}).length} registros</summary><p className="mt-1 break-all font-mono">{item.batch_id}</p>
                {item.result?.status === 'committed' ? <ul className="mt-2 space-y-1">{Object.entries(item.result.versions || {}).map(([record,version])=><li key={record} className="break-all">{record} · {version ? 'Versão confirmada: '+version : 'Exclusão confirmada'}</li>)}</ul> : <p>Sem confirmação individual disponível neste retorno.</p>}
              </details>
              <span>{new Date(item.created_at).toLocaleString('pt-BR')}</span>
            </li>
          ))}
        </ul>{batchProof.items.length<batchProof.count && <button type="button" className="mt-3 min-h-11 w-full rounded-xl border border-slate-300 text-xs font-semibold dark:border-slate-700" onClick={()=>setProofLimit(n=>n+24)}>Mostrar mais recibos</button>}</div>
      ) : null}
    </section>
    <div className="mt-4">
      <IntegratedHealthPanel />
    </div>
    <h2 className="mb-3 mt-6 text-sm font-semibold text-slate-800 dark:text-white">Backup e recuperação</h2>
    <section className="rounded-3xl border border-black/5 bg-white p-5 dark:border-white/10 dark:bg-[#131C24]"><ShieldCheck className="text-emerald-700 dark:text-[#50C9A0]"/><h2 className="mt-3 font-semibold dark:text-white">Preservar os dados locais</h2><p className="mt-2 text-sm leading-6 text-gray-500 dark:text-[#9DB4CA]">Inclui Empresa, Pessoal, as duas pernas de transferências e operações ainda não confirmadas. Comprovantes continuam como referências; seus arquivos não são incluídos.</p><button type="button" disabled={busy} onClick={() => void exportBackup()} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#0F766E] font-semibold text-white disabled:opacity-50 dark:bg-[#50C9A0] dark:text-[#0E151B]"><Download size={18}/>{busy ? 'Preparando…' : 'Gerar backup completo'}</button><p className="mt-2 text-xs leading-5 text-gray-400">O arquivo contém dados financeiros privados. O download não confirma sincronização nem substitui backup remoto.</p></section>
    <section className="mt-4 rounded-3xl border border-black/5 bg-white p-5 dark:border-white/10 dark:bg-[#131C24]"><FileSearch className="text-[#79B4F8]"/><h2 className="mt-3 font-semibold dark:text-white">Inspecionar backup</h2><p className="mt-2 text-sm leading-6 text-gray-500 dark:text-[#9DB4CA]">Valide um arquivo sem alterar o saldo. A restauração automática antiga está bloqueada porque sobrescrevia registros financeiros sem reconciliação.</p><input ref={input} type="file" accept=".json,application/json" className="hidden" onChange={event => void inspect(event.target.files?.[0])}/><button type="button" onClick={() => input.current?.click()} className="mt-4 h-12 w-full rounded-2xl border border-black/10 font-semibold dark:border-white/10 dark:text-white">Selecionar para inspecionar</button>{preview && <p role="status" className="mt-4 text-sm leading-6 text-gray-500 dark:text-[#9DB4CA]">Backup válido de {Object.values(preview.tables).reduce((sum, rows) => sum + rows.length, 0)} registros. {preview.version === 2 ? 'Ambos os contextos e fila preservados.' : 'Formato antigo: somente um contexto; sem fila completa.'} Nenhum dado foi importado.</p>}</section>
  </main>
}
