import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
const path='supabase/functions/_shared/whatsappAccessPolicy.ts'
const source=fs.readFileSync(path,'utf8')
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const p=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
assert.equal(p.financeEvolutionUrl('https://preferred.invalid','https://legacy.invalid'),'https://preferred.invalid')
assert.equal(p.financeEvolutionUrl(undefined,'https://legacy.invalid'),'https://legacy.invalid')
assert.equal(p.financeEvolutionUrl('','https://legacy.invalid'),'')
assert.equal(p.financeEvolutionKey('https://provider.invalid','dedicated-synthetic','legacy-synthetic'),'dedicated-synthetic')
assert.equal(p.financeEvolutionKey(undefined,undefined,'legacy-synthetic'),'legacy-synthetic')
for(const [url,key] of [['https://provider.invalid',undefined],['https://provider.invalid',''],[undefined,'dedicated-synthetic'],['http://provider.invalid','dedicated-synthetic'],['https://user:password@provider.invalid','dedicated-synthetic']])assert.equal(p.financeEvolutionKey(url,key,'legacy-synthetic'),undefined)
const num='5511999999999'
assert.equal(p.proofSender(num+'@s.whatsapp.net',false),num)
for(const [jid,fromMe] of [[num+'@s.whatsapp.net',true],[num+'@s.whatsapp.net',undefined],[num+'@lid',false],[num+'@g.us',false],[num+'@s.whatsapp.net.extra',false]])assert.equal(p.proofSender(jid,fromMe),null)
const token=p.newProofToken()
assert.match(token,/^[0-9a-f]{64}$/)
assert.notEqual(token,p.newProofToken())
assert.equal(p.proofToken('/vincular '+token),token)
assert.equal(p.proofToken('/vincular '+token+' x'),null)
assert.equal(p.isPilotProof('/VINCULAR '+token),true)
assert.equal(p.isPilotProof('vincular inválido'),true)
assert.equal(p.isPilotProof('consultar saldo'),false)
assert.match(await p.proofDigest(token),/^[0-9a-f]{64}$/)
assert.notEqual(await p.proofDigest(token),token)
for(const state of ['revoked',null,undefined,'unknown'])assert.equal(p.canEnterExistingBot(state),false)
assert.equal(p.canEnterExistingBot('legacy'),true)
assert.equal(p.canEnterExistingBot('verified'),true)
assert.equal(p.pilotEnabled(undefined),false)
assert.equal(p.pilotEnabled('true'),false)
assert.equal(p.pilotEnabled('owner-pilot-v1'),true)
const owner='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002'
assert.equal(p.directProofEligible(owner,owner,num,'5511000000002'),true)
for(const input of [[other,owner,num,'5511000000002'],[owner,null,num,'5511000000002'],[owner,owner,num,num],[owner,owner,num,null]])assert.equal(p.directProofEligible(...input),false)
assert.equal(p.proofInstanceMatches('finance','finance'),true)
for(const actual of [undefined,'other','finance-extra'])assert.equal(p.proofInstanceMatches(actual,'finance'),false)
assert.equal(p.proofInstanceMatches('finance',undefined),false)
const webhook=fs.readFileSync('supabase/functions/whatsapp-webhook/index.ts','utf8')
const proof=webhook.indexOf('if(isPilotProof(text))')
assert.ok(proof>webhook.indexOf('if(!trustedWebhook(req,p'))
assert.ok(proof<webhook.indexOf('const u=await userFor(sender)'))
assert.ok(proof<webhook.indexOf('const auditId=await audit(u.user_id'))
assert.ok(webhook.includes('canEnterExistingBot(r.data.wa_access_state)'))
const sql=fs.readFileSync('docs/sql-candidates/whatsapp-owner-pilot-v1.sql','utf8')
const installedWaSql=fs.readFileSync('supabase/migrations/20261211155806_finance_whatsapp_verified_access_gold_w01_w04.sql','utf8')
assert.equal(installedWaSql,sql.replace('begin;\n',"begin;\nset local lock_timeout = '5s';\nset local statement_timeout = '60s';\n"),'Exact applied WA migration must match candidate plus production timeouts')
assert.ok(sql.includes('security invoker'))
assert.ok(sql.includes('consumed_at is null and expires_at>now()'))
assert.ok(sql.includes('for update'))
assert.ok(sql.includes('revoke all on public.wa_access_challenges from public, anon, authenticated'))
const enrollSQL=sql.slice(sql.indexOf('create function public.wa_enroll_consume('),sql.indexOf('create function public.wa_enroll_cancel('))
assert.equal((sql.match(/insert\s+into\s+public\.user_phones/gi)||[]).length,1)
assert.ok(enrollSQL.includes('insert into public.user_phones')&&enrollSQL.includes('wa_pilot_revoke')&&enrollSQL.includes('consumed_at is null and expires_at>now()'))
const api=fs.readFileSync('supabase/functions/whatsapp-access/index.ts','utf8')
assert.ok(api.includes('db.auth.getUser(token)'))
assert.ok(api.includes('p_owner:user.id'))
assert.ok(!api.includes('body.ownerId'))
assert.ok(api.includes('body.consent !== true'))
assert.ok(api.includes('DFL_WA_ACCESS_PILOT_OWNER_ID'))
assert.ok(api.indexOf('if (!ready || !official)')>api.indexOf("if (body.action === 'begin')"))
assert.ok(webhook.includes('proofInstanceMatches(p.instance'))
assert.ok(webhook.includes('p_owner:owner,p_sender:number'))
assert.ok(sql.includes('where user_id=p_owner and regexp_replace'))
for(const file of [path,'supabase/functions/whatsapp-access/index.ts','supabase/functions/whatsapp-webhook/index.ts']){
 const parsed=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TS)
 assert.equal(parsed.parseDiagnostics.length,0,file)
}
console.log('FIN-W02 pilot policy and source contracts PASS (not DB or provider certification)')

