// Isolated browser lab: never uses an authenticated account, remote data or real messages.
import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {chromium} from 'playwright'

const root=process.cwd()
const base=path.join(os.tmpdir(),'dfl-finance-a02-4004f26')
const out=path.join(root,'artifacts','a02-startup')
const baseline='4004f26890f0b30727fb1767212ca84e9e85bfd3'
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,'https://supabase.invalid')
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,'visual-lab-not-a-production-credential')
assert.equal(process.env.GITHUB_ACTIONS,'true')
fs.mkdirSync(out,{recursive:true})
const results=[]
const errors=[]
let browser, server
const git=(...args)=>{
  const r=spawnSync('git',args,{cwd:root,encoding:'utf8'})
  assert.equal(r.status,0,r.stderr)
}
function start(dir,port,tag){
  const fd=fs.openSync(path.join(out,tag+'-server.log'),'w')
  const child=spawn('npm',['run','dev','--','-p',String(port),'-H','127.0.0.1'],{cwd:dir,stdio:['ignore',fd,fd],detached:true,env:process.env})
  return {child,fd}
}
function stop(s){if(!s)return;try{process.kill(-s.child.pid,'SIGTERM')}catch{};fs.closeSync(s.fd)}
async function ready(port){
  // Warm compilation, not measured; compare the same dev-server conditions.
  const url='http://127.0.0.1:'+port
  const deadline=Date.now()+120_000
  let ok=false
  while(Date.now()<deadline){
    try{if((await fetch(url+'/login')).ok){ok=true;break}}catch{}
    await new Promise(r=>setTimeout(r,500))
  }
  assert.ok(ok,'Login server did not become ready')
  for(const route of ['/','/home'])assert.ok((await fetch(url+route)).ok,'Compilation '+route)
}
async function sample(port,tag){
  const origin='http://127.0.0.1:'+port
  for(const motion of ['no-preference','reduce']){
    for(let iteration=0;iteration<3;iteration++){
      const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,reducedMotion:motion})
      await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
      await context.addInitScript(()=>{
        window.__a02={longTasks:[]}
        try{new PerformanceObserver(list=>window.__a02.longTasks.push(...list.getEntries().map(e=>e.duration))).observe({type:'longtask',buffered:true})}catch{}
        const observer=new MutationObserver(()=>{
          const field=document.querySelector('input[type=email]')
          if(!field||window.__a02.detected!==undefined)return
          window.__a02.detected=performance.now()
          function frame(){
            let opacity=1
            for(let el=field;el;el=el.parentElement)opacity*=Number(getComputedStyle(el).opacity)
            if(window.__a02.firstOpacity===undefined)window.__a02.firstOpacity=opacity
            if(opacity>=.95){window.__a02.visible=performance.now();return}
            requestAnimationFrame(frame)
          }
          requestAnimationFrame(frame)
          observer.disconnect()
        })
        observer.observe(document,{childList:true,subtree:true})
      })
      try {
        const page=await context.newPage()
        for(const phase of ['cold','warm']){
          // Cold starts at root; warm reloads the resulting login screen.
          if(phase==='cold')await page.goto(origin+'/',{waitUntil:'domcontentloaded',timeout:90_000})
          else await page.reload({waitUntil:'domcontentloaded',timeout:90_000})
          await page.waitForURL('**/login',{timeout:45_000})
          await page.waitForFunction(()=>window.__a02?.visible!==undefined,undefined,{timeout:30_000})
          const field=page.locator('input[type=email]')
          await field.fill('startup@finance.invalid')
          const values=await page.evaluate(()=>{
            const field=document.querySelector('input[type=email]')
            return {...window.__a02,input:field.value,paint:performance.getEntriesByType('paint').map(e=>({name:e.name,start:e.startTime})),
              transfers:performance.getEntriesByType('resource').reduce((sum,e)=>sum+e.transferSize,0)}
          })
          assert.equal(values.input,'startup@finance.invalid')
          results.push({tag,motion,iteration,phase,...values,visualDelay:values.visible-values.detected})
          if(tag==='candidate') assert.ok(values.firstOpacity>=.95,'First login frame must remain visible')
          if(phase==='cold'&&iteration===0)await page.screenshot({path:path.join(out,tag+'-'+motion+'.png')})
        }
      }finally{await context.close()}
    }
  }
}
try{
  git('worktree','add','--detach',base,baseline)
  fs.symlinkSync(path.join(root,'node_modules'),path.join(base,'node_modules'),'dir')
  browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
  server=start(base,3110,'baseline');await ready(3110);await sample(3110,'baseline');stop(server);server=null
  server=start(root,3111,'candidate');await ready(3111);await sample(3111,'candidate')
  const baselineNormal=results.filter(r=>r.tag==='baseline'&&r.motion==='no-preference')
  assert.ok(baselineNormal.some(r=>r.firstOpacity<.9),'Baseline defect must be reproduced, not assumed')
  assert.equal(results.length,24)
}catch(err){errors.push(String(err.stack||err));process.exitCode=1}
finally{
  stop(server);if(browser)await browser.close()
  const median=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:null}
  const summary=['baseline','candidate'].flatMap(tag=>['no-preference','reduce'].flatMap(motion=>['cold','warm'].map(phase=>{
    const rows=results.filter(r=>r.tag===tag&&r.motion===motion&&r.phase===phase)
    return {tag,motion,phase,samples:rows.length,visibleMedianMs:median(rows.map(r=>r.visible)),visualDelayMedianMs:median(rows.map(r=>r.visualDelay)),longTaskMsMedian:median(rows.map(r=>r.longTasks.reduce((a,b)=>a+b,0))),transferMedianBytes:median(rows.map(r=>r.transfers))}
  })))
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({baseline,candidate:process.env.GITHUB_SHA,summary,results,errors,note:'Synthetic Chromium dev builds, cold browser context and warm reload; not native Android or real authenticated HML'},null,2))
  console.log('A02_STARTUP_RESULT '+JSON.stringify({summary,errors}))
  if(fs.existsSync(base))git('worktree','remove','--force',base)
}
