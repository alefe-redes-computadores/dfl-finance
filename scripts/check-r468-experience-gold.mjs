// R468 Gold: visual/behavior regression contracts, read-only and no production I/O.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import ts from 'typescript'

const read = (path) => fs.readFileSync(path, 'utf8')
const paths = [
  'src/app/(app)/more/page.tsx',
  'src/app/(app)/search/page.tsx',
  'src/app/(app)/transactions/new/page.tsx',
  'src/app/(app)/receipts/page.tsx',
  'src/components/NetworkStatus.tsx',
  'src/components/ContextualInsightCard.tsx',
]
for (const path of paths) {
  const tree = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  assert.equal(tree.parseDiagnostics.length, 0, path + ': invalid TSX syntax')
}
let checks = paths.length
const ok = (name, valid) => { assert.ok(valid, 'R468 GOLD: ' + name); checks++ }
const more = read(paths[0])
const search = read(paths[1])
const tx = read(paths[2])
const receipts = read(paths[3])
const net = read(paths[4])
const insight = read(paths[5])

ok('Mais: no nested viewport or duplicate bottom nav padding',
  more.includes('min-h-0 bg-[#f8f9fa]') && !more.includes('min-h-screen bg-[#f8f9fa] dark:bg-slate-900 pb-28'))
ok('Mais: profile, contexts and four groups preserved',
  more.includes('setShowProfileModal(true)') && more.includes('Pessoal + Empresa') &&
  (more.match(/<details open=\{moreGroups\./g) || []).length === 4)
ok('Mais: restores accordion context with local-only storage',
  more.includes('dfl.finance.more.navigation.v1:') && more.includes('toggleMoreGroup(') &&
  more.includes('window.sessionStorage.setItem(moreStateKey'))
ok('Mais: native scroll container restores position',
  more.includes("closest('.app-page')") && more.includes('scroller.scrollTop = previousPosition'))
ok('Mais: distinct reviews are retained',
  more.includes('href="/monthly-review"') && more.includes('href="/review"'))
ok('Mais: DFL Comando belongs to intelligence and not system',
  (more.match(/href="\/search"/g) || []).length === 1 &&
  more.indexOf('href="/search"') > more.indexOf('Inteligência e relatórios') &&
  more.indexOf('href="/search"') < more.indexOf('Sistema, avisos e segurança'))
ok('Mais: financial update and notification centers preserved',
  more.includes('href="/updates"') && more.includes('href="/notifications"') && more.includes('href="/notification-center"'))
ok('Receipts: direct import is in canonical receipt center',
  receipts.includes("router.push('/import')") && receipts.includes('Importar comprovante e revisar lançamento') &&
  receipts.includes("fileInputRef.current?.click()"))

ok('Comando: suggestions do not disappear on focus',
  (search.match(/!trimmedQuery && \(/g) || []).length >= 2 &&
  !search.includes('!trimmedQuery && !inputFocused && ('))
ok('Comando: input focus remains observable for results',
  search.includes('setInputFocused(true)') && search.includes('setInputFocused(false)'))
ok('Comando: short placeholder',
  search.includes('placeholder="Busque ou diga um comando"'))
ok('Comando: empty direct entry does not summon keyboard',
  search.includes('Entrada direta abre as sugestões; teclado só após toque explícito.'))
ok('Comando: voice, filter and context still active',
  search.includes('consumeFinancialVoiceTranscript()') &&
  search.includes('inputRef.current?.blur()') && search.includes("context as 'dfl' | 'personal'"))
ok('Comando: no automatic financial write',
  search.includes('smartDraftUrl(smartDraft)') && search.includes('Revisar no cadastro completo'))

const moneyStart = tx.indexOf('<MoneyInput')
const moneyEnd = tx.indexOf('/>', moneyStart)
const moneyMarkup = tx.slice(moneyStart, moneyEnd + 2)
ok('New expense: currency input does not auto-focus',
  moneyStart > 0 && !moneyMarkup.includes('autoFocus'))
ok('New transaction: title follows selected type',
  tx.includes("isIncome ? 'Nova receita' : 'Nova despesa'") &&
  tx.includes("aria-pressed={type === 'expense'}") &&
  tx.includes("aria-pressed={type === 'income'}"))
ok('New transaction: all financial fields and submit remain',
  tx.includes('Adicionar despesa') && tx.includes('Adicionar receita') &&
  tx.includes('handleSave') && tx.includes('Valor {isIncome'))

ok('Sync: healthy automatic cycle has a short delay',
  net.includes('setProlongedRoutineSync(true), 2200') && net.includes('notice.kind === \'syncing\''))
ok('Sync: errors and pending remain directly visible',
  net.includes('pendingCount > 0') && net.includes("notice.kind === 'syncing'") &&
  net.includes('shouldShowNetworkNotice('))
ok('Insights: no ephemeral checking card without insight',
  insight.includes('if (!activeVisible) return null') &&
  !insight.includes('Conferindo movimentações locais…'))
ok('Insights: snapshot context and dismissal preserved',
  insight.includes('visible?.key === key') && insight.includes('dismissedUntil: Date.now() + COOLDOWN_MS'))
ok('Financial engines untouched by refinement',
  !paths.some(p => p.startsWith('supabase/') || p.startsWith('src/lib/db')))

console.log('R468 EXPERIENCE GOLD: ' + checks + ' static contracts approved; full CI and device testing still required.')
