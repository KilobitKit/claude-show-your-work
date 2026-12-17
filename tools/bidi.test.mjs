// Tests for assets/bidi.mjs: printing and screenshots through Firefox-family
// browsers over WebDriver BiDi. The integration tests run against each browser
// found on PATH and are skipped where it isn't installed.
// Run with: node --test tools/
import { strict as assert } from 'node:assert'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { killArgv, launchArgv, listeningUrl } from '../assets/bidi.mjs'

const HELPER = join(import.meta.dirname, '..', 'assets', 'bidi.mjs')
const which = name => spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim()

test('the listening address is read from the browser\'s stderr', () => {
  assert.equal(listeningUrl('noise\nWebDriver BiDi listening on ws://127.0.0.1:41234\n'), 'ws://127.0.0.1:41234')
  assert.equal(listeningUrl('*** You are running in headless mode.\n'), undefined)
})

test('the browser runs headless on a throwaway profile, never attaching to an open one', () => {
  const argv = launchArgv('/bin/firefox', '/t/p')
  assert.equal(argv[0], '/bin/firefox')
  for (const flag of ['--headless', '--no-remote', '--profile', '/t/p', '--remote-debugging-port', '0']) assert.ok(argv.includes(flag), flag)
  assert.equal(argv[argv.indexOf('--profile') + 1], '/t/p')
})

test('on Windows the browser\'s whole tree is ended with taskkill; elsewhere its process group', () => {
  assert.deepEqual(killArgv('win32', 4321), ['taskkill', '/pid', '4321', '/T', '/F'])
  assert.equal(killArgv('linux', 4321), undefined)
  assert.equal(killArgv('darwin', 4321), undefined)
})

test('a helper that is itself stopped still ends its browser and removes the profile', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bidi-'))
  // A browser that never starts remote control and would run for 30 s.
  const stub = join(dir, 'stub-browser')
  writeFileSync(stub, '#!/bin/sh\nexec sleep 30\n', { mode: 0o755 })
  const profile = join(dir, 'stopped.profile')
  const child = spawn(process.execPath, [HELPER, 'print', stub, 'file:///x.html', join(dir, 'o.pdf'), profile], { stdio: 'ignore' })
  await new Promise(r => setTimeout(r, 700))
  const before = spawnSync('pgrep', ['-f', '--', `sleep 30`], { encoding: 'utf8' }).stdout.trim()
  assert.notEqual(before, '')
  child.kill('SIGTERM')
  const code = await new Promise(r => child.on('close', r))
  assert.notEqual(code, 0)
  await new Promise(r => setTimeout(r, 300))
  assert.equal(existsSync(profile), false)
  for (const pid of before.split('\n')) assert.throws(() => process.kill(Number(pid), 0))
})

// Runs the helper; resolves with its exit code, output, the time it took and
// the browser processes it started (read from the profile path in ps).
function run(args, timeoutMs = 60000) {
  return new Promise(resolve => {
    const started = Date.now()
    const child = spawn(process.execPath, [HELPER, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = '', stderr = ''
    child.stdout.on('data', d => { stdout += d })
    child.stderr.on('data', d => { stderr += d })
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs)
    child.on('close', code => { clearTimeout(timer); resolve({ code, stdout, stderr, ms: Date.now() - started }) })
  })
}
const leftover = profile => spawnSync('pgrep', ['-f', '--', profile], { encoding: 'utf8' }).stdout.trim()

function fixture(dir, readyAfterMs) {
  // A space and a # in the name: the URL must be percent-encoded by the caller.
  const page = join(dir, 'a page #1.html')
  const ready = readyAfterMs === undefined ? '' : `setTimeout(()=>document.documentElement.setAttribute('data-syw-document','ready'),${readyAfterMs})`
  writeFileSync(page, `<!doctype html><meta charset="utf-8"><title>t</title><body style="margin:0;background:#16181d;color:#eee"><h1>Hello</h1><script>${ready}</script>`)
  return pathToFileURL(page).href
}

for (const name of ['firefox', 'zen-browser', 'zen-browser-twilight']) {
  const browser = which(name)
  const skip = browser ? false : `${name} is not installed`

  test(`${name}: print waits for the page to be ready, writes a PDF and the rendered DOM`, { skip }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bidi-'))
    const pdf = join(dir, 'out.pdf'), profile = join(dir, 'out.pdf.profile')
    const r = await run(['print', browser, fixture(dir, 300), pdf, profile])
    assert.equal(r.code, 0, r.stderr)
    assert.equal(readFileSync(pdf).subarray(0, 4).toString(), '%PDF')
    assert.match(r.stdout, /data-syw-document="ready"/)
    assert.equal(existsSync(profile), false)
    assert.equal(leftover(profile), '')
  })

  test(`${name}: shot writes a 1280 by 800 PNG`, { skip }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bidi-'))
    const png = join(dir, 'out.png'), profile = join(dir, 'out.png.profile')
    const r = await run(['shot', browser, fixture(dir), png, profile])
    assert.equal(r.code, 0, r.stderr)
    const bytes = readFileSync(png)
    assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1280, 800])
    assert.equal(existsSync(profile), false)
  })

  test(`${name}: times out and cleans up when the page never becomes ready`, { skip }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bidi-'))
    const pdf = join(dir, 'out.pdf'), profile = join(dir, 'out.pdf.profile')
    const r = await run(['print', browser, fixture(dir), pdf, profile, '3000'])
    assert.equal(r.code, 1)
    assert.ok(r.ms < 6000, `took ${r.ms} ms`)
    assert.equal(existsSync(profile), false)
    assert.equal(leftover(profile), '')
  })
}
