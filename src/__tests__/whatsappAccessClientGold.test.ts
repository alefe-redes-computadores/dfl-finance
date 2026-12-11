import {parseWhatsAppStatus,parseWhatsAppChallenge,parseSelfDeliveryChallenge,parseSelfProofInput,safeWhatsAppUrl} from '@/lib/whatsappAccessClient'
const id='10000000-0000-4000-8000-000000000001',url='https://wa.me/5511000000001'
const base={pilot:true,availability:'not_verified',transport:'connected',links:[{id,masked:'••••-0001',state:'legacy',canBegin:true,canRevoke:true}],officialUrl:url}
test('legacy is not verified and has no general conversation route',()=>{
 const status=parseWhatsAppStatus(base)
 expect(status?.links[0]).toMatchObject({state:'legacy',canBegin:true,canRevoke:true})
 expect(status?.officialUrl).toBeNull()
 expect(parseWhatsAppStatus({...base,availability:'available'})).toBeNull()
})
test('verified, revoked and disabled pilot remain separate',()=>{
 const verified=parseWhatsAppStatus({...base,links:[{...base.links[0],state:'verified'}]})
 expect(verified?.officialUrl).toBe(url)
 expect(verified?.links[0].canBegin).toBe(false)
 const disabled=parseWhatsAppStatus({...base,pilot:false})
 expect(disabled?.links[0].canRevoke).toBe(true)
 expect(disabled?.links[0].canBegin).toBe(false)
 expect(parseWhatsAppStatus({...base,links:[{...base.links[0],state:'revoked'}]})?.links[0].canRevoke).toBe(false)
 expect(parseWhatsAppStatus({...base,links:[base.links[0],base.links[0]]})).toBeNull()
})
test('proof is bounded and official URLs never carry secrets or redirect parameters',()=>{
 const command='/vincular '+'a'.repeat(64)
 expect(parseWhatsAppChallenge({command,officialUrl:url,expiresInSeconds:600},1000)).toEqual({command,officialUrl:url,expiresAt:601000})
 for(const candidate of ['https://evil.example/5511000000001',url+'?text=secret',url+'/more','http://wa.me/5511000000001'])expect(safeWhatsAppUrl(candidate)).toBeNull()
 expect(parseWhatsAppChallenge({command,officialUrl:url,expiresInSeconds:601})).toBeNull()
 expect(parseWhatsAppChallenge({command:'invalid',officialUrl:url,expiresInSeconds:600})).toBeNull()
})

test('unknown or disconnected transport never authorizes activation or conversation',()=>{
 for(const transport of [undefined,'disconnected','mismatch','unverified','unexpected']){
  const status=parseWhatsAppStatus({...base,transport})
  expect(status?.pilot).toBe(false);expect(status?.links[0].canBegin).toBe(false)
  expect(parseWhatsAppStatus({...base,transport,links:[{...base.links[0],state:'verified'}]})?.officialUrl).toBeNull()
 }
})

test('self delivery never accepts a returned secret and requires exact code',()=>{
 expect(parseSelfDeliveryChallenge({method:'self_delivery',officialUrl:url,expiresInSeconds:600},1000)).toEqual({method:'self_delivery',officialUrl:url,expiresAt:601000})
 expect(parseSelfDeliveryChallenge({method:'self_delivery',officialUrl:url,expiresInSeconds:600,command:'secret'})).toBeNull()
 expect(parseSelfDeliveryChallenge({method:'self_delivery',officialUrl:url,expiresInSeconds:600,code:'secret'})).toBeNull()
 expect(parseSelfProofInput('/vincular '+'a'.repeat(64)+'\n\nDFL Finance')).toBe('a'.repeat(64))
 expect(parseSelfProofInput('a'.repeat(64))).toBe('a'.repeat(64))
 expect(parseSelfProofInput('a'.repeat(63))).toBeNull()
})
