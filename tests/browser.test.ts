import { expect, test } from 'claude-code/testing'
import { state } from '../hooks/state'
import { installedBrowsers, pickBrowser } from '../hooks/browser'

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
