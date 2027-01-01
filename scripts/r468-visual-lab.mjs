// Chromium only. The test runner patches authentication in the temporary CI checkout;
// it never runs against production, and no personal financial data is involved.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { chromium } from 'playwright'
import { auditR15Terminal } from './r15-terminal-ui-lab.mjs'

const root = process.cwd()
const base = path.join(os.tmpdir(), 'dfl-finance-r468-baseline')
const out = path.join(root, 'artifacts', 'r468-visual')
const safe = process.env.CI === 'true' &&
  process.env.GITHUB_ACTIONS === 'true' &&
  process.env.NEXT_PUBLIC_SUPABASE_URL === 'https://supabase.invalid' &&
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY === 'visual-lab-not-a-production-credential'
assert.ok(safe, 'Visual lab requires GitHub Actions with fake Supabase only')
fs.mkdirSync(out, { recursive: true })
const results = []
const failures = []

function record(name, ok, detail = '') {
  const entry = { name, ok: Boolean(ok), detail: String(detail) }
  results.push(entry)
  console.log('VISUAL_ASSERT ' + JSON.stringify(entry))
  if (!ok) failures.push(name + ': ' + detail)
}
function run(command, args, options = {}) {
  const r = spawnSync(command, args, { ...options, encoding: 'utf8', stdio: 'pipe', timeout: 90000 })
  if (r.status !== 0) throw new Error(command + ' ' + args.join(' ') + '\n' + String(r.stderr || r.stdout).slice(-1400))
}
function patchAuth(dir) {
  const filepath = path.join(dir, 'src/lib/hooks/useAuth.ts')
  assert.ok(fs.existsSync(filepath), filepath)
  const mock = [
    "'use client'",
    "const labUser: any = { id: '00000000-0000-4000-8000-000000000001', email: 'lab@finance.invalid',",
    "  user_metadata: { name: 'Laboratório', full_name: 'Laboratório' },",
    "  app_metadata: { provider: 'email' } }",
    "export function useAuth() { return { user: labUser, loading: false } }",
    "export function getAuthRuntimeDiagnostics() { return { initialized: true, hasSubscription: false, listenerCount: 0 } }",
  ].join('\n') + '\n'
  fs.writeFileSync(filepath, mock, 'utf8')
}
function startDev(dir, port, label) {
  const logpath = path.join(out, label + '-server.log')
  const log = fs.openSync(logpath, 'w')
  const child = spawn('npm', ['run', 'dev', '--', '-p', String(port), '-H', '127.0.0.1'], {
    cwd: dir, stdio: ['ignore', log, log], env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: 'https://supabase.invalid',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'visual-lab-not-a-production-credential',
      NEXT_PUBLIC_DFL_SERVER_ORIGIN: 'https://example.invalid',
      NEXT_TELEMETRY_DISABLED: '1',
    },
    detached: true,
  })
  return { child, log }
}
async function ready(port) {
  const until = Date.now() + 110000
  while (Date.now() < until) {
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/login')
      if (response.status < 500) return
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 1300))
  }
  throw new Error('Next dev did not become ready on port ' + port)
}
function stopDev(state) {
  if (!state) return
  try { process.kill(-state.child.pid, 'SIGTERM') } catch {}
  try { fs.closeSync(state.log) } catch {}
}
async function shoot(page, file, inline = false) {
  const loc = path.join(out, file + '.jpg')
  const buffer = await page.screenshot({ path: loc, type: 'jpeg', quality: 49, animations: 'disabled' })
  console.log('VISUAL_SCREENSHOT ' + file + ' bytes=' + buffer.length)
  if (inline) {
    const b64 = buffer.toString('base64')
    console.log('VISUAL_IMAGE_BEGIN ' + file)
    for (let i = 0; i < b64.length; i += 2048) console.log('VISUAL_IMAGE_CHUNK ' + b64.slice(i, i + 2048))
    console.log('VISUAL_IMAGE_END ' + file)
  }
}
async function go(page, port, route) {
  await page.goto('http://127.0.0.1:' + port + route, { waitUntil: 'domcontentloaded', timeout: 110000 })
  await page.locator('body').waitFor({ timeout: 15000 })
  await page.waitForTimeout(1200)
  const landed = new URL(page.url()).pathname
  record('route:' + port + ':' + route, landed !== '/login', landed)
}
// R470: real layout geometry, not Tailwind string matching.
async function auditR470Viewport(page, route, suffix) {
  // A rota pode concluir domcontentloaded antes de Suspense/IndexedDB pintar a tela.
  // Aguarda um filho real na superfície, sem transformar estado vazio temporário em aprovação.
  await page.locator('.app-page > .page-transition > :first-child:not([data-financial-privacy-surface]):not([data-finance-route-loading])')
    .waitFor({ state: 'attached', timeout: 30000 })
  const metrics = await page.evaluate(() => {
    const shell = document.querySelector('.app-page')
    const transition = shell?.querySelector(':scope > .page-transition')
    const surface = transition?.firstElementChild
    if (!(shell instanceof HTMLElement) || !(surface instanceof HTMLElement)) {
      return { valid: false, shell: Boolean(shell), surface: Boolean(surface) }
    }
    const style = getComputedStyle(shell)
    const rootStyle = getComputedStyle(surface)
    const nav = document.querySelector('.app-nav-shell')
    const nestedShells=transition.querySelectorAll('.app-page').length
    const clearance = shell.querySelector(':scope > [data-r472-nav-clearance]')
    const clearanceHeight = clearance instanceof HTMLElement ? clearance.getBoundingClientRect().height : 0
    const footer = [...document.querySelectorAll('.app-premium-page div')]
      .find(el => el.textContent?.trim() === 'Certim · dados locais · ações sempre revisadas')
    const footerGap = footer
      ? Math.round(shell.getBoundingClientRect().bottom - clearanceHeight - footer.getBoundingClientRect().bottom)
      : null
    const bottomPadding = parseFloat(style.paddingBottom) || 0
    const routePadding = parseFloat(rootStyle.paddingBottom) || 0
    const availableHeight = shell.clientHeight - bottomPadding - clearanceHeight
    const surfaceHeight = surface.getBoundingClientRect().height
    const shellColor = style.backgroundColor
    const rootColor = rootStyle.backgroundColor
    const transparent = rootColor === 'rgba(0, 0, 0, 0)'
    return {
      valid: true,
      nestedShells,
      footerGap,
      shellColor, rootColor, transparent,
      surfaceIdentity:shell.getAttribute('data-r470-surface'),
      themeDark:document.documentElement.classList.contains('dark'),
      surfaceToken:style.getPropertyValue('--dfl-premium-route-surface').trim(),
      shellInlineColor:shell.style.backgroundColor,
      bottomPadding, routePadding, availableHeight, surfaceHeight, clearanceHeight,
      shellScrollHeight: shell.scrollHeight,
      shellClientHeight: shell.clientHeight,
      nav: Boolean(nav),
      bodyWidth: document.documentElement.scrollWidth,
      viewportWidth: innerWidth,
      htmlScroll: document.documentElement.scrollHeight > innerHeight + 6,
      fixedNavHeight: nav ? Math.round(nav.getBoundingClientRect().height) : 0,
    }
  })
  const label = 'candidate:r470:' + route + ':' + suffix
  record(label + ':rendered', metrics.valid, JSON.stringify(metrics))
  if (!metrics.valid) return
  record(label + ':no-horizontal-overflow',
    metrics.bodyWidth <= metrics.viewportWidth + 3, JSON.stringify(metrics))
  record(label + ':single-bottom-owner',
    metrics.routePadding <= (suffix.includes('125pct') ? 65 : 52),
    'root px=' + metrics.routePadding + ' shell px=' + metrics.bottomPadding)
  record(label + ':surface-fills-short-viewport',
    metrics.shellScrollHeight > metrics.shellClientHeight + 6 ||
    metrics.surfaceHeight >= metrics.availableHeight - 7,
    JSON.stringify(metrics))
  record(label + ':single-shell',metrics.nestedShells===0,'nested='+metrics.nestedShells)
  record(label + ':continuous-background',
    metrics.transparent || metrics.shellColor === metrics.rootColor,
    'shell=' + metrics.shellColor + ' route=' + metrics.rootColor)
  if (['/analysis','/budgets','/monthly-review','/search','/accounts','/cards','/data-safety','/intelligence-center/observations'].includes(route)) {
    record(label + ':explicit-premium-dark-surface',
      metrics.themeDark && metrics.surfaceIdentity==='premium' &&
      metrics.surfaceToken==='#0E151B' && metrics.shellColor==='rgb(14, 21, 27)' &&
      (metrics.transparent || metrics.rootColor==='rgb(14, 21, 27)'), JSON.stringify(metrics))
  }
  record(label + ':no-document-level-scroll', !metrics.htmlScroll, JSON.stringify(metrics))
  if (metrics.nav) {
    record(label + ':in-flow-clearance',
      metrics.clearanceHeight >= 78 && metrics.clearanceHeight <= 120 &&
      metrics.bottomPadding === 0,
      JSON.stringify(metrics))
  }
  if (['/home', '/transactions', '/analysis', '/more', '/cards', '/receipts', '/notifications', '/updates', '/settings', '/budgets', '/monthly-review'].includes(route)) {
    await auditCenteredRouteWidth(page, route, suffix)
  }
  if (route === '/search') {
    record(label + ':signature-near-viewport-bottom',
      metrics.footerGap !== null &&
      (metrics.shellScrollHeight > metrics.shellClientHeight + 6 ||
        (metrics.footerGap >= 0 && metrics.footerGap <= 65)),
      JSON.stringify(metrics))
  }
}

