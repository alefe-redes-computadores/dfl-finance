// FIN-PERF01 — isolated engine CPU benchmark; not browser, Android, DB or network latency.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import {performance} from 'node:perf_hooks'
import ts from 'typescript'
const req=createRequire(import.meta.url)
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:16*1024*1024}).trim()
const base=git('rev-parse','origin/main'), head=git('rev-parse','HEAD')
const cwd=process.cwd()
function loader(ref){
  const cache=new Map()
  function load(file){
    file=path.posix.normalize(file)
    // These modules are not part of this calculation. Throw if a writer is accessed.
    if (file==='src/lib/db.ts'||file==='src/lib/supabase.ts') return new Proxy({}, {get(_,key){if(key==='__esModule')return false;throw Error('Unexpected persistence access: '+String(key))}})
    if(cache.has(file))return cache.get(file).exports
    const source=ref?git('show',ref+':'+file):fs.readFileSync(path.join(cwd,file),'utf8')
    const compiled=ts.transpileModule(source,{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText
    const mod={exports:{}}
    cache.set(file,mod)
    const localRequire=name=>{
      if(!name.startsWith('@/')&&!name.startsWith('.'))return req(name)
      const resolved=name.startsWith('@/')?'src/'+name.slice(2):path.posix.join(path.posix.dirname(file),name)
      for(const candidate of [resolved,resolved+'.ts',resolved+'/index.ts']){
        if(candidate.endsWith('.ts')&&fs.existsSync(path.join(cwd,candidate)))return load(candidate)
      }
      throw Error('Unresolved local module '+name+' in '+file)
    }
    new Function('require','module','exports',compiled)(localRequire,mod,mod.exports)
    return mod.exports
  }
  return load('src/lib/financial-intelligence/engine.ts').buildFinancialIntelligence
}
const baseline=loader(base),candidate=loader(null)
function fixture(count,context){
  const now=new Date(2026,11,9,12)
  const categories=Array.from({length:24},(_,i)=>({id:'cat-'+i,name:'Synthetic '+i}))
  const transactions=Array.from({length:count},(_,i)=>{
    const d=new Date(2026,11,9-(i%120),12)
    const date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
    return {id:'tx-'+i,context:i%5===0?(context==='personal'?'dfl':'personal'):context,date,type:i%7===0?'income':'expense',amount:((i*41)%9999+100)/100,status:i%11===0?'pending':'done',affects_balance:true,category_id:categories[i%categories.length].id}
  })
  const budgets=categories.map((cat,i)=>({id:'budget-'+i,context,category_id:cat.id,name:'Synthetic budget '+i,amount:300+(i*17),period:'monthly',created_at:'2026-08-01T12:00:00Z'}))
  return {context,now,transactions,categories,budgets,accounts:[{id:'account',context,balance:1200}]}
}
function normalizeFloatNoise(value){
  if(typeof value==='number'&&Number.isFinite(value)){
    const rounded=Math.round(value*100)/100
    return Math.abs(value-rounded)<1e-9?rounded:value
  }
  if(Array.isArray(value))return value.map(normalizeFloatNoise)
  if(value&&typeof value==='object'){
    return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,normalizeFloatNoise(v)]))
  }
  return value
}
function legacy(output){
  // Only new presentation references are removed. Every existing metric, signal,
  // confidence, score and ordering must remain identical. The timestamp is runtime metadata.
  // Normalize IEEE-754 noise (< 1e-9 from exact cents) so exact integer-cent math matches legacy float sums.
  const {generatedAt,...rest}=output
  return normalizeFloatNoise({...rest,insights:output.insights.map(({relatedRecords,...row})=>row)})
}
// R17 renamed exactly these two titles to say the figure counts only settled money.
// The rename is accepted only for this id + old title + new title; id, value,
// message, question, score and ordering are still compared strictly.
const RENAMED_TITLES={
  'negative-month-net':['O mês está negativo','Resultado realizado do mês negativo'],
  'positive-month-net':['O mês está positivo','Resultado realizado do mês positivo'],
}
function acceptRenamedTitles(before,after){
  const previous=new Map(before.insights.map(row=>[row.id,row.title]))
  return {...after,insights:after.insights.map(row=>{
    const rename=RENAMED_TITLES[row.id]
    if(!rename||row.title!==rename[1]||previous.get(row.id)!==rename[0])return row
    return {...row,title:rename[0]}
  })}
}
const quantile=(values,q)=>{const sorted=[...values].sort((a,b)=>a-b);return sorted[Math.ceil(sorted.length*q)-1]}
const report={schema:1,benchmark:'isolated V85 Brain CPU',base,head,node:process.version,platform:process.platform,arch:process.arch,cpu:os.cpus()[0]?.model,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,warmups:5,samples:30,fixtures:[]}
for(const count of [2000,10000]){
  for(const context of ['personal','dfl']){
    const input=fixture(count,context)
    const before=legacy(baseline(input)),after=acceptRenamedTitles(before,legacy(candidate(input)))
    assert.deepEqual(after,before,'Existing financial output diverged: '+count+' '+context)
    for(let i=0;i<5;i++){baseline(input);candidate(input)}
    const raw={baseline:[],candidate:[]}
    for(let i=0;i<30;i++){
      const order=i%2===0?[['baseline',baseline],['candidate',candidate]]:[['candidate',candidate],['baseline',baseline]]
      for(const [label,fn] of order){const t=performance.now();fn(input);raw[label].push(performance.now()-t)}
    }
    const summary=Object.fromEntries(Object.entries(raw).map(([label,values])=>[label,{p50:quantile(values,.5),p95:quantile(values,.95)}]))
    report.fixtures.push({context,rows:count,budgets:input.budgets.length,parity:true,summary,raw})
    console.log('FIN_PERF01 '+JSON.stringify({context,rows:count,summary}))
  }
}
fs.mkdirSync('artifacts',{recursive:true})
fs.writeFileSync('artifacts/finance-gold-brain-benchmark.json',JSON.stringify(report,null,2)+'\n')
console.log('FIN_PERF01_ENGINE_PARITY_OK')
