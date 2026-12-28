import { configureSyncEngine,getSyncSnapshot,processSyncQueue,readQueueSnapshot } from '@/lib/syncEngine'
const mockPush=jest.fn()
const mockFetch=jest.fn()
const mockCount=jest.fn().mockResolvedValue(0)
const mockOutbox=jest.fn().mockResolvedValue(undefined)
const mockRows=jest.fn().mockResolvedValue([])
const mockCollection: {count:()=>Promise<number>;toArray:()=>Promise<any[]>;filter:()=>any}={count:()=>mockCount(),toArray:()=>mockRows(),filter:()=>mockCollection}
const mockTable={where:()=>({equals:()=>mockCollection}),bulkPut:jest.fn(),bulkDelete:jest.fn()}
jest.mock('dexie',()=>({liveQuery:()=>({subscribe:()=>({unsubscribe:()=>{}})})}))
jest.mock('@/lib/db',()=>({db:{get accounts(){return mockTable},get syncQueue(){return mockTable},financialOutbox:{get:(id:string)=>mockOutbox(id)},table:()=>mockTable,transaction:async(...args:any[])=>args[args.length-1]()},getPendingSyncItems:async()=>[]}))
jest.mock('@/lib/atomicFinancialSync',()=>({pushAtomicFinancialBatch:(...args:unknown[])=>mockPush(...args)}))
jest.mock('@/lib/remoteSyncPages',()=>({fetchRemoteSyncRows:(...args:unknown[])=>mockFetch(...args)}))
jest.mock('@/lib/supabase',()=>({supabase:{}}))
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(done=>resolve=done);return {promise,resolve}}
test('switching account while a push is running never reuses its ACK for the next owner',async()=>{
 const online=jest.spyOn(window.navigator,'onLine','get').mockReturnValue(false)
 configureSyncEngine('synthetic-a')
 online.mockReturnValue(true)
 configureSyncEngine('synthetic-a')
 const first=deferred<number>()
 mockPush.mockReturnValueOnce(first.promise).mockResolvedValueOnce(0)
 mockFetch.mockResolvedValue([])
 const a=processSyncQueue()
 online.mockReturnValue(false)
 configureSyncEngine('synthetic-b')
 expect(getSyncSnapshot()).toMatchObject({ownerId:'synthetic-b',pendingVerified:false,lastSuccessfulSyncAt:null,isSyncing:false})
 online.mockReturnValue(true)
 configureSyncEngine('synthetic-b')
 const b=processSyncQueue()
 expect(mockPush).toHaveBeenCalledTimes(1)
 first.resolve(0)
 expect((await a).success).toBe(false)
 expect((await b).success).toBe(true)
 expect(mockPush.mock.calls.map(call=>call[0])).toEqual(['synthetic-a','synthetic-b'])
 expect(getSyncSnapshot()).toMatchObject({ownerId:'synthetic-b',pendingVerified:true,lastSyncError:null})
 expect(getSyncSnapshot().lastSuccessfulSyncAt).not.toBeNull()
 configureSyncEngine(null)
 online.mockRestore()
})


test('R17 queue snapshot distinguishes real pending operations and quarantined conversations without discarding any',async()=>{
 const rows=[{id:'financial',table:'transactions',last_error:null},{id:'legacy',table:'chat_history',last_error:'DFL_REVIEW_REQUIRED'}]
 mockRows.mockResolvedValueOnce(rows)
 mockOutbox.mockResolvedValueOnce({id:'outbox'})
 const result=await readQueueSnapshot('synthetic-a')
 expect(result).toMatchObject({count:2,hasOutbox:true,reviewRequiredCount:1,items:rows})
 expect(rows).toHaveLength(2)
})
