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
const appManifest=JSON.parse(fs.readFileSync('.next/app-build-manifest.json','utf8'))
const rootFiles=appManifest.pages['/layout'].filter(file=>file.endsWith('.js'))
assert.equal(rootFiles.filter(file=>fs.readFileSync(path.join('.next',file),'utf8').includes('start-url')).length,1,'App Router root must load the Workbox registration runtime exactly once')
const origin='http://127.0.0.1:3189', out=path.resolve('artifacts/r19-pwa')
fs.mkdirSync(out,{recursive:true})
const log=fs.openSync(path.join(out,'server.log'),'w')
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-p','3189','-H','127.0.0.1'],{stdio:['ignore',log,log],detached:true})
let browser,context,page
const results=[]
function pass(name){results.push(name);console.log('PWA_ASSERT '+name)}
try {
  for(let n=0;n<80;n++){
    try{if((await fetch(origin+'/login')).ok)break}catch{}
    if(n===79)throw new Error('Production server did not start')
    await new Promise(r=>setTimeout(r,500))
  }
  // Workbox installs atomically: a single unreachable precache resource invalidates
  // the whole worker. Verify every emitted URL against the actual production server.
  const workerSource=fs.readFileSync('public/sw.js','utf8')
  const precacheUrls=[...new Set([...workerSource.matchAll(/\burl:\"([^\"]+)\"/g)].map(match=>match[1]))]
  assert.ok(precacheUrls.length>0,'Generated precache URLs must be checked')
  const failedPrecache=[]
  for(let i=0;i<precacheUrls.length;i+=12){
    await Promise.all(precacheUrls.slice(i,i+12).map(async url=>{
      assert.ok(url.startsWith('/')&&!url.startsWith('//'),'Precache must be same-origin')
      const response=await fetch(origin+url)
      if(!response.ok) failedPrecache.push({url,status:response.status})
      await response.arrayBuffer()
    }))
  }
  assert.deepEqual(failedPrecache,[],'Every generated precache asset must be served')
  pass('production-precache-assets-fetchable:'+precacheUrls.length)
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
  page=await context.newPage()
  page.on('console',message=>{if(message.type()==='error'&&/workbox|service worker|precache/i.test(message.text()))console.error('PWA_CONSOLE_ERROR',message.text())})
  page.on('pageerror',error=>console.error('PWA_PAGE_ERROR',error.message))
  page.on('requestfailed',request=>{if(request.url().startsWith(origin))console.warn('PWA_LOCAL_REQUEST_FAILED',new URL(request.url()).pathname,request.failure()?.errorText)})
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
  try { await page.waitForFunction(()=>navigator.serviceWorker.controller!==null) }
  catch(error) {
    console.error('PWA_REGISTRATION_DIAGNOSTIC',await page.evaluate(async()=>({controlled:!!navigator.serviceWorker.controller,registrations:(await navigator.serviceWorker.getRegistrations()).map(r=>({scope:r.scope,active:r.active?.state,installing:r.installing?.state,waiting:r.waiting?.state})),caches:await caches.keys()})))
    throw error
  }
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
  await go('/transactions/new')
  await page.getByRole('button',{name:'Adicionar despesa',exact:true}).waitFor()
  await page.waitForFunction(async()=> (await caches.match(location.origin+'/transactions/new'))?.ok===true)
  await go('/transactions')
  await context.setOffline(true)
  assert.equal(await page.evaluate(()=>navigator.onLine),false)
  await page.reload({waitUntil:'domcontentloaded'})
  await page.getByText('Despesa PWA sintética',{exact:true}).first().waitFor()
  pass('offline-reload-ledger-from-indexeddb')
  await page.screenshot({path:path.join(out,'offline-ledger.jpg'),type:'jpeg'})
  // A real UI write while the network is disabled, not IndexedDB seeding.
  await go('/transactions/new')
  await page.getByRole('textbox',{name:'Valor da transação em reais'}).fill('2500')
  await page.getByPlaceholder('Nome ou descrição').fill('Despesa PWA registrada offline')
  await page.getByRole('button',{name:'Marcar como pendente'}).click()
  await page.getByRole('button',{name:'Adicionar despesa',exact:true}).click()
  await page.getByText('Despesa PWA registrada offline',{exact:true}).first().waitFor()
  const readPending=async p=>p.evaluate(async()=>{
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('DFLFinanceDB');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
    const tx=db.transaction(['transactions','syncQueue','financialOutbox'],'readonly')
    const all=store=>new Promise((resolve,reject)=>{const r=tx.objectStore(store).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
    const [rows,queue,outbox]=await Promise.all([all('transactions'),all('syncQueue'),all('financialOutbox')]);db.close()
    const matches=rows.filter(r=>r.description==='Despesa PWA registrada offline')
    return {matches:matches.map(r=>({id:r.id,amount:r.amount,status:r.status,sync_status:r.sync_status})),queued:queue.some(q=>matches.some(r=>r.id===q.record_id)),outbox:outbox.some(o=>o.queue.some(q=>matches.some(r=>r.id===q.record_id)))}
  })
  const pending=await readPending(page)
  assert.equal(pending.matches.length,1)
  assert.equal(pending.matches[0].amount,25)
  assert.equal(pending.matches[0].status,'pending')
  assert.notEqual(pending.matches[0].sync_status,'synced')
  assert.ok(pending.queued||pending.outbox,'Local write must retain a sync operation')
  pass('offline-ui-create-pending-once-with-durable-queue')
  await page.close()
  const reopened=await context.newPage()
  await go('/transactions',reopened)
  await reopened.getByText('Despesa PWA sintética',{exact:true}).first().waitFor()
  await reopened.getByText('Despesa PWA registrada offline',{exact:true}).first().waitFor()
  assert.equal((await readPending(reopened)).matches[0].id,pending.matches[0].id)
  pass('offline-new-page-persists-local-ledger')
  await context.setOffline(false)
  await reopened.reload({waitUntil:'domcontentloaded'})
  await reopened.getByText('Despesa PWA sintética',{exact:true}).first().waitFor()
  await reopened.getByText('Despesa PWA registrada offline',{exact:true}).first().waitFor()
  const after=await readPending(reopened)
  assert.equal(after.matches.length,1)
  assert.equal(after.matches[0].id,pending.matches[0].id)
  assert.notEqual(after.matches[0].sync_status,'synced')
  assert.ok(after.queued||after.outbox,'Rejected/fake endpoint cannot erase pending work')
  pass('reconnect-preserves-ledger-no-remote-ack-claimed')
} catch(error) {
  await page?.screenshot({path:path.join(out,'failure.jpg'),type:'jpeg'}).catch(()=>{})
  console.error('PWA_FAILURE',String(error))
  throw error
} finally {
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({checks:results,scope:'synthetic local production build, actual SW and network disconnection; no authenticated remote sync, installation or physical device'},null,2))
  await context?.close()
  await browser?.close()
  try{process.kill(-server.pid,'SIGTERM')}catch{}
  fs.closeSync(log)
}
