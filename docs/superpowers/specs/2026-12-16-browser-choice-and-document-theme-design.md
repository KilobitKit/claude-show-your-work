# Browser choice (Firefox, Zen) and a dark document theme

## Intent

The owner doesn't want to depend on Chrome. Today every browser job in the
plugin goes to one Chromium-family binary (`state.chrome`, found in
`hooks/setup.ts`). They want Firefox and Zen to be able to do those jobs, picked
in settings. Separately, Markdown and Mermaid pages print on white, which glares
in a dark terminal: they want a dark theme.

## Goals

- A **Browser** row in the settings pane: Auto, Chromium, Firefox, Zen, offering
  only what's installed. Auto keeps today's behaviour (the Chromium-family
  search in `setup.ts`).
- With Firefox or Zen chosen, all three browser jobs use it:
  1. printing Markdown/Mermaid to PDF (`docPrintArgv`, `hooks/document.ts`)
  2. screenshotting HTML pages for show_html (`htmlArgv`, `hooks/media.ts`)
  3. the Open button on a page or document (`htmlOpenArgv`, `hooks/player.tsx:1717`)
- A **Document theme** row: Dark / Light, Dark by default. Applies to printed
  Markdown and Mermaid pages only.
- Someone with only Firefox or Zen installed (no Chromium at all) gets documents
  and show_html, which today need Chrome.

## Non-goals

- Theming PDFs, HTML pages, images or videos (they're the user's own content).
- Custom colours or fonts, or a theme config file.
- An Auto theme that follows the terminal's background (a later change).
- Other Firefox forks (LibreWolf, Floorp) by name. They may work through the
  same code later. Nothing here should rule them out.

## Anti-goals

- Changing anything for people who never open the settings pane, apart from the
  new dark default for documents. Auto must pick the same binary as today.
- Touching the person's real browser profile. Headless runs use a throwaway
  profile, as Chrome's print run already does (`--user-data-dir=${pdf}.profile`).
- A Firefox page that silently prints before Mermaid has drawn. The readiness
  check (`data-syw-document="ready"`) must hold for every browser.

## Constraints

- Hooks run only through the engine's `$` API (`$.process.run/spawn`,
  `$.http.fetch`, `$.fs`). There are no Node imports. Everything must survive
  `tools/bundle.mjs` and load on Claude Code 2.1.286
  (`docs/technical/plugin-loader-and-hooks.md`).
- Firefox has no `--print-to-pdf` or `--dump-dom`. Printing and screenshots go
  through **WebDriver BiDi** (`--remote-debugging-port`, a WebSocket,
  `browsingContext.print` / `captureScreenshot`, `script.evaluate` for
  readiness).
- **Unproven, and the spike must answer it first:** whether hook code can open a
  WebSocket to localhost. If `$` has no WebSocket and no raw socket, the
  fallback is a small Node helper run as a child process (owner approved:
  Firefox/Zen may require Node; Chromium must keep needing nothing extra). If
  Node is missing, Firefox/Zen aren't offered and the row says why.
- Also unproven: whether Zen ships with the remote agent enabled.
- Cached pages live under `d-${DOC_STYLE}-${id}`. The theme and the browser
  must both be part of that key, or a switch shows stale pages.
- Settings are stored as `Record<Field, boolean>` (`hooks/state.ts`). Saved
  settings from earlier versions must still load unchanged.

## Approaches considered

- **BiDi direct from the plugin. Picked.** No new dependency, one protocol for
  print, screenshot and readiness.
- **geckodriver.** Rejected: an extra install most people won't have, and
  nothing gained.
- **Bundled Puppeteer.** Rejected: tens of MB for a few dozen lines of protocol.
- **`firefox --headless --screenshot`, cut into pages.** Rejected: it fires at
  page load, before Mermaid draws, and slicing cuts text lines in half.

Browser selection, picked by the owner: **A, a multi-option Browser row**,
over B (a Chromium/Firefox switch where Firefox means Zen if present) and C (no
setting, an env var). The settings pane learns to hold rows with more than two
options. The theme row stays two-option.

## Decided

- Rows: `Browser: Auto · Chromium · Firefox · Zen` (installed ones only) and
  `Document theme: Dark · Light`.
- Detection: `firefox` and `zen-browser` (plus the usual install paths per OS:
  `/Applications/Firefox.app`, `Zen.app`, Program Files) are found at session
  start alongside today's Chrome search.
- Auto: today's Chromium-family pick if one is found, else Zen, else Firefox
  (builder's call, flagged to the owner).
- Open uses the chosen browser in a normal window. Auto keeps today's
  Chromium `--app` window.
- Dark page: near-black background that also fills the page margins (move
  `@page` margins into body padding so Chrome and Firefox both print no white
  frame), light ink, dimmed `--line`/`--wash`, lighter link colour, Mermaid
  `theme:'dark'`. Images unchanged.
- Order: spike first (BiDi from a hook, against Firefox 162 and Zen on the
  owner's machine), then build.

## Left to the builder

- Exact dark palette values (check contrast) and whether `print-color-adjust:exact`
  is needed per browser.
- How the multi-option row cycles and draws in `onboarding.tsx`, and how it's
  stored (a string field beside the booleans is fine if old saves still load).
- What happens when the chosen browser is later uninstalled. Proposed: behave
  as Auto and say so once in the debug log.
- Telemetry property for the browser choice, following `settings_changed`.
- Notes for `docs/technical/` (showing-images, known-issues) on what was learned
  about Firefox/Zen and the engine's socket support.
