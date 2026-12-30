const fs = require('fs'), vm = require('vm'), assert = require('assert/strict')
let pwa
const sandbox = { process: { env: { NODE_ENV: 'production' } }, module: { exports: {} }, require: name => {
  assert.equal(name, 'next-pwa')
  return options => { pwa = options; return config => config }
}, self: { location: { origin: 'https://dfl-finance.vercel.app' } } }
sandbox.require.resolve = name => {
  assert.equal(name, 'next-pwa/register.js')
  return '/lab/next-pwa/register.js'
}
vm.runInNewContext(fs.readFileSync('next.config.js', 'utf8'), sandbox)
const rule = pwa.runtimeCaching.find(r => r.options.cacheName === 'others')
assert.ok(rule, 'HTML navigation must read the frontend navigation cache')
const matches = (path, overrides = {}) => rule.urlPattern({url: new URL(path, sandbox.self.location.origin), request: {mode: 'navigate', destination: 'document', headers: new Headers(), ...overrides}})
assert.equal(matches('/home'), true)
assert.equal(matches('/transactions'), true)
assert.equal(matches('/api/private'), false)
assert.equal(matches('/auth/callback'), false)
assert.equal(matches('https://example.com/home'), false)
assert.equal(matches('/home?_rsc=abc'), false)
assert.equal(matches('/home', { headers: new Headers({ RSC: '1' }) }), false)
assert.equal(matches('/home', { mode: 'cors', destination: '' }), false)
assert.equal(rule.handler, 'NetworkFirst')
assert.equal(pwa.cacheOnFrontEndNav, true)
assert.equal(pwa.reloadOnOnline, false)
assert.ok(pwa.buildExcludes.some(rule => rule.test('app-build-manifest.json')), 'Build-only manifest must not poison SW installation')
assert.ok(!pwa.buildExcludes.some(rule => rule.test('static/chunks/main-app.js')), 'Keep actual browser assets in precache')
assert.ok(fs.readFileSync('src/app/page.tsx', 'utf8').includes("window.location.replace('/home')"))
async function verifyAppRouterRegistration() {
  const original = { 'main.js': [], 'main-app': ['next/app-next.js'] }
  const configured = sandbox.module.exports.webpack({resolve:{},entry:async()=>original},{isServer:false})
  const entries=await configured.entry()
  assert.equal(entries['main-app'][0], '/lab/next-pwa/register.js', 'The served App Router bundle must register its worker')
  assert.equal(entries['main-app'].filter(x=>x==='/lab/next-pwa/register.js').length,1)
  await configured.entry()
  assert.equal(entries['main-app'].filter(x=>x==='/lab/next-pwa/register.js').length,1)
  console.log('OFFLINE: HTML cache conectado; API/Auth/RSC isolados; App Router registra worker exatamente uma vez.')
}
verifyAppRouterRegistration().catch(error=>{console.error(error);process.exitCode=1})
