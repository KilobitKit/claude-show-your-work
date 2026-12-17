// Which browser does the browser jobs: printing documents, screenshotting
// HTML pages and Open. Chromium runs its one-shot commands; Firefox and Zen
// run through assets/bidi.mjs, so they need Node.

import { event } from './diagnostics'
import { fileUrl, state } from './state'

export type BrowserKind = 'chromium' | 'firefox' | 'zen'
export type BrowserChoice = 'auto' | BrowserKind
export type Browser = { kind: BrowserKind; path: string }

// Auto's order: today's Chromium pick first, so nothing changes for anyone
// who has one, then Zen, then Firefox.
const ORDER: BrowserKind[] = ['chromium', 'zen', 'firefox']

// A snap's private /tmp hides the plugin's pages and profile from it.
export const isSnap = (path: string) => path.startsWith('/snap/')

const pathOf = (kind: BrowserKind) => {
  if (kind === 'chromium') return state.chrome
  const path = kind === 'zen' ? state.zen : state.firefox
  return state.node && !isSnap(path) ? path : ''
}

// The helper needs Node 22 or later (its global WebSocket); older counts as none.
export const usableNode = (path: string, version: string) => {
  const major = Number(/^v(\d+)\./.exec(version.trim())?.[1] ?? 0)
  return path && major >= 22 ? path : ''
}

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

export const hasBrowser = () => installedBrowsers().length > 0

// Firefox and Zen print and screenshot through the plugin's helper, which
// keeps Chrome's contract (the file, and the rendered DOM on stdout). Its own
// timeout is a little under the caller's, so it cleans up before being killed.
export const bidiArgv = (b: Browser, mode: 'print' | 'shot', page: string, out: string, root: string, timeoutMs: number) => [
  state.node, `${root}/assets/bidi.mjs`, mode, b.path, fileUrl(page), out, `${out}.profile`, String(timeoutMs),
]

// Open with Firefox or Zen: the person's own browser, with their profile, the
// way a default browser opens a page. Firefox gets a new window. Zen gets the
// page as a link from another app, so its own routing decides: Little Zen when
// "Links from other apps open in Little Zen" is on (Settings → Links),
// otherwise a tab in the space last used; --new-window would skip that routing.
// On macOS through the app bundle, which Zen also takes as a link from another
// app; a bare command there (Homebrew's) goes to the default app.
export function browserOpenArgv(b: Browser, page: string): string[] | undefined {
  if (!state.isMac) return b.kind === 'zen' ? [b.path, fileUrl(page)] : [b.path, '--new-window', fileUrl(page)]
  const app = /^(.*?\.app)\//.exec(b.path)?.[1]
  return app ? ['open', '-a', app, page] : undefined
}
