import { evaluateServiceEvidence, summarizeServiceEvidence, type HealthEvidence } from '@/lib/serviceHealthEvidence'
const now=Date.parse('2026-12-09T14:00:00Z')
const row:HealthEvidence={service:'backup',state:'unavailable',observedAt:'2026-12-09T13:59:00Z',validUntil:'2026-12-09T14:05:00Z',source:'synthetic'}
test('no evidence is pending; an expired success is stale',()=>{
 expect(evaluateServiceEvidence('database',null,now).state).toBe('pending')
 expect(evaluateServiceEvidence('backup',{...row,state:'operational',validUntil:'2026-12-09T14:00:00Z'},now).state).toBe('stale')
 expect(evaluateServiceEvidence('ai',row,now).state).toBe('pending')
})
test('independent backup failure does not assert data loss',()=>{
 expect(summarizeServiceEvidence([evaluateServiceEvidence('backup',row,now)]).detail).toContain('não comprova perda de dados')
})
test('future or malformed observations cannot be operational',()=>{
 expect(evaluateServiceEvidence('backup',{...row,state:'operational',observedAt:'2026-12-10T00:00:00Z'},now).state).toBe('pending')
})