// Exercise the real management handler with an isolated in-memory authority.
// No network, live authentication, credentials, financial records or provider calls.
function loadActual(file,imports,deno,fetcher=async()=>{throw Error('Unexpected external fetch')}){
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
 const exports={}
 new Function('require','exports','Deno','fetch',code)(name=>{if(!Object.hasOwn(imports,name))throw Error('Unexpected management import '+name);return imports[name]},exports,deno,fetcher)
 return exports
}
const security=loadActual('supabase/functions/_shared/requestSecurity.ts',{}, {})
const pilotLink='20000000-0000-4000-8000-000000000001',foreignLink='20000000-0000-4000-8000-000000000002'
const official='5511000000003'
function isolatedManagement({actor=owner,anonymous=false,flag='owner-pilot-v1',officialNumber=official,instance='finance-lab',state='legacy',phone=num,failRead=false,failRpc=false,providerState='open',providerOwner=officialNumber,providerFailure=false,providerVersion='v2',selfFlag='',sendFailure=false,mask=31,revision=0,roundtripAt=null,sendFormat=undefined,stage=undefined,allowlist=undefined,ceiling=31,pendingRequest=null,managed=false}={}){
 const rows=[{id:pilotLink,user_id:owner,phone,wa_access_state:state,wa_verified_at:null,wa_revoked_at:null,wa_capability_mask:mask,wa_capability_revision:revision,wa_roundtrip_at:roundtripAt,wa_capability_ceiling:ceiling,wa_enrollment_managed:managed},{id:foreignLink,user_id:other,phone:'5511000000004',wa_access_state:'legacy'}]
 const calls={auth:0,reads:0,rpc:[],provider:0,deliveries:[]}
 const db={
  auth:{async getUser(token){calls.auth++;return token==='synthetic-session'?{data:{user:{id:actor,is_anonymous:anonymous}},error:null}:{data:{user:null},error:{message:'denied'}}}},
  from(table){
   assert.ok(['user_phones','whatsapp_messages','wa_enrollment_requests'].includes(table));calls.reads++
   const sourceRows=table==='user_phones'?rows:table==='wa_enrollment_requests'?(pendingRequest?[{...pendingRequest,user_id:owner}]:[]):[{id:pilotLink,user_id:owner,message_type:'text',status:'extracted',created_at:'2026-01-01T00:00:00Z',processed_at:null,message_text:'private-content'},{id:foreignLink,user_id:other,message_type:'audio',status:'ignored',created_at:'2026-01-01T00:00:00Z',processed_at:null,message_text:'foreign-content'}]
   const filters={}
   const result=()=>({data:sourceRows.filter(row=>Object.entries(filters).every(([key,value])=>row[key]===value)),error:failRead?{message:'synthetic read failure'}:null})
   const query={select(){return query},order(){return query},limit(){return query},eq(key,value){filters[key]=value;return query},async maybeSingle(){const v=result();return {data:v.data[0]??null,error:v.error}},then(resolve,reject){return Promise.resolve(result()).then(resolve,reject)}}
   return query
  },
  async rpc(name,args){calls.rpc.push({name,args});assert.ok(['wa_pilot_begin','wa_pilot_revoke','wa_pilot_begin_self','wa_pilot_ack_self','wa_pilot_consume_self','wa_pilot_set_capabilities','wa_pilot_begin_roundtrip','wa_pilot_ack_roundtrip','wa_enroll_begin','wa_enroll_cancel','wa_enroll_set_capabilities'].includes(name));const row=rows.find(r=>r.id===args.p_link&&r.user_id===args.p_owner);if(name==='wa_enroll_begin')return{data:!failRpc&&(args.p_replace===null?!rows.some(r=>r.user_id===args.p_owner&&r.wa_access_state!=='revoked'):rows.some(r=>r.user_id===args.p_owner&&r.id===args.p_replace&&r.wa_access_state!=='revoked')),error:failRpc?{message:'synthetic write failure'}:null};if(name==='wa_enroll_cancel')return{data:true,error:null};if(name==='wa_pilot_set_capabilities'||name==='wa_enroll_set_capabilities'){if(failRpc||!row||row.wa_access_state!=='verified'||row.wa_capability_revision!==args.p_expected_revision||!p.validWaMask(args.p_mask)||(args.p_mask&(args.p_ceiling??row.wa_capability_ceiling??31))!==args.p_mask)return{data:null,error:failRpc?{message:'synthetic write failure'}:null};if(row.wa_capability_mask!==args.p_mask||(args.p_ceiling!==undefined&&row.wa_capability_ceiling!==args.p_ceiling)){row.wa_capability_mask=args.p_mask;if(args.p_ceiling!==undefined)row.wa_capability_ceiling=args.p_ceiling;row.wa_capability_revision++}return{data:{mask:row.wa_capability_mask,revision:row.wa_capability_revision},error:null}}return {data:!failRpc&&!!row&&row.wa_access_state!=='revoked',error:failRpc?{message:'synthetic write failure'}:null}}
 }
 const env={SUPABASE_URL:'https://finance.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic-only',DFL_WA_ACCESS_PILOT:flag,DFL_WA_SELF_PROOF:selfFlag,DFL_WA_SEND_TEXT_FORMAT:sendFormat,DFL_WA_ENROLLMENT_STAGE:stage,DFL_WA_ENROLLMENT_USERS:allowlist,DFL_WA_OFFICIAL_NUMBER:officialNumber,DFL_WA_ACCESS_PILOT_OWNER_ID:owner,EVOLUTION_INSTANCE:instance,DFL_FINANCE_EVOLUTION_HTTPS_URL:'https://provider.invalid',EVOLUTION_API_URL:'https://legacy.invalid',DFL_FINANCE_EVOLUTION_HTTPS_KEY:'provider-synthetic-only',EVOLUTION_API_KEY:'legacy-synthetic-only'}
 let handler
 loadActual('supabase/functions/whatsapp-access/index.ts',{
  'https://esm.sh/@supabase/supabase-js@2':{createClient:(url,key)=>{assert.equal(url,env.SUPABASE_URL);assert.equal(key,env.SUPABASE_SERVICE_ROLE_KEY);return db}},
  '../_shared/requestSecurity.ts':security,'../_shared/whatsappAccessPolicy.ts':p
 },{env:{get:key=>env[key]},serve:fn=>{handler=fn}},async(url,init)=>{
  calls.provider++;assert.equal(init.redirect,'error');assert.equal(init.headers.apikey,'provider-synthetic-only');if(providerFailure)throw Error('simulated outage');
  const route=new URL(url);assert.equal(route.origin,'https://provider.invalid');
  if(init.method==='POST'){
   assert.equal(route.pathname,'/message/sendText/'+instance);const sent=JSON.parse(init.body);assert.equal(sent.number,state==='verified'?phone:officialNumber);calls.deliveries.push(sent);
   return sendFailure?Response.json({status:'ERROR'},{status:503}):Response.json({key:{id:'synthetic-provider-message',fromMe:true,remoteJid:sent.number+'@s.whatsapp.net'},status:'PENDING'})
  }
  assert.equal(init.method,'GET');
  if(route.pathname==='/instance/fetchInstances'){assert.equal(route.searchParams.get('instanceName'),instance);return Response.json(providerVersion==='v1'?{instance:{instanceName:instance,owner:providerOwner+'@s.whatsapp.net',status:providerState,apikey:'must-not-leak',integration:{token:'must-not-leak'}}}:[{name:instance,ownerJid:providerOwner+'@s.whatsapp.net',token:'must-not-leak'}])}
  assert.equal(route.pathname,'/instance/connectionState/'+instance);return Response.json({instance:{instanceName:instance,state:providerState}})
 })
 assert.equal(typeof handler,'function')
 const request=(body,session='synthetic-session')=>handler(new Request('https://finance.invalid/whatsapp-access',{method:'POST',headers:{'content-type':'application/json',...(session?{Authorization:'Bearer '+session}:{})},body:typeof body==='string'?body:JSON.stringify(body)}))
 return {request,calls}
}
// A provider outage remains unverified and logs only non-sensitive diagnostic fields.
{
 const diagnostic=isolatedManagement({providerFailure:true});
 const originalInfo=console.info;
 const captured=[];
 try{
  console.info=(...args)=>captured.push(args);
  const response=await diagnostic.request({action:'status'});
  assert.equal(response.status,200);
  const status=await response.json();
  assert.equal(status.transport,'unverified');
  assert.equal(status.links[0].canBegin,false);
 }finally{console.info=originalInfo}
 const entry=captured.find(row=>row[0]==='finance_wa_transport_diagnostic');
 assert.ok(entry);
 const report=JSON.parse(entry[1]);
 assert.deepEqual(report.httpStatuses,[0]);
 assert.equal(report.dedicatedConfigured,true);
 assert.equal(report.dedicatedKeyConfigured,true);
 assert.equal(report.shouldCheck,true);
 assert.equal(report.isPilotOwner,true);
 for(const secret of [owner,num,official,'provider-synthetic-only','https://provider.invalid','synthetic-session'])assert.ok(!entry[1].includes(secret));
 assert.equal(diagnostic.calls.rpc.length,0);
}
let lab=isolatedManagement()
for(const session of ['', 'invalid'])assert.equal((await lab.request({action:'status'},session)).status,401)
assert.equal(lab.calls.reads,0);assert.equal(lab.calls.rpc.length,0)
lab=isolatedManagement({anonymous:true});assert.equal((await lab.request({action:'status'})).status,401);assert.equal(lab.calls.reads,0)
lab=isolatedManagement()
let res=await lab.request({action:'status',ownerId:other})
assert.equal(res.status,200);assert.equal(res.headers.get('Cache-Control'),'no-store')
let snapshot=await res.json()
assert.equal(snapshot.availability,'not_verified');assert.equal(snapshot.pilot,true);assert.equal(snapshot.transport,'connected');assert.equal(lab.calls.provider,2);assert.ok(!JSON.stringify(snapshot).includes('must-not-leak'))
assert.equal(snapshot.officialUrl,null);assert.equal(snapshot.links.length,1);assert.equal(snapshot.links[0].id,pilotLink)
assert.equal(snapshot.links[0].canBegin,true);assert.equal(snapshot.links[0].canRevoke,true);assert.ok(!JSON.stringify(snapshot).includes(num))
assert.equal((await lab.request({action:'begin',linkId:pilotLink,consent:false})).status,400)
assert.equal((await lab.request({action:'begin',linkId:foreignLink,consent:true})).status,409)
assert.equal((await lab.request({action:'begin',linkId:'invalid',consent:true})).status,400)
assert.equal(lab.calls.rpc.length,0)
res=await lab.request({action:'begin',linkId:pilotLink,consent:true,ownerId:other})
assert.equal(res.status,200);const issued=await res.json()
assert.equal(issued.expiresInSeconds,600);assert.equal(issued.officialUrl,'https://wa.me/'+official)
assert.match(issued.command,/^\/vincular [0-9a-f]{64}$/)
assert.deepEqual(lab.calls.rpc,[{name:'wa_pilot_begin',args:{p_owner:owner,p_link:pilotLink,p_hash:await p.proofDigest(issued.command.slice(10))}}])
assert.ok(!JSON.stringify(lab.calls.rpc).includes(issued.command.slice(10)))
for(const [options,expected] of [[{flag:''},503],[{instance:''},503],[{officialNumber:''},503],[{actor:other},403]]){
 lab=isolatedManagement(options)
 const denied=await lab.request({action:'begin',linkId:pilotLink,consent:true})
 assert.equal(denied.status,expected)
 assert.equal(lab.calls.rpc.length,0)
 assert.equal(lab.calls.deliveries.length,0)
 assert.equal(lab.calls.reads,0)
 assert.equal(lab.calls.provider,0)
}
lab=isolatedManagement({officialNumber:num})
snapshot=await (await lab.request({action:'status'})).json()
assert.equal(snapshot.links[0].canBegin,false);assert.equal(snapshot.links[0].verificationBlocked,'self_chat_requires_independent_proof')
assert.equal((await lab.request({action:'begin',linkId:pilotLink,consent:true})).status,409);assert.equal(lab.calls.rpc.length,0)
lab=isolatedManagement({state:'verified'})
snapshot=await (await lab.request({action:'status'})).json()
assert.equal(snapshot.officialUrl,'https://wa.me/'+official);assert.equal(snapshot.availability,'not_verified');assert.equal(snapshot.links[0].canBegin,false)
lab=isolatedManagement({state:'revoked'})
snapshot=await (await lab.request({action:'status'})).json()
assert.equal(snapshot.officialUrl,null);assert.equal(snapshot.links[0].canBegin,false);assert.equal(snapshot.links[0].canRevoke,false)
lab=isolatedManagement({flag:''})
assert.equal((await lab.request({action:'revoke',linkId:pilotLink,confirm:false})).status,400)
assert.equal(lab.calls.rpc.length,0)
res=await lab.request({action:'revoke',linkId:pilotLink,confirm:true,ownerId:other});assert.equal(res.status,200);assert.deepEqual(await res.json(),{state:'revoked'})
assert.deepEqual(lab.calls.rpc,[{name:'wa_pilot_revoke',args:{p_owner:owner,p_link:pilotLink}}])
assert.equal((await lab.request({action:'revoke',linkId:foreignLink,confirm:true})).status,409)
lab=isolatedManagement({failRead:true})
assert.equal((await lab.request({action:'status'})).status,503)
assert.equal((await lab.request({action:'begin',linkId:pilotLink,consent:true})).status,503);assert.equal(lab.calls.rpc.length,0)
lab=isolatedManagement({failRpc:true})
res=await lab.request({action:'begin',linkId:pilotLink,consent:true});assert.equal(res.status,503);assert.deepEqual(await res.json(),{error:'unavailable'})
res=await lab.request({action:'revoke',linkId:pilotLink,confirm:true});assert.equal(res.status,503);assert.deepEqual(await res.json(),{error:'unavailable'})
lab=isolatedManagement()
assert.equal((await lab.request('{')).status,400)
assert.equal((await lab.request('{"padding":"'+ 'a'.repeat(5000)+'"}')).status,413)
assert.equal(lab.calls.reads,0);assert.equal(lab.calls.rpc.length,0)
console.log('FIN-W02 actual management handler PASS: authenticated owner isolation, direct proof, self-chat denial, failure fencing and revocation with pilot off (synthetic only)')

