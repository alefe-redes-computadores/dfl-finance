'use client'
import PageHeader from '@/components/PageHeader'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Clock, Download, FileSearch, ShieldCheck } from 'lucide-react'
import IntegratedHealthPanel from '@/components/IntegratedHealthPanel'
import { useAuth } from '@/lib/hooks/useAuth'
import { useContext_ } from '@/components/ContextToggle'
import { useToast } from '@/contexts/ToastContext'
import { useLocalSync } from '@/hooks/useLocalSync'
import { db } from '@/lib/db'
import { supabase } from '@/lib/supabase'
import { createRecoveryBackup, downloadRecoveryBackup, validateRecoveryBackup, type RecoveryBackup } from '@/lib/recoveryBackup'
export default function DataSafetyPage() {
  const router = useRouter(), { user } = useAuth(), { context, appMode } = useContext_(), { showToast } = useToast()
  const { forceSync, isSyncing, isOnline } = useLocalSync()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false), [preview, setPreview] = useState<RecoveryBackup | null>(null)
  const [batchProof, setBatchProof] = useState<{ count: number; items: Array<{ batch_id: string; created_at: string }>; error: string | null } | null>(null)
  const [pendingOps, setPendingOps] = useState<Array<{ id?: number | string; table: string; operation: string; record_id?: string; last_error?: string; error?: string; attempts?: number }>>([])
  const [showPendingDetails, setShowPendingDetails] = useState(false)
  const [confirmDismissId, setConfirmDismissId] = useState<string | null>(null)
  const effectiveContext = appMode === 'personal_only' ? 'personal' : context
  const loadSyncProof = async (uid: string) => {
    const [{ data, count, error }, queueRows] = await Promise.all([
      supabase
        .from('finance_sync_batches')
        .select('batch_id, created_at', { count: 'exact' })
        .eq('user_id', uid)
        .order('created_at', { ascending: false })
        .limit(8),
      db.syncQueue.where('user_id').equals(uid).toArray().catch(() => []),
    ])
    setPendingOps((queueRows || []) as any[])
    if (error) {
      setBatchProof({ count: 0, items: [], error: 'Não foi possível consultar lotes no servidor agora.' })
      return
    }
    setBatchProof({ count: count ?? 0, items: (data || []) as Array<{ batch_id: string; created_at: string }>, error: null })
  }
  useEffect(() => {
    if (!user?.id) return
    let active = true
    Promise.all([
      supabase
        .from('finance_sync_batches')
        .select('batch_id, created_at', { count: 'exact' })
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(8),
      db.syncQueue.where('user_id').equals(user.id).toArray().catch(() => []),
    ]).then(([{ data, count, error }, queueRows]) => {
      if (!active) return
      setPendingOps((queueRows || []) as any[])
      if (error) {
        setBatchProof({ count: 0, items: [], error: 'Não foi possível consultar lotes no servidor agora.' })
        return
      }
      setBatchProof({ count: count ?? 0, items: (data || []) as Array<{ batch_id: string; created_at: string }>, error: null })
    })
    return () => { active = false }
  }, [user?.id])
  const retryPendingSync = async () => {
    if (!user?.id || isSyncing || !isOnline) return
    await forceSync()
    await loadSyncProof(user.id)
  }
  const dismissInvalidConversationalOp = async (op: { id?: number | string; table: string; last_error?: string; error?: string }) => {
    if (!user?.id || op.id == null) return
    const isConversational = op.table === 'chat_history' || op.table === 'chat_sessions'
    const errMsg = String(op.last_error || op.error || '')
    const isReview = /DFL_REVIEW_REQUIRED|DFL_LEGACY_REVIEW|sem propriet[aá]rio v[aá]lido/i.test(errMsg)
    if (!isConversational || !isReview) return
    await db.syncQueue.delete(op.id as any)
    setConfirmDismissId(null)
    showToast('Pendência conversacional inválida removida. Registros financeiros preservados.', 'success')
    await loadSyncProof(user.id)
  }
  const exportBackup = async () => {
    if (!user?.id || busy) return
    setBusy(true)
    try { downloadRecoveryBackup(await createRecoveryBackup(user.id, effectiveContext)); showToast('Backup completo gerado. Guarde o arquivo em local privado.', 'success') }
    catch (error: any) { showToast(error.message || 'Não foi possível gerar o backup.', 'error') }
    finally { setBusy(false) }
  }
  const inspect = async (file?: File) => {
    if (!file || !user?.id) return
    try { setPreview(validateRecoveryBackup(JSON.parse(await file.text()), user.id, effectiveContext)) }
    catch (error: any) { showToast(error.message || 'Backup inválido.', 'error') }
    finally { if (input.current) input.current.value = '' }
  }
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
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Seus registros estão preservados.</p>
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
          <p className={`text-2xl font-bold tabular-nums ${pendingOps.length > 0 ? 'text-[#B45309] dark:text-[#E9B65F]' : 'text-[#0F766E] dark:text-[#50C9A0]'}`}>
            {pendingOps.length}
          </p>
          <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">Aguardando confirmação</p>
        </div>
      </div>
      <div className="mt-3 space-y-1.5 text-xs">
        <p className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
          <CheckCircle2 size={15} className="shrink-0 text-[#0F766E] dark:text-[#50C9A0]" />
          Registros preservados neste aparelho
        </p>
        <p className={`flex items-center gap-2 ${pendingOps.length > 0 ? 'text-[#B45309] dark:text-[#E9B65F]' : 'text-slate-700 dark:text-slate-200'}`}>
          {pendingOps.length > 0 ? <Clock size={15} className="shrink-0" /> : <CheckCircle2 size={15} className="shrink-0 text-[#0F766E] dark:text-[#50C9A0]" />}
          {pendingOps.length > 0 ? 'Confirmação remota incompleta' : 'Confirmação remota completa'}
        </p>
      </div>
      {pendingOps.length > 0 && (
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
                const errMsg = String(op.last_error || op.error || '')
                const needsReview = /DFL_REVIEW_REQUIRED|DFL_LEGACY_REVIEW|sem propriet[aá]rio v[aá]lido/i.test(errMsg)
                const isConversational = op.table === 'chat_history' || op.table === 'chat_sessions'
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
                    {needsReview && isConversational && (
                      <div className="mt-2 space-y-1.5">
                        <p className="text-[10px] text-slate-600 dark:text-slate-300">
                          Operação conversacional preservada; não bloqueia novos lançamentos financeiros.
                        </p>
                        {confirmDismissId === String(op.id) ? (
                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={() => void dismissInvalidConversationalOp(op)}
                              className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-[10px] font-semibold text-white"
                            >
                              Confirmar remoção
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
                            Resolver removendo pendência conversacional inválida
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
      {batchProof?.error ? (
        <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">{batchProof.error}</p>
      ) : batchProof && batchProof.items.length > 0 ? (
        <ul className="mt-4 space-y-1.5 border-t border-black/5 pt-3 dark:border-white/10">
          {batchProof.items.map((item) => (
            <li key={item.batch_id} className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-mono">{String(item.batch_id).slice(0, 8)}</span>
              <span>{new Date(item.created_at).toLocaleString('pt-BR')}</span>
            </li>
          ))}
        </ul>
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
