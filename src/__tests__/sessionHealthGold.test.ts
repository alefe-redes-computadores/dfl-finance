import { evaluateServiceEvidence, sessionSyncEvidence } from '@/lib/serviceHealthEvidence'
const now=Date.parse('2026-12-09T16:20:00Z')
const base={ownerId:'synthetic',pendingVerified:true,pendingCount:0,hasFinancialOutbox:false,isOnline:true,isSyncing:false,lastSuccessfulSyncAt:'2026-12-09T16:18:00Z',lastSyncAttemptAt:'2026-12-09T16:18:00Z',lastSyncError:null}
test('only current scoped successful evidence can project operational sync',()=>{
 expect(sessionSyncEvidence(base,'other',now)).toBeUndefined()
 expect(sessionSyncEvidence({...base,pendingVerified:false},'synthetic',now)).toBeUndefined()
 expect(sessionSyncEvidence({...base,hasFinancialOutbox:true},'synthetic',now)).toBeUndefined()
 expect(sessionSyncEvidence({...base,isOnline:false},'synthetic',now)).toBeUndefined()
 expect(sessionSyncEvidence(base,'synthetic',now)?.state).toBe('operational')
})
test('old evidence expires, current failure does not inherit green',()=>{
 expect(evaluateServiceEvidence('sync',sessionSyncEvidence(base,'synthetic',now),now+11*60_000).state).toBe('stale')
 expect(sessionSyncEvidence({...base,lastSyncError:'failure'},'synthetic',now)?.state).toBe('degraded')
 expect(sessionSyncEvidence({...base,lastSyncError:'failure',isSyncing:true},'synthetic',now)?.state).toBe('recovering')
})
