# Browser choice (Firefox, Zen) and dark documents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let Firefox or Zen do every browser job (print documents, screenshot HTML pages, Open), chosen in a multi-option Browser settings row, and print Markdown/Mermaid pages dark by default.

**Architecture:** Chromium keeps its one-shot CLI commands. Firefox-family browsers run through a small Node helper (`assets/bidi.mjs`) that speaks WebDriver BiDi and imitates Chrome's outputs (a PDF or PNG file, plus the rendered DOM on stdout), so the callers' readiness checks don't change. A new `hooks/browser.ts` owns detection results, the Auto pick and the argv for each job; `document.ts`, `media.ts` and `player.tsx` ask it instead of reading `state.chrome`.

**Tech Stack:** TypeScript hooks on the Claude Code engine (`$` API only), `claude-code/testing`, Node ≥ 22 (global `WebSocket`) for the helper, `node --test` for helper tests.

**Spec:** `docs/superpowers/specs/2026-12-16-browser-choice-and-document-theme-design.md`

## Global Constraints

- Hooks use only the engine's `$` API; no Node imports in `hooks/`. Run `node tools/bundle.mjs` after every module edit; never edit `hooks/bundle.tsx`.
- Must load and pass on newest Claude Code **and 2.1.286**.
- Firefox/Zen may require Node; **Chromium must keep needing nothing extra**. Without Node, Firefox/Zen aren't offered and the row says why.
- Headless runs never touch the person's profile: a throwaway profile per run, removed afterwards.
- Auto = today's Chromium-family pick if found, else Zen, else Firefox.
- Theme and browser are both part of the document cache key (`DOC_STYLE` dir name).
- Settings saved by earlier versions load unchanged; a saved browser that's no longer installed behaves as Auto and is logged once via `debug`.
- Dark is the default theme; it applies to printed Markdown/Mermaid only. Images unchanged.
- Readiness (`data-syw-document="ready"`) must hold before any browser prints.

## Review Focus

1. **A Firefox already open with the person's profile** — the headless run must not attach to it or open a tab there (`--no-remote`, `--profile <tmp>`). Test: Task 1 argv test asserts both flags.
2. **A page that never becomes ready, or a browser that hangs** — the helper exits non-zero within its timeout and kills the browser; no orphan processes, profile removed. Test: Task 1 `times out and cleans up`.
3. **Settings from 1.2.1 (no `browser`, no `dark_documents` key)** — load as Auto and Dark. Test: Task 4 `old saves load`.
4. **Chosen browser uninstalled, or Node missing with only Firefox installed** — Auto behaviour, and with no usable browser the existing install notice (not a crash). Test: Task 3 `pickBrowser` cases.
5. **Multi-page dark documents** — no white frame at page edges in Chromium or Firefox. Test: Task 2 CSS assertions, plus on-screen check in Task 6.

---

### Task 1: Spike + Node BiDi helper

Gate: if Zen (or Firefox) refuses the remote agent, stop after Step 2 and report to the owner before any other task.

**Files:**
- Create: `assets/bidi.mjs`
- Test: `tools/bidi.test.mjs`