for(const [options,expected] of [[{providerFailure:true},'unverified'],[{providerOwner:num},'mismatch'],[{providerState:'close'},'disconnected'],[{providerState:'connecting'},'disconnected'],[{providerState:'unexpected'},'unverified']]){
 lab=isolatedManagement(options)
 snapshot=await (await lab.request({action:'status'})).json()
 assert.equal(snapshot.transport,expected);assert.equal(snapshot.pilot,false);assert.equal(snapshot.links[0].canBegin,false);assert.equal(snapshot.officialUrl,null)
 assert.equal((await lab.request({action:'begin',linkId:pilotLink,consent:true})).status,503);assert.equal(lab.calls.rpc.length,0)
}
lab=isolatedManagement({actor:other})
await lab.request({action:'status'})
assert.equal(lab.calls.provider,0)
for(const payload of [null,[],[{name:'finance-lab',ownerJid:'other@lid'}],[{name:'finance-lab',instanceName:'other',ownerJid:official+'@s.whatsapp.net'}],[{name:'other',ownerJid:official+'@s.whatsapp.net'}],[{name:'finance-lab',ownerJid:official+'@s.whatsapp.net'},{name:'finance-lab',ownerJid:official+'@s.whatsapp.net'}]])assert.equal(p.providerIdentity(payload,'finance-lab',official),false)
assert.equal(p.providerIdentity([{name:'finance-lab',ownerJid:official+'@s.whatsapp.net'}],'finance-lab',official),true)
for(const url of ['http://provider.invalid','https://user:password@provider.invalid','https://provider.invalid?secret=1'])assert.equal(await p.readProviderTransport({url,key:'fake',instance:'finance-lab',official},async()=>{throw Error('network forbidden')}),'unverified')
// Observed Evolution v1.7 response shape, with synthetic identities and no production data.
const v1Row={instanceName:'finance-lab',owner:official+'@s.whatsapp.net',status:'open'}
assert.equal(p.providerIdentity({instance:v1Row},'finance-lab',official),true)
for(const payload of [
 {instance:{...v1Row,instanceName:'other'}},
 {instance:{...v1Row,owner:'other@lid'}},
 {instance:{...v1Row,owner:'5511000000004@s.whatsapp.net'}},
 {instance:{...v1Row,ownerJid:'other@lid'}},
 {instance:{...v1Row,name:'other'}},
 {instance:v1Row,owner:'other@lid'},
 {instance:[v1Row,v1Row]},
 [ {instance:v1Row} ],
 [{name:'finance-lab',ownerJid:official+'@s.whatsapp.net',owner:'other@lid'}]
])assert.equal(p.providerIdentity(payload,'finance-lab',official),false)
lab=isolatedManagement({providerVersion:'v1',officialNumber:num,selfFlag:'delivery-v1'})
snapshot=await (await lab.request({action:'status'})).json()
assert.equal(snapshot.transport,'connected');assert.equal(snapshot.links[0].canBegin,true)
assert.ok(!JSON.stringify(snapshot).includes('must-not-leak'))
res=await lab.request({action:'begin',linkId:pilotLink,consent:true})
assert.equal(res.status,200);assert.equal((await res.json()).method,'self_delivery')
assert.equal(lab.calls.deliveries.length,1)
for(const [options,expected] of [[{providerOwner:official},'mismatch'],[{providerState:'close'},'disconnected']]){
 lab=isolatedManagement({providerVersion:'v1',officialNumber:num,selfFlag:'delivery-v1',...options})
 snapshot=await (await lab.request({action:'status'})).json()
 assert.equal(snapshot.transport,expected);assert.equal(snapshot.links[0].canBegin,false)
 assert.equal((await lab.request({action:'begin',linkId:pilotLink,consent:true})).status,503)
 assert.equal(lab.calls.deliveries.length,0);assert.equal(lab.calls.rpc.length,0)
}
console.log('FIN-W01/W02 provider readback contract PASS (synthetic; no provider connection or delivery certified)')

