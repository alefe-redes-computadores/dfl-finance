/** @jest-environment node */
import 'fake-indexeddb/auto'
import { webcrypto, randomUUID } from 'node:crypto'
jest.mock('@/lib/supabase',()=>({supabase:{rpc:jest.fn(),from:jest.fn()}}))
import {db} from '@/lib/db'
import {safeAdd,safeUpdate,safeDelete} from '@/lib/safeDb'
const uid=randomUUID(),now='2026-12-28T12:00:00Z'
const pending=()=>({id:randomUUID(),user_id:uid,context:'dfl',type:'expense',date:'2026-12-03',description:'Reembolso de teste',amount:71,status:'pending',created_at:now,updated_at:now})
beforeAll(()=>Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true}))
afterAll(async()=>{await db.delete()})
it('persists explicit false both in the ledger and sync payload when a pending producer omits the flag',async()=>{
 const row=pending()
 expect((await safeAdd('transactions',row,uid)).success).toBe(true)
 expect((await db.transactions.get(row.id))?.affects_balance).toBe(false)
 const op=await db.syncQueue.where('user_id').equals(uid).filter(item=>item.record_id===row.id).first()
 expect(op?.data?.affects_balance).toBe(false)
})
it('refuses to create or introduce a contradictory pending flag without losing the original record',async()=>{
 const bad={...pending(),affects_balance:true}
 expect((await safeAdd('transactions',bad,uid)).success).toBe(false)
 expect(await db.transactions.get(bad.id)).toBeUndefined()
 const valid={...pending(),affects_balance:false}
 expect((await safeAdd('transactions',valid,uid)).success).toBe(true)
 expect((await safeUpdate('transactions',valid.id,{affects_balance:true},uid)).success).toBe(false)
 expect((await db.transactions.get(valid.id))?.affects_balance).toBe(false)
})
it('does not erase ambiguous historical evidence through a generic update',async()=>{
 const legacy={...pending(),affects_balance:true,sync_status:'synced' as const}
 await db.transactions.add(legacy as any)
 expect((await safeUpdate('transactions',legacy.id,{affects_balance:false},uid)).success).toBe(false)
 expect((await db.transactions.get(legacy.id))?.affects_balance).toBe(true)
 expect((await safeDelete('transactions',legacy.id,uid)).success).toBe(false)
 expect(await db.transactions.get(legacy.id)).toBeDefined()
})
