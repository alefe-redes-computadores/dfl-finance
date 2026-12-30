// Production-shaped local PWA shell with a fabricated, non-usable Supabase session.
// No access to a real backend, no remote ACK asserted by this test.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.DFL_LOCAL_PLAYWRIGHT_PATH || 'playwright')
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,'https://supabase.invalid')
assert.ok(['visual-lab-not-a-production-credential','laboratory-only-no-production-credentials'].includes(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY))
assert.equal(process.env.NEXT_PUBLIC_DFL_SERVER_ORIGIN,'https://example.invalid')
const origin='http://127.0.0.1:3189', out=path.resolve('artifacts/r19-pwa')
fs.mkdirSync(out,{recursive:true})
const log=fs.openSync(path.join(out,'server.log'),'w')
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-p','3189','-H','127.0.0.1'],{stdio:['ignore',log,log],detached:true})
let browser,context
const results=[]
function pass(name){results.push(name);console.log('PWA_ASSERT '+name)}
try {
  for(let n=0;n<80;n++){
    try{if((await fetch(origin+'/login')).ok)break}catch{}
    if(n===79)throw new Error('Production server did not start')
    await new Promise(r=>setTimeout(r,500))
  }
  browser=await chromium.launch({headless:true,executablePath:process.env.DFL_LOCAL_CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']})
  const uid='00000000-0000-4000-8000-000000000001'
  const expires_at=Math.floor(Date.now()/1000)+3600
  const token=Buffer.from(JSON.stringify({alg:'none',typ:'JWT'})).toString('base64url')+'.'+Buffer.from(JSON.stringify({sub:uid,exp:expires_at,role:'authenticated'})).toString('base64url')+'.lab'
  const session={access_token:token,refresh_token:'not-a-real-refresh-token',expires_at,expires_in:3600,token_type:'bearer',user:{id:uid,email:'offline-lab@finance.invalid',aud:'authenticated',role:'authenticated',user_metadata:{name:'Laboratório offline'},app_metadata:{provider:'email'},created_at:'2026-01-01T00:00:00Z'}}
  // Seed once, so failed offline restoration is not concealed by reinjection.
  context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'allow',storageState:{cookies:[],origins:[{origin,localStorage:[
    {name:'sb-supabase-auth-token',value:JSON.stringify(session)},
    {name:'dfl_app_mode',value:'full'},
    {name:'dfl_active_context',value:'dfl'},
    {name:'dfl_user_settings_core_'+uid,value:JSON.stringify({theme:'dark',app_mode:'full',updated_at:'2026-01-01T00:00:00Z'})}
  ]}]}})
  const page=await context.newPage()
  page.setDefaultTimeout(30000)
  const go=async(route,p=page)=>{await p.goto(origin+route,{waitUntil:'domcontentloaded'});await p.locator('.app-page > .page-transition > :first-child').waitFor()}
  await go('/home')
  await page.waitForFunction(async()=> (await indexedDB.databases()).some(db=>db.name==='DFLFinanceDB'&&db.version>=80))
  await page.evaluate(async uid=>{
    const now=new Date(),stamp=now.toISOString(),date=stamp.slice(0,10)
    const base={user_id:uid,context:'dfl',created_at:stamp,updated_at:stamp,sync_status:'synced'}
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('DFLFinanceDB');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(['accounts','categories','transactions'],'readwrite')
      tx.objectStore('accounts').put({...base,id:'pwa-lab-account',name:'Conta offline sintética',type:'checking',balance:875,is_archived:false})
      tx.objectStore('categories').put({...base,id:'pwa-lab-category',name:'Categoria offline sintética',type:'expense',is_archived:false})
      tx.objectStore('transactions').put({...base,id:'pwa-lab-expense',type:'expense',status:'done',affects_balance:true,amount:125,date,paid_date:date,description:'Despesa PWA sintética',category_id:'pwa-lab-category',account_id:'pwa-lab-account'})
      tx.oncomplete=resolve;tx.onerror=reject;tx.onabort=reject
    });db.close()
  },uid)
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null)
  pass('real-service-worker-controls-page')
  const manifestUrl=await page.locator('link[rel=manifest]').getAttribute('href')
  assert.ok(manifestUrl)
  const manifest=await (await context.request.get(origin+manifestUrl)).json()
  assert.equal(manifest.display,'standalone')
  assert.ok(manifest.icons.some(i=>i.sizes==='192x192'))
  assert.ok(manifest.icons.some(i=>i.sizes==='512x512'))
  pass('manifest-standalone-icons')
  await go('/transactions')
  await page.getByText('Despesa PWA sintética',{exact:true}).first().waitFor()
  await page.waitForFunction(async()=> (await caches.match(location.origin+'/transactions'))?.ok===true)
  pass('online-seeded-ledger-and-cached-document')
  await context.setOffline(true)
  assert.equal(await page.evaluate(()=>navigator.onLine),false)
  await page.reload({waitUntil:'domcontentloaded'})
  await page.getByText('Despesa PWA sintética',{exact:true}).first().waitFor()
  pass('offline-reload-ledger-from-indexeddb')
  await page.screenshot({path:path.join(out,'offline-ledger.jpg'),type:'jpeg'})
  await page.close()
  const reopened=await context.newPage()
  await go('/transactions',reopened)
  await reopened.getByText('Despesa PWA sintética',{exact:true}).first().waitFor()
  pass('offline-new-page-persists-local-ledger')
  await context.setOffline(false)
  await reopened.reload({waitUntil:'domcontentloaded'})
  await reopened.getByText('Despesa PWA sintética',{exact:true}).first().waitFor()
  pass('reconnect-preserves-ledger-no-remote-ack-claimed')
} finally {
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({checks:results,scope:'synthetic local production build, actual SW and network disconnection; no authenticated remote sync, installation or physical device'},null,2))
  await context?.close()
  await browser?.close()
  try{process.kill(-server.pid,'SIGTERM')}catch{}
  fs.closeSync(log)
}
