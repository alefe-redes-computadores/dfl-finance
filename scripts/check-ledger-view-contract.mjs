import fs from 'node:fs'
import ts from 'typescript'
import assert from 'node:assert/strict'

const source = fs.readFileSync('src/lib/ledgerMovementView.ts', 'utf8')
const transpiled = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2019}}).outputText
const {groupLedgerMovements} = await import('data:text/javascript;base64,' + Buffer.from(transpiled).toString('base64'))

export function checksLedgerMovementView(screen) {
  assert.match(screen, /groupLedgerMovements\(filtered\)/)
  const home = fs.readFileSync('src/app/(app)/home/page.tsx','utf8')
  assert.match(home, /groupLedgerMovements\(monthTransactions\)/)
  const incoming = {id:'a',type:'transfer',transfer_group_id:'pair',transfer_direction:'in'}
  const outgoing = {id:'b',type:'transfer',transfer_group_id:'pair',transfer_direction:'out'}
  const expense = {id:'c',type:'expense'}
  const original = [incoming,outgoing,expense]
  const view = groupLedgerMovements(original)
  assert.deepEqual(view.map(item=>item.row.id), ['b','c'])
  assert.deepEqual(view[0].legs, [incoming,outgoing])
  assert.deepEqual(groupLedgerMovements([incoming]).map(item=>item.row.id), ['a'])
  assert.equal(original.length,3)
  return true
}
