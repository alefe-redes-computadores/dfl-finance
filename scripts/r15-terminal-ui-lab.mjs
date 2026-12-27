// Populated browser scenarios. Only a disposable localhost origin and synthetic data.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

export async function auditR15Terminal(browser, port, record, out) {
  assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, 'https://supabase.invalid')
  assert.equal(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, 'visual-lab-not-a-production-credential')
  const origin = `http://127.0.0.1:${port}`
  const context = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true,reducedMotion:'reduce'})
  await context.addInitScript(() => {
    localStorage.setItem('dfl_app_mode','full')
    localStorage.setItem('dfl_active_context','dfl')
  })
  const page = await context.newPage()
  page.setDefaultTimeout(30000)
  await page.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort('blockedbyclient'))
  let cloudRequests = 0
  page.on('request', req => { if (req.url().includes('/api/assistant/chat')) cloudRequests++ })
  const go = async route => { await page.goto(origin + route, {waitUntil:'domcontentloaded'}); await page.locator('.app-page > .page-transition > :first-child').waitFor() }
  const shot = async name => await page.screenshot({path:path.join(out,`r15-${name}.jpg`),type:'jpeg',quality:65,animations:'disabled'})
  try {
    await go('/home')
    // Wait for actual Dexie initialization, never create an incomplete database.
    await page.waitForFunction(async () => (await indexedDB.databases()).some(db=>db.name==='DFLFinanceDB' && db.version >= 80))
    const period = await page.evaluate(async () => {
      const user_id = '00000000-0000-4000-8000-000000000001', stamp = new Date().toISOString()
      const d = new Date(), date = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`
      const base = { user_id, context:'dfl',created_at:stamp,updated_at:stamp,sync_status:'synced' }
      const db = await new Promise((resolve,reject)=>{const request=indexedDB.open('DFLFinanceDB'); request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})
      await new Promise((resolve,reject)=>{
        const tx = db.transaction(['accounts','categories','transactions'],'readwrite')
        tx.objectStore('accounts').put({...base,id:'lab-dfl-account',name:'Conta R15 Sintética',type:'checking',balance:1000,is_archived:false,color:'#0F766E'})
        tx.objectStore('accounts').put({...base,id:'lab-other-account',context:'personal',name:'Conta fora do escopo',type:'checking',balance:9876.54,is_archived:false,color:'#0F766E'})
        tx.objectStore('categories').put({...base,id:'lab-r15-category',name:'Fornecedores R15',type:'expense',icon:'wallet',color:'#0F766E',is_archived:false})
        tx.objectStore('transactions').put({...base,id:'lab-r15-settled',type:'expense',status:'done',affects_balance:true,amount:123.45,date,paid_date:date,description:'Compra sintética R15',category_id:'lab-r15-category',account_id:'lab-dfl-account'})
        tx.objectStore('transactions').put({...base,id:'lab-r15-personal',context:'personal',type:'expense',status:'done',affects_balance:true,amount:9876.54,date,description:'Fora do escopo R15',account_id:'lab-other-account'})
        tx.objectStore('transactions').put({...base,id:'lab-r15-pending',type:'expense',status:'pending',affects_balance:true,amount:80,date,description:'Pendente sintético R15',account_id:'lab-dfl-account'})
        tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)
      })
      db.close()
      return date.slice(0,7).split('-').reverse().join('/')
    })
    await go('/receipts')
    const row = page.getByRole('region',{name:'Comprovantes de baixa'})
    await row.getByText('Compra sintética R15',{exact:true}).waitFor()
    assert.ok(!(await row.innerText()).includes('Fora do escopo'))
    assert.ok(!(await row.innerText()).includes('Pendente sintético'))
    const [download] = await Promise.all([page.waitForEvent('download'),row.getByRole('button',{name:'Exportar comprovante de Compra sintética R15'}).click()])
    const receipt = fs.readFileSync(await download.path(),'utf8')
    assert.match(receipt,/lab-r15-settled/);assert.match(receipt,/123,45/);assert.match(receipt,/Data de baixa registrada:/)
    record('r15:F03/F08:saved-receipt-download-isolation',true)
    await shot('receipt')
    await go('/assistant/chat')
    const field = page.getByPlaceholder(/Pergunte/)
    await field.waitFor()
    await field.fill(`quanto gastei com Fornecedores R15 em ${period} e qual meu saldo?`)
    await field.press('Enter')
    await page.getByText(/Consultas com múltiplos temas/).first().waitFor()
    const text = await page.locator('body').innerText()
    assert.match(text,/123,45/); assert.match(text,/1\.000,00/); assert.doesNotMatch(text,/9\.876,54/)
    assert.equal(cloudRequests,0)
    record('r15:F01:local-compound-consultation',true)
    await shot('certim')
    await go('/projections')
    await page.getByText('Saldo atual',{exact:true}).waitFor()
    const projection = await page.locator('.app-page').innerText()
    assert.match(projection,/1\.000,00/);assert.doesNotMatch(projection,/9\.876,54/)
    assert.match(projection,/Confiança/)
    record('r15:F02/F06:scoped-cash-projection',true)
    await shot('projection')
    await go('/analysis')
    const compare = page.getByRole('button',{name:'Comparar pessoal e empresa'})
    await compare.waitFor()
    await page.getByText('Projeção de Saldo (12 meses)',{exact:true}).waitFor()
    assert.equal(await page.getByText('Comparativo PF vs PJ',{exact:true}).count(),0)
    assert.equal(await page.getByText('Pessoal (PF)',{exact:true}).count(),0)
    await compare.click()
    await page.getByText('Comparativo PF vs PJ',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Ocultar comparativo PF e PJ'}).click()
    assert.equal(await page.getByText('Comparativo PF vs PJ',{exact:true}).count(),0)
    record('r15:F06:analysis-comparison-explicit-opt-in',true)
    await shot('analysis')
    for (const width of [320,390,430]) {
      await page.setViewportSize({width,height:844})
      await go('/transactions')
      await page.getByText('Compra sintética R15',{exact:true}).first().waitFor()
      const geometry = await page.evaluate(()=> {
        const root=document.querySelector('.app-page'), dock=document.getElementById('finance-inline-action-dock')
        return {overflow:root ? root.scrollWidth-root.clientWidth : 999,dockVisible:!!dock && getComputedStyle(dock).position!=='fixed' && [...dock.querySelectorAll('button')].every(el=>getComputedStyle(el).position!=='fixed')}
      })
      assert.ok(geometry.overflow<=2 && geometry.dockVisible,JSON.stringify(geometry))
      record('r15:F07:extrato-viewport-'+width,true)
    }
  } catch(err) {
    record('r15:populated-behavior',false,err.stack||String(err))
    await shot('failure').catch(()=>{})
  } finally { await context.close() }
}
