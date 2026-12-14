import {parseWhatsAppStatus,parseWhatsAppChallenge,parseSelfDeliveryChallenge,parseSelfProofInput,safeWhatsAppUrl,parseWhatsAppPermissions,validWhatsAppMask,changeWhatsAppPermission,parseWhatsAppPermissionAck,parseRoundtripAck,normalizeEnrollmentPhone,parseEnrollmentChallenge,parseWaHistory} from '@/lib/whatsappAccessClient'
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

test('permission snapshots and changes preserve the dependency hierarchy',()=>{
 expect(parseWhatsAppPermissions({mask:31,revision:0,canManage:true,audioAvailable:false})).toEqual({mask:31,revision:0,canManage:true,audioAvailable:false})
 for(const mask of [-1,32,2,4,8,5,9,1.5,'31',null])expect(validWhatsAppMask(mask)).toBe(false)
 expect(changeWhatsAppPermission(31,'query',false)).toBe(16)
 expect(changeWhatsAppPermission(31,'prepare',false)).toBe(17)
 expect(changeWhatsAppPermission(1,'execute',true)).toBeNull()
 expect(changeWhatsAppPermission(1,'prepare',true)).toBe(3)
 expect(changeWhatsAppPermission(3,'receipts',true)).toBe(11)
 expect(changeWhatsAppPermission(3,'execute',true)).toBe(7)
 expect(parseWhatsAppPermissionAck({permissions:{mask:3,revision:8}},3,7)).toBe(true)
 expect(parseWhatsAppPermissionAck({permissions:{mask:3,revision:6}},3,7)).toBe(false)
 expect(parseWhatsAppPermissionAck({permissions:{mask:7,revision:8}},3,7)).toBe(false)
 expect(parseWhatsAppStatus({...base,links:[{...base.links[0],state:'legacy',permissions:{mask:31,revision:0,canManage:true,audioAvailable:true}}]})?.links[0].permissions).toBeNull()
})

test('communication proof is distinct from transport and activation',()=>{
 const past='2026-01-01T00:00:00Z', row={...base.links[0],state:'verified',roundtripAt:past,canTest:true}
 expect(parseWhatsAppStatus({...base,links:[row]})?.links[0]).toMatchObject({roundtripAt:past,canTest:true})
 expect(parseWhatsAppStatus({...base,transport:'disconnected',links:[row]})?.links[0]).toMatchObject({roundtripAt:past,canTest:false})
 expect(parseWhatsAppStatus({...base,links:[{...row,state:'revoked'}]})?.links[0]).toMatchObject({roundtripAt:null,canTest:false})
 expect(parseRoundtripAck({state:'awaiting_reply',expiresInSeconds:600})).toBe(true)
 expect(parseRoundtripAck({state:'awaiting_reply',expiresInSeconds:600,token:'secret'})).toBe(false)
 expect(parseRoundtripAck({state:'verified',expiresInSeconds:600})).toBe(false)
})

test('controlled enrollment and private metadata history',()=>{
 expect(normalizeEnrollmentPhone('(11) 99999-0001')).toBe('5511999990001')
 expect(normalizeEnrollmentPhone('+55 11 99999-0001')).toBe('5511999990001')
 expect(normalizeEnrollmentPhone('+1 202 555 0123')).toBeNull()
 expect(normalizeEnrollmentPhone('5511999990001;invalid')).toBeNull()
 const command='/ativar-finance '+'a'.repeat(64)
 expect(parseEnrollmentChallenge({command,officialUrl:url,expiresInSeconds:600},1000)).toEqual({command,officialUrl:url,expiresAt:601000})
 expect(parseEnrollmentChallenge({command:'/vincular '+'a'.repeat(64),officialUrl:url,expiresInSeconds:600})).toBeNull()
 expect(parseWhatsAppStatus({...base,canEnroll:true})?.canEnroll).toBe(true)
 expect(parseWhatsAppStatus({...base,pilot:false,canEnroll:true})?.canEnroll).toBe(false)
 expect(parseWhatsAppPermissions({mask:7,revision:0,canManage:true,audioAvailable:false,ceiling:3})).toBeNull()
 expect(parseWhatsAppPermissions({mask:3,revision:0,canManage:true,audioAvailable:false,ceiling:3})?.ceiling).toBe(3)
 const createdAt='2026-01-01T00:00:00Z'
 expect(parseWaHistory({entries:[{id,type:'text',status:'extracted',createdAt,processedAt:null,message_text:'private'}]})).toEqual([{id,type:'text',status:'extracted',createdAt,processedAt:null}])
 expect(parseWaHistory({entries:[{id,type:'text',status:'extracted',createdAt:'bad'}]})).toBeNull()
})
