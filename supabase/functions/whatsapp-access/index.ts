import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { readBoundedJson } from '../_shared/requestSecurity.ts';
import { canonicalPilotPhone, newProofToken, pilotEnabled, proofDigest } from '../_shared/whatsappAccessPolicy.ts';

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
    const body = await readBoundedJson(req,4096);
    if (!body || typeof body !== 'object') return json({error:'invalid_request'},400);
    const enabled = pilotEnabled(Deno.env.get('DFL_WA_ACCESS_PILOT'));
    const official = canonicalPilotPhone(Deno.env.get('DFL_WA_OFFICIAL_NUMBER'));
    if (body.action === 'status') {
      const {data,error} = await db.from('user_phones').select('id,phone,wa_access_state,wa_verified_at,wa_revoked_at').eq('user_id',user.id);
      if (error || !Array.isArray(data)) return json({error:'unavailable'},503);
      return json({pilot:enabled && !!official, availability:'not_verified', links:data.map(row=>({id:row.id,masked:canonicalPilotPhone(row.phone)?'••••-'+canonicalPilotPhone(row.phone)!.slice(-4):'Número protegido',state:row.wa_access_state,verifiedAt:row.wa_verified_at,revokedAt:row.wa_revoked_at})),officialUrl:enabled&&official?'https://wa.me/'+official:null});
    }
    if (!enabled || !official) return json({error:'pilot_unavailable'},503);
    if (typeof body.linkId !== 'string' || !uuid.test(body.linkId)) return json({error:'invalid_request'},400);
    if (body.action === 'begin') {
      const proof = newProofToken();
      const {data,error} = await db.rpc('wa_pilot_begin',{p_owner:user.id,p_link:body.linkId,p_hash:await proofDigest(proof)});
      if (error) return json({error:'unavailable'},503);
      if (data !== true) return json({error:'not_available_or_cooldown'},409);
      return json({command:'/vincular '+proof,expiresInSeconds:600,officialUrl:'https://wa.me/'+official});
    }
    if (body.action === 'revoke' && body.confirm === true) {
      const {data,error} = await db.rpc('wa_pilot_revoke',{p_owner:user.id,p_link:body.linkId});
      if (error) return json({error:'unavailable'},503);
      return data===true?json({state:'revoked'}):json({error:'not_available'},409);
    }
    return json({error:'invalid_request'},400);
  } catch { return json({error:'unavailable'},503); }
});