lab=isolatedManagement({officialNumber:num,selfFlag:'delivery-v1'})
snapshot=await (await lab.request({action:'status'})).json()
assert.equal(snapshot.links[0].canBegin,true);assert.equal(snapshot.links[0].proofMethod,'self_delivery');assert.equal(snapshot.links[0].verificationBlocked,null)
assert.equal((await lab.request({action:'begin',linkId:pilotLink,consent:false})).status,400);assert.equal(lab.calls.deliveries.length,0)
assert.equal((await lab.request({action:'begin',linkId:foreignLink,consent:true})).status,409);assert.equal(lab.calls.deliveries.length,0)
res=await lab.request({action:'begin',linkId:pilotLink,consent:true})
assert.equal(res.status,200);const selfIssued=await res.json()
assert.equal(selfIssued.method,'self_delivery');assert.ok(!('code' in selfIssued)&&!('command' in selfIssued))
assert.equal(lab.calls.deliveries.length,1)
const selfCode=lab.calls.deliveries[0].textMessage.text.split('\n')[0].slice(10)
assert.match(selfCode,/^[0-9a-f]{64}$/);assert.ok(!JSON.stringify(selfIssued).includes(selfCode))
const selfHash=await p.selfProofDigest(selfCode)
assert.notEqual(selfHash,await p.proofDigest(selfCode))
assert.deepEqual(lab.calls.rpc,[{name:'wa_pilot_begin_self',args:{p_owner:owner,p_link:pilotLink,p_phone:num,p_hash:selfHash}},{name:'wa_pilot_ack_self',args:{p_owner:owner,p_link:pilotLink,p_hash:selfHash}}])
assert.equal((await lab.request({action:'confirm_self',linkId:foreignLink,code:selfCode})).status,409)
assert.equal((await lab.request({action:'confirm_self',linkId:pilotLink,code:'bad'})).status,400)
res=await lab.request({action:'confirm_self',linkId:pilotLink,code:selfCode})
assert.equal(res.status,200);assert.deepEqual(await res.json(),{state:'verified'})
assert.deepEqual(lab.calls.rpc.at(-1),{name:'wa_pilot_consume_self',args:{p_owner:owner,p_link:pilotLink,p_phone:num,p_hash:selfHash}})
lab=isolatedManagement({officialNumber:num,selfFlag:'delivery-v1',sendFailure:true})
assert.equal((await lab.request({action:'begin',linkId:pilotLink,consent:true})).status,503)
assert.equal(lab.calls.rpc.length,1);assert.equal(lab.calls.rpc[0].name,'wa_pilot_begin_self')
lab=isolatedManagement({officialNumber:num})
assert.equal((await lab.request({action:'confirm_self',linkId:pilotLink,code:selfCode})).status,503);assert.equal(lab.calls.rpc.length,0)
assert.equal(p.selfProofEligible(owner,owner,num,num,'delivery-v1'),true)
assert.equal(p.selfProofEligible(other,owner,num,num,'delivery-v1'),false)
assert.equal(p.selfProofEligible(owner,owner,num,official,'delivery-v1'),false)
console.log('FIN-W02 independent self-delivery handler PASS (provider and database simulated; no live proof)')