// R473: width is independent of overflow and vertical reachability.
// Sample the initial painted frames as well as the settled route.
async function auditCenteredRouteWidth(page, route, suffix) {
  const label = 'candidate:r473:route-width:' + route + ':' + suffix
  const selector = '.app-page > .page-transition > :only-child.mx-auto:is(.max-w-md,.max-w-lg,.max-w-xl,.max-w-2xl):not([data-financial-privacy-surface]):not([data-finance-route-loading])'
  if (route === '/more') await page.getByRole('navigation', { name: 'Atalhos frequentes' }).waitFor({ state: 'visible' })
  if (route === '/conciliation') await page.getByRole('heading', { name: 'Inbox financeira' }).waitFor({ state: 'visible' })
  // Measure the actual financial route, not the fail-closed privacy screen.
  // Query and measure in one browser task so React cannot detach the selected
  // node between waitFor and evaluate. Geometry violations still fail below.
  const handle = await page.waitForFunction(selector => {
    const root = document.querySelector(selector)
    if (!(root instanceof HTMLElement) || !root.isConnected) return false
    const host = root.parentElement
    if (!(host instanceof HTMLElement)) return false
    const rect = root.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return false
    const hostRect = host.getBoundingClientRect()
    const cap = parseFloat(getComputedStyle(root).maxWidth)
    return {
      actual: rect.width, expected: Math.min(host.clientWidth, cap),
      left: rect.left - hostRect.left, right: hostRect.right - rect.right,
      viewport: innerWidth, documentWidth: document.documentElement.scrollWidth,
      frames: window.__r473WidthFrames || null,
    }
  }, selector, { timeout: 30000 })
  const width = await handle.jsonValue()
  await handle.dispose()
  record(label + ':settled', Number.isFinite(width.expected) &&
    Math.abs(width.actual - width.expected) <= 2 &&
    Math.abs(width.left - width.right) <= 2 &&
    width.documentWidth <= width.viewport + 3, JSON.stringify(width))
  record(label + ':initial-frames', width.frames?.centered > 0 &&
    width.frames.violations === 0, JSON.stringify(width.frames))
}

// R472: safety-critical end-of-scroll invariant. Simulates one last record at
// the end of each primary route; checks full visibility above the fixed nav
// in normal and Android-like safe area. Never reads or writes financial data.
async function auditR472LastRow(page, route, suffix) {
  const cases = await page.evaluate(async () => {
    const shell = document.querySelector('.app-page')
    const transition = shell?.querySelector(':scope > .page-transition')
    const root = transition?.firstElementChild
    const nav = document.querySelector('.app-nav-shell')
    const clearance = shell?.querySelector(':scope > [data-r472-nav-clearance]')
    if (!(shell instanceof HTMLElement) ||
        !(root instanceof HTMLElement) ||
        !(nav instanceof HTMLElement) ||
        !(clearance instanceof HTMLElement)) {
      return [{ inset: 0, valid: false, reason: 'Missing scroll host, nav or in-flow clearance' }]
    }
    const marker = document.createElement('div')
    marker.setAttribute('data-r472-last-record-probe', 'true')
    Object.assign(marker.style, {
      height: '60px',
      width: '100%',
      flexShrink: '0',
      marginTop: '8px',
      background: 'transparent',
    })
    // Outside React-owned route DOM, but still the last in-flow route record.
    // React rerenders cannot detach the probe or falsify scrollHeight.
    shell.insertBefore(marker, clearance)
    const html = document.documentElement
    const oldInset = html.style.getPropertyValue('--safe-area-bottom')
    const result = []
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
    try {
      for (const inset of [0, 24]) {
        html.style.setProperty('--safe-area-bottom', inset + 'px')
        shell.scrollTop = 0
        await nextFrame()
        // Charts/content-visibility can expand their scroll extent once the
        // bottom becomes visible. Require three consecutive finished frames
        // before measuring; never accept an unreachably short scroll.
        let layoutSettlingAttempts = 0
        let settledAtEndFrames = 0
        for (; layoutSettlingAttempts < 16 && settledAtEndFrames < 3; layoutSettlingAttempts++) {
          shell.scrollTop = shell.scrollHeight
          await nextFrame()
          await nextFrame()
          const remaining = shell.scrollHeight - shell.clientHeight - shell.scrollTop
          settledAtEndFrames = remaining <= 2 ? settledAtEndFrames + 1 : 0
        }
        const markerRect = marker.getBoundingClientRect()
        const navRect = nav.getBoundingClientRect()
        const shellRect = shell.getBoundingClientRect()
        const spacing = clearance.getBoundingClientRect().height
        result.push({
          inset, valid: true, layoutSettlingAttempts, settledAtEndFrames,
          markerTop: Math.round(markerRect.top),
          markerBottom: Math.round(markerRect.bottom),
          navTop: Math.round(navRect.top),
          shellTop: Math.round(shellRect.top),
          clearanceHeight: Math.round(spacing),
          maxScroll: Math.round(shell.scrollHeight - shell.clientHeight),
          scrollTop: Math.round(shell.scrollTop),
          residualScroll: Math.round(shell.scrollHeight - shell.clientHeight - shell.scrollTop),
          viewportHeight: innerHeight
        })
      }
    } finally {
      if (oldInset) html.style.setProperty('--safe-area-bottom', oldInset)
      else html.style.removeProperty('--safe-area-bottom')
      marker.remove()
      shell.scrollTop = 0
    }
    return result
  })
  for (const item of cases) {
    const label = 'candidate:r472:final-item:' + route + ':' + suffix + ':safe' + item.inset
    record(label + ':scroll-reaches-end', item.valid && item.residualScroll <= 3,
      JSON.stringify(item))
    record(label + ':visible-above-nav', item.valid &&
      item.markerBottom <= item.navTop - 8 &&
      item.markerTop >= item.shellTop - 4, JSON.stringify(item))
    record(label + ':clearance-matches-nav', item.valid &&
      Math.abs(item.clearanceHeight - (80 + item.inset)) <= 2,
      JSON.stringify(item))
  }
}