**Interfaces:**
- Produces: CLI `node assets/bidi.mjs <print|shot> <browserPath> <pageFileUrl> <outFile> <profileDir> [timeoutMs=20000]`.
  - Starts `<browserPath> --headless --no-remote --profile <profileDir> --remote-debugging-port 0`, reads `WebDriver BiDi listening on ws://…` from stderr, connects (global `WebSocket`) to `<url>/session`, `session.new`, navigates with `wait: 'complete'`.
  - `print`: polls `script.evaluate` until `document.documentElement.dataset.sywDocument` is set (or timeout), then `browsingContext.print` with `background: true` and Letter size (21.59 × 27.94 cm), writes the PDF.
  - `shot`: sets viewport 1280×800, waits 1000 ms, `browsingContext.captureScreenshot`, writes the PNG.
  - Both: print `document.documentElement.outerHTML` to stdout (same contract as Chrome's `--dump-dom`), exit 0; on any failure or timeout exit 1 with the reason on stderr. Always kill the browser and `rm -rf` the profile dir.
  - Exports `listeningUrl(stderrText: string): string | undefined` and `launchArgv(browser, profile): string[]` for tests.

- [ ] **Step 1: Write tests** in `tools/bidi.test.mjs`:
  - `listeningUrl` returns `ws://127.0.0.1:41234` from `"WebDriver BiDi listening on ws://127.0.0.1:41234\n"`, `undefined` from unrelated text.
  - `launchArgv('/bin/firefox','/t/p')` contains `--headless`, `--no-remote`, `--profile`, `/t/p`, `--remote-debugging-port`, `0`.
  - Integration, each skipped when its binary is absent, for `firefox` and `zen-browser`: `print` a fixture HTML that sets `data-syw-document="ready"` after a 300 ms `setTimeout` → exit 0, PDF starts with `%PDF`, stdout contains `data-syw-document="ready"`, profile dir gone.
  - Same for `shot` → PNG magic bytes, size 1280×800 (read IHDR).
  - `times out and cleans up`: fixture never sets the attribute, timeout 3000 → exit 1 in < 6 s, profile gone, no `firefox` child left (`process.kill(pid, 0)` throws).
- [ ] **Step 2: Run** `node --test tools/bidi.test.mjs` → FAIL (module missing).
- [ ] **Step 3: Implement** `assets/bidi.mjs` as specified. Guard the CLI with `import.meta.url === pathToFileURL(process.argv[1]).href`.
- [ ] **Step 4: Run** `node --test tools/bidi.test.mjs` → PASS for both Firefox 162 and Zen on this machine. Compare one printed PDF from each against Chromium's (`pdftoppm -r 60`) and note page size/margin differences in `docs/technical/showing-images.md`.
- [ ] **Step 5: Commit** `git commit -m "Node BiDi helper: print and screenshot through Firefox and Zen" -- assets/bidi.mjs tools/bidi.test.mjs docs/technical/showing-images.md`

### Task 2: Dark document theme

**Files:**
- Modify: `hooks/document.ts` (`documentHtml`, `DOC_STYLE` use), `hooks/state.ts` (`SETTINGS`, `settings`)
- Test: `tests/document.test.ts`

**Interfaces:**
- Produces: `documentHtml(text, title, base, mermaidPath, bare = false, theme: 'dark' | 'light' = 'dark'): string`; settings field `dark_documents` (boolean, default `true`), row `{ field: 'dark_documents', title: 'Document theme', options: ['Dark', 'Light'], text: 'Markdown and Mermaid pages on a dark or a white page' }`; document cache dir `d-${DOC_STYLE}-${theme}-…`.

- [ ] **Step 1: Write failing tests:**
  - `documentHtml('# T','T','/b','/m/mermaid.min.js')` contains `theme:'dark'`, `color-scheme:dark`, `print-color-adjust:exact`, `@page{margin:0}`, and a `--paper` that is not `#fff`.
  - With `theme: 'light'`: contains `theme:'neutral'` and `--paper:#fff`.
  - Both: `html` has `background:var(--paper)`; print padding moves into `body` (`@media print{body{padding:22mm 24mm`).
  - `prepareDocument` under `settings.dark_documents = false` writes into a dir containing `-light-`.
- [ ] **Step 2: Run** `claude plugin test .` → new tests FAIL.
- [ ] **Step 3: Implement.** Dark palette (builder may tune for ≥ 4.5:1 contrast): `--paper:#16181d --ink:#e6e8ec --dim:#9aa3b2 --line:#2c3038 --wash:#1f2228`, links `#8ab4f8`; light keeps today's values plus `--paper:#fff`. Pass `settings.dark_documents ? 'dark' : 'light'` from `prepareDocument`. Bump `DOC_STYLE` to `'v4'`.
- [ ] **Step 4: Run** `node tools/bundle.mjs && claude plugin test .` → PASS.
- [ ] **Step 5: Commit** `"Dark document theme, on by default"`.

### Task 3: Browser detection and the Auto pick

**Files:**
- Create: `hooks/browser.ts`
- Modify: `hooks/setup.ts` (the `where` script, Windows `keys`), `hooks/state.ts` (`state.firefox`, `state.zen`, `state.node`)
- Test: `tests/browser.test.ts`

**Interfaces:**
- Produces:
  - `type BrowserKind = 'chromium' | 'firefox' | 'zen'`; `type BrowserChoice = 'auto' | BrowserKind`; `type Browser = { kind: BrowserKind; path: string }`
  - `installedBrowsers(): BrowserKind[]` — chromium if `state.chrome`; firefox/zen only if found **and** `state.node`.
  - `pickBrowser(choice: BrowserChoice): Browser | undefined` — chosen if installed; otherwise Auto order chromium → zen → firefox; logs `debug('browser_fallback', { choice })` once per session when a chosen one is missing.
- `where` gains `ff2=$(command -v firefox || …/Applications/Firefox.app/Contents/MacOS/firefox, /c/Program Files/Mozilla Firefox/firefox.exe)`, `zn=$(command -v zen-browser || command -v zen || …/Applications/Zen.app/Contents/MacOS/zen, /c/Program Files/Zen Browser/zen.exe)`, `nd=$(command -v node)`. Keys `fx`, `zn`, `nd` (rename `ff2` → `fx`) join the Windows `keys` list.

- [ ] **Step 1: Write failing tests** for `pickBrowser`: chromium+firefox+zen+node, `auto` → chromium; only firefox+zen+node, `auto` → zen; `firefox` chosen with zen+firefox+node → firefox; `zen` chosen but uninstalled, chromium present → chromium; firefox+zen without node, `auto` → `undefined`; `installedBrowsers()` without node → `['chromium']` or `[]`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `browser.ts` and the `setup.ts`/`state.ts` additions.
- [ ] **Step 4: Run** `node tools/bundle.mjs && claude plugin test .` → PASS.
- [ ] **Step 5: Commit** `"Find Firefox, Zen and Node; pick a browser"`.

### Task 4: The Browser settings row

**Files:**
- Modify: `hooks/state.ts` (`CHOICES`, `choices`), `hooks/onboarding.tsx` (`loadSettings`, `SettingRows`, a `switchChoice`)
- Test: `tests/browser.test.ts` (or a new `tests/settings.test.ts` if onboarding needs the full engine target)

**Interfaces:**
- Consumes: `BrowserChoice`, `installedBrowsers()` from Task 3.
- Produces: `CHOICES = [{ field: 'browser', title: 'Browser', options: [['auto','Auto'],['chromium','Chromium'],['firefox','Firefox'],['zen','Zen']] }] as const`; `choices: { browser: BrowserChoice }` default `'auto'`, stored inside the same `settings` store object as a string.

- [ ] **Step 1: Write failing tests:**
  - `old saves load`: store `{ usage_stats: true, stable_updates: true, standard_size: false }` → after `loadSettings`, `choices.browser === 'auto'`, `settings.dark_documents === true`, `standard_size === false`.
  - A saved `browser: 'zen'` round-trips; an unknown string (`'opera'`) loads as `'auto'`.
  - The rendered pane lists `Auto` plus only installed browsers; with firefox found but no node, the row shows `Firefox and Zen need Node.js`.
  - Pressing `Firefox` saves `browser: 'firefox'` and tracks `settings_changed` with `$set: { browser: 'firefox' }`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** the choice row in the same ● / ○ style and colours as the switch rows (first option green, others `claude`), columns aligned.
- [ ] **Step 4: Run** `node tools/bundle.mjs && claude plugin test .` → PASS.
- [ ] **Step 5: Commit** `"Settings: a Browser row with more than two options"`.

### Task 5: Route printing, screenshots and Open through the chosen browser

**Files:**
- Modify: `hooks/browser.ts` (argv builders), `hooks/document.ts` (`prepareDocument`, error text, cache key), `hooks/media.ts` (`renderPage`, error text), `hooks/player.tsx:1717` (Open), `hooks/register.tsx:201,638` (register show_html / session notice when any browser)
- Test: `tests/browser.test.ts`, `tests/document.test.ts`, `tests/page.test.ts`

**Interfaces:**
- Consumes: `pickBrowser`, `choices.browser`, `assets/bidi.mjs` CLI.
- Produces:
  - `printArgv(b: Browser, html: string, pdf: string): string[]` — chromium → today's `docPrintArgv`; firefox/zen → `[state.node, `${root}/assets/bidi.mjs`, 'print', b.path, fileUrl(html), pdf, `${pdf}.profile`]`.
  - `shotArgv(b: Browser, page: string, png: string): string[]` — same split, `'shot'`.
  - `openArgv(b: Browser, page: string): string[] | undefined` — chromium (not headless shell) → today's `htmlOpenArgv`; firefox/zen → `[b.path, '--new-window', fileUrl(page)]` (the person's normal profile, on purpose); `undefined` → default-app `openArgv` as today.
  - Document cache dir becomes `d-${DOC_STYLE}-${theme}-${kind}-${id}`.

