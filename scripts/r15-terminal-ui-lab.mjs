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
    const uid = '00000000-0000-4000-8000-000000000001'
    if (!localStorage.getItem('dfl_user_settings_core_'+uid)) {
      localStorage.setItem('dfl_user_settings_core_'+uid,JSON.stringify({theme:'dark',app_mode:'full',updated_at:'2026-01-01T00:00:00Z'}))
      localStorage.setItem('dfl_user_preferences_'+uid, JSON.stringify({hide_overview_values:false}))
    }
  })
  const page = await context.newPage()
  page.setDefaultTimeout(30000)
  await page.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort('blockedbyclient'))
  let cloudRequests = 0
  page.on('request', req => { if (req.url().includes('/api/assistant/chat') && req.method() === 'POST') cloudRequests++ })
  const go = async route => { await page.goto(origin + route, {waitUntil:'domcontentloaded'}); await page.locator('.app-page > .page-transition > :first-child').waitFor() }
  const shot = async name => await page.screenshot({path:path.join(out,`r15-${name}.jpg`),type:'jpeg',quality:65,animations:'disabled'})
  try {
    await go('/home')
    // Wait for actual Dexie initialization, never create an incomplete database.
    await page.waitForFunction(async () => (await indexedDB.databases()).some(db=>db.name==='DFLFinanceDB' && db.version >= 80))
    await page.getByText(/Nenhuma alteração identificada nos lançamentos locais/).waitFor()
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
        tx.objectStore('transactions').put({...base,id:'lab-r15-pending',type:'expense',status:'pending',affects_balance:true,amount:80,date,description:'Pendente sintético R15',category_id:'lab-r15-category',account_id:'lab-dfl-account'})
        tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)
      })
      db.close()
      return date.slice(0,7).split('-').reverse().join('/')
    })
    await go('/home')
    await page.getByText(/2 lançamentos a mais nesta visão/).waitFor()
    await go('/receipts')
    const row = page.getByRole('region',{name:'Comprovantes de baixa'})
    await row.getByText('Compra sintética R15',{exact:true}).waitFor()
    assert.ok(!(await row.innerText()).includes('Fora do escopo'))
    assert.ok(!(await row.innerText()).includes('Pendente sintético'))
    const [download] = await Promise.all([page.waitForEvent('download'),row.getByRole('button',{name:'Exportar comprovante de Compra sintética R15'}).click()])
    const receipt = fs.readFileSync(await download.path(),'utf8')
    assert.match(receipt,/lab-r15-settled/);assert.match(receipt,/123,45/);assert.match(receipt,/Data de baixa registrada:/)
    record('r15:F03/F08:saved-receipt-download-isolation',true)
    await page.getByText(/Exportação iniciada/).first().waitFor()
    await page.getByRole('button',{name:'Todos 1',exact:true}).waitFor()
    await row.getByText('Confirmado no servidor',{exact:true}).waitFor()
    record('r16:F05:receipt-count-export-feedback',true)
    await shot('receipt')
    await go('/assistant/chat')
    const field = page.getByPlaceholder(/Pergunte/)
    await field.waitFor()
    await field.fill(`quanto gastei com Fornecedores R15 em ${period} e qual meu saldo?`)
    await field.press('Enter')
    await page.getByText(/Consultas com múltiplos temas/).first().waitFor()
    const text = await page.locator('body').innerText()
    assert.match(text,/123,45/); assert.match(text,/80,00/); assert.match(text,/pendentes:/i); assert.match(text,/1\.000,00/); assert.doesNotMatch(text,/9\.876,54/)
    assert.equal(cloudRequests,0)
    record('r15:F01:local-compound-consultation',true)
    await field.fill('e as receitas?')
    await field.press('Enter')
    await page.getByText(/Sem lançamentos para essa consulta/).first().waitFor()
    assert.equal(cloudRequests,0)
    record('r16:F01:compound-local-pending-and-followup',true)
    for(const [question,expected] of [
      [`Qual foi a maior despesa na Empresa em 01/${period}?`, /Fornecedores R15/],
      [`Quero saldo, receitas e despesas em ${period}`, /Consultas com múltiplos temas/],
      ['Na verdade, quero as despesas', /Despesas realizadas:/],
    ]) {
      const replies = page.locator('[data-message-role="assistant"]')
      const before = await replies.count()
      await field.fill(question); await field.press('Enter')
      await replies.nth(before).waitFor()
      assert.match(await replies.nth(before).innerText(), expected)
      assert.doesNotMatch(await replies.nth(before).innerText(), /janeiro de 2012|9\.876,54/)
      await field.waitFor({state:'visible'})
    }
    for(const [question,expected] of [
      ['Quais são suas capacidades?', /Consulta|Autoridade|Posso consultar/i],
      ['isso pode virar um helicóptero?', /Consulta ainda não identificada/],
      ['quanto gastei no dia 1?', /123,45/],
      ['e os pendentes?', /80,00/],
    ]) {
      const replies=page.locator('[data-message-role="assistant"]')
      const before=await replies.count()
      await field.fill(question);await field.press('Enter')
      await replies.nth(before).waitFor()
      assert.match(await replies.nth(before).innerText(),expected)
      assert.match(await replies.nth(before).innerText(),/Salvo neste aparelho|Confirmado no servidor/)
    }
    assert.equal(cloudRequests,0)
    record('r17:F01:varied-civil-period-and-correction-ui',true)
    const previousPeriod=await page.evaluate(()=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-1);return String(d.getMonth()+1).padStart(2,'0')+'/'+d.getFullYear()})
    for(const [question,expected] of [
      [`Compare despesas de ${previousPeriod} com ${period}`, /Comparação/],
      [`compare despesas pendentes de ${previousPeriod} com ${period}`, /Diferença.*80,00/],
      [`Qual categoria teve mais gastos em ${period}?`, /Fornecedores R15/],
      ['Na verdade, a menor categoria de despesas', /Menor categoria/],
      [`quanto gastei entre 01/${period} e 02/${period}?`, /123,45/],
    ]) {
      const replies=page.locator('[data-message-role="assistant"]')
      const before=await replies.count()
      await field.fill(question);await field.press('Enter')
      await replies.nth(before).waitFor()
      const reply=await replies.nth(before).innerText()
      assert.match(reply,expected)
      assert.doesNotMatch(reply,/9\.876,54|janeiro de 2012/)
      if(question.startsWith('Compare')) {
        assert.match(reply,/competência reconhecida/);assert.match(reply,/Diferença.*123,45/);assert.match(reply,/Realizado: R\$ 123,45 · pendente: R\$ 80,00/);assert.match(reply,/0,00/);assert.doesNotMatch(reply,/203,45/)
      }
      if(question.startsWith('Na verdade')) assert.match(reply,/Fornecedores R15/)
    }
    assert.equal(cloudRequests,0)
    record('r19:certim-comparison-minimum-and-range-through-chat',true)

    // Independent arithmetic from the seeded fixture (one realized expense
    // 123.45, one pending 80, no income; never use the engine as oracle).
    for(const [question,expected,excluded] of [
      [`Qual percentual das despesas foi de Fornecedores em ${period}?`, /100%/, /203,45/],
      [`Quanto gastei de 01/${period} a 02/${period}?`, /123,45/, /Comparação/],
      [`Quanto recebi em ${previousPeriod} e quanto gastei em ${period}?`, /múltiplos temas/, /Comparação/],
      [`Não quero receitas, apenas despesas em ${period}`, /123,45/, /Receitas realizadas/],
      [`Quanto gastei com fornecedores em ${period}?`, /Fornecedores R15/, /9\.876,54/],
    ]) {
      const replies=page.locator('[data-message-role="assistant"]')
      const before=await replies.count()
      await field.fill(question);await field.press('Enter')
      await replies.nth(before).waitFor()
      const reply=await replies.nth(before).innerText()
      assert.match(reply,expected);assert.doesNotMatch(reply,excluded)
      if(question.startsWith('Quanto gastei com')) {
        assert.match(reply,/Compra sintética R15/);assert.match(reply,/Pendente sintético R15/)
      }
    }
    assert.equal(cloudRequests,0)
    record('r20:independent-conversational-arithmetic-and-source-ui',true)


    await go('/home')
    await page.getByText(/2 lançamentos a mais nesta visão/).waitFor()
    await page.getByRole('button',{name:'Ocultar saldos'}).click()
    await page.getByRole('button',{name:'Mostrar saldos'}).waitFor()
    for(const route of ['/transactions','/analysis','/projections','/cards','/accounts','/assistant/chat','/search','/receipts']) {
      await go(route)
      await page.getByRole('region',{name:'Privacidade financeira'}).waitFor()
      assert.doesNotMatch(await page.locator('.app-page').innerText(), /123,45|80,00|1\.000,00|9\.876,54/)
      assert.equal(await page.locator('[data-message-role="assistant"]').count(),0)
    }
    await go('/home')
    await page.getByRole('button',{name:'Mostrar saldos'}).waitFor()
    await page.getByRole('button',{name:'Mostrar saldos'}).click()
    await page.getByRole('button',{name:'Ocultar saldos'}).waitFor()
    record('r17:F04:overview-privacy-persisted-navigation',true)
    await page.getByRole('button',{name:'Marcar como visto'}).click()
    await page.getByText(/Nenhuma alteração identificada nos lançamentos locais/).waitFor()
    await page.evaluate(async()=>{
      const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('DFLFinanceDB');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})
      await new Promise((resolve,reject)=>{const tx=db.transaction('transactions','readwrite');const store=tx.objectStore('transactions');const req=store.get('lab-r15-pending');req.onsuccess=()=>store.put({...req.result,description:'Editado R16'});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)})
      db.close()
    })
    await go('/home')
    await page.getByText(/1 lançamento alterado/).waitFor()
    await page.getByRole('list',{name:'Detalhes das alterações locais'}).getByText(/edição · despesa · não baixado/).waitFor()
    record('r16:F03:change-retained-until-reviewed-and-edit',true)
    await shot('certim')
    await go('/search')
    const search = page.getByPlaceholder('Busque ou fale')
    await search.fill(`quanto gastei com Fornecedores R15 em ${period} e qual meu saldo?`)
    const local = page.getByRole('region',{name:'Resposta financeira local'})
    await local.getByText(/Consultas com múltiplos temas/).first().waitFor()
    const localText = await local.innerText()
    assert.match(localText,/123,45/); assert.match(localText,/80,00/); assert.match(localText,/1\.000,00/); assert.doesNotMatch(localText,/9\.876,54/)
    await local.getByRole('button',{name:'Continuar no Certim'}).waitFor()
    assert.equal(cloudRequests,0)
    record('r16:F01:search-same-local-authority',true)
    await shot('certim-search')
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
    const states = page.getByRole('region',{name:'Estados financeiros do período'})
    await states.getByText(/Realizado · 1 lançamentos/).waitFor()
    await states.getByText(/Pendente · 1 lançamentos/).waitFor()
    assert.match(await states.innerText(),/123,45/)
    assert.match(await states.innerText(),/80,00/)
    await page.getByLabel('Valores finais dos cenários').waitFor()
    await page.getByText('Compromissos conhecidos',{exact:true}).waitFor()
    await page.getByText('Saídas estimadas adicionais',{exact:true}).waitFor()
    await page.getByText('Distribuição de gastos por competência',{exact:true}).waitFor()
    record('r16:F02/F04:states-and-competence-chart',true)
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
      const nav=await page.getByRole('navigation',{name:'Navegação principal'}).boundingBox()
      const fab=await page.getByRole('button',{name:'Adicionar movimentação'}).boundingBox()
      assert.ok(nav && fab && fab.y>=nav.y && fab.y+fab.height<=nav.y+nav.height,JSON.stringify({nav,fab}))
      record('r15:F07:extrato-viewport-'+width,true)
      await go('/home')
      await page.getByText('Editado R16',{exact:true}).first().waitFor()
      const homeOverflow = await page.locator('.app-page').evaluate(el=>el.scrollWidth-el.clientWidth)
      assert.ok(homeOverflow<=2, 'Home overflows '+width+': '+homeOverflow)
      record('r16:F07:populated-home-viewport-'+width,true)
    }
  } catch(err) {
    record('r15:populated-behavior',false,err.stack||String(err))
    await shot('failure').catch(()=>{})
  } finally { await context.close() }
  await auditCertimV(browser,origin,record,out)
}