const allowedMasks=[0,1,3,7,11,15,16,17,19,23,27,31]
for(let m=0;m<32;m++){
 assert.equal(p.validWaMask(m),allowedMasks.includes(m),'mask '+m)
 for(const [cap,bit] of Object.entries(p.WA_CAPABILITY)){
  assert.equal(p.waAllows({wa_access_state:'legacy'},cap),true)
  assert.equal(p.waAllows({wa_access_state:'revoked',wa_capability_mask:31},cap),false)
  assert.equal(p.waAllows({wa_access_state:'verified',wa_capability_mask:m},cap),allowedMasks.includes(m)&&!!(m&bit))
  assert.equal(p.waAllows({wa_access_state:'verified'},cap),false)
 }
}
for(const [,step] of webhook.matchAll(/s\?\.step==="([A-Z_]+)"/g))assert.ok(p.waSessionCapability(step),'unclassified state '+step)
for(const step of ['TR_CONFIRM','DEBT_PAY_CONFIRM','DEBT_EDIT_NAME','DEBT_EDIT_TOTAL','DEBT_EDIT_DUE','SUB_ACTION','SUB_ACC','SUB_CANCEL','DEBT_CONFIRM','CAT_CTX'])assert.equal(p.waSessionCapability(step),'execute')
for(const step of ['TX_CONFIRM','TX_ACC','TX_CAT','TX_CAT_ALL','PENDING_EDIT'])assert.equal(p.waSessionCapability(step),'prepare')
assert.equal(p.waSessionCapability('UNKNOWN'),null)
assert.ok(webhook.includes('if(!waAllows(u,"audio"))return new Response("OK")'))
assert.ok(webhook.includes('if(!waAllows(u,"receipts"))return new Response("OK")'))
assert.equal((webhook.match(/if\(!waAllows\(u,"execute"\)\)return await denyWa\("execute"\);const rr=await db\.rpc\("bot_settle_transaction"/g)||[]).length,2)
assert.ok(webhook.includes('if(!waAllows(u,"execute")&&(v2Mode||sd.recurrence))'))
lab=isolatedManagement({state:'verified'})
snapshot=await (await lab.request({action:'status'})).json()
assert.deepEqual(snapshot.links[0].permissions,{mask:31,revision:0,canManage:true,ceiling:31,audioAvailable:false})
for(const invalid of [-1,32,2,4,8,5,9,1.5,'31',null]){
 assert.equal((await lab.request({action:'set_permissions',linkId:pilotLink,mask:invalid,expectedRevision:0,confirm:true})).status,400)
}
assert.equal((await lab.request({action:'set_permissions',linkId:pilotLink,mask:3,expectedRevision:0,confirm:false})).status,400)
assert.equal(lab.calls.rpc.length,0)
assert.equal((await lab.request({action:'set_permissions',linkId:foreignLink,mask:3,expectedRevision:0,confirm:true})).status,409)
res=await lab.request({action:'set_permissions',linkId:pilotLink,mask:3,expectedRevision:0,confirm:true})
assert.equal(res.status,200);assert.deepEqual(await res.json(),{permissions:{mask:3,revision:1}})
assert.equal((await lab.request({action:'set_permissions',linkId:pilotLink,mask:31,expectedRevision:0,confirm:true})).status,409)
snapshot=await (await lab.request({action:'status'})).json()
assert.equal(snapshot.links[0].permissions.mask,3);assert.equal(snapshot.links[0].permissions.revision,1)
for(const state of ['legacy','revoked']){
 lab=isolatedManagement({state})
 assert.equal((await lab.request({action:'set_permissions',linkId:pilotLink,mask:3,expectedRevision:0,confirm:true})).status,409)
}
lab=isolatedManagement({actor:other,state:'verified'})
assert.equal((await lab.request({action:'set_permissions',linkId:pilotLink,mask:3,expectedRevision:0,confirm:true})).status,403)
assert.equal(lab.calls.rpc.length,0)
lab=isolatedManagement({state:'verified',flag:''})
res=await lab.request({action:'set_permissions',linkId:pilotLink,mask:1,expectedRevision:0,confirm:true})
assert.equal(res.status,200);assert.equal(lab.calls.provider,0)
console.log('FIN-W03 server capabilities matrix, owner/revision fence and dispatcher coverage PASS (synthetic)')

const probeCode='a'.repeat(64)
assert.equal(p.roundtripToken('/teste-finance '+probeCode),probeCode)
assert.equal(p.roundtripToken('DFL Finance — teste de comunicação sem movimentação financeira.\nResponda nesta conversa com /teste-finance '+probeCode),null)
assert.notEqual(await p.roundtripDigest(probeCode),await p.proofDigest(probeCode))
assert.notEqual(await p.roundtripDigest(probeCode),await p.selfProofDigest(probeCode))
assert.equal(p.roundtripSender(num+'@s.whatsapp.net',false,official),num)
assert.equal(p.roundtripSender(num+'@s.whatsapp.net',true,official),null)
assert.equal(p.roundtripSender(official+'@s.whatsapp.net',true,official),official)
assert.equal(p.roundtripSender(official+'@s.whatsapp.net',false,official),null)
assert.equal(p.roundtripSender(num+'@lid',false,official),null)
lab=isolatedManagement({state:'verified',mask:0})
snapshot=await (await lab.request({action:'status'})).json()
assert.equal(snapshot.links[0].canTest,true)
assert.equal(snapshot.links[0].roundtripAt,null)
assert.equal((await lab.request({action:'test_roundtrip',linkId:pilotLink,consent:false})).status,400)
assert.equal((await lab.request({action:'test_roundtrip',linkId:foreignLink,consent:true})).status,409)
assert.equal(lab.calls.deliveries.length,0)
res=await lab.request({action:'test_roundtrip',linkId:pilotLink,consent:true})
assert.equal(res.status,200)
const probeAck=await res.json()
assert.deepEqual(probeAck,{state:'awaiting_reply',expiresInSeconds:600})
const sentProbe=lab.calls.deliveries[0].textMessage.text
const tokenMatch=sentProbe.match(/\/teste-finance ([0-9a-f]{64})/)
assert.ok(tokenMatch)
assert.equal(lab.calls.deliveries.length,1)
assert.ok(!JSON.stringify(probeAck).includes(tokenMatch[1]))
const probeHash=await p.roundtripDigest(tokenMatch[1])
assert.deepEqual(lab.calls.rpc,[{name:'wa_pilot_begin_roundtrip',args:{p_owner:owner,p_link:pilotLink,p_phone:num,p_hash:probeHash}},{name:'wa_pilot_ack_roundtrip',args:{p_owner:owner,p_link:pilotLink,p_hash:probeHash}}])
assert.equal((await (await lab.request({action:'status'})).json()).links[0].roundtripAt,null)
for(const opts of [{state:'legacy'},{state:'revoked'},{state:'verified',actor:other},{state:'verified',providerState:'close'}]){
 lab=isolatedManagement(opts)
 assert.notEqual((await lab.request({action:'test_roundtrip',linkId:pilotLink,consent:true})).status,200)
 assert.equal(lab.calls.deliveries.length,0)
}
lab=isolatedManagement({state:'verified',sendFailure:true})
assert.equal((await lab.request({action:'test_roundtrip',linkId:pilotLink,consent:true})).status,503)
assert.equal(lab.calls.rpc.length,1)
assert.equal(lab.calls.rpc[0].name,'wa_pilot_begin_roundtrip')
console.log('FIN-W01 roundtrip consent, explicit provider acceptance, and no false delivery PASS (synthetic)')

for(const mode of [undefined,'v1','v2']){
 const expected=mode==='v2'?'text':'textMessage'
 for(const kind of ['self','roundtrip']){
  lab=kind==='self'?isolatedManagement({officialNumber:num,selfFlag:'delivery-v1',sendFormat:mode}):isolatedManagement({state:'verified',sendFormat:mode})
  const result=await lab.request({action:kind==='self'?'begin':'test_roundtrip',linkId:pilotLink,consent:true})
  assert.equal(result.status,200)
  assert.equal(lab.calls.deliveries.length,1)
  const sent=lab.calls.deliveries[0]
  assert.ok(expected in sent)
  assert.ok(!((expected==='text'?'textMessage':'text') in sent))
  assert.equal(typeof (expected==='text'?sent.text:sent.textMessage.text),'string')
 }
}
for(const opts of [{officialNumber:num,selfFlag:'delivery-v1',sendFormat:'invalid'},{state:'verified',sendFormat:'invalid'}]){
 lab=isolatedManagement(opts)
 const status=await (await lab.request({action:'status'})).json()
 assert.equal(status.links[0].canBegin,false)
 assert.equal(status.links[0].canTest,false)
 assert.equal((await lab.request({action:opts.state==='verified'?'test_roundtrip':'begin',linkId:pilotLink,consent:true})).status,503)
 assert.equal(lab.calls.rpc.length,0)
 assert.equal(lab.calls.deliveries.length,0)
}
console.log('FIN-W01/W02 common send contract, explicit version and no retry PASS')

assert.deepEqual(p.enrollmentOwners(undefined,owner,other),[])
assert.deepEqual(p.enrollmentOwners('authorized-v1',owner,other),[owner,other])
assert.deepEqual(p.enrollmentOwners('authorized-v1',owner,'bad'),[])
assert.equal(p.enrollmentPhone('(11) 99999-0001'),'5511999990001')
assert.equal(p.enrollmentPhone('invalid'),null)
assert.notEqual(await p.enrollmentDigest(token),await p.proofDigest(token))
lab=isolatedManagement()
assert.equal((await lab.request({action:'begin_enrollment',phone:'5511999990001',replaceLinkId:pilotLink,consent:true})).status,403)
assert.equal(lab.calls.rpc.length,0)
lab=isolatedManagement({stage:'authorized-v1'})
assert.equal((await (await lab.request({action:'status'})).json()).canEnroll,true)
assert.equal((await lab.request({action:'begin_enrollment',phone:'5511999990001',replaceLinkId:pilotLink,consent:false})).status,400)
assert.equal((await lab.request({action:'begin_enrollment',phone:official,replaceLinkId:pilotLink,consent:true})).status,400)
assert.equal((await lab.request({action:'begin_enrollment',phone:'5511999990001',replaceLinkId:foreignLink,consent:true})).status,409)
res=await lab.request({action:'begin_enrollment',phone:'(11) 99999-0001',replaceLinkId:pilotLink,consent:true})
assert.equal(res.status,200)
const enrollment=await res.json()
const enrollmentCode=p.enrollmentToken(enrollment.command)
assert.ok(enrollmentCode);assert.equal(enrollment.expiresInSeconds,600)
assert.equal(lab.calls.deliveries.length,0)
assert.deepEqual(lab.calls.rpc.at(-1),{name:'wa_enroll_begin',args:{p_owner:owner,p_phone:'5511999990001',p_replace:pilotLink,p_hash:await p.enrollmentDigest(enrollmentCode)}})
assert.equal((await lab.request({action:'cancel_enrollment',confirm:true})).status,200)
lab=isolatedManagement({stage:'authorized-v1',actor:other,allowlist:other})
assert.equal((await (await lab.request({action:'status'})).json()).canEnroll,true)
assert.equal((await lab.request({action:'begin_enrollment',phone:'5511999990001',replaceLinkId:pilotLink,consent:true})).status,409)
lab=isolatedManagement({stage:'authorized-v1',actor:other})
assert.equal((await lab.request({action:'begin_enrollment',phone:'5511999990001',replaceLinkId:foreignLink,consent:true})).status,403)
lab=isolatedManagement({state:'verified',mask:3,ceiling:3})
assert.equal((await lab.request({action:'set_permissions',linkId:pilotLink,mask:7,expectedRevision:0,confirm:true})).status,409)
for(const actor of [owner,other]){
 lab=isolatedManagement({actor})
 res=await lab.request({action:'history',ownerId:actor===owner?other:owner})
 assert.equal(res.status,200)
 const result=await res.json()
 assert.equal(result.entries.length,1)
 assert.equal(result.entries[0].id,actor===owner?pilotLink:foreignLink)
 assert.ok(!JSON.stringify(result).includes('private-content')&&!JSON.stringify(result).includes('foreign-content'))
}
console.log('FIN-W04 staged enrollment, owner boundary, history privacy PASS (synthetic)')

lab=isolatedManagement({pendingRequest:{target_phone:'5511999990001',expires_at:new Date(Date.now()+600000).toISOString(),consumed_at:null}})
snapshot=await (await lab.request({action:'status'})).json()
assert.equal(snapshot.pendingEnrollment.masked,'••••-0001')
assert.ok(!JSON.stringify(snapshot).includes('5511999990001'))
lab=isolatedManagement({actor:other,pendingRequest:{target_phone:'5511999990001',expires_at:new Date(Date.now()+600000).toISOString(),consumed_at:null}})
assert.equal((await (await lab.request({action:'status'})).json()).pendingEnrollment,null)

assert.deepEqual(p.enrollmentOwners('assisted-v1',owner,other),[owner,other])
assert.equal(p.enrollmentCeiling('authorized-v1',other,owner),3)
assert.equal(p.enrollmentCeiling('assisted-v1',other,owner),31)
assert.equal(p.enrollmentCeiling(undefined,owner,owner),31)
assert.equal(p.enrollmentPhone('+1 202 555 0123'),null)
lab=isolatedManagement({state:'verified',mask:3,ceiling:3,managed:true,stage:'assisted-v1'})
res=await lab.request({action:'set_permissions',linkId:pilotLink,mask:7,expectedRevision:0,confirm:true})
assert.equal(res.status,200)
assert.equal(lab.calls.rpc.at(-1).name,'wa_enroll_set_capabilities')
assert.equal(lab.calls.rpc.at(-1).args.p_ceiling,31)
assert.equal((await (await lab.request({action:'status'})).json()).links[0].permissions.mask,7)

// Managed financial dispatch must come from the exact Finance instance, not another shared provider route.
assert.ok(webhook.includes("wa_enrollment_managed===true&&(!proofInstanceMatches(p.instance,Deno.env.get('EVOLUTION_INSTANCE'))"))
