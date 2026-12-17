import { expect, test } from 'claude-code/testing'
import { choices, settings, state } from '../hooks/state'
import { browserNote, browserOptions, loadSettings, recordChoice, themeOptions } from '../hooks/onboarding'

function storeOf(saved: Record<string, unknown>) {
  const data: Record<string, unknown> = { settings: saved }
  return { data, fake: { store: { get: (k: string) => Promise.resolve(data[k]), set: (k: string, v: unknown) => { data[k] = v; return Promise.resolve() } } } }
}
const reset = () => {
  Object.assign(settings, { stable_updates: true, usage_stats: true, standard_size: true })
  choices.browser = 'auto'
  choices.theme = 'dark'
}

test('settings saved by 1.2.1 load as Auto and Dark, keeping what was saved', async () => {
  reset()
  const s = storeOf({ usage_stats: true, stable_updates: true, standard_size: false })
  await loadSettings(s.fake as any)
  expect(choices.browser).toBe('auto')
  expect(choices.theme).toBe('dark')
  expect(settings.standard_size).toBe(false)
})

test('a saved browser loads back, and one this version doesn\'t know loads as Auto', async () => {
  reset()
  await loadSettings(storeOf({ browser: 'zen', dark_documents: false }).fake as any)
  expect(choices.browser).toBe('zen')
  expect(choices.theme).toBe('light')
  reset()
  await loadSettings(storeOf({ browser: 'opera' }).fake as any)
  expect(choices.browser).toBe('auto')
})

test('the Browser row offers Auto and only the installed browsers', () => {
  Object.assign(state, { chrome: '/bin/chromium', firefox: '', zen: '/bin/zen-browser', node: '/bin/node' })
  expect(browserOptions()).toStrictEqual(['auto', 'chromium', 'zen'])
  expect(browserNote()).toBe(undefined)
})

test('without Node the row says why Firefox and Zen are missing', () => {
  Object.assign(state, { chrome: '/bin/chromium', firefox: '/bin/firefox', zen: '', node: '' })
  expect(browserOptions()).toStrictEqual(['auto', 'chromium'])
  expect(browserNote()).toBe('Firefox and Zen need Node.js 22 or later')
  Object.assign(state, { chrome: '/bin/chromium', firefox: '', zen: '', node: '' })
  expect(browserNote()).toBe(undefined)
})

test('choosing a browser saves it beside the switches and counts the change', async () => {
  reset()
  const s = storeOf({ standard_size: false })
  state.isOn = true
  state.queue.length = 0
  await recordChoice(s.fake as any, 'browser', 'firefox')
  expect(choices.browser).toBe('firefox')
  expect(s.data.settings).toMatchObject({ browser: 'firefox', standard_size: false, theme: 'dark' })
  expect(state.queue.some(q => q.event === 'settings_changed' && (q.properties as any).$set?.browser === 'firefox')).toBe(true)
  state.isOn = false
  state.queue.length = 0
})

test('the row says why a snap Firefox and an old Node are not offered', () => {
  Object.assign(state, { chrome: '', firefox: '/snap/bin/firefox', zen: '', node: '/bin/node' })
  expect(browserNote()).toBe('Snap Firefox can\'t read the plugin\'s pages; install Firefox from Mozilla')
  Object.assign(state, { chrome: '', firefox: '/bin/firefox', zen: '', node: '' })
  expect(browserNote()).toBe('Firefox and Zen need Node.js 22 or later')
})

test('the document theme loads Dark, Light or Terminal; an older Light switch carries over', async () => {
  reset()
  await loadSettings(storeOf({ theme: 'terminal', dark_documents: false }).fake as any)
  expect(choices.theme).toBe('terminal')
  reset()
  await loadSettings(storeOf({ theme: 'sepia', dark_documents: false }).fake as any)
  expect(choices.theme).toBe('light')
  reset()
  await loadSettings(storeOf({ theme: 'sepia' }).fake as any)
  expect(choices.theme).toBe('dark')
})

test('the Document theme row offers all three themes, whatever browsers there are', () => {
  Object.assign(state, { chrome: '', firefox: '', zen: '', node: '' })
  expect(themeOptions()).toStrictEqual(['dark', 'light', 'terminal'])
})

test('choosing Terminal saves it beside the switches', async () => {
  reset()
  const s = storeOf({})
  await recordChoice(s.fake as any, 'theme', 'terminal')
  expect(choices.theme).toBe('terminal')
  expect(s.data.settings).toMatchObject({ theme: 'terminal', browser: 'auto' })
})
