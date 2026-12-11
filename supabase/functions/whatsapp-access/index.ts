import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { readBoundedJson } from '../_shared/requestSecurity.ts';
import { financeEvolutionKey, financeEvolutionUrl, canonicalPilotPhone, newProofToken, pilotEnabled, proofDigest, pilotOwner, directProofEligible, readProviderTransport, selfProofEligible, selfProofDigest, sendSelfProof, proofToken, validWaMask, roundtripDigest, sendRoundtripProof, proofSendFormat, enrollmentOwners, enrollmentPhone, enrollmentDigest, enrollmentCeiling } from '../_shared/whatsappAccessPolicy.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store' };
const json = (body: unknown, status=200) => new Response(JSON.stringify(body), {status,headers:{...cors,'Content-Type':'application/json'}});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null,{status:204,headers:cors});
  if (req.method !== 'POST') return json({error:'method'},405);
  try {
    const token = /^Bearer (\S+)$/.exec(req.headers.get('Authorization') || '')?.[1];
    if (!token) return json({error:'unauthorized'},401);
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {auth:{persistSession:false,autoRefreshToken:false}});
    const {data:{user},error:authError} = await db.auth.getUser(token);
    if (authError || !user?.id || user.is_anonymous) return json({error:'unauthorized'},401);
    let body;
    try { body = await readBoundedJson(req,4096); }
    catch (error) { return json({error:'invalid_request'},error instanceof Error && error.message === 'Body too large' ? 413 : 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error:'invalid_request'},400);
    const enabled = pilotEnabled(Deno.env.get('DFL_WA_ACCESS_PILOT'));
    const official = canonicalPilotPhone(Deno.env.get('DFL_WA_OFFICIAL_NUMBER'));
    const configuredOwner = pilotOwner(Deno.env.get('DFL_WA_ACCESS_PILOT_OWNER_ID'));
    const configuredInstance = Deno.env.get('EVOLUTION_INSTANCE');
    const isPilotOwner=!!configuredOwner&&configuredOwner===user.id.toLowerCase();
    const stage=Deno.env.get('DFL_WA_ENROLLMENT_STAGE');
    const eligible=enrollmentOwners(stage,configuredOwner,Deno.env.get('DFL_WA_ENROLLMENT_USERS'));
    const ceiling=enrollmentCeiling(stage,user.id,configuredOwner);
    const canEnroll=eligible.includes(user.id.toLowerCase());
    const canManage=isPilotOwner||canEnroll;
    const configured = enabled && !!official && !!configuredInstance && canManage;
    const directEligible=(phone:unknown)=>directProofEligible(user.id,user.id,phone,official);
    const selfFlag=Deno.env.get('DFL_WA_SELF_PROOF');
    const selfEligible=(phone:unknown)=>selfProofEligible(user.id,configuredOwner,phone,official,selfFlag);
    const validLink=typeof body.linkId === 'string' && uuid.test(body.linkId);
    const selfToken=typeof body.code==='string'?proofToken('/vincular '+body.code.trim()):null;
    const shouldCheck = configured && (body.action === 'status' || (body.action==='begin_enrollment'&&body.consent===true&&canEnroll) || ((body.action === 'begin'||body.action === 'test_roundtrip') && body.consent === true && validLink) || (body.action === 'confirm_self' && validLink && !!selfToken && selfFlag==='delivery-v1'));
    const providerConfig={url:financeEvolutionUrl(Deno.env.get('DFL_FINANCE_EVOLUTION_HTTPS_URL'),Deno.env.get('EVOLUTION_API_URL')),key:financeEvolutionKey(Deno.env.get('DFL_FINANCE_EVOLUTION_HTTPS_URL'),Deno.env.get('DFL_FINANCE_EVOLUTION_HTTPS_KEY'),Deno.env.get('EVOLUTION_API_KEY')),instance:configuredInstance,official};
    // Status-only, bounded diagnostics. Never log URLs, credentials, identities or provider bodies.
    const providerHttpStatuses:number[]=[];
    const diagnosticFetch:typeof fetch=async(input,init)=>{
      try{
        const response=await fetch(input,init);
        providerHttpStatuses.push(response.status);
        return response;
      }catch(error){
        providerHttpStatuses.push(0);
        throw error;
      }
    };
    const transport = shouldCheck ? await readProviderTransport(providerConfig,body.action==='status'?diagnosticFetch:fetch) : 'unverified';
    if(body.action==='status'&&transport!=='connected'){
      console.info('finance_wa_transport_diagnostic',JSON.stringify({
        transport,enabled,officialConfigured:!!official,instanceConfigured:!!configuredInstance,
        ownerConfigured:!!configuredOwner,isPilotOwner,canManage,shouldCheck,
        dedicatedConfigured:Deno.env.get('DFL_FINANCE_EVOLUTION_HTTPS_URL')!==undefined,
        httpsConfigured:typeof providerConfig.url==='string'&&providerConfig.url.startsWith('https://'),
        dedicatedKeyConfigured:!!Deno.env.get('DFL_FINANCE_EVOLUTION_HTTPS_KEY'),
        keyConfigured:!!providerConfig.key,httpStatuses:providerHttpStatuses
      }));
    }
    const ready = configured && transport === 'connected';
    const format=Deno.env.get('DFL_WA_SEND_TEXT_FORMAT');
    const sendReady=proofSendFormat(format)!==null;
    if (body.action === 'status') {
      const {data,error} = await db.from('user_phones').select('id,phone,wa_access_state,wa_verified_at,wa_revoked_at,wa_capability_mask,wa_capability_revision,wa_roundtrip_at,wa_capability_ceiling,wa_enrollment_managed').eq('user_id',user.id);
      if (error || !Array.isArray(data)) return json({error:'unavailable'},503);
      const pending=await db.from('wa_enrollment_requests').select('target_phone,expires_at,consumed_at').eq('user_id',user.id).maybeSingle();
      if(pending.error)return json({error:'unavailable'},503);
      const request=pending.data,validPending=request&&!request.consumed_at&&typeof request.expires_at==='string'&&Date.parse(request.expires_at)>Date.now()&&enrollmentPhone(request.target_phone);
      const pendingEnrollment=validPending?{masked:'••••-'+String(validPending).slice(-4),expiresAt:request.expires_at}:null;
      return json({pilot:ready, canEnroll:ready&&canEnroll, pendingEnrollment, availability:'not_verified', transport, links:data.map(row=>({id:row.id,masked:canonicalPilotPhone(row.phone)?'••••-'+canonicalPilotPhone(row.phone)!.slice(-4):'Número protegido',state:row.wa_access_state,permissions:row.wa_access_state==='verified'&&validWaMask(row.wa_capability_mask)&&Number.isSafeInteger(row.wa_capability_revision)&&row.wa_capability_revision>=0?{mask:row.wa_enrollment_managed===true&&!isPilotOwner?(canEnroll?row.wa_capability_mask&ceiling:0):row.wa_capability_mask,revision:row.wa_capability_revision,canManage:isPilotOwner||(canEnroll&&row.wa_enrollment_managed===true),ceiling:row.wa_enrollment_managed===true?ceiling:row.wa_capability_ceiling===3?3:31,audioAvailable:Deno.env.get('DFL_WA_AUDIO_ROLLOUT')==='enabled'}:null,roundtripAt:row.wa_access_state==='verified'?row.wa_roundtrip_at:null,canTest:ready&&sendReady&&row.wa_access_state==='verified'&&(directEligible(row.phone)||selfEligible(row.phone)),verifiedAt:row.wa_verified_at,revokedAt:row.wa_revoked_at,canBegin:ready&&isPilotOwner&&row.wa_access_state==='legacy'&&(directProofEligible(user.id,configuredOwner,row.phone,official)||(sendReady&&selfEligible(row.phone))),proofMethod:selfEligible(row.phone)?'self_delivery':'direct',canRevoke:row.wa_access_state==='legacy'||row.wa_access_state==='verified',verificationBlocked:ready&&row.wa_access_state==='legacy'&&canonicalPilotPhone(row.phone)===official&&!selfEligible(row.phone)?'self_chat_requires_independent_proof':null})),officialUrl:ready&&data.some(row=>row.wa_access_state==='verified'&&(directEligible(row.phone)||selfEligible(row.phone)))?'https://wa.me/'+official:null});
    }
    if(body.action==='history'){
      const {data,error}=await db.from('whatsapp_messages').select('id,message_type,status,created_at,processed_at').eq('user_id',user.id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(30);
      if(error||!Array.isArray(data))return json({error:'unavailable'},503);
      return json({entries:data.map(row=>({id:row.id,type:row.message_type,status:row.status,createdAt:row.created_at,processedAt:row.processed_at}))});
    }
    if(body.action==='begin_enrollment'){
      if(!canEnroll)return json({error:'not_available'},403);
      if(body.consent!==true)return json({error:'consent_required'},400);
      const phone=enrollmentPhone(body.phone);
      const replace=body.replaceLinkId===null?null:typeof body.replaceLinkId==='string'&&uuid.test(body.replaceLinkId)?body.replaceLinkId:undefined;
      if(!phone||replace===undefined||phone===official)return json({error:'invalid_request'},400);
      if(!ready||!official)return json({error:'pilot_unavailable'},503);
      const proof=newProofToken();
      const {data,error}=await db.rpc('wa_enroll_begin',{p_owner:user.id,p_phone:phone,p_replace:replace,p_hash:await enrollmentDigest(proof)});
      if(error)return json({error:'unavailable'},503);
      if(data!==true)return json({error:'not_available_or_cooldown'},409);
      return json({command:'/ativar-finance '+proof,expiresInSeconds:600,officialUrl:'https://wa.me/'+official});
    }
    if(body.action==='cancel_enrollment'){
      if(body.confirm!==true)return json({error:'invalid_request'},400);
      const {error}=await db.rpc('wa_enroll_cancel',{p_owner:user.id});
      return error?json({error:'unavailable'},503):json({state:'cancelled'});
    }
    if (typeof body.linkId !== 'string' || !uuid.test(body.linkId)) return json({error:'invalid_request'},400);
    if (body.action === 'begin') {
      if (body.consent !== true) return json({error:'consent_required'},400);
      if(!isPilotOwner)return json({error:'not_available'},403);
      if (!ready || !official) return json({error:'pilot_unavailable'},503);
      const {data:link,error:linkError}=await db.from('user_phones').select('phone,wa_access_state').eq('user_id',user.id).eq('id',body.linkId).maybeSingle();
      if(linkError) return json({error:'unavailable'},503);
      if(!link||link.wa_access_state!=='legacy') return json({error:'not_available'},409);
      const proof = newProofToken();
      if(selfEligible(link.phone)){
        if(!sendReady)return json({error:'provider_format_unavailable'},503);
        const hash=await selfProofDigest(proof);
        const {data,error}=await db.rpc('wa_pilot_begin_self',{p_owner:user.id,p_link:body.linkId,p_phone:official,p_hash:hash});
        if(error)return json({error:'unavailable'},503);
        if(data!==true)return json({error:'not_available_or_cooldown'},409);
        if(!await sendSelfProof(providerConfig,proof,format,fetch))return json({error:'delivery_not_confirmed'},503);
        const ack=await db.rpc('wa_pilot_ack_self',{p_owner:user.id,p_link:body.linkId,p_hash:hash});
        if(ack.error||ack.data!==true)return json({error:'unavailable'},503);
        return json({method:'self_delivery',expiresInSeconds:600,officialUrl:'https://wa.me/'+official});
      }
      if(!directProofEligible(user.id,configuredOwner,link.phone,official))return json({error:'not_available'},409);
      const {data,error} = await db.rpc('wa_pilot_begin',{p_owner:user.id,p_link:body.linkId,p_hash:await proofDigest(proof)});
      if (error) return json({error:'unavailable'},503);
      if (data !== true) return json({error:'not_available_or_cooldown'},409);
      return json({command:'/vincular '+proof,expiresInSeconds:600,officialUrl:'https://wa.me/'+official});
    }
    if(body.action==='confirm_self'){
      if(!selfToken)return json({error:'invalid_request'},400);
      if(!ready||!official||selfFlag!=='delivery-v1')return json({error:'pilot_unavailable'},503);
      const {data:link,error:linkError}=await db.from('user_phones').select('phone,wa_access_state').eq('user_id',user.id).eq('id',body.linkId).maybeSingle();
      if(linkError)return json({error:'unavailable'},503);
      if(!link||link.wa_access_state!=='legacy'||!selfEligible(link.phone))return json({error:'not_available'},409);
      const {data,error}=await db.rpc('wa_pilot_consume_self',{p_owner:user.id,p_link:body.linkId,p_phone:official,p_hash:await selfProofDigest(selfToken)});
      if(error)return json({error:'unavailable'},503);
      return data===true?json({state:'verified'}):json({error:'invalid_or_expired_proof'},409);
    }
    if(body.action==='test_roundtrip'){
      if(body.consent!==true)return json({error:'consent_required'},400);
      if(!ready||!official||!sendReady)return json({error:'pilot_unavailable'},503);
      const {data:link,error:linkError}=await db.from('user_phones').select('phone,wa_access_state').eq('user_id',user.id).eq('id',body.linkId).maybeSingle();
      if(linkError)return json({error:'unavailable'},503);
      const phone=canonicalPilotPhone(link?.phone);
      if(!link||link.wa_access_state!=='verified'||!phone||!(directEligible(phone)||selfEligible(phone)))return json({error:'not_available'},409);
      const secret=newProofToken(),hash=await roundtripDigest(secret);
      const start=await db.rpc('wa_pilot_begin_roundtrip',{p_owner:user.id,p_link:body.linkId,p_phone:phone,p_hash:hash});
      if(start.error)return json({error:'unavailable'},503);
      if(start.data!==true)return json({error:'not_available_or_cooldown'},409);
      if(!await sendRoundtripProof(providerConfig,phone,secret,format,fetch))return json({error:'delivery_not_confirmed'},503);
      const ack=await db.rpc('wa_pilot_ack_roundtrip',{p_owner:user.id,p_link:body.linkId,p_hash:hash});
      if(ack.error||ack.data!==true)return json({error:'unavailable'},503);
      return json({state:'awaiting_reply',expiresInSeconds:600});
    }
    if(body.action==='set_permissions'){
      if(!canManage)return json({error:'not_available'},403);
      if(body.confirm!==true||!validWaMask(body.mask)||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0||body.expectedRevision>2147483647)return json({error:'invalid_request'},400);
      const args={p_owner:user.id,p_link:body.linkId,p_expected_revision:body.expectedRevision,p_mask:body.mask};
      const owned=await db.from('user_phones').select('wa_enrollment_managed,wa_access_state').eq('user_id',user.id).eq('id',body.linkId).maybeSingle();
      if(owned.error)return json({error:'unavailable'},503);
      if(!owned.data||owned.data.wa_access_state!=='verified')return json({error:'conflict_or_not_available'},409);
      if(!isPilotOwner&&owned.data.wa_enrollment_managed!==true)return json({error:'not_available'},403);
      if(owned.data.wa_enrollment_managed===true&&(body.mask&ceiling)!==body.mask)return json({error:'not_available'},403);
      const {data,error}=owned.data.wa_enrollment_managed===true?await db.rpc('wa_enroll_set_capabilities',{...args,p_ceiling:ceiling}):await db.rpc('wa_pilot_set_capabilities',args);
      if(error)return json({error:'unavailable'},503);
      if(!data||!validWaMask(data.mask)||data.mask!==body.mask||!Number.isSafeInteger(data.revision)||data.revision<body.expectedRevision||data.revision>body.expectedRevision+1)return json({error:'conflict_or_not_available'},409);
      return json({permissions:{mask:data.mask,revision:data.revision}});
    }
    if (body.action === 'revoke' && body.confirm === true) {
      const {data,error} = await db.rpc('wa_pilot_revoke',{p_owner:user.id,p_link:body.linkId});
      if (error) return json({error:'unavailable'},503);
      return data===true?json({state:'revoked'}):json({error:'not_available'},409);
    }
    return json({error:'invalid_request'},400);
  } catch { return json({error:'unavailable'},503); }
});
