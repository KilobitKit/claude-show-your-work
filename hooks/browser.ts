// Which browser does the browser jobs: printing documents, screenshotting
// HTML pages and Open. Chromium runs its one-shot commands; Firefox and Zen
// run through assets/bidi.mjs, so they need Node.

import { event } from './diagnostics'
import { state } from './state'

export type BrowserKind = 'chromium' | 'firefox' | 'zen'
export type BrowserChoice = 'auto' | BrowserKind
export type Browser = { kind: BrowserKind; path: string }

// Auto's order: today's Chromium pick first, so nothing changes for anyone
// who has one, then Zen, then Firefox.
const ORDER: BrowserKind[] = ['chromium', 'zen', 'firefox']

const pathOf = (kind: BrowserKind) =>
  kind === 'chromium' ? state.chrome : state.node ? (kind === 'zen' ? state.zen : state.firefox) : ''

export const installedBrowsers = (): BrowserKind[] => ORDER.filter(kind => !!pathOf(kind))

let hasLoggedFallback = false
export function pickBrowser(choice: BrowserChoice): Browser | undefined {
  if (choice !== 'auto' && pathOf(choice)) return { kind: choice, path: pathOf(choice) }
  if (choice !== 'auto' && !hasLoggedFallback) {
    hasLoggedFallback = true
    event('browser_fallback', { choice })
  }
  const kind = installedBrowsers()[0]
  return kind ? { kind, path: pathOf(kind) } : undefined
}