- [ ] **Step 1: Write failing tests:** argv shapes for each kind (assert `bidi.mjs`, `print`/`shot`, the file URL with a space and `#` in the path percent-encoded); `prepareDocument` with a fake firefox whose stdout lacks `ready` raises the Mermaid error, same as Chrome; with no browser at all the notice reads `Chrome, Chromium, Firefox or Zen`; show_html is registered when only Zen + node are found.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; replace direct `state.chrome` reads in these call sites with `pickBrowser(choices.browser)`. Keep `docPrintArgv`/`htmlArgv`/`htmlOpenArgv` exported for existing tests.
- [ ] **Step 4: Run** `node tools/bundle.mjs && claude plugin test .` → PASS, existing Chrome tests unchanged.
- [ ] **Step 5: Commit** `"Print, screenshot and open with the chosen browser"`.

### Task 6: Docs and full verification

**Files:**
- Modify: `docs/technical/showing-images.md`, `docs/technical/known-issues.md`, `docs/technical/architecture.md` (new module), `.claude/CLAUDE.md` module list (`browser.ts`, `assets/bidi.mjs`), `README.md` requirements line, tool description in `register.tsx:195` (`Chrome or Chromium` → `Chrome, Chromium, Firefox or Zen (Node.js)`).

- [ ] **Step 1:** Write the docs: BiDi route, Node requirement, Zen findings from Task 1, cache key, dark margins.
- [ ] **Step 2:** Run every check from `testing-and-debugging.md` — bundle, `node --test tools/bundle.test.mjs tools/bidi.test.mjs`, `npx -p typescript tsc -p .`, Biome lint, `claude plugin validate .`, `claude plugin test .` — on newest and on 2.1.286. All pass.
- [ ] **Step 3:** In a normal Ghostty session: show a multi-page Markdown file with a Mermaid block under each browser (Chromium, Firefox, Zen) × each theme; press Open with each. Screenshot and show before/after (light 1.2.1 vs dark).
- [ ] **Step 4: Commit** `"Docs: Firefox, Zen and dark documents"`.
