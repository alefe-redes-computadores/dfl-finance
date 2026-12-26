'use client'
import PageHeader from '@/components/PageHeader'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Download, FileSearch, ShieldCheck } from 'lucide-react'
import IntegratedHealthPanel from '@/components/IntegratedHealthPanel'
import { useAuth } from '@/lib/hooks/useAuth'
import { useContext_ } from '@/components/ContextToggle'
import { useToast } from '@/contexts/ToastContext'
import { supabase } from '@/lib/supabase'
import { createRecoveryBackup, downloadRecoveryBackup, validateRecoveryBackup, type RecoveryBackup } from '@/lib/recoveryBackup'
export default function DataSafetyPage() {
  const router = useRouter(), { user } = useAuth(), { context, appMode } = useContext_(), { showToast } = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false), [preview, setPreview] = useState<RecoveryBackup | null>(null)
  const [batchProof, setBatchProof] = useState<{ count: number; items: Array<{ batch_id: string; created_at: string }>; error: string | null } | null>(null)
  const effectiveContext = appMode === 'personal_only' ? 'personal' : context
  useEffect(() => {
    if (!user?.id) return
    let active = true
    supabase
      .from('finance_sync_batches')
      .select('batch_id, created_at', { count: 'exact' })
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(5)
      .then(({ data, count, error }) => {
        if (!active) return
        if (error) {
          setBatchProof({ count: 0, items: [], error: 'Não foi possível consultar lotes no servidor agora.' })
          return
        }
        setBatchProof({ count: count ?? 0, items: (data || []) as Array<{ batch_id: string; created_at: string }>, error: null })
      })
    return () => { active = false }
  }, [user?.id])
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
    <IntegratedHealthPanel />
    <section className="mt-4 rounded-3xl border border-black/5 bg-white p-5 dark:border-white/10 dark:bg-[#131C24]" aria-label="Lotes confirmados no servidor">
      <div className="flex items-center gap-2.5">
        <CheckCircle2 size={20} className="shrink-0 text-[#0F766E] dark:text-[#50C9A0]" />
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Lotes confirmados no servidor</h2>
      </div>
      {!batchProof ? (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Consultando recibos confirmados…</p>
      ) : batchProof.error ? (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{batchProof.error}</p>
      ) : (
        <>
          <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
            {batchProof.count} {batchProof.count === 1 ? 'lote confirmado' : 'lotes confirmados'} (ACK remoto)
          </p>
          {batchProof.items.length > 0 && (
            <ul className="mt-3 space-y-1.5 border-t border-black/5 pt-2.5 dark:border-white/10">
              {batchProof.items.map((item) => (
                <li key={item.batch_id} className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-mono">{String(item.batch_id).slice(0, 8)}</span>
                  <span>{new Date(item.created_at).toLocaleString('pt-BR')}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
    <h2 className="mb-3 mt-6 text-sm font-semibold text-slate-800 dark:text-white">Backup e recuperação</h2>
    <section className="rounded-3xl border border-black/5 bg-white p-5 dark:border-white/10 dark:bg-[#131C24]"><ShieldCheck className="text-emerald-700 dark:text-[#50C9A0]"/><h2 className="mt-3 font-semibold dark:text-white">Preservar os dados locais</h2><p className="mt-2 text-sm leading-6 text-gray-500 dark:text-[#9DB4CA]">Inclui Empresa, Pessoal, as duas pernas de transferências e operações ainda não confirmadas. Comprovantes continuam como referências; seus arquivos não são incluídos.</p><button type="button" disabled={busy} onClick={() => void exportBackup()} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#0F766E] font-semibold text-white disabled:opacity-50 dark:bg-[#50C9A0] dark:text-[#0E151B]"><Download size={18}/>{busy ? 'Preparando…' : 'Gerar backup completo'}</button><p className="mt-2 text-xs leading-5 text-gray-400">O arquivo contém dados financeiros privados. O download não confirma sincronização nem substitui backup remoto.</p></section>
    <section className="mt-4 rounded-3xl border border-black/5 bg-white p-5 dark:border-white/10 dark:bg-[#131C24]"><FileSearch className="text-[#79B4F8]"/><h2 className="mt-3 font-semibold dark:text-white">Inspecionar backup</h2><p className="mt-2 text-sm leading-6 text-gray-500 dark:text-[#9DB4CA]">Valide um arquivo sem alterar o saldo. A restauração automática antiga está bloqueada porque sobrescrevia registros financeiros sem reconciliação.</p><input ref={input} type="file" accept=".json,application/json" className="hidden" onChange={event => void inspect(event.target.files?.[0])}/><button type="button" onClick={() => input.current?.click()} className="mt-4 h-12 w-full rounded-2xl border border-black/10 font-semibold dark:border-white/10 dark:text-white">Selecionar para inspecionar</button>{preview && <p role="status" className="mt-4 text-sm leading-6 text-gray-500 dark:text-[#9DB4CA]">Backup válido de {Object.values(preview.tables).reduce((sum, rows) => sum + rows.length, 0)} registros. {preview.version === 2 ? 'Ambos os contextos e fila preservados.' : 'Formato antigo: somente um contexto; sem fila completa.'} Nenhum dado foi importado.</p>}</section>
  </main>
}