// Convergence V: distinct browser storage, independent monetary oracle,
// no production credentials or remote calls. Exercise the actual Chat UI.
async function auditCertimV(browser, origin, record, out) {
  const context=await browser.newContext({viewport:{width:320,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
  await context.addInitScript(()=>{
    const uid='00000000-0000-4000-8000-000000000001'
    localStorage.setItem('dfl_app_mode','full')
    localStorage.setItem('dfl_active_context','dfl')
    localStorage.setItem('dfl_user_settings_core_'+uid,JSON.stringify({theme:'dark',app_mode:'full',updated_at:'2026-01-01T00:00:00Z'}))
    localStorage.setItem('dfl_user_preferences_'+uid,JSON.stringify({hide_overview_values:false}))
  })
  const page=await context.newPage()
  page.setDefaultTimeout(30000)
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort('blockedbyclient'))
  let cloud=0
  page.on('request',r=>{if(r.url().includes('/api/assistant/chat')&&r.method()==='POST')cloud++})
  const go=async route=>{await page.goto(origin+route,{waitUntil:'domcontentloaded'});await page.locator('.app-page > .page-transition > :first-child').waitFor()}
  try{
    await go('/home')
    await page.waitForFunction(async()=>(await indexedDB.databases()).some(db=>db.name==='DFLFinanceDB'&&db.version>=80))
    const period=await page.evaluate(async()=>{
      const user_id='00000000-0000-4000-8000-000000000001',stamp=new Date().toISOString()
      const d=new Date(),date=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-01'
      const base={user_id,context:'dfl',created_at:stamp,updated_at:stamp,sync_status:'synced'}
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('DFLFinanceDB');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(['accounts','categories','transactions'],'readwrite')
        for(const [id,name] of [['x','Banco Horizonte'],['y','Caixa Central']])tx.objectStore('accounts').put({...base,id,name,type:'checking',balance:1000,is_archived:false,color:'#0F766E'})
        for(const [id,name,type] of [['a','Mercadorias atacado','expense'],['b','Combustível frota','expense'],['c','Serviços digitais','expense'],['d','Vendas balcão','income']])tx.objectStore('categories').put({...base,id,name,type,icon:'wallet',color:'#0F766E',is_archived:false})
        for(const [id,type,category_id,account_id,amount,description,status] of [
          ['m','expense','a','x',300,'Compra estoque','done'],
          ['f','expense','b','y',120,'Abastecimento','done'],
          ['s','expense','c','x',80,'Hospedagem','done'],
          ['p','expense','c','y',50,'Servidor pendente','pending'],
          ['v','income','d','x',600,'Venda cartão','done'],
          ['w','income','d','y',400,'Venda dinheiro','done']
        ])tx.objectStore('transactions').put({...base,id,type,category_id,account_id,amount,description,status,date,paid_date:status==='done'?date:undefined,affects_balance:true})
        tx.objectStore('transactions').put({...base,id:'personal-decoy',context:'personal',type:'expense',amount:9999,description:'Pessoal isolado',status:'done',date,category_id:'a',account_id:'x',affects_balance:true})
        tx.oncomplete=resolve;tx.onerror=reject;tx.onabort=reject
      })
      db.close();return date.slice(0,7).split('-').reverse().join('/')
    })
    await go('/assistant/chat')
    const field=page.getByPlaceholder(/Pergunte/), replies=page.locator('[data-message-role="assistant"]')
    await field.waitFor()
    const cases=[
      ['r19-postposed-exclusion',`qual categoria teve maior despesa em ${period}, deixando Mercadorias de fora?`,/Maior categoria[^]*Combustível frota[^]*120,00/,/Compra estoque|9\.999,00/],
      ['r19-shared-exclusion',`quanto gastei em ${period}, deixando Mercadorias de fora, e qual categoria teve maior despesa realizada?`,/200,00[^]*Combustível frota[^]*120,00/,/Compra estoque|300,00|9\.999,00/],
      ['r19-leading-exclusion',`Deixando Mercadorias de fora, quanto gastei em ${period} e qual categoria teve maior despesa realizada?`,/200,00[^]*Combustível frota[^]*120,00/,/Compra estoque|300,00|9\.999,00/],
      ['r19-compound-empty-period',`e em ${period.slice(0,3)}${Number(period.slice(3))-1}?`,/Despesas realizadas:[^]*0,00[^]*Gastos por categoria[^]*0,00/,/Compra estoque|300,00|9\.999,00/],
      ['r19-compound-restore-period',`e em ${period}?`,/200,00[^]*Combustível frota[^]*120,00/,/Compra estoque|300,00|500,00|9\.999,00/],
      ['r19-compound-filter',`quanto gastei com Mercadorias e quanto gastei com Combustível em ${period}?`,/300,00[^]*120,00/,/Hospedagem|9\.999,00/],
      ['r19-prefix',`quanto gastei com descrição começando com Compra em ${period}?`,/300,00/,/Hospedagem|Abastecimento/],
      ['rank-exclusion',`qual categoria teve maior despesa em ${period} excluindo Mercadorias?`,/Maior categoria[^]*Combustível frota[^]*120,00/,/Compra estoque|9\.999,00/],
      ['corrected-rank','na verdade, a menor categoria de despesas',/Menor categoria[^]*Serviços digitais[^]*80,00/,/Compra estoque|9\.999,00/],
      ['multiple-exclusions',`qual maior categoria de gastos em ${period} sem Mercadorias e Combustível?`,/Maior categoria[^]*Serviços digitais[^]*80,00/,/Compra estoque|Abastecimento/],
      ['compound-account',`quanto recebi na conta Banco Horizonte e quanto gastei na conta Caixa Central em ${period}?`,/600,00[^]*120,00/,/Compra estoque|Venda dinheiro/],
      ['share-not-variation',`compare a participação percentual de Mercadorias no total de despesas de ${period}`,/300,00[^]*500,00[^]*60%/,/Variação sobre/],
      ['realized-origin',`qual a origem das receitas realizadas por conta em ${period}?`,/Banco Horizonte[^]*600,00[^]*Caixa Central[^]*400,00/,/Compra estoque|Abastecimento|Hospedagem/],
      ['compare-accounts',`compare despesas de Banco Horizonte com Caixa Central em ${period}`,/380,00[^]*120,00[^]*-260,00/,/9\.999,00/]
    ]
    for(const [name,q,expected,forbidden] of cases){
      const before=await replies.count()
      await field.fill(q);await field.press('Enter');await replies.nth(before).waitFor()
      const answer=await replies.nth(before).innerText()
      assert.match(answer,expected,name);assert.doesNotMatch(answer,forbidden,name)
      record('convergence-v:chat:'+name,true)
      await field.waitFor({state:'visible'})
    }
    // VI: an independent mass, not derived from Certim or reused from the old cases.
    // Replace only the synthetic stores in the separate disposable browser context.
    await page.evaluate(async()=>{
      const uid='00000000-0000-4000-8000-000000000001',now=new Date(),stamp=now.toISOString()
      const date=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-01'
      const yesterday=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1)
      const due_date=yesterday.getFullYear()+'-'+String(yesterday.getMonth()+1).padStart(2,'0')+'-'+String(yesterday.getDate()).padStart(2,'0')
      const base={user_id:uid,context:'dfl',created_at:stamp,updated_at:stamp,sync_status:'synced'}
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('DFLFinanceDB');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(['accounts','categories','transactions'],'readwrite')
        for(const table of ['accounts','categories','transactions'])tx.objectStore(table).clear()
        for(const [id,name] of [['aurora','Banco Aurora'],['praca','Caixa Praça']])tx.objectStore('accounts').put({...base,id,name,type:'checking',balance:1000,is_archived:false})
        for(const [id,name,type] of [['aa','Compras da Empresa','expense'],['bb','Serviços de Maio','expense'],['cc','Manutenção / Oficina','expense'],['dd','Vendas','income']])tx.objectStore('categories').put({...base,id,name,type,icon:'wallet',color:'#0F766E'})
        for(const [id,type,category_id,account_id,amount,description,status,affects_balance] of [
          ['vi-a','expense','aa','aurora',470,'Estoque anual','done',true],
          ['vi-b','expense','bb','aurora',190,'Mensalidade','done',true],
          ['vi-c','expense','cc','praca',71,'Reparo motor','done',true],
          ['vi-d','expense','cc','praca',29,'Reparo pneu','done',true],
          ['vi-p','expense','cc','praca',101,'Reparo pendente VI','pending',true],
          ['vi-i','income','dd','aurora',950,'Venda Aurora','done',true],
          ['vi-j','income','dd','praca',250,'Venda praça','done',true]
        ])tx.objectStore('transactions').put({...base,id,type,category_id,account_id,amount,description,status,date,due_date:status==='pending'?due_date:date,affects_balance})
        tx.oncomplete=resolve;tx.onerror=reject;tx.onabort=reject
      });db.close()
    })
    await go('/transactions')
    // The expanded pending summary and chronological ledger intentionally
    // present the same movement. Prove the filtered ledger has exactly one
    // movement, rather than selecting an arbitrary duplicate from both views.
    const ledgerRow = page.locator('[data-finance-list-row]').filter({hasText:'Reparo pendente VI'})
    await ledgerRow.first().waitFor()
    await page.getByText(/1 lançamento pendente/).waitFor()
    assert.equal(await ledgerRow.count(),2,'one preview and one chronological ledger row')
    await page.getByRole('button',{name:'Pend.',exact:true}).click()
    await page.getByRole('button',{name:'Pend.',exact:true,pressed:true}).waitFor()
    await page.getByText('1 lançamento',{exact:true}).waitFor()
    assert.equal(await ledgerRow.count(),1,'one pending ledger movement, not two')
    const pendingRowText=await ledgerRow.innerText()
    // R23: Extrato now displays canonical overdue status with explicit civil due date.
    assert.match(pendingRowText,/Vencida \(\d{2}\/\d{2}\/\d{4}\)/)
    assert.match(pendingRowText,/Revisar saldo/)
    assert.match(pendingRowText,/101,00/)
    record('convergence-vi:ledger-overdue-ambiguous',true)
    await go('/home')
    await page.getByText(/pendência\(s\) com efeito de caixa ambíguo/).waitFor()
    record('convergence-vi:home-registered-balance-warning',true)
    await go('/analysis')
    const states=page.getByRole('region',{name:'Estados financeiros do período'})
    await states.waitFor()
    await states.getByText(/Pendências vencidas: 1/).waitFor()
    const stateText=await states.innerText()
    assert.match(stateText,/Realizado[^]*1\.200,00[^]*760,00[^]*Pendente[^]*101,00/)
    assert.match(stateText,/Pendências vencidas: 1/)
    record('convergence-vi:analysis-overdue-not-realized',true)
    await page.screenshot({path:path.join(out,'convergence-vi-analysis.jpg'),type:'jpeg',quality:75})
    await go('/assistant/chat')
    await field.waitFor()
    const viCases=[
      ['fullname-exclusions',`qual maior categoria de despesas em ${period} exceto Compras da Empresa e Serviços de Maio?`,/Maior categoria[^]*Manutenção \/ Oficina[^]*100,00/,/Estoque anual|Mensalidade/],
      ['correct-fullname-exclusions','na verdade, a menor categoria de despesas',/Menor categoria[^]*Manutenção \/ Oficina[^]*100,00/,/Estoque anual|Mensalidade/],
      ['description',`quanto gastei em ${period} com descrição "Reparo motor"?`,/71,00[^]*Descrição contém/,/Reparo pneu|Estoque anual/],
      ['description-and-account',`quanto gastei na conta Caixa Praça em ${period} com descrição "Reparo" pendentes?`,/101,00/,/Estoque anual|Mensalidade/],
      ['comparison-and-origin',`compare receitas e despesas realizadas em ${period} e mostre a origem das receitas por conta`,/1\.200,00[^]*760,00[^]*Banco Aurora[^]*950,00[^]*Caixa Praça[^]*250,00/,/9\.999,00/],
      ['balance-evidence','qual meu saldo?',/2\.000,00[^]*efeito de saldo ambíguo/,/saldo confirmado/i]
    ]
    for(const [name,q,expected,forbidden] of viCases){
      const before=await replies.count()
      await field.fill(q);await field.press('Enter');await replies.nth(before).waitFor()
      const answer=await replies.nth(before).innerText()
      assert.match(answer,expected,name);assert.doesNotMatch(answer,forbidden,name)
      record('convergence-vi:chat:'+name,true)
    }
    assert.equal(cloud,0)
    await page.screenshot({path:path.join(out,'convergence-v-chat.jpg'),type:'jpeg',quality:75})
    await go('/transactions/new')
    const cta=page.getByRole('button',{name:'Adicionar despesa',exact:true})
    await cta.waitFor()
    await cta.scrollIntoViewIfNeeded()
    assert.ok(await cta.evaluate(el=>{let p=el;while(p&&p.classList&&!p.classList.contains('app-page')){if(['fixed','sticky'].includes(getComputedStyle(p).position))return false;p=p.parentElement}return true}))
    record('convergence-v:cta-flow-320',true)
    await page.screenshot({path:path.join(out,'convergence-v-cta.jpg'),type:'jpeg',quality:75})
    // R19: a current purchase belongs to a future invoice, not today's Inbox.
    await page.evaluate(async()=>{
      const uid='00000000-0000-4000-8000-000000000001',now=new Date(),stamp=now.toISOString()
      const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')
      const date=iso(now), closing=iso(new Date(now.getFullYear(),now.getMonth()+1,10)), due=iso(new Date(now.getFullYear(),now.getMonth()+1,17))
      const base={user_id:uid,context:'dfl',created_at:stamp,updated_at:stamp,sync_status:'synced'}
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('DFLFinanceDB');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(['transactions','credit_cards','credit_invoices'],'readwrite')
        for(const table of ['transactions','credit_cards','credit_invoices'])tx.objectStore(table).clear()
        tx.objectStore('credit_cards').put({...base,id:'r19-card',name:'Cartão sintético futuro',limit_amount:2000,closing_day:10,due_day:17,is_archived:false})
        tx.objectStore('credit_invoices').put({...base,id:'r19-invoice',credit_card_id:'r19-card',start_date:date,end_date:closing,closing_date:closing,due_date:due,total_amount:640,paid_amount:0,status:'open'})
        tx.objectStore('transactions').put({...base,id:'r19-future-purchase',type:'expense',status:'pending',amount:640,date,description:'Compra fictícia R19 fatura futura',credit_card_id:'r19-card',invoice_id:'r19-invoice',category_id:'aa',affects_balance:false})
        tx.oncomplete=resolve;tx.onerror=reject;tx.onabort=reject
      });db.close()
    })
    await go('/transactions')
    const futureRow=page.locator('[data-finance-list-row]').filter({hasText:'Compra fictícia R19 fatura futura'}).last()
    await futureRow.waitFor()
    const futureText=await futureRow.innerText()
    assert.equal((futureText.match(/Na fatura · vence/g)||[]).length,1,'one invoice status per ledger row')
    await go('/home')
    await page.getByText(/Sem atrasos hoje.*Compromissos futuros em aberto/).first().waitFor()
    assert.doesNotMatch(await page.locator('#home-priorities-list').allTextContents().then(t=>t.join(' ')),/Compra fictícia R19 fatura futura|Vence hoje/)
    assert.equal(await page.getByText(/lançamento pendente com (data|vencimento) até hoje neste mês/).count(),0)
    record('r19:card-future-invoice-no-false-today-priority',true)
    await page.screenshot({path:path.join(out,'r19-future-invoice-home.jpg'),type:'jpeg',quality:75})
    // Reproduce the authenticated R19 card-only context without inventing a cash account.
    // This database belongs solely to the disposable Chromium lab.
    await page.evaluate(async()=>{
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('DFLFinanceDB');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
      await new Promise((resolve,reject)=>{
        const tx=db.transaction('accounts','readwrite')
        tx.objectStore('accounts').clear()
        tx.oncomplete=resolve;tx.onerror=reject;tx.onabort=reject
      });db.close()
    })
    await go('/analysis')
    await page.getByText('Projeção de Saldo (12 meses)',{exact:true}).waitFor()
    await page.getByText(/Nenhuma conta cadastrada neste contexto/).waitFor()
    const bridge=page.getByText('Compromissos conhecidos',{exact:true}).locator('..')
    assert.match(await bridge.innerText(),/640,00/)
    assert.match(await page.getByText('Saldo final · cenário realista',{exact:true}).locator('..').innerText(),/-R\$\s*640,00/)
    await page.screenshot({path:path.join(out,'r19-card-only-analysis.jpg'),type:'jpeg',quality:75})
    await go('/projections')
    await page.getByText(/Nenhuma conta cadastrada neste contexto/).waitFor()
    assert.match(await page.locator('p').filter({hasText:/^Projetado$/}).locator('..').innerText(),/R\$\s*-640,00/)
    await page.getByText('Não aplicável',{exact:true}).waitFor()
    record('r19:card-only-projection-bridge-analysis-and-projections',true)
    await go('/assistant/chat')
    const futureMonth=await page.evaluate(()=>{const now=new Date();return new Date(now.getFullYear(),now.getMonth()+1,17).toLocaleDateString('pt-BR',{month:'long',year:'numeric'})})
    const futureReplies=page.locator('[data-message-role="assistant"]')
    const replyIndex=await futureReplies.count()
    await field.fill('Qual o total de faturas pendentes em '+futureMonth+' e qual a projeção de saldo para esse mês?')
    await field.press('Enter')
    await futureReplies.nth(replyIndex).waitFor()
    const compoundInvoice=await futureReplies.nth(replyIndex).innerText()
    assert.ok(compoundInvoice.includes('Cartões e faturas (Empresa · '+futureMonth+')'))
    assert.ok(compoundInvoice.includes('Projeção de caixa (Empresa · '+futureMonth+' · período futuro)'))
    assert.ok(compoundInvoice.includes('Saldo de caixa projetado ao fim de '+futureMonth+':'))
    assert.match(compoundInvoice,/R\$\s*-640,00/)
    assert.doesNotMatch(compoundInvoice,/Saldo \(Empresa\)/)
    record('r19:card-only-invoice-compound-demonstrative-month',true)



  }catch(err){
    record('convergence-v:adversarial-session',false,err.stack||String(err))
    await page.screenshot({path:path.join(out,'convergence-v-failure.jpg'),type:'jpeg',quality:75}).catch(()=>{})
  }finally{await context.close()}
}
