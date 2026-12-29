import {canReuseHomeSync, createHomeStartupSyncGate} from '@/lib/homeStartupSync'

it('claims opening reconciliation once despite queue and render changes, and admits a new session', () => {
  const gate = createHomeStartupSyncGate()
  expect(gate.claim('user-a:1')).toBe(true)
  for (let i=0;i<10;i++) expect(gate.claim('user-a:1')).toBe(false)
  expect(gate.claim('user-b:2')).toBe(true)
  expect(gate.claim('user-b:2')).toBe(false)
  expect(gate.claim('user-a:3')).toBe(true)
})
it('only reuses a recent acknowledged sync with a verified empty queue', () => {
  const now=100_000
  expect(canReuseHomeSync(99_000,now,true,0)).toBe(true)
  expect(canReuseHomeSync(99_000,now,false,0)).toBe(false)
  expect(canReuseHomeSync(99_000,now,true,1)).toBe(false)
  expect(canReuseHomeSync(40_000,now,true,0)).toBe(false)
  expect(canReuseHomeSync(now+1,now,true,0)).toBe(false)
  expect(canReuseHomeSync(NaN,now,true,0)).toBe(false)
})
