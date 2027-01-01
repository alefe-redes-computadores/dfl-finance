// R470 global viewport/scrolling contract. No production resources or financial data.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
import postcss from 'postcss'

const read = path => fs.readFileSync(path, 'utf8')
const layout = read('src/app/(app)/layout.tsx')
const css = read('src/app/globals.css')
const home = read('src/app/(app)/home/page.tsx')
const search = read('src/app/(app)/search/page.tsx')
const nav = read('src/hooks/useBottomNavVisible.ts')
const bottom = read('src/components/BottomNav.tsx')
const root = read('src/app/layout.tsx')
let approved = 0
function verify(label, condition) {
  assert.ok(condition, 'R470: ' + label)
  approved++
}

for(const path of ['src/app/(app)/layout.tsx','src/app/(app)/home/page.tsx','src/app/(app)/search/page.tsx']) {
  const tree=ts.createSourceFile(path,read(path),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
  verify('TSX syntax ' + path, tree.parseDiagnostics.length === 0)
}
verify('PostCSS parses all CSS rules', postcss.parse(css, { from: 'src/app/globals.css' }).nodes.length > 0)
verify('Viewport single scroll authority', layout.includes('app-page flex h-[100dvh] flex-col overflow-y-auto'))
verify('Transition fills short route pages without trapping long lists',
  layout.includes('page-transition flex w-full flex-1 shrink-0 flex-col'))
verify('Nav clearance is a tangible final scroll item, not flex-container padding',
  layout.includes('data-r472-nav-clearance') &&
  layout.includes("height: 'calc(68px + var(--safe-area-bottom) + 12px)'") &&
  !layout.includes('paddingBottom:'))
verify('Nav and content share one visibility hook',layout.includes('const bottomNavVisible = useBottomNavVisible()') && bottom.includes('const isVisible = useBottomNavVisible()'))
verify('Native top safe area retained',css.includes("html[data-native-shell='true'] .app-page") && css.includes("height: calc(100dvh - max(var(--safe-area-top), 24px))"))
verify('Global selector limits changes to direct route root',css.includes('.app-page > .page-transition > :only-child') && css.includes('.app-page > .page-transition > :where('))
verify('Remove duplicate root min-screen only',css.includes('[class~="min-h-screen"]') && css.includes('[class~="min-h-[100dvh]"]') && css.includes('min-height: 0;'))
verify('Remove duplicate 7rem home reserved space',css.includes('[class~="pb-[calc(7rem+env(safe-area-inset-bottom))]"]'))
verify('Normalize legacy 28 and 32 root paddings',css.includes('[class~="pb-28"]') && css.includes('[class~="pb-32"]') && css.includes('padding-bottom: max(1.25rem, var(--safe-area-bottom))'))
verify('No nested modal or sticky CTA override',css.includes('Only direct route roots are normalized') && !css.includes('.app-page * { padding-bottom'))
verify('Premium viewport matches nested slate-950',css.includes('.app-page:has(> .page-transition > .app-premium-page)') && css.includes('[class~="dark:bg-slate-950"]'))
const premiumRoutes = layout.match(/const premiumSurfaceRoutes = new Set\(\[([\s\S]*?)\]\)/)?.[1]
const explicitRoutes = [...(premiumRoutes || '').matchAll(/'([^']+)'/g)].map(match=>match[1])
const expectedPremiumRoutes=['/analysis','/budgets','/monthly-review','/search','/accounts','/cards','/data-safety','/intelligence-center/observations']
verify('Audited premium routes have exact scope, preserving editors/details',
  layout.includes('const premiumSurface = premiumSurfaceRoutes.has(pathname)') &&
  layout.includes("data-r470-surface={premiumSurface ? 'premium' : undefined}") &&
  explicitRoutes.length===expectedPremiumRoutes.length &&
  expectedPremiumRoutes.every(route=>explicitRoutes.includes(route)) &&
  css.includes('app-page[data-r470-surface="premium"]'))
for(const route of expectedPremiumRoutes){
  const source=read('src/app/(app)'+route+'/page.tsx')
  verify('Premium route has actual premium surface '+route,source.includes('dark:bg-[#0E151B]')||source.includes('dark:bg-slate-950')||source.includes('className="app-premium-page'))
}
verify('Premium dark shell and direct root are stable through hydration without touching nested components',
  css.includes('html.dark .app-page[data-r470-surface="premium"] > .page-transition > :where(main, div, section):not([data-finance-route-loading])') &&
  layout.includes("backgroundColor: premiumSurface ? 'var(--dfl-premium-route-surface)' : undefined") &&
  css.includes('background-color: var(--dfl-premium-route-surface);\n  transition-property: none;') &&
  css.includes('--dfl-premium-route-surface: #0E151B;') && css.includes('--dfl-premium-route-surface: #F7F6F2;'))
verify('App skin retains canonical dark graphite surface',root.includes('dark:bg-[#0E151B]') && search.includes('className="app-premium-page'))
verify('Search has a true flexible footer instead of a dead block below',
  search.includes('app-premium-page flex flex-col px-4 pb-5 pt-3') &&
  search.includes('mx-auto flex w-full max-w-2xl flex-1 flex-col') &&
  search.includes('mt-auto flex items-center justify-center gap-2 pt-8'))
verify('Home remains same structure',home.includes('HomeDecisionPulse') && home.includes('Personalizar início') && home.includes('renderSection(sectionId)'))
verify('All 4 main tabs preserved', ['/home','/transactions','/analysis','/more'].every(r=>nav.includes("'" + r + "'")))
verify('Keyboard-sensitive editor routes remain nav-free',nav.includes("'/transactions/new'") && nav.includes("'/transactions/edit'"))
verify('No financial engine modified in contract', ![layout,css].some(s=>s.includes('dfl_commercial_allocate(')))
const analysis = read('src/app/(app)/analysis/page.tsx')
verify('Analysis starts and loads on the same dark premium surface', analysis.includes('min-h-full bg-[#F7F6F2] dark:bg-[#0E151B]') && analysis.includes('space-y-5 animate-pulse bg-[#F7F6F2] px-4 pb-8 pt-2 dark:bg-[#0E151B]') && !layout.includes('overflow-y-auto overscroll-y-contain transition-colors'))

const routeLoading=read('src/app/(app)/loading.tsx')
verify('Shared route fallback inherits shell surface and never becomes another app-page', routeLoading.includes('data-finance-route-loading') && routeLoading.includes('bg-transparent') && !/className="[^"]*\bapp-page\b/.test(routeLoading))
console.log('R470 VIEWPORT CONTINUITY: ' + approved + ' strict contracts approved.')
