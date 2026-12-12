import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

function evaluate(file, requireFn, deno = {}) {
  const source = fs.readFileSync(file, 'utf8')
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  assert.equal(parsed.parseDiagnostics.length, 0, `Syntax error in ${file}`)
  const js = ts.transpileModule(source, { fileName:file, compilerOptions:{
    module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2020, esModuleInterop:true,
  }}).outputText
  const exports={}
  new Function('require','exports','Deno',js)(requireFn,exports,deno)
  return exports
}
const security=evaluate('supabase/functions/_shared/requestSecurity.ts',()=>{throw Error('unexpected import')})
// FIN-W02: execute the real fail-closed policy, not a permissive fixture.
const whatsappAccessPolicy=evaluate('supabase/functions/_shared/whatsappAccessPolicy.ts',name=>{throw Error('Unexpected access policy import '+name)})
assert.equal(whatsappAccessPolicy.canEnterExistingBot('legacy'),true)
assert.equal(whatsappAccessPolicy.canEnterExistingBot('verified'),true)
for(const state of ['revoked',null,undefined,'unexpected'])assert.equal(whatsappAccessPolicy.canEnterExistingBot(state),false)
// R414: dependência de áudio real e pura, sem liberar imports arbitrários.
const whatsappAudioIngress=evaluate('supabase/functions/_shared/whatsappAudioIngress.ts',name=>{throw Error('Unexpected audio import '+name)})
assert.equal(typeof whatsappAudioIngress.audioFeatureEnabled,'function')
assert.equal(typeof whatsappAudioIngress.inspectWhatsAppAudio,'function')
assert.equal(typeof whatsappAudioIngress.safeAudioTranscript,'function')
assert.equal(typeof whatsappAudioIngress.transcribeWhatsAppAudio,'function')
assert.equal(whatsappAudioIngress.audioFeatureEnabled(undefined),false)

// R4 V172: executar os módulos PUROS reais dentro da suíte V84. Não liberar imports genéricos.
const financeComparisons=evaluate('supabase/functions/_shared/financeComparisons.ts',name=>{throw Error('Unexpected financeComparisons import '+name)})
const financePace=evaluate('supabase/functions/_shared/financePace.ts',name=>{throw Error('Unexpected financePace import '+name)})
assert.equal(typeof financeComparisons.parseFinanceComparison,'function')
assert.equal(typeof financeComparisons.aggregateFinanceMonths,'function')
assert.equal(typeof financePace.buildFinancePace,'function')
const financePlanning=evaluate('supabase/functions/_shared/financePlanning.ts',name=>{if(name==='./financePace.ts')return financePace;throw Error('Unexpected financePlanning import '+name)})
// R151-R156 R5: carregar a dependencia pura real com importacao explicita e fail-closed.
const atomicBotSingle=evaluate('supabase/functions/_shared/atomicBotSingle.ts',name=>{throw Error('Unexpected atomicBotSingle import '+name)})
assert.equal(typeof atomicBotSingle.atomicBotSingle,'function')
assert.equal(typeof atomicBotSingle.atomicBotFinalize,'function')
/* R335: dependencies V2 enumeradas; imports arbitrarios continuam proibidos. */
const v2Bridge=evaluate('supabase/functions/_shared/atomicBotV2Bridge.ts',name=>{throw Error('Unexpected v2Bridge import '+name)})
const v2Session=evaluate('supabase/functions/_shared/atomicV2Session.ts',name=>{
 if(name==='./atomicBotV2Bridge.ts')return v2Bridge;throw Error('Unexpected v2Session import '+name)
})
const v2Stage=evaluate('supabase/functions/_shared/atomicV2Stage.ts',name=>{
 if(name==='./atomicV2Session.ts')return v2Session;throw Error('Unexpected v2Stage import '+name)
})
const v2Single=evaluate('supabase/functions/_shared/atomicBotSingleV2.ts',name=>{throw Error('Unexpected v2Single import '+name)})
const v2Orch=evaluate('supabase/functions/_shared/atomicV2Orchestrator.ts',name=>{
 const map={'./atomicV2Stage.ts':v2Stage,'./atomicBotSingleV2.ts':v2Single,'./atomicV2Session.ts':v2Session}
 if(name in map)return map[name];throw Error('Unexpected v2Orch import '+name)
})
const v2Integration=evaluate('supabase/functions/_shared/atomicV2Integration.ts',name=>{
 if(name==='./atomicV2Orchestrator.ts')return v2Orch;throw Error('Unexpected v2Integration import '+name)
})
const v2Handoff=evaluate('supabase/functions/_shared/atomicV2WebhookHandoff.ts',name=>{
 if(name==='./atomicV2Integration.ts')return v2Integration;throw Error('Unexpected v2Handoff import '+name)
})
assert.equal(typeof v2Handoff.handoffAtomicV2,'function')
assert.equal(typeof v2Handoff.recoverAtomicV2Handoff,'function')
assert.equal(typeof financePlanning.buildFinancePlanning,'function')
const env={SUPABASE_URL:'https://example.test',SUPABASE_SERVICE_ROLE_KEY:'internal-test-secret',
 EVOLUTION_API_KEY:'evolution-test-secret',EVOLUTION_API_URL:'https://evolution.test',EVOLUTION_INSTANCE:'test'}
