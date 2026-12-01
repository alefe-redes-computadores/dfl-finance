// R472 — last row reachability and nav clearance contract.
// Structural safety gate complements real Chromium geometry assertions.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
const read = p => fs.readFileSync(p, 'utf8')
const shell = read('src/app/(app)/layout.tsx')
const css = read('src/app/globals.css')
const bottom = read('src/components/BottomNav.tsx')
const visibility = read('src/hooks/useBottomNavVisible.ts')
const visual = read('scripts/r468-visual-lab.mjs')
let count = 0
const check = (label, condition) => { assert.ok(condition, 'R472: ' + label); count++ }
for (const p of ['src/app/(app)/layout.tsx','src/components/BottomNav.tsx']) {
  const parsed = ts.createSourceFile(p,read(p),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
  check('TSX parses ' + p, parsed.parseDiagnostics.length === 0)
}
check('One scrollable host, no replacement of native viewport authority',
  shell.includes('app-page flex h-[100dvh] flex-col overflow-y-auto overscroll-y-contain') &&
  shell.includes("WebkitOverflowScrolling: 'touch'") &&
  shell.includes("touchAction: 'pan-y'"))
check('Route is a real flexible scroll child, no forced min-height:100%',
  shell.includes('page-transition flex w-full flex-1 shrink-0 flex-col') &&
  !shell.includes('page-transition flex min-h-full'))
const start = shell.indexOf('<div className="page-transition flex w-full flex-1 shrink-0 flex-col">')
const clearance = shell.indexOf('data-r472-nav-clearance')
const fixedNav = shell.indexOf('<BottomNav />')
check('Single clearance follows rendered route and precedes fixed navbar',
  start > 0 && clearance > start && fixedNav > clearance &&
  (shell.match(/data-r472-nav-clearance/g) || []).length === 1)
check('Clearance is not used when bottom nav is hidden',
  shell.includes('{bottomNavVisible && (') &&
  visibility.includes("'/transactions/new'") &&
  visibility.includes("'/transactions/edit'"))
check('Actual trailing spacer is inert and cannot swallow touches',
  shell.includes('aria-hidden="true"') &&
  shell.includes('pointer-events-none w-full shrink-0') &&
  shell.includes("height: 'calc(68px + var(--safe-area-bottom) + 12px)'"))
check('No flex-host padding that may disappear at scroll end in Android WebView',
  !shell.includes('paddingBottom:') &&
  !shell.includes('paddingBottom:\n') &&
  !shell.includes('min-h-full'))
check('Nav height matches spacer base and safe-area dynamically',
  css.includes('height: calc(68px + var(--safe-area-bottom))') &&
  css.includes('padding-bottom: var(--safe-area-bottom)') &&
  bottom.includes('className="app-nav-shell"'))
check('Compact root padding rule remains scoped, internal forms untouched',
  css.includes('.app-page > .page-transition > :where(') &&
  css.includes('padding-bottom: max(1.25rem, var(--safe-area-bottom))') &&
  !css.includes('.app-page * { padding-bottom'))
check('Native status-bar top safe area still owns viewport height',
  css.includes("html[data-native-shell='true'] .app-page") &&
  css.includes('height: calc(100dvh - max(var(--safe-area-top), 24px))'))
check('Lab asserts real last-row geometry and scroll end',
  visual.includes('async function auditR472LastRow(') &&
  visual.includes('markerBottom <= item.navTop - 8') &&
  visual.includes('item.residualScroll <= 3') &&
  visual.includes('auditR472LastRow(page, route, suffix)'))
check('Lab final-row probe remains outside React reconciliation and skips nav-hidden Search',
  visual.includes('shell.insertBefore(marker, clearance)') &&
  !visual.includes('root.appendChild(marker)') &&
  visual.includes("['/home', '/transactions', '/analysis', '/more'].includes(route)") &&
  visual.includes("candidate:r472:search-without-nav:"))
check('Lab handles lazy charts without accepting an unreachable last item',
  visual.includes('layoutSettlingAttempts < 16') &&
  visual.includes('settledAtEndFrames < 3') &&
  visual.includes('item.residualScroll <= 3') &&
  visual.includes('item.markerBottom <= item.navTop - 8'))
check('Lab checks both normal and native gesture safe-area with full font matrix',
  visual.includes('for (const inset of [0, 24])') &&
  visual.includes('390, 844, 1.25') &&
  visual.includes("'candidate:r472:final-item:'"))
check('No mutation to finance or sync domain',
  !shell.includes('dfl_commercial_allocate(') &&
  !shell.includes('supabase.from(') &&
  !shell.includes('syncEngine'))
console.log('R472 LAST ROW SAFETY: ' + count + ' strict contracts PASS')