// AD03: exercise actual screens, with fabricated auth and no live service requests.
async function auditIntegratedExperience(page, port, suffix) {
  const fits = async (label) => {
    const geometry = await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth}))
    record('candidate:ad03:'+label+':'+suffix,geometry.width<=geometry.viewport+3,JSON.stringify(geometry))
  }
  await go(page,port,'/data-safety')
  const tabs=page.getByRole('group',{name:'Seções do diagnóstico'})
  await tabs.waitFor({timeout:45000})
  for(const label of ['Banco de dados','Sincronização financeira','Infraestrutura','Assistente WhatsApp','Serviços de IA','Proteção e backup']){
    await page.getByText(label,{exact:true}).waitFor({timeout:15000})
    record('candidate:ad03:service:'+label+':'+suffix,true)
  }
  record('candidate:ad03:no-false-infrastructure-green:'+suffix,await page.getByText('Infraestrutura compartilhada: fonte ainda não aferida.',{exact:true}).isVisible())
  await fits('health-services');await shoot(page,'candidate-ad03-services-'+suffix)
  for(const [tab,heading,file] of [['Dados','Integridade dos registros','data'],['Histórico','Eventos disponíveis nesta conta','history']]){
    await tabs.getByRole('button',{name:tab,exact:true}).click()
    await page.getByRole('heading',{name:heading}).waitFor({timeout:15000})
    record('candidate:ad03:health-tab:'+file+':'+suffix,await tabs.getByRole('button',{name:tab,exact:true}).getAttribute('aria-pressed')==='true')
    await fits('health-'+file);await shoot(page,'candidate-ad03-'+file+'-'+suffix)
  }
  await go(page,port,'/notifications')
  const notificationTabs=page.getByRole('group',{name:'Seções de notificações'})
  await notificationTabs.waitFor({timeout:45000})
  for(const tab of ['Avisos','Preferências','Compromissos']){
    await notificationTabs.getByRole('button',{name:tab,exact:true}).click()
    record('candidate:ad03:notification-tab:'+tab+':'+suffix,await notificationTabs.getByRole('button',{name:tab,exact:true}).getAttribute('aria-pressed')==='true')
    if(tab==='Preferências'){
      await page.getByRole('heading',{name:'Meus alertas',exact:true}).waitFor({timeout:30000})
      record('candidate:context:fiscal-hidden-without-profile:'+suffix,await page.getByRole('button',{name:'Fiscais · MEI',exact:true}).count()===0)
      await fits('notification-preferences');await shoot(page,'candidate-ad03-preferences-'+suffix)
    }
  }
  // Context eligibility must be tested positively and negatively. The old
  // fixture had no MEI profile yet demanded the fiscal button unconditionally.
  const owner='00000000-0000-4000-8000-000000000001'
  const organization='00000000-0000-4000-8000-000000000009'
  const preferenceKey='dfl_user_preferences_'+owner
  const originalPreferences=await page.evaluate(key=>localStorage.getItem(key),preferenceKey)
  const orgPattern='https://supabase.invalid/rest/v1/dfl_commercial_organizations?*'
  const orgMock=async route=>{
    if(route.request().method()!=='GET')return route.abort('blockedbyclient')
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:organization,owner_id:owner,tax_id:'11222333000181',name:'Empresa sintética'}])})
  }
  await page.route(orgPattern,orgMock)
  try {
    await page.evaluate(({key,organization})=>{
      const prefs=JSON.parse(localStorage.getItem(key)||'{}')
      prefs.commercial_tax_profiles={[organization]:{regime:'mei',startCompetence:'2026-01'}}
      prefs.notification_categories={...prefs.notification_categories,taxes:false}
      prefs.more_shortcuts=['accounts','commercial','mei']
      localStorage.setItem(key,JSON.stringify(prefs))
    },{key:preferenceKey,organization})
    await go(page,port,'/notifications')
    await page.getByRole('group',{name:'Seções de notificações'}).getByRole('button',{name:'Preferências',exact:true}).click()
    await page.getByRole('button',{name:'Fiscais · MEI',exact:true}).click()
    const fiscal=page.getByRole('switch',{name:'Ativar MEI · DAS mensal'})
    await fiscal.waitFor({timeout:15000})
    record('candidate:ad03:fiscal-opt-in:'+suffix,await fiscal.getAttribute('aria-checked')==='false')
    await fits('notification-fiscal-eligible');await shoot(page,'candidate-ad03-fiscal-eligible-'+suffix)
    await go(page,port,'/home')
    await page.getByRole('button',{name:'Pessoal',exact:true}).first().click()
    await page.getByRole('navigation',{name:'Navegação principal'}).getByRole('button',{name:'Mais',exact:true}).click()
    await page.getByRole('navigation',{name:'Atalhos frequentes'}).waitFor({timeout:30000})
    record('candidate:context:personal-no-commercial-menu:'+suffix,await page.getByText('Gestão comercial',{exact:true}).count()===0)
    record('candidate:context:personal-no-mei-pin:'+suffix,await page.getByText('Obrigações MEI',{exact:true}).count()===0)
    await go(page,port,'/home')
    await page.getByRole('button',{name:'Empresa',exact:true}).first().click()
    await go(page,port,'/more')
    await page.getByRole('navigation',{name:'Atalhos frequentes'}).getByText('Obrigações MEI',{exact:true}).waitFor({timeout:30000})
    record('candidate:context:eligible-mei-pin-restored:'+suffix,await page.getByRole('navigation',{name:'Atalhos frequentes'}).getByText('Gestão comercial',{exact:true}).isVisible())
  } finally {
    await page.unroute(orgPattern,orgMock)
    await page.evaluate(({key,value})=>{
      localStorage.removeItem('dfl_active_context')
      if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value)
    },{key:preferenceKey,value:originalPreferences})
  }
  // Only the isolated .invalid REST fixture is allowed through this interception.
  // The number is deliberately non-dialable; no WhatsApp message, link or request is made.
  const pattern='https://supabase.invalid/rest/v1/user_phones?*'
  let mode='empty'
  const mock=async route=>{
    if(route.request().method()!=='GET')return route.abort('blockedbyclient')
    const body=mode==='registered'?[{phone:'5500000000000'}]:mode==='empty'?[]:{message:'Synthetic unavailable'}
    await route.fulfill({status:mode==='error'?503:200,contentType:'application/json',body:JSON.stringify(body)})
  }
  await page.route(pattern,mock)
  try{
    await go(page,port,'/assistant')
    const summary=page.getByRole('region',{name:'Resumo financeiro'})
    const assistants=page.getByRole('region',{name:'Assistentes e relatório'})
    const tools=page.getByRole('region',{name:'Ferramentas financeiras'})
    await summary.waitFor({timeout:45000})
    record('candidate:assistant-main:summary:'+suffix,await summary.getByText('Saldo atual',{exact:true}).isVisible()&&await summary.getByText('Resultado do mês',{exact:true}).isVisible())
    record('candidate:assistant-main:channels:'+suffix,await assistants.getByRole('button',{name:/Chat IA/}).isVisible()&&await assistants.getByRole('button',{name:/Relatório/}).isVisible()&&await assistants.getByRole('button',{name:/^WhatsApp/}).isVisible())
    record('candidate:assistant-main:modules:'+suffix,await tools.getByRole('button').count()===5)
    const guide=assistants.locator('details')
    record('candidate:assistant-main:guide-collapsed:'+suffix,await guide.getAttribute('open')===null)
    await guide.locator('summary').click()
    record('candidate:assistant-main:guide-accessible:'+suffix,await guide.getByText('Exemplos de mensagens (quando autorizado)',{exact:true}).isVisible())
    record('candidate:assistant-main:channel-distinction:'+suffix,await guide.getByText(/Diferente do chat Gemini integrado ao aplicativo/).isVisible()&&await guide.getByText(/Um cadastro existente não comprova que o assistente esteja ativo/).isVisible())
    await guide.locator('summary').click()
    await fits('assistant-main');await shoot(page,'candidate-assistant-main-'+suffix)
    // Verify every actual module action at the standard mobile viewport; keep the existing geometry and disclosure gates.
    if(suffix==='390'){
      for(const [title,route] of [['Agenda Financeira 360','/agenda'],['Central de Revisão Inteligente','/review'],['Radar de Fôlego','/cash-pressure'],['Meu plano financeiro','/planning'],['Ritmo Financeiro','/spending-pulse']]){
        await tools.getByRole('button',{name:new RegExp('^'+title)}).click()
        await page.waitForURL(url=>url.pathname.replace(/\/$/,'')===route,{timeout:45000})
        record('candidate:assistant-main:route:'+route,true)
        await go(page,port,'/assistant')
        await summary.waitFor({timeout:45000})
      }
    }
    await assistants.getByRole('button',{name:/^WhatsApp/}).click()
    await page.waitForURL('**/assistant/settings', {timeout:45000})
    const card=page.getByRole('region',{name:'Acesso ao assistente WhatsApp'})
    await card.getByText('Ainda não ativado',{exact:true}).waitFor({timeout:45000})
    const tabs=page.getByRole('navigation',{name:'Seções do assistente'})
    record('candidate:assistant-tabs:whatsapp-default:'+suffix,await tabs.getByRole('button',{name:'WhatsApp',exact:true}).getAttribute('aria-pressed')==='true')
    await tabs.getByRole('button',{name:'Chat IA',exact:true}).click()
    record('candidate:assistant-tabs:chat-isolated:'+suffix,await page.getByText('Habilitar Chat inteligente',{exact:true}).isVisible()&&!await card.isVisible())
    await tabs.getByRole('button',{name:'Inteligência',exact:true}).click()
    record('candidate:assistant-tabs:intelligence-isolated:'+suffix,await page.getByText('Auto categorização',{exact:true}).isVisible()&&!await page.getByText('Habilitar Chat inteligente',{exact:true}).isVisible())
    await tabs.getByRole('button',{name:'WhatsApp',exact:true}).click()
    record('candidate:assistant-tabs:state-preserved:'+suffix,await card.getByText('Ainda não ativado',{exact:true}).isVisible())
    const permissions=card.locator('details').filter({hasText:'Autorizações do canal'})
    record('candidate:assistant-tabs:permissions-collapsed:'+suffix,await permissions.getAttribute('open')===null)
    await permissions.locator('summary').click()
    record('candidate:assistant-tabs:permissions-accessible:'+suffix,await card.getByText('Não aferida',{exact:true}).first().isVisible())
    record('candidate:ad03:unlinked-no-activation:'+suffix,await card.getByRole('button',{name:'Ativar assistente',exact:true}).count()===0 && await card.getByRole('button',{name:/Solicitar vinculação|Abrir conversa/}).count()===0 && await card.getByText('Não aferida',{exact:true}).count()===5)
    await fits('whatsapp-unlinked');await shoot(page,'candidate-ad03-wa-unlinked-'+suffix)
    mode='registered'
    await card.getByRole('button',{name:'Atualizar vínculo'}).click()
    await card.getByText('Cadastro existente · verificação indisponível',{exact:true}).waitFor({timeout:15000})
    const body=await card.innerText()
    record('candidate:ad03:legacy-registration-masked:'+suffix,body.includes('••••-0000')&&!body.includes('5500000000000')&&await card.getByRole('button',{name:'Ativar assistente',exact:true}).count()===0&&await card.getByRole('button',{name:/Abrir conversa/}).count()===0)
    record('candidate:ad03:no-false-permissions:'+suffix,await card.getByText('Não aferida',{exact:true}).count()===5 && await card.locator('a[href*="wa.me"], a[href*="whatsapp.com"]').count()===0)
    await fits('whatsapp-registered');await shoot(page,'candidate-ad03-wa-registered-'+suffix)
    mode='error'
    await card.getByRole('button',{name:'Atualizar vínculo'}).click()
    await card.getByText('Vínculo não aferido',{exact:true}).waitFor({timeout:15000})
    record('candidate:ad03:failed-read-not-unlinked:'+suffix,await card.getByText('Ainda não ativado',{exact:true}).count()===0)
    await shoot(page,'candidate-ad03-wa-unavailable-'+suffix)
  }finally{await page.unroute(pattern,mock)}
}