const deno={env:{get:key=>env[key]}}
let checks=0
async function check(name,fn){await fn();checks++;console.log('OK:',name)}
const jsonRequest=(body,headers={})=>new Request('https://example.test/webhook',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)})
function handler(file, client, webPush={setVapidDetails(){},async sendNotification(){}}){
 let serveHandler
 evaluate(file,name=>{
  if(name.includes('requestSecurity'))return security
  if(name==='../_shared/whatsappAccessPolicy.ts')return whatsappAccessPolicy
  if(name==='../_shared/whatsappAudioIngress.ts')return whatsappAudioIngress
  if(name==='../_shared/financeComparisons.ts')return financeComparisons
  if(name==='../_shared/financePace.ts')return financePace
  if(name==='../_shared/financePlanning.ts')return financePlanning
  if(name==='../_shared/atomicBotSingle.ts')return atomicBotSingle
  if(name==='../_shared/atomicV2WebhookHandoff.ts')return v2Handoff
  if(name.includes('/http/server'))return{serve:fn=>{serveHandler=fn}}
  if(name.includes('supabase-js'))return{createClient:()=>client}
  if(name==='npm:web-push')return webPush
  throw Error('Unexpected import '+name)
 },deno)
 assert.equal(typeof serveHandler,'function')
 return serveHandler
}
const uid='00000000-0000-4000-8000-000000000001'
const event={apikey:env.EVOLUTION_API_KEY,event:'messages.upsert',data:{key:{id:'provider-test',remoteJid:'5511999999999@s.whatsapp.net',fromMe:false},message:{imageMessage:{mimetype:'image/png',fileLength:100}}}}
function mediaClient({session=null,target=null,accessState='legacy',mask=31,managed=false}={}){
 const calls={db:0,upload:0,remove:0,targetReads:0,updates:[],rpc:[],tables:[]}
 const client={from(table){
  calls.db++;calls.tables.push(table)
  let mode='select',body
  const query={select(){return query},eq(){return query},is(){return query},order(){return query},limit(){return query},
   insert(value){mode='insert';body=value;return query},update(value){mode='update';body=value;calls.updates.push({table,value});return query},
   async maybeSingle(){
    if(table==='user_phones')return{data:{user_id:uid,phone:'5511999999999',wa_access_state:accessState,wa_capability_mask:mask,wa_enrollment_managed:managed},error:null}
    if(table==='bot_sessions')return{data:session,error:null}
    if(table==='transactions')return{data:typeof target==='function'?target(++calls.targetReads):target,error:null}
    return{data:null,error:null}
   },async single(){return{data:mode==='insert'?{id:'audit-test'}:body,error:null}},
   then(resolve,reject){return Promise.resolve({data:null,error:null}).then(resolve,reject)},
  };return query
 },async rpc(name,args){calls.rpc.push({name,args});if(name==='dfl_bot_v2_canary_is_locked')return{data:false,error:null};if(name==='wa_pilot_consume_roundtrip'||name==='wa_enroll_consume'||name==='wa_roundtrip_consume_eligible')return{data:true,error:null};throw Error('Unexpected financial RPC '+name)},storage:{from(){return{async upload(){calls.upload++;return{error:null}},async remove(){calls.remove++;return{error:null}}}}}}
 return{client,calls}
}
await check('missing or wrong webhook credential fails closed before DB access',async()=>{
 const {client,calls}=mediaClient(), fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
 const body=structuredClone(event);delete body.apikey
 assert.equal((await fn(jsonRequest(body))).status,401)
 body.apikey='wrong';assert.equal((await fn(jsonRequest(body))).status,401)
 assert.equal(calls.db,0);assert.equal(calls.upload,0)
})
await check('authenticated V2 webhook and ordinary reply use explicit shared provider format without fallback',async()=>{
 const oldFormat=env.DFL_WA_SEND_TEXT_FORMAT,oldFetch=globalThis.fetch
 try{
  for(const format of [undefined,'v1','v2']){
   env.DFL_WA_SEND_TEXT_FORMAT=format
   const {client,calls}=mediaClient({accessState:'verified',mask:1})
   const fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
   const body={...event,instance:'test',data:{...event.data,message:{conversation:'gastei 45 no posto'}}}
   delete body.apikey
   const sends=[]
   globalThis.fetch=async(url,init)=>{assert.equal(String(url),env.EVOLUTION_API_URL+'/message/sendText/test');assert.equal(init.headers.apikey,env.EVOLUTION_API_KEY);sends.push(JSON.parse(init.body));return Response.json({key:{id:'synthetic-reply'}})}
   assert.equal((await fn(jsonRequest(body,{'apikey':env.EVOLUTION_API_KEY}))).status,200)
   assert.equal(sends.length,1)
   assert.equal(sends[0].number,'5511999999999')
   assert.equal(typeof (format==='v2'?sends[0].text:sends[0].textMessage?.text),'string')
   assert.ok(!((format==='v2'?'textMessage':'text') in sends[0]))
   assert.equal(calls.rpc.length,0)
   assert.ok(!calls.tables.includes('accounts')&&!calls.tables.includes('transactions'))
  }
  env.DFL_WA_SEND_TEXT_FORMAT='invalid'
  const {client,calls}=mediaClient({accessState:'verified',mask:1}),fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
  let sends=0;globalThis.fetch=async()=>{sends++;throw Error('unexpected send')}
  const body={...event,data:{...event.data,message:{conversation:'gastei 45 no posto'}}}
  await fn(jsonRequest(body))
  assert.equal(sends,0);assert.equal(calls.rpc.length,0)
 }finally{env.DFL_WA_SEND_TEXT_FORMAT=oldFormat;globalThis.fetch=oldFetch}
})
await check('revoked and unknown access states stop before audit, media or financial dispatch even with pilot disabled',async()=>{
 for(const accessState of ['revoked',null,'unexpected']){
  const {client,calls}=mediaClient({accessState,session:{step:'TX_SETTLE',temp_data:{transaction_id:'financial-test'}}})
  const fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
  const previous=globalThis.fetch;globalThis.fetch=async()=>{throw Error('No external fetch should happen')}
  try{assert.equal((await fn(jsonRequest(event))).status,200)}finally{globalThis.fetch=previous}
  assert.equal(calls.db,1);assert.equal(calls.upload,0);assert.equal(calls.remove,0);assert.equal(calls.updates.length,0);assert.equal(calls.targetReads,0)
 }
})
await check('verified enrollment preserves the same media safety contracts as legacy',async()=>{
 const {client,calls}=mediaClient({accessState:'verified'}),fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
 const previous=globalThis.fetch;globalThis.fetch=async()=>{throw Error('No external fetch should happen')}
 try{assert.equal((await fn(jsonRequest(event))).status,200)}finally{globalThis.fetch=previous}
 assert.equal(calls.upload,0)
 assert.ok(calls.updates.some(x=>x.value.extracted_json?.action==='media.ignored_no_financial_context'))
})
await check('authenticated arbitrary media without financial context never uploads',async()=>{
 const {client,calls}=mediaClient(),fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
 const previous=globalThis.fetch;globalThis.fetch=async()=>{throw Error('No external fetch should happen')}
 try{assert.equal((await fn(jsonRequest(event))).status,200)}finally{globalThis.fetch=previous}
 assert.equal(calls.upload,0)
 assert.ok(calls.updates.some(x=>x.value.extracted_json?.action==='media.ignored_no_financial_context'))
})
await check('stale transaction destination is rejected before storage',async()=>{
 const {client,calls}=mediaClient({session:{step:'TX_SETTLE',temp_data:{transaction_id:'missing'}}})
 const fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
 const previous=globalThis.fetch;globalThis.fetch=async()=>{throw Error('No external fetch should happen')}
 try{assert.equal((await fn(jsonRequest(event))).status,200)}finally{globalThis.fetch=previous}
 assert.equal(calls.upload,0)
 assert.ok(calls.updates.some(x=>x.value.extracted_json?.action==='media.ignored_invalid_destination'))
})
await check('concurrent link to the same receipt path is preserved',async()=>{
 const receiptPath=uid+'/whatsapp/provider-test.png'
 const {client,calls}=mediaClient({session:{step:'TX_SETTLE',temp_data:{transaction_id:'financial-test'}},
   target:n=>({id:'financial-test',receipt_url:n===1?null:receiptPath})})
 const fn=handler('supabase/functions/whatsapp-webhook/index.ts',client),previous=globalThis.fetch
 globalThis.fetch=async url=>new Response(JSON.stringify(String(url).includes('getBase64FromMediaMessage')?
   {base64:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64'),mimetype:'image/png'}:{key:{id:'reply-test'}}),{status:200,headers:{'content-type':'application/json'}})
 try{assert.equal((await fn(jsonRequest(event))).status,200)}finally{globalThis.fetch=previous}
 assert.equal(calls.upload,1);assert.equal(calls.remove,0)
 assert.ok(calls.updates.some(x=>x.table==='whatsapp_messages'&&x.value.media_url===receiptPath&&x.value.transaction_id==='financial-test'))
})
await check('restricted or malformed verified masks block receipt and audio ingress before audit or storage',async()=>{
 for(const [mask,message] of [[7,event.data.message],[3,{audioMessage:{mimetype:'audio/ogg',fileLength:100}}],[null,event.data.message],[4,event.data.message]]){
  const {client,calls}=mediaClient({accessState:'verified',mask}),fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
  const previous=globalThis.fetch;let fetched=0;globalThis.fetch=async()=>{fetched++;throw Error('external request forbidden')}
  const previousFlag=env.DFL_WA_AUDIO_ROLLOUT;env.DFL_WA_AUDIO_ROLLOUT='enabled'
  try{assert.equal((await fn(jsonRequest({...event,data:{...event.data,message}}))).status,200)}finally{globalThis.fetch=previous;env.DFL_WA_AUDIO_ROLLOUT=previousFlag}
  assert.equal(fetched,0);assert.equal(calls.db,1);assert.equal(calls.upload,0);assert.equal(calls.rpc.length,0)
 }
})
await check('no-query profile does not read or audit a financial command',async()=>{
 const {client,calls}=mediaClient({accessState:'verified',mask:16}),fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
 const body={...event,data:{...event.data,message:{conversation:'gastei 45 no posto'}}}
 assert.equal((await fn(jsonRequest(body))).status,200);assert.equal(calls.db,1);assert.equal(calls.rpc.length,0)
})
await check('existing settlement session cannot bypass disabled execution capability',async()=>{
 const {client,calls}=mediaClient({accessState:'verified',mask:3,session:{step:'TX_SETTLE',temp_data:{transaction_id:'financial-test'}}})
 const fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
 const body={...event,data:{...event.data,message:{conversation:'1'}}}
 const previous=globalThis.fetch;globalThis.fetch=async()=>Response.json({key:{id:'synthetic-reply'}})
 try{assert.equal((await fn(jsonRequest(body))).status,200)}finally{globalThis.fetch=previous}
 assert.ok(calls.updates.some(x=>x.value.extracted_json?.action==='wa.capability.denied'&&x.value.extracted_json?.capability==='execute'))
 assert.equal(calls.rpc.filter(x=>x.name==='bot_settle_transaction').length,0)
 assert.ok(!calls.tables.includes('transactions'))
})
await check('query-only profile cannot start an ordinary financial proposal',async()=>{
 const {client,calls}=mediaClient({accessState:'verified',mask:1}),fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
 const body={...event,data:{...event.data,message:{conversation:'gastei 45 no posto'}}}
 const previous=globalThis.fetch;globalThis.fetch=async()=>Response.json({key:{id:'synthetic-reply'}})
 try{assert.equal((await fn(jsonRequest(body))).status,200)}finally{globalThis.fetch=previous}
 assert.ok(calls.updates.some(x=>x.value.extracted_json?.action==='wa.capability.denied'&&x.value.extracted_json?.capability==='prepare'))
 assert.equal(calls.rpc.length,0);assert.ok(!calls.tables.includes('accounts')&&!calls.tables.includes('transactions'))
})
await check('FIN-W01 reserved proof is handled before audit, storage, session and finance',async()=>{
 const changes={DFL_WA_ACCESS_PILOT:'owner-pilot-v1',DFL_WA_ACCESS_PILOT_OWNER_ID:uid,DFL_WA_OFFICIAL_NUMBER:'5511000000003'}
 const original=Object.fromEntries(Object.keys(changes).map(k=>[k,env[k]]));Object.assign(env,changes)
 const priorFetch=globalThis.fetch
 let callsToProvider=0
 globalThis.fetch=async url=>{
  callsToProvider++
  assert.ok(String(url).startsWith(env.EVOLUTION_API_URL+'/instance/'))
  return String(url).includes('fetchInstances')?Response.json([{name:'test',ownerJid:changes.DFL_WA_OFFICIAL_NUMBER+'@s.whatsapp.net'}]):Response.json({instance:{instanceName:'test',state:'open'}})
 }
 try{
  const {client,calls}=mediaClient(),fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
  const code='a'.repeat(64),make=conversation=>({...event,instance:'test',data:{...event.data,message:{conversation}}})
  assert.equal((await fn(jsonRequest(make('DFL Finance — teste de comunicação sem movimentação financeira.\nResponda nesta conversa com /teste-finance '+code)))).status,200)
  assert.equal((await fn(jsonRequest(make('/teste-finance malformed')))).status,200)
  assert.equal(callsToProvider,0);assert.equal(calls.db,0);assert.equal(calls.rpc.length,0)
  assert.equal((await fn(jsonRequest(make('/teste-finance '+code)))).status,200)
  assert.equal(callsToProvider,2);assert.equal(calls.db,0);assert.equal(calls.upload,0)
  assert.deepEqual(calls.rpc,[{name:'wa_pilot_consume_roundtrip',args:{p_owner:uid,p_phone:'5511999999999',p_hash:await whatsappAccessPolicy.roundtripDigest(code)}}])
 }finally{globalThis.fetch=priorFetch;for(const [k,val] of Object.entries(original))env[k]=val}
})
await check('FIN-W04 inactive managed link and pending enrollment cannot enter finance',async()=>{
 const {client,calls}=mediaClient({accessState:'verified',managed:true,mask:3}),fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
 const body={...event,data:{...event.data,message:{conversation:'gastei 45 no posto'}}}
 const old=env.DFL_WA_ENROLLMENT_STAGE;delete env.DFL_WA_ENROLLMENT_STAGE
 try{
  assert.equal((await fn(jsonRequest(body))).status,200);assert.equal(calls.db,1);assert.equal(calls.rpc.length,0)
  assert.equal((await fn(jsonRequest({...body,data:{...body.data,message:{conversation:'/ativar-finance '+'a'.repeat(64)}}}))).status,200)
  assert.equal(calls.db,1);assert.equal(calls.rpc.length,0)
 }finally{env.DFL_WA_ENROLLMENT_STAGE=old}
})
await check('FIN-W04 managed owner dispatch rejects other shared provider instances before audit or writes',async()=>{
 const changes={DFL_WA_ACCESS_PILOT:'owner-pilot-v1',DFL_WA_ACCESS_PILOT_OWNER_ID:uid,DFL_WA_ENROLLMENT_STAGE:'authorized-v1'}
 const original=Object.fromEntries(Object.keys(changes).map(k=>[k,env[k]]));Object.assign(env,changes)
 const previous=globalThis.fetch;globalThis.fetch=async()=>{throw Error('unexpected provider call')}
 try{
  for(const instance of [undefined,'wrong-instance','test-extra']){
   const {client,calls}=mediaClient({accessState:'verified',managed:true,mask:3}),fn=handler('supabase/functions/whatsapp-webhook/index.ts',client)
   const body={...event,instance,data:{...event.data,message:{conversation:'gastei 45 no posto'}}}
   assert.equal((await fn(jsonRequest(body))).status,200)
   assert.deepEqual(calls.tables,['user_phones'])
   assert.equal(calls.rpc.length,0);assert.equal(calls.updates.length,0);assert.equal(calls.upload,0)
  }
 }finally{globalThis.fetch=previous;for(const [key,value] of Object.entries(original))env[key]=value}
})
await check('private push endpoint rejects unauthenticated requests before DB',async()=>{
 let queries=0
 const fn=handler('supabase/functions/send-push/index.ts',{from(){queries++;throw Error('unexpected query')}})
 assert.equal((await fn(jsonRequest({notification_id:'test'}))).status,401)
 assert.equal(queries,0)
})
await check('push response hides subscriptions and skips already claimed deliveries',async()=>{
 let sent=0
 const client={from(table){const query={select(){return query},eq(){return query},update(){return query},
   async maybeSingle(){return{data:table==='notifications'?{id:'test',user_id:uid,title:'Teste'}:{preferences:{}},error:null}},
   then(resolve,reject){return Promise.resolve({data:[{id:'subscription-test',endpoint:'https://secret.test/push',p256dh:'key',auth:'secret'}],error:null}).then(resolve,reject)},
  };return query},async rpc(){return{data:false,error:null}}}
 const fn=handler('supabase/functions/send-push/index.ts',client,{setVapidDetails(){},async sendNotification(){sent++}})
 const result=await fn(jsonRequest({notification_id:'test'},{authorization:'Bearer '+env.SUPABASE_SERVICE_ROLE_KEY}))
 assert.equal(result.status,200);const body=await result.text()
 assert.equal(sent,0);assert.ok(!body.includes('endpoint')&&!body.includes('secret.test'))
})
await check('receipt declared MIME must match bytes',()=>{
 assert.equal(security.receiptMimeMatches(new Uint8Array([137,80,78,71,13,10,26,10]),'image/png'),true)
 assert.equal(security.receiptMimeMatches(new Uint8Array([137,80,78,71,13,10,26,10]),'application/pdf'),false)
})
await check('webhook JSON has a byte limit',async()=>{
 await assert.rejects(()=>security.readBoundedJson(jsonRequest({text:'x'.repeat(100)}),20),/Body too large/)
})
console.log(`\nV84 EDGE: ${checks} cenários de handler aprovados com dependências simuladas. Sem envio ou deploy real.`)
