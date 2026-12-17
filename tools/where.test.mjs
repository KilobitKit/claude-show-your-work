// The session-start search in hooks/setup.ts, run as the plugin runs it, with
// a PATH holding only stub browsers, so the result doesn't depend on what this
// machine has installed.
// Run with: node --test tools/
import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const source = readFileSync(join(import.meta.dirname, '..', 'hooks', 'setup.ts'), 'utf8')
const WHERE = /const where = '(.*)'\n/.exec(source)[1].replace(/\\'/g, "'")

function search(names) {
  const bin = mkdtempSync(join(tmpdir(), 'where-'))
  for (const name of names) writeFileSync(join(bin, name), '#!/bin/sh\n', { mode: 0o755 })
  const out = spawnSync('/bin/sh', ['-c', WHERE], { encoding: 'utf8', env: { PATH: bin, HOME: bin } }).stdout
  const found = key => out.split('\n').find(l => l.startsWith(`${key}=`))?.slice(key.length + 1) ?? ''
  return { bin, zen: found('zn'), firefox: found('fx') }
}

test('Zen Twilight is found by its own command name', () => {
  const r = search(['zen-browser-twilight'])
  assert.equal(r.zen, join(r.bin, 'zen-browser-twilight'))
})

test('a release Zen is preferred over Twilight when both are installed', () => {
  const r = search(['zen-browser', 'zen-browser-twilight'])
  assert.equal(r.zen, join(r.bin, 'zen-browser'))
})

test('Firefox and Zen are found on the PATH', () => {
  const r = search(['firefox', 'zen'])
  assert.equal(r.firefox, join(r.bin, 'firefox'))
  assert.equal(r.zen, join(r.bin, 'zen'))
})
