import { localBatchFeedback, enqueueFinanceToast } from '@/lib/toastQueuePolicy'
test('partial local batch never reports all records or remote ACK',()=>{
 const result=localBatchFeedback(5,2)
 expect(result.type).toBe('warning')
 expect(result.message).toBe('2 lidos · 3 não confirmados')
 expect(result.details.lines.join(' ')).toContain('não confirma sincronização remota')
})
test('local result reports total success only on matching count',()=>{
 expect(localBatchFeedback(3,3)).toMatchObject({type:'success',message:'3 avisos marcados como lidos neste aparelho'})
 expect(localBatchFeedback(3,0).type).toBe('error')
 expect(()=>localBatchFeedback(3,4)).toThrow()
 expect(()=>localBatchFeedback(0,0)).toThrow()
})
test('details remain attached to their own toast and preserve urgent priority',()=>{
 const failure=localBatchFeedback(3,0), partial=localBatchFeedback(3,2)
 let queue=enqueueFinanceToast([],{id:'error',...failure})
 queue=enqueueFinanceToast(queue,{id:'partial',...partial})
 expect(queue[0].details).toEqual(failure.details)
 expect(queue[1].details).toEqual(partial.details)
})