async function runVisual(browser, { version, port, assertCandidate }) {
  for (const [width, height, scale] of [[360, 760, 1], [390, 844, 1], [412, 892, 1], [390, 844, 1.25]]) {
    const suffix = width + (scale !== 1 ? '-125pct' : '')
    const context = await browser.newContext({
      viewport: { width, height }, isMobile: true, hasTouch: true,
      deviceScaleFactor: 1, colorScheme: 'dark',
      reducedMotion: 'reduce',
    })
    await context.addInitScript(({ size }) => {
      // Synthetic account explicitly chooses visible values for the populated visual audit.
      const privacyOwner='00000000-0000-4000-8000-000000000001'
      if (!localStorage.getItem('dfl_user_settings_core_'+privacyOwner)) {
        localStorage.setItem('dfl_user_settings_core_'+privacyOwner,JSON.stringify({theme:'dark',app_mode:'full',updated_at:'2026-01-01T00:00:00Z'}))
        localStorage.setItem('dfl_user_preferences_'+privacyOwner,JSON.stringify({...JSON.parse(localStorage.getItem('dfl_user_preferences_'+privacyOwner)||'{}'),hide_overview_values:false}))
      }

      // R473 lab-only observer: record geometry before the settled screenshot.
      // No observer or polling is added to the shipped application.
      const frames = { centered: 0, loading: 0, violations: 0, firstViolation: null }
      window.__r473WidthFrames = frames
      let started = 0
      const inspectWidth = now => {
        if (!started) started = now
        const host = document.querySelector('.app-page > .page-transition')
        const root = host?.firstElementChild
        if (host instanceof HTMLElement && root instanceof HTMLElement &&
            host.childElementCount === 1 && getComputedStyle(host).display === 'flex' &&
            host.clientWidth > 0) {
          const centered = root.matches('.mx-auto:is(.max-w-md,.max-w-lg,.max-w-xl,.max-w-2xl)')
          const loading = root.hasAttribute('data-finance-route-loading')
          if (centered || loading) {
            const rect = root.getBoundingClientRect()
            const outer = host.getBoundingClientRect()
            const cap = centered ? parseFloat(getComputedStyle(root).maxWidth) : Infinity
            const expected = Math.min(host.clientWidth, cap)
            if (Number.isFinite(expected) && rect.width > 0) {
              if (centered) frames.centered++
              else frames.loading++
              const left = rect.left - outer.left
              const right = outer.right - rect.right
              if (Math.abs(rect.width - expected) > 2 || Math.abs(left - right) > 2) {
                frames.violations++
                frames.firstViolation ??= { actual: rect.width, expected, left, right, loading }
              }
            }
          }
        }
        if (now - started < 45000) requestAnimationFrame(inspectWidth)
      }
      requestAnimationFrame(inspectWidth)
      // addInitScript may run before <html> exists. Set preferences first.
      localStorage.setItem('theme', 'dark')
      localStorage.setItem('dfl_app_mode', 'full')
      const apply = () => {
        const root = document.documentElement
        if (!root) return false
        root.classList.add('dark')
        root.style.colorScheme = 'dark'
        if (size > 1) root.style.fontSize = Math.round(16 * size) + 'px'
        return true
      }
      if (!apply()) {
        const observer = new MutationObserver(() => {
          if (apply()) observer.disconnect()
        })
        observer.observe(document, { childList: true })
      }
    }, { size: scale })
    const page = await context.newPage()
    page.setDefaultTimeout(22000)
    await page.route('**/*', route => {
      const u = new URL(route.request().url())
      if (u.protocol === 'https:' && u.hostname !== '127.0.0.1') return route.abort('blockedbyclient')
      return route.continue()
    })
    page.on('pageerror', err => console.log('VISUAL_PAGEERROR ' + version + ' ' + suffix + ' ' + err.message.slice(0, 250)))
    page.on('console', msg => {
      if (msg.type() === 'error') {
        console.log('VISUAL_CONSOLE_ERROR ' + version + ' ' + suffix + ' ' + page.url() + ' ' + msg.text().slice(0, 400))
      }
    })
    try {
      await go(page, port, '/more')
      await page.getByText('Sair do aplicativo', { exact: true }).waitFor({ timeout: 40000 })
      const details = page.locator('[data-r463-menu="compact"] details')
      record(version + ':more-details:' + suffix, await details.count() === 4, 'four groups')
      for (let i = 0; i < 4; i++) {
        if (await details.nth(i).evaluate(el => el.open)) await details.nth(i).locator('summary').click()
      }
      await page.locator('.app-page').evaluate(el => { el.scrollTop = el.scrollHeight })
      await page.waitForTimeout(200)
      const footer = await page.evaluate(() => {
        const last = [...document.querySelectorAll('p')].find(el => el.textContent?.includes('Desenvolvido com'))
        const navbar = document.querySelector('nav.fixed, footer.fixed, [data-bottom-nav]')
        return {
          signatureVisible: Boolean(last), bodyWidth: document.documentElement.scrollWidth,
          width: innerWidth, scrollTop: document.querySelector('.app-page')?.scrollTop ?? -1,
          bottomGap: last && navbar ? Math.round(navbar.getBoundingClientRect().top - last.getBoundingClientRect().bottom) : null,
        }
      })
      record(version + ':more-no-horizontal-overflow:' + suffix, footer.bodyWidth <= footer.width + 3, JSON.stringify(footer))
      if (assertCandidate && scale !== 1) {
        const rootSize = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))
        record('candidate:font-125-applied', rootSize >= 19, 'root px=' + rootSize)
      }
      await shoot(page, version + '-more-collapsed-' + suffix, version === 'candidate' && width === 390 && scale === 1)
      await details.nth(2).locator('summary').click()
      const opened = await details.nth(2).evaluate(el => el.open)
      record(version + ':more-accordion-open:' + suffix, opened, '')
      if (assertCandidate && width === 390 && scale === 1) {
        await page.locator('a[href="/receipts"]').click()
        // Link navigation is async; never pop history before Next pushes /receipts.
        await page.waitForURL('**/receipts', { timeout: 45000 })
        await page.waitForTimeout(400)
        await page.goBack({ waitUntil: 'domcontentloaded', timeout: 60000 })
        await page.waitForTimeout(850)
        const backInfo = await page.evaluate(() => ({
          url: location.href, state: document.readyState,
          text: document.body?.innerText?.slice(0, 500) || '',
          groups: document.querySelectorAll('[data-r463-menu="compact"] details').length,
          html: document.body?.innerHTML?.slice(0, 180) || ''
        }))
        console.log('VISUAL_BACK_DIAGNOSTIC ' + JSON.stringify(backInfo))
        const count = await page.locator('[data-r463-menu="compact"] details').count()
        if (count === 4) {
          record('candidate:more-accordion-return', await page.locator('[data-r463-menu="compact"] details').nth(2).evaluate(el => el.open))
        } else {
          record('candidate:more-accordion-return', false, JSON.stringify(backInfo))
        }
      }
      await shoot(page, version + '-more-expanded-' + suffix)
    } catch (err) {
      record(version + ':more:' + suffix, false, err.stack?.slice(0, 1100) || String(err))
      try { await shoot(page, version + '-more-error-' + suffix, version === 'candidate' && width === 390 && scale === 1) } catch {}
    }
    try {
      await go(page, port, '/search')
      const inp = page.getByRole('searchbox', { name: 'Buscar nas finanças' })
      await inp.waitFor({ timeout: 45000 })
      await shoot(page, version + '-search-initial-' + suffix)
      await inp.click()
      // Soft keyboard simulation: Chromium desktop doesn't expose an Android IME.
      await page.setViewportSize({ width, height: Math.round(height * .67) })
      await page.waitForTimeout(300)
      const suggestions = await page.getByText('Experimente um comando de verdade', { exact: true }).count()
      const hub = await page.locator('text=Certim').count()
      if (assertCandidate) {
        record('candidate:search-starters-focused:' + suffix, suggestions > 0, 'count=' + suggestions)
        record('candidate:search-hub-focused:' + suffix, hub > 0, 'count=' + hub)
        record('candidate:search-placeholder:' + suffix, (await inp.getAttribute('placeholder')) === 'Busque ou fale')
        const placeholderFit = await inp.evaluate(el => {
          const style = getComputedStyle(el, '::placeholder')
          const canvas = document.createElement('canvas')
          const ctx = canvas.getContext('2d')
          if (!ctx) return { textWidth: -1, fieldWidth: el.clientWidth }
          ctx.font = style.font || [style.fontWeight, style.fontSize, style.fontFamily].join(' ')
          return { textWidth: Math.ceil(ctx.measureText(el.placeholder).width), fieldWidth: el.clientWidth }
        })
        record('candidate:search-placeholder-fits:' + suffix,
          placeholderFit.textWidth >= 0 && placeholderFit.textWidth <= placeholderFit.fieldWidth,
          JSON.stringify(placeholderFit))
      }
      await shoot(page, version + '-search-focused-' + suffix, version === 'candidate' && width === 390 && scale === 1)
      await page.setViewportSize({ width, height })
    } catch (err) {
      record(version + ':search:' + suffix, false, err.stack?.slice(0, 1100) || String(err))
      try { await shoot(page, version + '-search-error-' + suffix) } catch {}
    }
    try {
      await go(page, port, '/transactions/new?type=expense')
      await page.getByRole('heading', { name: 'Nova despesa' }).waitFor({ timeout: 45000 })
      const value = page.locator('input[aria-label="Valor da transação em reais"]')
      const focus = await value.evaluate(el => document.activeElement === el)
      if (assertCandidate) record('candidate:expense-no-autofocus:' + suffix, !focus, 'focused=' + focus)
      await shoot(page, version + '-expense-initial-' + suffix, version === 'candidate' && width === 390 && scale === 1)
      const income = page.locator('button[aria-pressed]').filter({ hasText: 'Receita' }).first()
      await income.click()
      await page.getByRole('heading', { name: 'Nova receita' }).waitFor({ timeout: 12000 })
      if (assertCandidate) record('candidate:income-switch:' + suffix,
        await income.getAttribute('aria-pressed') === 'true')
      await page.setViewportSize({ width, height: Math.round(height * .67) })
      await shoot(page, version + '-income-keyboard-' + suffix)
      // R470 requires the real full-height viewport after the IME simulation.
      await page.setViewportSize({ width, height })
    } catch (err) {
      record(version + ':new-transaction:' + suffix, false, err.stack?.slice(0, 1100) || String(err))
      try { await shoot(page, version + '-form-error-' + suffix) } catch {}
    }
    if (version === 'candidate') {
      const primary = ['/home', '/search', '/transactions', '/analysis', '/more']
      const secondary = width === 390 && scale === 1
        ? ['/accounts', '/cards', '/receipts', '/notifications', '/updates', '/settings', '/budgets', '/monthly-review', '/transactions/new?type=expense']
        : []
      for (const route of [...primary, ...secondary]) {
        try {
          await go(page, port, route)
          await auditR470Viewport(page, route, suffix)
          if (route === '/home') {
            const header=page.locator('[data-home-header]')
            await header.waitFor({timeout:45000})
            const g=await header.evaluate(el=>{
              const rect=node=>{if(!node)return null;const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,center:(r.top+r.bottom)/2,width:r.width}}
              const host=rect(el),greeting=rect(el.querySelector('[data-home-header-greeting]')),actions=rect(el.querySelector('[data-home-header-actions]')),context=rect(el.querySelector('[data-home-header-context]')),month=rect(el.querySelector('[aria-label="Selecionar mês da Home"]'))
              const inHeader=r=>r&&r.left>=host.left-2&&r.right<=host.right+2
              return {aligned:Math.abs(greeting.center-actions.center)<=2,contained:[greeting,actions,month].every(inHeader)&&(!context||inHeader(context)),separated:month.top>=actions.bottom-2&&(!context||context.right<=month.left+2||context.bottom<=month.top+2),host,greeting,actions,context,month}
            })
            record('candidate:home-header:alignment:'+suffix,g.aligned&&g.contained&&g.separated,JSON.stringify(g))
            if(suffix==='390'){
              const current=header.getByRole('group',{name:'Selecionar mês da Home'}).locator('[aria-live="polite"]')
              const before=await current.innerText()
              await header.getByRole('button',{name:'Mês anterior',exact:true}).click()
              const previous=await current.innerText()
              record('candidate:home-header:month-navigation',previous!==before)
              await header.getByRole('button',{name:'Voltar ao mês atual',exact:true}).click()
              record('candidate:home-header:month-reset',(await current.innerText())===before)
            }
            await shoot(page,'candidate-home-header-'+suffix)
          }
          if (['/home', '/transactions', '/analysis', '/more'].includes(route)) {
            await auditR472LastRow(page, route, suffix)
          }
          if (route === '/search') {
            const hiddenNav = await page.evaluate(() =>
              !document.querySelector('.app-nav-shell') &&
              !document.querySelector('[data-r472-nav-clearance]')
            )
            record('candidate:r472:search-without-nav:' + suffix, hiddenNav)
          }
          if (width === 390 && scale === 1 && ['/home', '/search', '/analysis', '/more', '/updates'].includes(route)) {
            await shoot(page, 'candidate-r470-' + route.slice(1))
          }
        } catch (error) {
          record('candidate:r470:' + route + ':' + suffix, false, error.stack?.slice(0, 600) || String(error))
        }
      }
    }
    if (version === 'candidate') {
      const widthRoutes = ['/conciliation', '/commercial', '/commercial/mei', ...(width === 390 && scale === 1
        ? ['/agenda', '/assistant', '/categories', '/commitment-center', '/data-safety', '/debts', '/financial-health', '/goals', '/intelligence-center', '/notification-center', '/planning', '/projections', '/reports', '/review', '/spending-pulse']
        : [])]
      for (const route of widthRoutes) {
        try {
          await go(page, port, route)
          await auditCenteredRouteWidth(page, route, suffix)
          if (['/conciliation', '/commercial', '/commercial/mei'].includes(route)) {
            await shoot(page, 'candidate-r473-' + route.slice(1).replaceAll('/', '-') + '-' + suffix)
          }
        } catch (error) {
          record('candidate:r473:route-width:' + route + ':' + suffix, false, error.stack?.slice(0, 600) || String(error))
        }
      }
    }
    if (version === 'candidate' && width === 390 && scale === 1) {
      for (const route of ['/home', '/transactions', '/analysis']) {
        try {
          await go(page, port, route)
          record('candidate:smoke:' + route, !page.url().endsWith('/login'), page.url())
          await shoot(page, 'candidate-smoke-' + route.slice(1))
        } catch (err) { record('candidate:smoke:' + route, false, String(err).slice(0, 330)) }
      }
    }
    if(version==='candidate' && (width===360 || (width===390 && scale===1.25))){
      try{await auditIntegratedExperience(page,port,suffix)}catch(error){record('candidate:ad03:'+suffix,false,error.stack?.slice(0,1000)||String(error));try{await shoot(page,'candidate-ad03-error-'+suffix)}catch{}}
    }
    await context.close()
  }
}
async function runComplementaryMatrix(browser, port) {
  const scenarios = [
    {
      name: '320',
      viewport: { width: 320, height: 640 },
      isMobile: true,
      hasTouch: true,
      theme: 'dark',
      personal: false,
      routes: ['/home', '/transactions', '/transactions/new?type=expense', '/analysis', '/more', '/search', '/commercial'],
    },
    {
      name: '430',
      viewport: { width: 430, height: 932 },
      isMobile: true,
      hasTouch: true,
      theme: 'dark',
      personal: false,
      routes: ['/home', '/transactions', '/transactions/new?type=expense', '/analysis', '/more', '/search', '/commercial'],
    },
    {
      name: 'desktop',
      viewport: { width: 1280, height: 800 },
      isMobile: false,
      hasTouch: false,
      theme: 'dark',
      personal: false,
      routes: ['/home', '/transactions', '/transactions/new?type=expense', '/analysis', '/more', '/search', '/commercial'],
    },
    {
      name: 'light',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      theme: 'light',
      personal: false,
      routes: ['/home', '/analysis', '/more', '/search', '/transactions/new?type=expense', '/commercial'],
    },
    {
      name: 'pessoal',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      theme: 'dark',
      personal: true,
      routes: ['/home', '/transactions', '/analysis', '/search', '/more'],
    },
  ]

  const slugOf = route => {
    const clean = route.split('?')[0].slice(1).replaceAll('/', '-')
    return clean === 'transactions-new' ? 'transactions-new-expense' : clean
  }

  for (const sc of scenarios) {
    const context = await browser.newContext({
      viewport: sc.viewport,
      isMobile: sc.isMobile,
      hasTouch: sc.hasTouch,
      deviceScaleFactor: 1,
      colorScheme: sc.theme,
      reducedMotion: 'reduce',
    })
    await context.addInitScript(({ theme }) => {
      // Synthetic account explicitly chooses visible values for the populated visual audit.
      const privacyOwner='00000000-0000-4000-8000-000000000001'
      if (!localStorage.getItem('dfl_user_settings_core_'+privacyOwner)) {
        localStorage.setItem('dfl_user_settings_core_'+privacyOwner,JSON.stringify({theme:'dark',app_mode:'full',updated_at:'2026-01-01T00:00:00Z'}))
        localStorage.setItem('dfl_user_preferences_'+privacyOwner,JSON.stringify({...JSON.parse(localStorage.getItem('dfl_user_preferences_'+privacyOwner)||'{}'),hide_overview_values:false}))
      }

      localStorage.setItem('theme', theme)
      localStorage.setItem('dfl_app_mode', 'full')
      const apply = () => {
        const root = document.documentElement
        if (!root) return false
        root.classList.toggle('dark', theme === 'dark')
        root.style.colorScheme = theme
        root.style.backgroundColor = theme === 'dark' ? '#0E151B' : '#F7F6F2'
        return true
      }
      if (!apply()) {
        const observer = new MutationObserver(() => {
          if (apply()) observer.disconnect()
        })
        observer.observe(document, { childList: true })
      }
    }, { theme: sc.theme })

    const page = await context.newPage()
    page.setDefaultTimeout(22000)
    await page.route('**/*', route => {
      const u = new URL(route.request().url())
      if (u.protocol === 'https:' && u.hostname !== '127.0.0.1') return route.abort('blockedbyclient')
      return route.continue()
    })
    page.on('pageerror', err => console.log('VISUAL_PAGEERROR matrix ' + sc.name + ' ' + err.message.slice(0, 250)))

    try {
      if (sc.personal) {
        await go(page, port, '/home')
        const toggle = page.getByRole('button', { name: 'Pessoal', exact: true }).first()
        await toggle.waitFor({ timeout: 45000 })
        await toggle.click()
        await page.waitForTimeout(300)
        const pressed = await toggle.getAttribute('aria-pressed')
        record('candidate:matrix:pessoal:toggle-active', pressed === 'true', 'aria-pressed=' + pressed)
      }

      for (const route of sc.routes) {
        const slug = slugOf(route)
        const label = 'candidate:matrix:' + sc.name + ':' + slug
        try {
          await go(page, port, route)
          await page.locator('.app-page > .page-transition > :first-child')
            .waitFor({ state: 'attached', timeout: 30000 })
          await page.waitForTimeout(250)

          const metrics = await page.evaluate(() => {
            const shell = document.querySelector('.app-page')
            const transition = shell?.querySelector(':scope > .page-transition')
            const surface = transition?.firstElementChild
            if (!(shell instanceof HTMLElement) || !(surface instanceof HTMLElement)) {
              return { valid: false }
            }
            const style = getComputedStyle(shell)
            const rootStyle = getComputedStyle(surface)
            const nav = document.querySelector('.app-nav-shell')
            const shellColor = style.backgroundColor
            const rootColor = rootStyle.backgroundColor
            const transparent = rootColor === 'rgba(0, 0, 0, 0)'
            const contextToggle = document.querySelector('[aria-label="Alternar contexto entre Empresa e Pessoal"]')
            const personalBtn = [...(contextToggle?.querySelectorAll('button') || [])]
              .find(b => b.textContent?.trim() === 'Pessoal')
            const toggleButtons = [...(contextToggle?.querySelectorAll('button') || [])].map(b => ({
              text: b.textContent?.trim() || '',
              width: Math.round(b.getBoundingClientRect().width),
              scrollWidth: b.scrollWidth,
              clientWidth: b.clientWidth,
              pressed: b.getAttribute('aria-pressed'),
            }))
            return {
              valid: true,
              themeDark: document.documentElement.classList.contains('dark'),
              shellColor,
              rootColor,
              transparent,
              nestedShells: transition.querySelectorAll('.app-page').length,
              bodyWidth: document.documentElement.scrollWidth,
              viewportWidth: innerWidth,
              htmlScroll: document.documentElement.scrollHeight > innerHeight + 6,
              hasNav: Boolean(nav),
              personalPressed: personalBtn?.getAttribute('aria-pressed') ?? null,
              toggleButtons,
            }
          })

          record(label + ':rendered', metrics.valid, JSON.stringify(metrics))
          if (!metrics.valid) continue
          record(label + ':no-horizontal-overflow', metrics.bodyWidth <= metrics.viewportWidth + 3, JSON.stringify(metrics))
          record(label + ':no-document-level-scroll', !metrics.htmlScroll, JSON.stringify(metrics))
          record(label + ':single-shell', metrics.nestedShells === 0, 'nested=' + metrics.nestedShells)

          if (sc.theme === 'dark') {
            record(label + ':continuous-dark-canvas',
              metrics.themeDark && (metrics.transparent || metrics.shellColor === metrics.rootColor) &&
              metrics.shellColor === 'rgb(14, 21, 27)',
              'shell=' + metrics.shellColor + ' route=' + metrics.rootColor + ' dark=' + metrics.themeDark)
          } else {
            record(label + ':continuous-light-canvas',
              !metrics.themeDark && (metrics.transparent || metrics.shellColor === metrics.rootColor) &&
              metrics.shellColor === 'rgb(247, 246, 242)',
              'shell=' + metrics.shellColor + ' route=' + metrics.rootColor + ' dark=' + metrics.themeDark)
          }

          if (sc.personal && metrics.personalPressed !== null) {
            record(label + ':pessoal-persisted', metrics.personalPressed === 'true', 'pressed=' + metrics.personalPressed)
          }

          if (route === '/home') {
            const header = page.locator('[data-home-header]')
            await header.waitFor({ timeout: 30000 })
            const g = await header.evaluate(el => {
              const rect = node => {
                if (!node) return null
                const r = node.getBoundingClientRect()
                return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, center: (r.top + r.bottom) / 2, width: r.width }
              }
              const host = rect(el)
              const greeting = rect(el.querySelector('[data-home-header-greeting]'))
              const actions = rect(el.querySelector('[data-home-header-actions]'))
              const context = rect(el.querySelector('[data-home-header-context]'))
              const month = rect(el.querySelector('[aria-label="Selecionar mês da Home"]'))
              const inHeader = r => r && r.left >= host.left - 2 && r.right <= host.right + 2
              return {
                aligned: greeting && actions ? Math.abs(greeting.center - actions.center) <= 2 : false,
                contained: Boolean(greeting && actions && month) && [greeting, actions, month].every(inHeader) && (!context || inHeader(context)),
                separated: Boolean(actions && month) && month.top >= actions.bottom - 2 && (!context || context.right <= month.left + 2 || context.bottom <= month.top + 2),
                host, greeting, actions, context, month,
              }
            })
            record(label + ':home-header-alignment', g.aligned && g.contained && g.separated, JSON.stringify(g))
          }

          await shoot(page, 'candidate-matrix-' + sc.name + '-' + slug)
        } catch (error) {
          record(label, false, error.stack?.slice(0, 600) || String(error))
          try { await shoot(page, 'candidate-matrix-' + sc.name + '-' + slug + '-error') } catch {}
        }
      }
    } finally {
      await context.close()
    }
  }
}

