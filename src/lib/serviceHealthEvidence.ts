/** FIN-H01: read-only evidence projection. No infrastructure probing, ledger or user data. */
export type HealthState = 'operational' | 'degraded' | 'unavailable' | 'pending' | 'stale' | 'recovering' | 'disabled'
export type ServiceKey = 'database' | 'sync' | 'infrastructure' | 'whatsapp' | 'ai' | 'backup'
export type HealthEvidence = { service: ServiceKey; state: HealthState; observedAt: string | null; validUntil: string | null; source: string }
export const SERVICE_KEYS: readonly ServiceKey[] = ['database','sync','infrastructure','whatsapp','ai','backup']
export const HEALTH_LABELS: Record<HealthState,string> = { operational:'Operacional', degraded:'Atenção', unavailable:'Indisponível', pending:'Não aferido', stale:'Evidência desatualizada', recovering:'Em recuperação', disabled:'Desativado' }
const states: readonly HealthState[] = ['operational','degraded','unavailable','pending','stale','recovering','disabled']
export function evaluateServiceEvidence(service: ServiceKey, evidence: HealthEvidence | null | undefined, now: number): HealthEvidence {
  const pending: HealthEvidence = {service,state:'pending',observedAt:null,validUntil:null,source:'Sem fonte verificada'}
  if (!evidence || evidence.service !== service || !states.includes(evidence.state) || !evidence.source.trim()) return pending
  if (evidence.state === 'disabled' || evidence.state === 'pending') return evidence
  const observed = Date.parse(evidence.observedAt || ''), expires = Date.parse(evidence.validUntil || '')
  if (!Number.isFinite(observed) || !Number.isFinite(expires) || observed > now || expires <= observed) return pending
  return expires <= now ? {...evidence,state:'stale'} : evidence
}
export function summarizeServiceEvidence(rows: readonly HealthEvidence[]) {
  if (rows.some(row=>row.service==='whatsapp' && row.state==='unavailable')) return { title:'Comunicação indisponível', detail:'O WhatsApp está indisponível. Confira separadamente os demais serviços.' }
  if (rows.some(row=>row.service==='backup' && (row.state==='degraded'||row.state==='unavailable'))) return { title:'Proteção requer atenção', detail:'O backup requer atenção. Esse estado não comprova perda de dados nem falha financeira.' }
  if (rows.some(row=>row.state==='unavailable'||row.state==='degraded')) return { title:'Serviços requerem atenção', detail:'Consulte as evidências individuais; serviços independentes podem continuar disponíveis.' }
  if (rows.some(row=>row.state==='recovering')) return { title:'Recuperação em andamento', detail:'Aguarde evidência válida antes de considerar o serviço restabelecido.' }
  if (rows.some(row=>row.state==='stale'||row.state==='pending') || rows.length!==SERVICE_KEYS.length) return { title:'Verificação parcial', detail:'Não há evidência recente para todos os serviços. Isso não significa indisponibilidade.' }
  return { title:'Serviços monitorados', detail:'Consulte a validade de cada evidência e os serviços desativados.' }
}
