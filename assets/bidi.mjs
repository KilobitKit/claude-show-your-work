#!/usr/bin/env node
// Prints a page to PDF, or screenshots it, through a Firefox-family browser
// (Firefox, Zen) over WebDriver BiDi. Firefox has no --print-to-pdf or
// --dump-dom, so this stands in for Chrome's one-shot command and keeps its
// contract: the file is written, the rendered DOM goes to stdout, exit 0; any
// failure or timeout exits 1 with the reason on stderr. The browser runs
// headless on a throwaway profile that is removed afterwards, and is killed
// with its whole process group whatever happens.
//
//   node bidi.mjs <print|shot> <browser> <pageUrl> <outFile> <profileDir> [timeoutMs]
//
// Needs Node 22 or later (the global WebSocket).
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const listeningUrl = text => /WebDriver BiDi listening on (ws:\/\/\S+)/.exec(text)?.[1]

export const launchArgv = (browser, profile) => [
  browser, '--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', '0',
]

// Windows has no process groups: taskkill ends the browser's whole tree.
// Elsewhere the browser leads its own group (it is spawned detached).
export const killArgv = (platform, pid) =>
  platform === 'win32' ? ['taskkill', '/pid', String(pid), '/T', '/F'] : undefined

// Quiet start: no first-run pages, update checks or telemetry in the
// throwaway profile.
const PREFS = [
  ['browser.shell.checkDefaultBrowser', false],
  ['browser.startup.homepage_override.mstone', 'ignore'],
  ['browser.startup.page', 0],
  ['startup.homepage_welcome_url', 'about:blank'],
  ['datareporting.policy.dataSubmissionEnabled', false],
  ['toolkit.telemetry.reportingpolicy.firstRun', false],
  ['app.update.disabledForTesting', true],
  ['browser.aboutwelcome.enabled', false],
]

// Letter, as Chrome's --print-to-pdf; the page's own CSS sets the margins.
const LETTER = { width: 21.59, height: 27.94 }

async function main([mode, browser, url, out, profile, timeoutArg]) {
  if (!['print', 'shot'].includes(mode) || !browser || !url || !out || !profile) {
    throw new Error('usage: bidi.mjs <print|shot> <browser> <pageUrl> <outFile> <profileDir> [timeoutMs]')
  }
  if (typeof WebSocket !== 'function') throw new Error('Node 22 or later is needed (no WebSocket)')
  const timeoutMs = Number(timeoutArg) || 20000
  mkdirSync(profile, { recursive: true })
  writeFileSync(join(profile, 'user.js'), PREFS.map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'))

  const [cmd, ...args] = launchArgv(browser, profile)
  const child = spawn(cmd, args, { detached: true, stdio: ['ignore', 'ignore', 'pipe'] })
  let socket
  const cleanup = () => {
    try { socket?.close() } catch {}
    const kill = killArgv(process.platform, child.pid)
    try { if (kill) spawnSync(kill[0], kill.slice(1), { stdio: 'ignore' }); else process.kill(-child.pid, 'SIGKILL') } catch {}
    try { rmSync(profile, { recursive: true, force: true }) } catch {}
  }
  // Stopped from outside (Claude Code quitting, or the caller's timeout coming
  // first): the browser is in a group of its own and would outlive us.
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => { cleanup(); process.exit(1) })
  let timer
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs} ms`)), timeoutMs) })
  try {
    const dom = await Promise.race([deadline, drive(child, mode, url, out, s => { socket = s })])
    process.stdout.write(dom)
  } finally {
    clearTimeout(timer)
    cleanup()
    // The browser's exit can take a moment to release the profile's files.
    await new Promise(r => setTimeout(r, 100))
    try { rmSync(profile, { recursive: true, force: true }) } catch {}
  }
}

async function drive(child, mode, url, out, keep) {
  const address = await new Promise((resolve, reject) => {
    let seen = ''
    child.on('error', reject)
    child.on('exit', code => reject(new Error(`the browser exited (${code}) before remote control started: ${seen.trim().slice(-300)}`)))
    child.stderr.on('data', d => {
      seen += d
      const found = listeningUrl(seen)
      if (found) resolve(found)
    })
  })
  const socket = new WebSocket(`${address}/session`)
  keep(socket)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error(`could not connect to ${address}`)) })
  let next = 0
  const waiting = new Map()
  socket.onmessage = event => {
    const message = JSON.parse(event.data)
    const pending = waiting.get(message.id)
    if (!pending) return
    waiting.delete(message.id)
    if (message.type === 'error') pending.reject(new Error(`${message.error}: ${message.message}`))
    else pending.resolve(message.result)
  }
  const send = (method, params) => new Promise((resolve, reject) => {
    const id = ++next
    waiting.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (context, expression) =>
    (await send('script.evaluate', { expression, target: { context }, awaitPromise: false })).result?.value

  await send('session.new', { capabilities: {} })
  const { contexts } = await send('browsingContext.getTree', {})
  const context = contexts[0].context
  if (mode === 'shot') await send('browsingContext.setViewport', { context, viewport: { width: 1280, height: 800 }, devicePixelRatio: 1 })
  await send('browsingContext.navigate', { context, url, wait: 'complete' })

  if (mode === 'print') {
    // The page marks itself ready (or errored) once Mermaid has drawn.
    while (!(await evaluate(context, "document.documentElement.getAttribute('data-syw-document')"))) {
      await new Promise(r => setTimeout(r, 100))
    }
    const { data } = await send('browsingContext.print', {
      context, background: true, shrinkToFit: false, page: LETTER, margin: { top: 0, bottom: 0, left: 0, right: 0 },
    })
    writeFileSync(out, Buffer.from(data, 'base64'))
  } else {
    // As Chrome's --virtual-time-budget=1000: a second for late layout.
    await new Promise(r => setTimeout(r, 1000))
    const { data } = await send('browsingContext.captureScreenshot', { context })
    writeFileSync(out, Buffer.from(data, 'base64'))
  }
  return await evaluate(context, 'document.documentElement.outerHTML')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    () => process.exit(0),
    error => { process.stderr.write(`${error.message}\n`); process.exit(1) },
  )
}