async function auditPopulatedCommercial(browser, port) {
  const owner = '00000000-0000-4000-8000-000000000001'
  const orgId = '00000000-0000-4000-8000-000000000010'
  const storeId = '00000000-0000-4000-8000-000000000020'
  const orgs = [{ id: orgId, owner_id: owner, name: 'Organização Sintética', legal_name: 'Organização Sintética LTDA', tax_id: '11222333000181' }]
  const stores = [
    { id: storeId, owner_id: owner, organization_id: orgId, name: 'Loja Centro Sintética', acronym: 'LCS', logo_url: null, active: true },
    { id: '00000000-0000-4000-8000-000000000021', owner_id: owner, organization_id: orgId, name: 'Loja Bairro Sintética', acronym: 'LBS', logo_url: null, active: true },
  ]
  const platforms = [
    { id: '00000000-0000-4000-8000-000000000030', owner_id: owner, store_id: storeId, display_name: 'iFood', provider_key: 'ifood', mode: 'manual', external_merchant_ref: 'LAB-IFOOD-01' },
    { id: '00000000-0000-4000-8000-000000000031', owner_id: owner, store_id: storeId, display_name: 'WhatsApp', provider_key: 'whatsapp', mode: 'manual', external_merchant_ref: 'LAB-WA-01' },
  ]
  for (const [label, viewport, isMobile, hasTouch, routes] of [
    ['390', { width: 390, height: 844 }, true, true, ['/commercial', '/commercial/mei']],
    ['desktop', { width: 1280, height: 800 }, false, false, ['/commercial']],
  ]) {
    const context = await browser.newContext({ viewport, isMobile, hasTouch, deviceScaleFactor: 1, colorScheme: 'dark', reducedMotion: 'reduce' })
    await context.addInitScript(({ owner, orgId }) => {
      // Synthetic account explicitly chooses visible values for the populated visual audit.
      const privacyOwner='00000000-0000-4000-8000-000000000001'
      if (!localStorage.getItem('dfl_user_settings_core_'+privacyOwner)) {
        localStorage.setItem('dfl_user_settings_core_'+privacyOwner,JSON.stringify({theme:'dark',app_mode:'full',updated_at:'2026-01-01T00:00:00Z'}))
        localStorage.setItem('dfl_user_preferences_'+privacyOwner,JSON.stringify({...JSON.parse(localStorage.getItem('dfl_user_preferences_'+privacyOwner)||'{}'),hide_overview_values:false}))
      }

      localStorage.setItem('theme', 'dark')
      localStorage.setItem('dfl_app_mode', 'full')
      localStorage.setItem('dfl_active_context', 'dfl')
      const key = 'dfl_user_preferences_' + owner
      const prefs = JSON.parse(localStorage.getItem(key) || '{}')
      prefs.commercial_tax_profiles = { [orgId]: { regime: 'mei', startCompetence: '2026-01' } }
      localStorage.setItem(key, JSON.stringify(prefs))
      document.documentElement?.classList.add('dark')
    }, { owner, orgId })
    const page = await context.newPage()
    page.setDefaultTimeout(22000)
    await page.route('**/*', route => {
      const u = new URL(route.request().url())
      if (u.hostname === 'supabase.invalid' && route.request().method() === 'GET') {
        if (u.pathname.endsWith('/dfl_commercial_organizations')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(orgs) })
        if (u.pathname.endsWith('/dfl_commercial_stores')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stores) })
        if (u.pathname.endsWith('/dfl_commercial_platforms')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(platforms) })
      }
      if (u.protocol === 'https:' && u.hostname !== '127.0.0.1') return route.abort('blockedbyclient')
      return route.continue()
    })
    try {
      for (const route of routes) {
        await go(page, port, route)
        if (route === '/commercial') {
          await page.getByRole('heading', { name: 'Organização Sintética' }).waitFor({ timeout: 30000 })
          const stats = await page.getByRole('region', { name: 'Resumo da estrutura comercial' }).innerText()
          record('candidate:av05:commercial-populated:' + label, stats.includes('1') && stats.includes('2'), stats.replace(/\s+/g, ' '))
          await shoot(page, 'candidate-av05-commercial-populated-' + label)
        } else {
          await page.getByText('Organização Sintética', { exact: false }).first().waitFor({ timeout: 30000 })
          record('candidate:av05:mei-populated:' + label, true, 'MEI profile rendered')
          await shoot(page, 'candidate-av05-mei-populated-' + label)
        }
      }
    } catch (err) {
      record('candidate:av05:' + label, false, err.stack?.slice(0, 500) || String(err))
    } finally {
      await context.close()
    }
  }
}

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
let state = null
try {
  run('git', ['worktree', 'add', '--detach', base, 'origin/main'])
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(base, 'node_modules'), 'dir')
  patchAuth(base)
  state = startDev(base, 3100, 'baseline')
  await ready(3100)
  await runVisual(browser, { version: 'baseline', port: 3100, assertCandidate: false })
  stopDev(state); state = null
  await new Promise(resolve => setTimeout(resolve, 900))
  patchAuth(root)
  state = startDev(root, 3101, 'candidate')
  await ready(3101)
  await auditR15Terminal(browser, 3101, record, out)
  await runVisual(browser, { version: 'candidate', port: 3101, assertCandidate: true })
  await runComplementaryMatrix(browser, 3101)
  await auditPopulatedCommercial(browser, 3101)
} catch (err) {
  record('fatal-lab', false, err.stack || String(err))
} finally {
  stopDev(state)
  await browser.close()
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({
    baseline: process.env.GITHUB_BASE_REF, candidate: process.env.GITHUB_SHA,
    pass: failures.length === 0, results, failures,
    note: 'Browser lab only. Chromium keyboard viewport simulation, NOT Android physical keyboard or IME.'
  }, null, 2))
  console.log('VISUAL_LAB_FINAL ' + JSON.stringify({
    checks: results.length, failures: failures.length,
    sample: failures.slice(0, 10)
  }))
}
if (failures.length > 0) process.exitCode = 1
