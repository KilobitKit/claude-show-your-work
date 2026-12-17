import { expect, test } from 'claude-code/testing'
import { state } from '../hooks/state'
import { bidiArgv, browserOpenArgv, hasBrowser, installedBrowsers, pickBrowser, usableNode } from '../hooks/browser'

function found(o: { chrome?: boolean; firefox?: boolean; zen?: boolean; node?: boolean }) {
  state.chrome = o.chrome ? '/usr/bin/chromium' : ''
  state.firefox = o.firefox ? '/usr/bin/firefox' : ''
  state.zen = o.zen ? '/usr/bin/zen-browser' : ''
  state.node = o.node ? '/usr/bin/node' : ''
}

test('Auto keeps Chromium when it is there, whatever else is installed', () => {
  found({ chrome: true, firefox: true, zen: true, node: true })
  expect(pickBrowser('auto')).toStrictEqual({ kind: 'chromium', path: '/usr/bin/chromium' })
})

test('Auto without Chromium takes Zen, then Firefox', () => {
  found({ firefox: true, zen: true, node: true })
  expect(pickBrowser('auto')).toStrictEqual({ kind: 'zen', path: '/usr/bin/zen-browser' })
  found({ firefox: true, node: true })
  expect(pickBrowser('auto')).toStrictEqual({ kind: 'firefox', path: '/usr/bin/firefox' })
})

test('a chosen browser is used when it is installed', () => {
  found({ chrome: true, firefox: true, zen: true, node: true })
  expect(pickBrowser('firefox')).toStrictEqual({ kind: 'firefox', path: '/usr/bin/firefox' })
  expect(pickBrowser('zen')).toStrictEqual({ kind: 'zen', path: '/usr/bin/zen-browser' })
  expect(pickBrowser('chromium')).toStrictEqual({ kind: 'chromium', path: '/usr/bin/chromium' })
})

test('a chosen browser that is gone behaves as Auto', () => {
  found({ chrome: true, firefox: true, node: true })
  expect(pickBrowser('zen')).toStrictEqual({ kind: 'chromium', path: '/usr/bin/chromium' })
  found({ firefox: true, node: true })
  expect(pickBrowser('chromium')).toStrictEqual({ kind: 'firefox', path: '/usr/bin/firefox' })
})

test('Firefox and Zen need Node: without it they are not offered or picked', () => {
  found({ firefox: true, zen: true })
  expect(pickBrowser('auto')).toBe(undefined)
  expect(pickBrowser('firefox')).toBe(undefined)
  expect(installedBrowsers()).toStrictEqual([])
  found({ chrome: true, firefox: true, zen: true })
  expect(installedBrowsers()).toStrictEqual(['chromium'])
  expect(pickBrowser('zen')).toStrictEqual({ kind: 'chromium', path: '/usr/bin/chromium' })
})

test('every installed browser is offered, in the Auto order', () => {
  found({ chrome: true, firefox: true, zen: true, node: true })
  expect(installedBrowsers()).toStrictEqual(['chromium', 'zen', 'firefox'])
})

test('nothing installed: no browser', () => {
  found({ node: true })
  expect(pickBrowser('auto')).toBe(undefined)
  expect(installedBrowsers()).toStrictEqual([])
})

test('Firefox and Zen print and screenshot through the plugin\'s BiDi helper, with a throwaway profile', () => {
  found({ zen: true, node: true })
  const zen = { kind: 'zen' as const, path: '/usr/bin/zen-browser' }
  expect(bidiArgv(zen, 'print', '/tmp/a b/#1 50%.html', '/tmp/out.pdf', '/plugin', 28000)).toStrictEqual(
    ['/usr/bin/node', '/plugin/assets/bidi.mjs', 'print', '/usr/bin/zen-browser', 'file:///tmp/a%20b/%231%2050%25.html', '/tmp/out.pdf', '/tmp/out.pdf.profile', '28000'])
  expect(bidiArgv(zen, 'shot', '/tmp/p.html', '/tmp/p.png', '/plugin', 18000)[2]).toBe('shot')
})

test('Open with Firefox or Zen uses the person\'s own browser, Zen through its own link routing', () => {
  state.isMac = false
  expect(browserOpenArgv({ kind: 'firefox', path: '/usr/bin/firefox' }, '/tmp/a b.html')).toStrictEqual(['/usr/bin/firefox', '--new-window', 'file:///tmp/a%20b.html'])
  // Zen gets the page as a link from another app, so its own routing applies:
  // Little Zen when "Links from other apps open in Little Zen" is on.
  expect(browserOpenArgv({ kind: 'zen', path: '/usr/bin/zen-browser' }, '/tmp/a b.html')).toStrictEqual(['/usr/bin/zen-browser', 'file:///tmp/a%20b.html'])
  state.isMac = true
  expect(browserOpenArgv({ kind: 'zen', path: '/Applications/Zen.app/Contents/MacOS/zen' }, '/tmp/x.html')).toStrictEqual(['open', '-a', '/Applications/Zen.app', '/tmp/x.html'])
  expect(browserOpenArgv({ kind: 'firefox', path: '/opt/homebrew/bin/firefox' }, '/tmp/x.html')).toBe(undefined)
  state.isMac = false
})

test('HTML pages are offered whenever any browser can render them', () => {
  found({ zen: true, node: true })
  expect(hasBrowser()).toBe(true)
  found({ zen: true })
  expect(hasBrowser()).toBe(false)
})

test('Node older than 22 counts as no Node: the helper needs its WebSocket', () => {
  expect(usableNode('/usr/bin/node', 'v18.19.1')).toBe('')
  expect(usableNode('/usr/bin/node', 'v20.11.0')).toBe('')
  expect(usableNode('/usr/bin/node', 'v22.0.0')).toBe('/usr/bin/node')
  expect(usableNode('/usr/bin/node', 'v26.12.1')).toBe('/usr/bin/node')
  expect(usableNode('/usr/bin/node', '')).toBe('')
  expect(usableNode('', 'v22.1.0')).toBe('')
})

test('a snap Firefox or Zen is not offered: its private /tmp hides the plugin\'s pages', () => {
  found({ node: true })
  state.firefox = '/snap/bin/firefox'
  expect(installedBrowsers()).toStrictEqual([])
  expect(pickBrowser('firefox')).toBe(undefined)
  state.firefox = ''
})
