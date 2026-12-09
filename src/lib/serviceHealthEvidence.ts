/** FIN-H01: read-only evidence projection. No infrastructure probing, ledger or user data. */
export type HealthState = 'operational' | 'degraded' | 'unavailable' | 'pending' | 'stale' | 'recovering' | 'disabled'
export type ServiceKey = 'database' | 'sync' | 'infrastructure' | 'whatsapp' | 'ai' | 'backup'
export type HealthEvidence = { service: ServiceKey; state: HealthState; observedAt: string | null; validUntil: string | null; source: string }
export const SERVICE_KEYS: readonly ServiceKey[] = ['database','sync','infrastructure','whatsapp','ai','backup']
export const HEALTH_LABELS: Record<HealthState,string> = { operational:'Operacional', degraded:'Atenção', unavailable:'Indisponível', pending:'Não aferido', stale:'Evidência desatualizada', recovering:'Em recuperação', disabled:'Desativado' }
const states: readonly HealthState[] = ['operational','degraded','unavailable','pending','stale','recovering','disabled']
export function evaluateServiceEvidence(service: ServiceKey, evidence: HealthEvidence | null | undefined, now: number): HealthEvidence {
  const pending: HealthEvidence = {service,state:'pending',observedAt:null,validUntil:null,source:'Sem fonte verificada'}
  if (!evidence || evidence.service !== service || !states.includes(evidence.state) || typeof evidence.source !== 'string' || !evidence.source.trim()) return pending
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

/** Only the authenticated device's own confirmed cycle is evidence, never global infrastructure health. */
export function sessionSyncEvidence(input: {ownerId:string|null; pendingVerified:boolean; pendingCount:number; hasFinancialOutbox:boolean; isOnline:boolean; isSyncing:boolean; lastSuccessfulSyncAt:string|null; lastSyncAttemptAt:string|null; lastSyncError:string|null}, ownerId: string | undefined, now: number): HealthEvidence | undefined {
  if (!ownerId || input.ownerId!==ownerId || !input.pendingVerified || !input.isOnline) return undefined
  const failed=!!input.lastSyncError
  const observedAt=failed?input.lastSyncAttemptAt:input.lastSuccessfulSyncAt
  const observed=Date.parse(observedAt||'')
  if (!Number.isFinite(observed)||observed>now) return undefined
  if (!failed && (input.pendingCount>0||input.hasFinancialOutbox||input.isSyncing)) return undefined
  return {service:'sync',state:failed?(input.isSyncing?'recovering':'degraded'):'operational',observedAt,validUntil:new Date(observed+10*60_000).toISOString(),source:'Ciclo desta conta neste dispositivo'}
}

/** Earliest expiry of a valid observation; a UI deadline, not a network polling schedule. */
export function nextEvidenceExpiry(rows:readonly HealthEvidence[],now:number):number|null{
 let next:number|null=null
 for(const row of rows){
  if(!['operational','degraded','unavailable','recovering'].includes(row.state))continue
  const expires=Date.parse(row.validUntil||'')
  if(Number.isFinite(expires)&&expires>now&&(next===null||expires<next))next=expires
 }
 return next
}
