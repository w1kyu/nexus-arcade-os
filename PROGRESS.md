# Progress

## Status

- **Current phase:** 15 — Hardening (`specs/15-hardening.md`) — done; `v1.1.1` released 2026-12-09 (tag `v1.1.1`, GitHub Release with `nexus-lite.html`).
- **Next step:** The follow-ups under Known issues (Camera audio/i18n, review nits H5–H7, H11, H12, WebKit flake), then the `v1.2.0` feature wave.
- **Learning labs check (2026-12-24, unreleased):** results, steps and built-in examples of the CS labs, Quiz, Calculator (number, base and statistics parts), Unit Converter, Color Lab, Diff and Typing Trainer compared with independent computations; repairs in `CHANGELOG.md`. 200 unit test files (2,397 tests) passing; lint and typecheck clean; Playwright `web` + `web-mobile` + `lite` 204 passed / 184 skipped / 2 failed (Chromium, local; both under Known issues); Lite build `7.44 MB` (< 8.00 MB).
- **Phase 15 (`v1.1.1`) release verification (2026-12-09):** PR #1 rebase-merged to `main`; CI green on Chromium (158 unit test files, 1,257 tests; `web` + `web-mobile` + `lite` 60 passed / 51 skipped), Firefox and WebKit (`web` + `lite` 47 passed / 9 skipped each); fresh clone `npm ci` + lint + typecheck + unit tests + build green on the release commit; initial JS `166.2 kB` gzipped (≤ 200 KB); Lite `7.07 MB` (< 8.00 MB).
- **Phase 15 (`v1.1.1`) verification (round 2, 2026-12-08):** after `npm ci`, 158 unit test files (1,247 tests) passing; `npm run lint` (with the new listener/interval guard) and `npm run typecheck` clean (0 missing i18n keys, token ratchet at baseline); Playwright `web` + `web-mobile` + `lite` 60 passed / 51 skipped (Chromium, local); Firefox/WebKit and CI not run (branch not pushed); initial JS `164.8 kB` gzipped (≤ 200 KB); single-file Lite build `7.07 MB` (< 8.00 MB). Open in spec 15: Camera audio-only-in-video-mode + i18n strings, and the tag/release.
- **Phase 14 (`v1.1.0`) verification:** 139 unit test files (1,169 tests) passing; `npm run lint` (0 missing i18n keys, token ratchet at target: colors `1,813 → 169` game art, app-local control classes `101 → 0`, literal font sizes `464 → 17`); `npm run ux:shots` 0 errors and **0 axe serious/critical findings across all 91 apps** (down from 68); CI green across Chromium, Firefox, and WebKit; live e2e (`test:live`) 56 passed; Live Lighthouse Desktop `100 / 100 / 100 / 100`, Mobile `95–98` Perf (`TBT 0 ms`); initial JS `163.0 kB` gzipped (≤ 200 KB); single-file Lite build `7.05 MB` (< 8.00 MB).
- **Phase 14.1 verification:** 137 unit test files (1,096 tests) passing; `npm run lint` incl. the extended i18n check (0 missing, now also code→message keys); Playwright `web` + `web-mobile` + `lite` 47 passed / 38 skipped; `web-webkit` changed specs 12 passed / 4 skipped; Firefox not run locally (browser cannot start in the agent sandbox); CI run `43659186226` for `6fe46cb` green on Chromium, Firefox and WebKit.
- **Phase 13 (v1.0.1) verification:** 135 unit test files (1,086 tests) passing; GitHub Actions CI run `43542236713` passing across Chromium (`web`, `web-mobile`, `lite`: 44 passed, 35 skipped), Firefox (`web-firefox`, `lite-firefox`: 38 passed, 2 skipped), and WebKit (`web-webkit`, `lite-webkit`: 38 passed, 2 skipped); live `test:live` against `https://nexus-arcade-os.onrender.com` 43 passed / 35 skipped; Live Lighthouse Mobile `99` Perf (`FCP 0.8 s`, `LCP 2.0 s`, `TBT 0 ms`, `CLS 0.006`) / `100` A11y / `100` Best Practices / `100` SEO, Desktop `100` / `100` / `100` / `100` (`TBT 0 ms`); initial JS `161.88 kB` gzipped (≤ 200 KB); single-file Lite build `7.00 MB` (< 8.00 MB).
- **Phase 12 verification:** AI Provider layer (Ollama, Lemonade, OpenAI-compatible, Anthropic), Nexus Chat, Nexus Assistant, RAG knowledge indexing, tool calling with approval cards, and cross-app AI integrations (1,065 unit tests passing; `tests/e2e/ai.spec.js`).
- **Phase 11 verification:** 126 unit test files (1,040 tests) passing; Playwright e2e test suite passing (`tests/e2e/media.spec.js`); 0 missing i18n keys across 91 namespaces; single-file Lite build 6.78 MB (well under 8.00 MB budget).
- **Phase 10 (Tier 3) verification:** 121 unit test files (1,023 tests) passing; full Playwright e2e test suite passing including Phase 10 Tier 3 games and Arcade Hub categories (`tests/e2e/arcade.spec.js`); 0 missing i18n keys across 83 namespaces; single-file Lite build 6.62 MB (well under 8.00 MB budget).
- **Phase 10 (Tier 2) verification:** 973 unit tests (112 test files) passing; full Playwright e2e test suite passing including Phase 10 Tier 2 games and Arcade Hub multiplayer lobby (`tests/e2e/arcade.spec.js`); 0 missing i18n keys across 74 namespaces; single-file Lite build 6.50 MB (well under 8.00 MB budget).
- **Phase 10 (Tier 1) verification:** 922 unit tests (102 test files) passing; full Playwright e2e test suite passing (36 passed, 27 mobile skipped) including `tests/e2e/arcade.spec.js`; 0 missing i18n keys across 63 namespaces; single-file Lite build 6.32 MB (well under 8.00 MB budget).
- **Phase 9 verification:** Game engine, Arcade Hub, Snake, Breakout, Memory Master, 2048, Reaction Trainer.
- **Phase 8 verification:** CS Lab educational tools and interactive visualizers.
- **Phase 7 verification:** 803 unit tests (83 test files) passing; full Playwright e2e test suite passing (33 passed, 24 mobile skipped); 40 app screenshots configured; 0 missing i18n keys across 42 namespaces; single-file Lite build 5.85 MB (well under 8.00 MB budget).
- **Phase 6 verification:** 759 unit tests (77 test files); e2e test suite passing incl. `office-creative.spec.js`; 33 app screenshots generated; 0 missing i18n keys across 35 namespaces; single-file Lite build 5.25 MB (well under 8.00 MB budget).
- **Phase 5 verification:** 671 unit tests (69 test files); full e2e test suite passing (29 passed, 20 mobile skipped); 25 app screenshots generated; 0 missing i18n keys across 27 namespaces; single-file Lite build 4.77 MB (well under 8.00 MB budget).
- **Phase 4 verification:** 619 unit tests; e2e suites for Notes (`notes.spec.js`), Tasks (`tasks.spec.js`), Calendar (`calendar.spec.js`), Focus (`focus.spec.js`).
- **Phase 3 verification:** 578 unit tests; e2e suites for File Explorer (`files.spec.js`), Terminal (`terminal.spec.js`), Nexus Edit (`editor.spec.js`), Settings (`settings.spec.js`), System Monitor (`monitor.spec.js`), App Center & Help (`appcenter-help.spec.js`), plus shell, smoke and Lite tests.
- **Phase 2 verification:** 516 unit tests; e2e `tests/e2e/shell.spec.js` runs the done-when flows with keyboard only, mouse and touch, each restored after a reload; smoke tests (website, offline reload, Lite on `file://`).
- **Phase 1 verification:** 336 unit tests incl. `tests/unit/system.test.js` (whole system in jsdom: launch, storage, VFS, search, crash/restart, language switch, backup → wipe → restore, newer-data read-only); e2e asserts the kernel boots (`<html data-kernel="ready">`) on the website, offline, and in Lite from `file://`.

## Decisions

Recorded per NEXUS_BRIEF.md §2.4. Newest last.

| Date       | Decision                                                                                                                                                                                                                                                                              | Why                                                                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-10-15 | **Manifests are data-only** (plus lazy `load`/`search`/`migrations`/widget imports). Command handlers live in `AppModule.commands`; search providers are a lazy import.                                                                                                               | Manifests load eagerly at boot: functions would pull app code into the initial bundle (200 KB budget) and can't cross `postMessage` for phase 13 plugins. Approved by owner.            |
| 2026-10-15 | **`mount()` returns an `AppInstance`** (`unmount`, `onSuspend`, `onResume`, `onIntent`) instead of a module-level `unmount()`.                                                                                                                                                        | A module is loaded once but apps can have several windows. Approved by owner.                                                                                                           |
| 2026-10-15 | **`ctx.signal`, `ctx.timers`, `ctx.guard`** added to `ctx`.                                                                                                                                                                                                                           | All apps share one JS realm, so async errors can only be attributed to an app if callbacks go through ctx wrappers; the same wrappers pause loops on suspend (§5.5). Approved by owner. |
| 2026-10-15 | **App boundary enforced by ESLint** (`no-restricted-imports` regex in `eslint.config.js`): apps import only their own files, `ui/`, `styles/`; games also `games/engine/`.                                                                                                            | §5.3 is otherwise only a convention for built-in apps.                                                                                                                                  |
| 2026-10-15 | **Service Worker: vite-plugin-pwa in `injectManifest` mode** with our own `src/sw.js` (Workbox precaching + navigation fallback).                                                                                                                                                     | Workbox handles hashed precache lists and cache versioning; injectManifest keeps the SW ours so phase 7 can add a VFS route for iframe previews.                                        |
| 2026-10-15 | **Update flow:** `registerType: 'prompt'`; the SW calls `skipWaiting()` only on a `SKIP_WAITING` message sent when the user clicks "Reload" in the toast. Open tabs also check for updates hourly. The changelog is shown after reload (Settings → About, phase 3), not in the toast. | A waiting SW can't reliably tell the old page what changed without an extra network fetch.                                                                                              |
| 2026-10-15 | **`render.yaml`: `autoDeployTrigger: checksPass`** and a `no-cache` header for `/` in addition to `/index.html`.                                                                                                                                                                      | Red CI never deploys; visitors request `/`, not `/index.html`. Approved by owner.                                                                                                       |
| 2026-10-15 | **Lite workers:** the Lite build rewrites `?worker` imports to `?worker&inline` (Blob URL, data: URL fallback). Website workers stay separate cached files.                                                                                                                           | `file://` can't load worker files; the website keeps workers cacheable and CSP-clean.                                                                                                   |
| 2026-10-15 | **Build-time constants** (`__APP_VERSION__`, `__BUILD_DATE__`, `__EDITION__`) via Vite `define`; `window.NEXUS_EDITION` is also set by each entry as the spec asks.                                                                                                                   | A runtime global set in an entry module runs after its imports, so modules can't rely on it at import time.                                                                             |
| 2026-10-15 | **CSP** meta tag injected in production builds only. Website: `script-src 'self'`, `style-src 'self'`, `connect-src 'self'`. Lite needs `'unsafe-inline'` for its inlined script/style.                                                                                               | Dev server needs inline scripts and an HMR websocket. `connect-src` must widen in phase 12 for user-configured AI servers.                                                              |
| 2026-10-15 | **Fonts vendored** (Inter Variable, JetBrains Mono Variable; Latin subset woff2 from Fontsource, OFL texts next to them) in `src/styles/fonts/`, referenced relatively so Vite fingerprints them (web) and inlines them (Lite).                                                       | No npm dependency needed; ~88 KB total.                                                                                                                                                 |
| 2026-10-15 | **PNG icons rendered with Playwright** (`npm run icons`) from `src/ui/brand/logo.svg`; output committed to `public/icons/`.                                                                                                                                                           | No extra image tool; Playwright is already a dev dependency.                                                                                                                            |
| 2026-10-15 | **Unit tests run in Node by default**, DOM tests opt in with `// @vitest-environment jsdom`.                                                                                                                                                                                          | Node's real Blob/structuredClone work with fake-indexeddb; jsdom's Blob does not.                                                                                                       |
| 2026-10-15 | **Persistent storage request:** phase 0 asks on the first pointer interaction; from phase 1 the storage service asks on the first real data write. The placeholder shows the current state honestly.                                                                                  | "First meaningful use", never on page load.                                                                                                                                             |
| 2026-10-15 | **Node 24 LTS** pinned (`.nvmrc`, `engines`).                                                                                                                                                                                                                                         | Current Active LTS.                                                                                                                                                                     |
| 2026-10-15 | **PBKDF2 iterations: 600,000** (not 310,000) for all password-based encryption and PIN hashing.                                                                                                                                                                                       | Current OWASP recommendation for PBKDF2-HMAC-SHA256.                                                                                                                                    |
| 2026-10-15 | **Planned for phase 1:** a global `nexus-system` IndexedDB (profile list, pre-login settings) beside the per-profile databases; Web Locks leader tab for the scheduler; refuse/read-only when stored schema is newer than the code; Safari 7-day eviction warning + backup reminder.  | Risks raised in the phase 0 review and accepted by the owner.                                                                                                                           |

| 2026-10-15 | **App collections are declared in `manifest.storage`** (`{ version, collections: { name: { indexes } }, migrations }`), replacing the proposed `storageVersion`/`migrations` fields; `ctx.storage.collection(name)` takes no options. | IndexedDB creates stores only during a version upgrade; declaring them lets one upgrade at boot cover all apps instead of runtime upgrades that disrupt other tabs. No app used the old shape yet. |
| 2026-10-15 | **Storage engines share one contract** (`tests/unit/storage-engines.test.js`): IndexedDB, localStorage (whole store as JSON per key, Blobs base64) and memory, all with IndexedDB key ordering. IndexedDB schemas upgrade automatically (version bump when stores/indexes are missing); stores are never deleted. | Fallback engines behave identically; no hand-maintained IDB versions; older tabs/Lite files keep working. |
| 2026-10-15 | **Migrations are atomic per step** and record the data version in a `meta` store; data newer than the code or a failed migration makes that app's storage **read-only** (reads work, writes rejected). | "Failed migration → keep old data, never wipe" (spec 1.2). |
| 2026-10-15 | **An uncaught error in an app crashes its window** (first error trips the boundary; crash UI with Restart / Copy report). | Matches how real OSes treat uncaught exceptions; keeps a broken app from running in an inconsistent state. |

| 2026-10-15 | **Phase 1 dialogs are the browser's alert/confirm/prompt** (`src/shell/native-dialogs.js`, "Open with…" as a numbered prompt); file/save/color dialogs reject with an honest message until phase 2. | No app needs them before the shell exists; nothing pretends to work. |
| 2026-10-15 | **Cross-phase P1 "say so in Settings and Calendar/Clock help" (1.10)**: the text exists in EN/DE (`system: scheduler.limits`); the item is completed by phases 3–5 when those screens exist, and stays open here. Likewise the PIN notice ("privacy lock, not real security") is shown by the phase 2 lock screen. | The UI that must show them doesn't exist in phase 1. |
| 2026-10-15 | **Debug screen (#debug, dev builds only) and the kernel test app (`src/dev/test-app`) are English-only developer tools**, never shipped in production builds. | Spec 1.13: temporary developer page. |
| 2026-10-15 | **Apps cannot emit OS event namespaces** (`app:`, `vfs:`, `storage:`, … see docs/events.md); `ctx.events.emit` throws for them. | Keeps system events trustworthy (no spoofed `vfs:changed`). |
| 2026-10-15 | **App messages load together with the app** (lifecycle `prepare` step before mount; also before command handlers and search providers). | Spec 1.7: lazy-loaded with the app. |
| 2026-10-15 | **An app's search provider gets a relevance floor (score 350)** below exact/prefix matches of indexed items. | Providers filter for relevance themselves; their results shouldn't drown or be drowned by fuzzy matches. |

| 2026-10-15 | **Browser-safe default shortcuts, spec combos kept as hidden aliases.** Close is `Alt+W` (plus hidden `Mod+W`, `Alt+F4`), switcher ``Alt+` `` (backtick) (plus hidden `Alt+Tab`), overview `Mod+Shift+Space` (plus hidden `Mod+Tab`). `Mod+Arrows` only act when a window is focused and no text field is. | Browsers reserve `Ctrl+W`, `Ctrl+Tab`, `Alt+Tab`; the spec combos still work where the browser lets them through (installed PWA, fullscreen). |
| 2026-10-15 | **Desktop context menu entries appear only when their app exists** ("New note", "Open terminal here" come with Notes and Terminal). | No fake features: a menu entry must work. |
| 2026-10-15 | **A Welcome app** (`src/apps/welcome`) opens on first start: a short tour and quick actions. | The shell needs a real window on first boot; it doubles as the onboarding until the P2 first-boot setup. |
| 2026-10-16 | **System dialogs replace the native ones at boot** (`src/shell/dialogs`): the kernel keeps `native-dialogs.js` as the fallback for headless use and tests; the shell swaps its implementations into the same `dialogs` object, so `ctx.dialog` and the intents "Open with…" picker use them. Modal actions can veto closing (`accept`). | Kernel stays independent of the shell. |
| 2026-10-16 | **Widgets get a `WidgetContext`**: the headless ctx plus `signal`, `timers`, `guard` (from `system.widgetContext`) and `ctx.widget` (id, size, onResize, config). Widget decls may declare `settings` (same `SettingDecl` schema, new `date` type) and `minSize`; the shell renders the settings form and stores values per placed widget. Built-in widgets use the same decl shape (`src/shell/widgets/builtin`). Only the current workspace's widgets are mounted. | Widgets need a lifetime like windows (timers must stop on removal); per-instance settings were otherwise unspecified. |
| 2026-10-16 | **"Today's tasks" and "Now playing" widgets are deferred to Tasks (phase 4) and Music (phase 11)** as manifest widgets. | They need those apps' data; an empty placeholder widget would be a fake feature. |
| 2026-10-16 | **Pomodoro widget end-of-phase is a scheduler job**; the running state (end time) lives in the widget config. | The notification arrives even if the widget is on another workspace, and the timer survives reloads. |
| 2026-10-16 | **Mobile shell is CSS + a small module** (`src/shell/mobile`): `<html data-mobile>` below 768 px, the most recently focused window is the sheet, window drag/snap/maximize off; the app bar's Switcher reuses the overview. | One window manager for both layouts; session data stays compatible when the viewport changes. |
| 2026-10-16 | **E2E covers the phase 2 "done when"** (`tests/e2e/shell.spec.js`): keyboard-only, mouse and touch (Pixel 7) flows, each ending with a reload that must restore windows, workspaces, theme and widgets. | Spec "Done when". |
| 2026-10-16 | **Phase 3 libraries approved by owner:** CodeMirror 6 (`codemirror` + `@codemirror/*`, MIT) for Nexus Edit and code previews; `marked` (MIT) for Markdown; DOMPurify (MPL-2.0/Apache-2.0) to sanitize rendered Markdown. All lazy-loaded. | Brief §3.2 candidates; an editor and a sanitizer are not worth writing ourselves. |
| 2026-10-16 | **`ctx.system`**: a privileged facade for built-in apps that declare the new `system` permission (plugins can never get it): apps, windows, system settings, storage, backup, log, shortcuts, profiles. All apps also get `ctx.fs.importFiles/download/recent`, `ctx.intents.openersFor/getDefault/setDefault/clearDefault` and a shared file clipboard (`ctx.clipboard.files/setFiles`). Approved by owner. | System apps must stay real apps (spec 3: "prove the app framework") but need OS-level access that normal ctx must not give plugins. |
| 2026-10-16 | **Recent files** = files handed to an app through an intent (`services/vfs/recent.js`, last 30); they follow renames/moves and drop out on trash/delete. | One system-wide definition for Explorer's sidebar and later apps. |
| 2026-10-16 | **`AppInstance.canClose()`** lets an app veto a normal close (unsaved changes); `lifecycle.close(id, { force })` / "End task" skip it. **`ctx.window.stateChanged()`** asks the shell to save the session soon after the app's `saveState()` changed (e.g. Explorer navigated). | Spec 3.3 "protection on close"; in-app navigation was otherwise lost on reload. |
| 2026-10-16 | **Explorer path editing is F4** (click on the empty path bar too), not Ctrl+L. | Ctrl+L is the system lock shortcut; Alt+D belongs to the browser's address bar. |
| 2026-10-16 | **Intents use the VFS's stored mime type** when a caller passes only a path; folders (`inode/directory`) open in the File Explorer. | Imported files keep their real type; folders had no handler. |
| 2026-10-16 | **CSP: `media-src 'self' blob:` and `frame-src 'self' blob:`** for Explorer previews (audio/video, the browser's PDF viewer). PDFs are framed only as `application/pdf` Blobs. | Previews read VFS files as blob: URLs. |
| 2026-10-16 | **Drag & drop between Nexus apps uses `application/x-nexus-paths`** (JSON array of VFS paths, `ui/file-icons.js` `PATHS_MIME`/`draggedPaths`). The desktop accepts it (move, Ctrl = copy). | One format for Explorer → desktop / other apps. |
| 2026-10-16 | **Manifest fields `terminal` and `help`.** `terminal: [{ name, description, usage }]` with handlers in `AppModule.terminal` (run headless via `ctx.system.apps.runTerminal`, get a `TerminalIo`); `help: () => import('./help.md?raw')` for the Help app and F1. The File Explorer adds `explore [FOLDER]`. | Spec 3.2 "apps can register their own commands"; data-only manifests (2026-10-15 decision). |
| 2026-10-16 | **Terminal safety:** `rm` moves to the Trash (`-P` deletes for good); `mv`/`cp` move a file they would overwrite to the Trash first. Variables are never field-split. | Nothing is lost by a typo; no "file name with spaces" surprises. |
| 2026-10-16 | **Terminal keys:** Ctrl+L (clear), Ctrl+R (history search) and Ctrl+W (delete word) are registered as window shortcuts so they win over the system ones (lock, close); Ctrl+K stays the command palette. | App-scoped shortcuts already take precedence in the shortcut service. |
| 2026-10-16 | **`ui/` also holds small pure helpers apps share** (`calc.js` moved from the palette, `paths.js`, `markdown.js`, `highlight.js`). ESLint's app boundary now also covers one level of app subfolders (`src/apps/<app>/<dir>/*.js`). | Apps may only import `ui/` and `styles/`; no duplicated logic. |
| 2026-10-16 | **CodeMirror views live in a shadow root** (`src/apps/editor/editor.js`): CodeMirror (style-mod) then uses constructed style sheets, which the strict CSP allows; it would otherwise inject `<style>` tags that `style-src 'self'` blocks. Token colours (`ui/content.css`) are adopted into the shadow root. `isEditable` and the new `ui/dom.js` `focusedElement()` look into shadow roots (shortcuts in the editor, focus restore after overlays). | Keeps the website CSP without `'unsafe-inline'`. |
| 2026-10-16 | **Nexus Edit keeps unsaved text as drafts** (app kv, per tab, flushed on `pagehide`) and restores them after a reload; closing a tab or the window with changes asks Save / Don't save / Cancel (`canClose`). Files changed elsewhere reload when clean, otherwise a notice offers both versions. | Spec 3.3 "protection on close"; nothing typed is lost to a reload. |
| 2026-10-16 | **Edit window shortcuts** override system ones while it is focused: Ctrl+W (close tab), Ctrl+/ (comment), Ctrl+Space (completion). New file is Ctrl+Alt+N (Ctrl+N/Ctrl+T belong to the browser). | App-scoped shortcuts win; browser-reserved keys can't be used. |
| 2026-10-16 | **New system settings for Settings:** `region` (date/number formats separate from the language; plural rules follow the language), `windowSnapping`, `windowSnapLayouts`, `focusRing` (standard/strong), `largeTargets` (44 px), `screenReaderHints` (shell live region announces windows and notifications), `backupReminderDays` (default 14; notification with a "Back up now" action, at most daily). | Spec 3.4 sections Windows, Language & Region, Accessibility, Backup. |
| 2026-10-16 | **Licenses are generated at build time** (`virtual:nexus-licenses` in `scripts/vite-shared.js`): every non-dev package in the lockfile plus the bundled Workbox packages and the two OFL fonts, with their license texts. | Spec 3.4 "licenses of all bundled libraries and fonts"; can't go stale. |
| 2026-10-16 | **"Clear caches" keeps the Service Worker precache** (only runtime caches go), so Nexus stays usable offline. | Clearing the precache would break offline use until the next online visit. |
| 2026-10-16 | **Settings deep links travel as an intent** (`settings.open` → `{ page }` or `{ scope, key }`), so an open Settings window (single instance) follows them; the palette's @ mode adds "Open in Settings" and opens colour/path settings there directly. | The lifecycle passes only intents to a running single-instance app. |
| 2026-10-16 | **Pick commands run from a shortcut open the palette** with their options (`commands.setPicker`). | Before, e.g. a shortcut on "Change theme…" did nothing. |
| 2026-10-16 | **`ctx.dialog.openFolder()`** picks a folder (Settings path settings such as the slideshow folder). | The file dialog could only pick files. |
| 2026-10-16 | **System Monitor numbers:** "CPU" per window = time spent in the window's guarded callbacks (error boundary, outermost call only) per second; "memory estimate" = the window's DOM elements (browsers can't measure memory per window; JS heap shown where `performance.memory` exists). Workers are counted by wrapping `Worker` at boot (`kernel/workers.js`); workers that close themselves aren't seen (said in the UI). | Spec 3.5 "where possible": honest numbers instead of guesses. |
| 2026-10-16 | **Network log service** (`services/network/network.js`, in memory, last 200): apps that go online (HTTP client phase 7, AI phase 12) record each request; the Monitor shows them. No such app exists yet, so the tab explains that and lists nothing. | Spec 3.5 Network tab; Nexus itself never makes requests. |
| 2026-10-16 | **Uninstalled apps are remembered per profile** (`kv system:apps`); their commands become unavailable (`commands` `sourceEnabled`), so they vanish from the launcher, dock, search, palette and shortcuts. The App Center can't uninstall itself. | Spec 3.6 "hide them everywhere"; otherwise nothing could bring apps back. |
| 2026-10-16 | **Manifest fields `changelog` (Markdown) and `screenshots` (module exporting image URLs).** Screenshots are taken with `npm run build && npm run screenshots` (Playwright, JPEG ~40–75 KB each) and committed. App code size in the App Center comes from `virtual:nexus-app-sizes` (each app's source folder at build time). | Spec 3.6 "screenshots (taken by you during development and bundled)". |
| 2026-10-16 | **Help pages of apps and their changelogs are English for now**; Help says so in German. The general guides (getting started, shortcuts, offline, backups, privacy, FAQ) exist in English and German. | Translating every app's help would double the docs for each new app; tracked as an open item. |
| 2026-10-16 | **Function keys count as "strong" shortcuts** (work while typing, like Ctrl/Alt combos), so F1 opens Help from any text field. | Spec 3.7 "F1 in any app". |

| 2026-11-10 | **Phase 4 library approved by owner:** `katex` (MIT, lazy-loaded) for rendering `$…$` and `$$…$$` math in Notes (4.1) and Flashcards (5.3). Rendered with `output: 'mathml'` and inline `style` attributes stripped so strict production CSP (`style-src 'self'`) never needs `'unsafe-inline'` or extra KaTeX webfont assets. | Spec 4.1 & 5.3 math via KaTeX; native MathML is supported by modern Chromium/Firefox/Safari and keeps Nexus Lite slim. |
| 2026-11-10 | **`ctx.crypto` exposed on `AppContext`** (`encrypt`, `decrypt`, `decryptText`, `hashSecret`, `verifySecret`, `WrongPasswordError` from `services/crypto.js`), plus `ctx.fs.downloadBlob` and `ctx.fs.zipFolder`. Approved by owner (Option A). | Notes (4.1), Journal (5.6) and Password Vault (5.11) need PBKDF2 + AES-GCM encryption while respecting the ESLint app boundary. |
| 2026-11-10 | **Cross-app productivity integration via VFS snapshots & events:** Tasks writes `~/.config/tasks-snapshot.json` on change so Calendar (task due-date overlay) and Focus (task picker and time logging) can read and update task state even when Tasks isn't open; Notes promotes checklist items via `tasks:create-from-note`; Focus broadcasts `focus:blocker` so the Window Manager overlays distracting apps and Notifications enables Do-Not-Disturb during active work sessions. | Spec 4 "Done when": Notes, Tasks, Calendar and Focus work on their own and together offline. |
| 2026-11-10 | **Phase 5 libraries approved by owner:** `sql.js` (`1.15.2`, MIT) and `fflate` for Anki `.apkg` database unpacking and card extraction in Flashcards (5.3). | Spec 5.3 Anki import; WebAssembly/ASM SQLite reader keeps Anki card import client-side without servers. |
| 2026-11-10 | **`ctx.clipboard` history API:** exposed `history`, `remove`, `clearHistory`, and `onChange` on `AppContext.clipboard`. | Clipboard Manager (5.13) tracks internal clipboard items while respecting the ESLint boundary. |
| 2026-11-10 | **Manifest category constraint:** Manifest schema accepts `productivity`, `study`, `office`, `dev`, `cslab`, `games`, `media`, `ai`, `system`. Utility apps (`calculator`, `clipboard`, `clock`, `converter`, `vault`) are registered under `productivity`. | Spec 1.1 category validation rules. |
| 2026-11-10 | **Named `mount` export standard:** Apps must export `export async function mount(container, ctx, args)` as a named export. | Kernel app registry (`registry.js`) requires named `mount` export. |
| 2026-11-10 | **Shared math expression parser:** Built-in recursive descent parser with zero eval in `src/ui/calc.js` used across Calculator app (5.8) and command palette `=`. | Spec 5.8 "An expression parser written by us (no eval)". |
| 2026-11-10 | **Shared tool layout & diff viewer:** Reusable `createToolLayout` (`src/ui/tool-layout.js`) and `createDiffViewer` (`src/ui/diff.js`) components shared across dev tools (Diff Viewer, Color Lab, Devtools, HTTP Client, Snippet Manager, Playground, Nexus Code). | Keeps dev tools consistent, avoids duplicate diff/pane code, and satisfies 7.6 / spec requirements. |
| 2026-11-10 | **Dev preview iframe sandboxing & CSP:** Code Playground and Nexus Code run user preview documents in sandboxed iframes (`sandbox="allow-scripts"`, no `allow-same-origin`) with `data:` URI and parent CSP `'unsafe-inline'` allowing dynamic style/script execution while preserving origin isolation. | Spec 7.1/7.2 requirements; sandbox prevents access to parent origin, storage, cookies, and kernel. |
| 2026-11-15 | **Phase 14 direction (owner):** variant D = variant C's HUD shell (amber, bevelled frames via `corner-shape: bevel`, mono titles, global app menu, new default theme _Nexus HUD_) + variant B's calm window interiors; top bar + dock kept, with a new _Dock style: Floating / Rail_ option at any edge; one release per sub-phase. Rules live in the project skill `.claude/skills/nexus-ui/`. | `specs/14-ui-ux-rework.md` §14.0; prototype `prototypes/phase-14-ui/`. |
| 2026-11-15 | **Agent skills vendored in `.claude/skills/`** (MIT, LICENSE + SOURCE.md each): `fixing-accessibility`, `fixing-motion-performance` (ibelick/ui-skills), `review-animations`, `break-ui` (emilkowalski/skills), `web-design-guidelines` (Vercel, rules pinned locally instead of fetched per run). Excluded from Prettier to stay byte-identical. | Spec 14 §14.0 (5); dev-time agent instructions, not runtime code. |
| 2026-11-11 | **Phase 10 Tier 2 Games & Local Multiplayer Lobby:** Implemented Solitaire Collection (Klondike, Spider, FreeCell), Nexus Chess (invariants, alpha-beta worker search, puzzle challenges, PGN), Connect Four (minimax AI, local 2P), Checkers (Standard & International, mandatory jumps), Battleships (fleet placement editor, hunt/target parity AI), Hexword (5-letter EN/DE curated dictionaries, hard mode, share emoji grid), Block Pusher (60+ verified solvable levels, undo, custom level editor), Nonogram (procedural & bundled picross, line check, error penalty), Grid Invaders (fixed shooter, shields, boss waves), Neon Glide (one-button flyer, ghost replay). Updated Arcade Hub with category filters (Cards, Board, Classic Arcade, Puzzle) and local 2P multiplayer lobby screen mapping shared keyboard and gamepads via `readLobbyArgs`. | Spec 10 (Tier 2 & Arcade-wide additions). |
| 2026-12-08 | **Strict app context in dev and tests:** `createAppContext` returns a proxy that throws a `TypeError` naming any unknown `ctx` member or namespace member; production keeps the plain object. No `ctx.vfs` alias; ESLint `no-restricted-properties` names the fix for `ctx.vfs/params/intent/args`. | 23 apps used members that do not exist (L10); the calls failed silently in production and no test noticed. `specs/15-hardening.md` 15.3. |
| 2026-12-08 | **`mount()` may return the instance or only its cleanup function** (`AppCleanup` in `types.d.ts`); the lifecycle runs either once on close and on crash. | 30 apps already returned a bare function that never ran (L1); accepting both shapes fixes them with one kernel change. `specs/15-hardening.md` 15.3. |

## Cuts

- **WebRTC P2P sync with manual signaling (13.3 P3):** Cut in favor of deterministic local data portability (one-click encrypted `.nexus-backup` wizard with conflict detection, File System Access API **Sync Folder** for Chromium, and device-to-device export + offline QR pairing summary).

## Open items outside the checklist

- German versions of the apps' help pages (`src/apps/*/help.md`) and changelogs; Help shows a note until then.

## Known issues

- Camera asks for the microphone in photo mode; its error strings are not in `i18n/`. Open in `specs/15-hardening.md` 15.3.
- Review nits H5–H7, H11, H12 from the PR #1 review (phase 15) stay open.
- WebKit e2e flake: `tests/e2e/phase13.spec.js:80` (theme editor) fails now and then; it also failed before phase 15.
- `web-mobile` e2e: `tests/e2e/phone.spec.js:601` (Sheets, tap after a finger selection) and `tests/e2e/reminders.spec.js:98` (Calendar after a reload) failed in every local run on 2026-12-24, also without the learning labs repairs.
- Pathfinding: A\* with the Manhattan heuristic and diagonal steps can miss the cheapest way (the heuristic is too high for diagonals). Open: a hint or an octile heuristic.
- `npm audit`: 3 high-severity advisories in `braces` (via `micromatch` ← `vite-plugin-singlefile`). Build-time only, patterns are our own; no patched `braces` exists and the suggested fix downgrades the plugin to 0.9. Re-check when the plugin updates.

## Checklist

Every item from every spec, grouped by phase. Untagged items inherit the priority of their section heading.

### Phase 0 — Foundation — `specs/00-foundation.md`

**0.1 Project setup**

- [x] [P1] `git init`, Vite project (vanilla JS), Node LTS pinned in `.nvmrc` and `package.json` `engines`.
- [x] [P1] Scripts: `dev`, `build` (website + Lite), `build:web`, `build:lite`, `preview`, `test` (Vitest), `test:e2e` (Playwright), `lint`, `format`, `typecheck`.
- [x] [P1] ESLint + Prettier config, `.editorconfig`, `jsconfig.json` with `checkJs` for `src/kernel` and `src/services`.
- [x] [P1] Folder structure from the master brief §5.1, with an `index.js` per folder where it makes sense.
- [x] [P1] `CLAUDE.md`, `PROGRESS.md` (with **every** item from **all** spec files as a checklist, grouped by phase), `CHANGELOG.md`, `README.md`, `LICENSE` (MIT), `docs/architecture.md`.

**0.2 PWA and offline**

- [x] [P1] Web app manifest: name, short name, description, start URL, display `standalone`, theme/background colors, icons (192, 512, maskable, SVG). Generate PNG icons from one SVG source with a dev script (ask before adding a tool for it).
- [x] [P1] Service Worker (vite-plugin-pwa/Workbox or hand-written, decide and justify): precache shell + all chunks + fonts + icons; versioned; `skipWaiting` only after the user confirms the update toast.
- [x] [P1] Offline indicator in the placeholder UI, and an "Update available — reload" toast.
- [x] [P1] Request `navigator.storage.persist()` on first meaningful use (not on first page load).

**0.3 Nexus Lite build**

- [x] [P1] `vite.lite.config.js` → `dist/nexus-lite.html`, fully self-contained.
- [x] [P1] `src/lite.js` entry that sets a global `NEXUS_EDITION = 'lite'` flag; Service Worker registration is skipped there.
- [x] [P1] Proof that a Web Worker can be started from an inline Blob URL in Lite (a tiny ping/pong worker, with a test).
- [x] [P2] Build reports the size of the Lite file and fails if it exceeds a budget set in `CLAUDE.md` (start with 8 MB, adjust later with my OK).

**0.4 Testing**

- [x] [P1] Vitest set up with jsdom + `fake-indexeddb` (ask) for service tests.
- [x] [P1] Playwright set up; smoke tests: (a) website loads with no console errors, (b) load → go offline → reload → still loads, (c) `nexus-lite.html` loads from `file://`.
- [x] [P1] A test helper to start the app with a clean profile and seed data.

**0.5 CI and deployment**

- [x] [P1] GitHub Actions workflow per master brief §4.2, with npm and Playwright browser caching.
- [x] [P1] Create the GitHub repo `nexus-arcade-os`, push, CI green.
- [x] [P1] `render.yaml` per master brief §4.3. Tell me to connect it; after I confirm, verify the live site loads and works offline.
- [x] [P2] README badge for CI status; live URL in README.

**0.6 Placeholder screen**

- [x] [P1] A dark full-screen page with the Nexus logo (SVG), version number, build date, edition (web/lite), online/offline state, and "Phase 0 — foundation ready". This gets replaced in phase 2.

### Phase 1 — Kernel & Services — `specs/01-kernel-services.md`

**1.1 Kernel**

- [x] [P1] **Event bus:** typed events (documented in `docs/events.md`), `on/once/off/emit`, wildcard listeners, auto-unsubscribe when an app unmounts.
- [x] [P1] **App registry:** registers manifests, validates them (clear error for a bad manifest), lists by category, enable/disable, lazy-loads the code chunk, tracks instances.
- [x] [P1] **Lifecycle:** launch (with launch args), mount, focus/blur, suspend (minimized / other workspace / hidden tab), resume, unmount. Apps can declare `onSuspend`/`onResume`.
- [x] [P1] **Intents:** apps declare `handles`; `ctx.intents.open(file)` picks the default app or asks ("Open with…", "Always use this app"); `ctx.intents.share(data, type)` sends text/files/images to any app that accepts them.
- [x] [P1] **Error boundary + crash reporter:** catches errors in mount, event handlers and async code of an app; shows the crash UI; logs a report with stack, app id, version and recent log lines.
- [x] [P1] **Logger:** levels, per-source tags, ring buffer (last 2,000 entries) persisted across reloads, exported with backups if the user wants.
- [x] [P2] **Permissions:** apps declare permissions; built-in apps are trusted; the model is ready for plugins in phase 13 (ask user on first use, revoke in Settings).

**1.2 Storage**

- [x] [P1] **Storage adapter:** IndexedDB with `localStorage` fallback and in-memory last resort (visible warning). A small promise-based wrapper: stores, get/put/delete/query by index, transactions, cursors for large sets.
- [x] [P1] **Collections API** for apps (`ctx.storage.collection('notes')`): CRUD, indexes, simple queries, change events.
- [x] [P1] **Key-value API** for small app state (`ctx.storage.kv`).
- [x] [P1] **Migrations:** per-store and per-app schema version; ordered migration functions; run at boot with progress shown in the boot log; failed migration → keep old data, report, never wipe.
- [x] [P1] **Quota handling:** catch quota errors, notify the user with what is using space and how to free it.
- [x] [P2] **Corrupt-data quarantine:** records that fail validation are moved to a quarantine store and listed in Settings → Storage. — _storage layer + tests; listed in Settings → Storage (`src/apps/settings/pages/data.js`, phase 3)._

**1.3 Virtual File System (VFS)**

- [x] [P1] Hierarchical file system in IndexedDB: folders and files, paths (`/home/<user>/Documents/...`), mime types, size, created/modified dates, tags, metadata. Blobs stored separately from metadata.
- [x] [P1] Default folders per profile: `Desktop`, `Documents`, `Downloads`, `Pictures`, `Music`, `Videos`, `Projects`, `.config`, plus `/system` (read-only) and a Trash.
- [x] [P1] Operations: create, read, write (text and binary), rename, move, copy (recursive), delete to trash, restore, empty trash, stat, list, exists, search by name/tag/content (text files).
- [x] [P1] Watchers: apps subscribe to changes on a path.
- [x] [P1] Import from the real OS (file picker + drag & drop, folders where supported) and export (download a file, or a folder as zip if fflate is approved).
- [x] [P1] Path utilities (normalize, join, dirname, basename, extname, relative), safe against `..` escapes.
- [ ] [P2] File versions: keep the last N versions of text files, restore from history. — _open (P2)._
- [ ] [P3] "Mount" a real folder via the File System Access API (Chromium only, honest fallback elsewhere). — _open (P3)._

**1.4 Profiles**

- [x] [P1] Multiple local profiles, each with its own database: name, avatar (generated identicon or uploaded image), accent color.
- [x] [P1] Optional PIN or password per profile (hashed with PBKDF2; this is a privacy lock, not real security, and the UI says so).
- [x] [P2] Guest profile that wipes itself on logout. — _done in phase 2 (log out from the profile menu or lock screen)._

**1.5 Settings service**

- [x] [P1] Typed settings schema (string, number, boolean, enum, color, shortcut, file path), defaults, validation, migration.
- [x] [P1] System settings + per-app settings from manifests; change events so changes apply live without reload.
- [x] [P1] Reset one setting, one app, or everything.

**1.6 Theme engine**

- [x] [P1] Loads token sets, applies them as CSS custom properties on `:root`, live switching with a smooth transition.
- [x] [P1] The 8 themes from master brief §6, accent color override, font scale, transparency/blur level, animation level (full, reduced, off).
- [x] [P1] Follows system light/dark preference if the user picks "Auto".
- [x] [P2] Automatic contrast check of accent color against backgrounds; warns or adjusts if below WCAG AA.
- [x] [P2] Time-based theme switching (e.g. light during the day, dark at night). — _`"schedule"` theme mode (`Auto (by time of day)`) with `themeScheduleLightStart` (`07:00`) / `themeScheduleDarkStart` (`19:00`) time inputs in Settings → Personalization, Personalize panel, and Command Palette, live boundary timer + visibility re-sync._

**1.7 i18n**

- [x] [P1] JSON message files per language and app, lazy-loaded with the app; fallback to English; missing keys logged in dev.
- [x] [P1] Interpolation, plurals (`Intl.PluralRules`), dates/times/numbers/currencies/relative time via `Intl`.
- [x] [P1] Language switch at runtime without reload.
- [x] [P2] A dev script that lists missing/unused keys per language; runs in CI.

**1.8 Commands and shortcuts**

- [x] [P1] Command registry: id, title, icon, category, `when` condition (e.g. only when an app is focused), run function, optional arguments.
- [x] [P1] Shortcut manager: global and app-scoped shortcuts, `Mod` = Ctrl/Cmd, conflict detection, user rebinding, a reset option, ignoring shortcuts inside text inputs where appropriate.
- [x] [P2] Chord shortcuts (e.g. `Ctrl+K Ctrl+T`).

**1.9 Notifications**

- [x] [P1] Toasts with title, body, icon, app source, actions (buttons), progress, timeout or sticky.
- [x] [P1] History stored for the notification center (phase 2 UI).
- [x] [P1] Do-not-disturb (manual and during Focus sessions), per-app mute.
- [x] [P1] Optional browser notifications (system-level) when Nexus is in the background, after asking permission.

**1.10 Scheduler**

- [x] [P1] Persistent scheduled jobs (reminders, alarms, recurring tasks): stored in IndexedDB, fired while Nexus is open, and **missed jobs are shown on next start** ("While you were away: 2 reminders").
- [ ] [P1] Honest about limits: a closed browser tab cannot fire reminders. Say so in Settings and in the Calendar/Clock help. — _Settings → Notifications shows it (phase 3); Calendar/Clock help follows in phases 4–5._
- [x] [P1] Recurrence rules (daily, weekly on days, monthly, yearly, every N, until/count), with unit tests including DST changes.

**1.11 Search service**

- [x] [P1] Index in a Web Worker: apps, commands, settings, files (names + text content), and app-provided providers.
- [x] [P1] Fuzzy matching with ranking (exact > prefix > word start > fuzzy; recent and frequent items boosted), highlights of matched characters.
- [x] [P1] Incremental updates when files/data change.

**1.12 Other services**

- [x] [P1] **Sound service:** synthesized UI sounds (master brief §6), categories (UI, notifications, games, media), master volume, mute, respects reduced-motion/quiet mode.
- [x] [P1] **Clipboard service:** wraps the async Clipboard API with fallbacks; keeps a history of copies made inside Nexus (used by the Clipboard app in phase 5).
- [x] [P1] **Achievements & XP service:** register achievements per app, unlock with a notification, progress achievements (e.g. 0/100), secret achievements, global XP and levels (formula documented), stats per app.
- [x] [P1] **Backup service:** export the whole profile (all stores + VFS blobs + settings) as one `.nexus-backup` file (zip or JSON), optional password encryption; import with preview (what's inside, which version), merge or replace; restore runs migrations. Round-trip test: backup → wipe → restore → identical data.
- [x] [P2] **AI service stub:** just the interface `ctx.ai` that phase 12 fills in. `ctx.ai.isAvailable()` returns false until configured, so apps can hide AI buttons honestly.

**1.13 Debug screen**

- [x] [P1] A temporary developer page (only in dev mode) that shows registered apps, services, storage contents, the event log, and buttons to trigger notifications/crashes. This proves the kernel works before the shell exists. — _since phase 2 an overlay over the shell (`#debug` or the dev command)._

### Phase 2 — Shell (the desktop experience) — `specs/02-shell.md`

**2.1 Boot and login**

- [x] [P1] **Boot sequence:** animated Nexus logo, a progress bar tied to real init steps (storage, migrations, settings, theme, app registry, search index), a scrolling system log with real messages, and a smooth transition to the lock screen or desktop.
- [x] [P1] Skippable with any key/click; "Fast boot" setting; much shorter on later visits.
- [x] [P1] **Lock screen:** large clock and date, wallpaper with blur, profile picker, PIN/password field, "Switch profile", "Create profile". Lock with `Mod+L` and after an idle time (setting).
- [x] [P2] First-boot setup: name, avatar, language, theme, accent. Done in under 30 seconds. — _done in phase 14.4 as the Welcome window's first step (see Phase 14)._
- [ ] [P3] A BIOS-style "boot menu" easter egg when holding a key during boot (safe mode = start without restoring windows).

**2.2 Desktop**

- [x] [P1] **Desktop icons:** files and app shortcuts from the `Desktop` folder; drag with grid snap; multi-select (box select, Ctrl/Shift click); rename; delete; open; drag files in from the real OS.
- [x] [P1] **Desktop context menu:** new folder, new text file, new note, paste, sort icons, change wallpaper, display settings, open terminal here — all functional.
- [x] [P1] **Wallpapers:** · static gradient and image wallpapers (a set of generated ones built into the app, plus user images from the VFS), · **live wallpapers** on canvas/WebGL: particle network (reacts to cursor), aurora, synthwave grid, matrix rain, starfield, and a slow fluid gradient, · fit modes (fill, fit, center, tile), dimming and blur sliders, slideshow from a folder with an interval.
- [x] [P1] Live wallpapers pause when windows are maximized or the tab is hidden, and fall back to static in battery-saver/reduced-motion.
- [ ] [P2] Time-of-day wallpaper (colors shift from morning to night).
- [ ] [P2] Desktop sticky notes (stored as notes, so they also appear in Nexus Notes).

**2.3 Widgets**

- [x] [P1] Widget host: add from a widget gallery, drag to place, resize in grid steps, remove, per-widget settings, layout saved per workspace.
- [x] [P1] Built-in widgets: clock (analog/digital/world), calendar month, system status (FPS, storage, online/offline, battery where supported), quick note, today's tasks, now playing, Pomodoro, countdown to a date, app launcher grid. — _today's tasks and now playing ship as manifest widgets of Tasks (phase 4) and Music (phase 11), see Decisions._
- [ ] [P2] Quote/tip of the day (from a bundled list), habit streaks, upcoming events, XP/level progress.
- [x] [P1] Apps can provide widgets through their manifest (master brief §5.2).

**2.4 Window manager**

- [x] [P1] Windows: title bar with icon, title, and min/max/close buttons; drag; resize from all edges and corners; minimum sizes; z-order; focus with a visual focused state (cursor-following glow on the border).
- [x] [P1] Open/close/minimize/maximize/restore animations (with reduced-motion fallback), minimize animates into the dock icon.
- [x] [P1] Double-click title bar to maximize; drag a maximized window to restore it.
- [x] [P1] **Snapping:** drag to left/right edge (halves), corners (quarters), top (maximize), with a preview overlay. **Snap layouts** menu when hovering the maximize button (halves, thirds, quarters, 2/3 + 1/3). Resizing snapped neighbours together.
- [x] [P1] Window state (position, size, snap, workspace, app state where the app supports it) restored after reload.
- [x] [P1] Keyboard: `Mod+Arrows` to snap, `Mod+M` minimize, `Mod+W` close, `Alt+F4` style close where possible, `Mod+Shift+Arrows` move between workspaces.
- [x] [P1] Multiple instances of the same app where the manifest allows it.
- [x] [P1] Windows stay within the viewport on browser resize; nothing gets lost off-screen.
- [ ] [P2] **Tiling mode** toggle per workspace: windows auto-arrange in a master/stack layout, keyboard-driven (like a tiling WM).
- [ ] [P2] Always-on-top, window opacity, "roll up" (title bar only), pin to all workspaces.
- [x] [P2] App menu bar (File, Edit, View …) provided by apps through `ctx.window.setMenu`. _Phase 14.4: shown in the top bar next to the app name, not inside windows._
- [ ] [P3] Shake a window to minimize all others.

**2.5 Workspaces and overview**

- [x] [P1] At least 4 virtual workspaces (user can add/remove/rename), switch with `Ctrl+Alt+Arrows` or `Mod+1..9`, slide animation, move windows between them by drag or shortcut.
- [x] [P1] **Overview** (`Mod+Tab` or hot corner): all windows of the current workspace as live-ish thumbnails, workspaces strip on top, drag windows between workspaces, type to search apps.
- [x] [P1] **Alt+Tab switcher:** window list with icons and titles, cycling with Tab/Shift+Tab, release to switch.

**2.6 Dock, top bar, launcher**

- [x] [P1] **Dock:** pinned apps, running indicators (dot per instance), badges (unread count), progress bars (e.g. downloads, exports), right-click menu (new window, pin/unpin, close all, app settings), drag to reorder, position bottom/left/right, auto-hide option.
- [x] [P1] Hover magnification (macOS-like), configurable or off.
- [x] [P1] Window previews on hover for running apps with multiple windows.
- [x] [P1] **Top bar / system tray:** launcher button, active app name, workspace indicator, clock (click opens calendar popover), online/offline state, volume, notifications bell with count, profile menu (lock, switch profile, settings, log out).
- [x] [P1] **Launcher / start menu:** search box, pinned apps, all apps by category, recent files, recent apps; fully keyboard-operable; opens with `Mod` key tap or `Mod+Space`.
- [x] [P2] Dock folders/stacks (e.g. "Games"). — _done in 14.4 (`session.data.dockFolders`, 2×2 mini-icon tile, folder popover, context menu Move to folder / Rename / Ungroup)._

**2.7 Command palette (`Ctrl+K`)**

- [x] [P1] Fuzzy search across apps, commands, settings, files and app search providers (phase 1 search service), with icons, categories, highlighted matches, keyboard navigation, recent items on empty input.
- [x] [P1] Prefix modes: `>` commands only, `/` files, `@` settings, `=` calculator (inline result, Enter copies), `?` help topics, `#` tags.
- [x] [P1] Commands can ask for arguments in the palette (e.g. "Change theme → pick theme" with live preview).
- [ ] [P2] Unit and currency-free conversion inline (`= 5 km in miles`, `= 0xff in dec`).

**2.8 Notification center and quick settings**

- [x] [P1] Slide-out panel: notifications grouped by app, clear one/all, actions on notifications, "While you were away" section from the scheduler.
- [x] [P1] Quick settings tiles: Do not disturb, theme light/dark, battery saver, sound mute, volume slider, focus session start, screenshot, lock.
- [ ] [P2] Media controls tile when something is playing.

**2.9 Context menus, dialogs, misc**

- [x] [P1] One context menu system used everywhere: keyboard navigation, submenus, icons, shortcuts shown, disabled states, separators, checkable items, positioned within the viewport.
- [x] [P1] System dialogs via `ctx.dialog`: alert, confirm, prompt, file open/save (using the VFS with a mini file browser), color picker, app picker.
- [x] [P1] **Keyboard shortcut overlay:** hold `Mod+/` to see all shortcuts available right now.
- [ ] [P2] **Screenshot tool:** capture the screen via `getDisplayMedia` (with permission), select a region, save PNG to `Pictures/Screenshots`, copy to clipboard. — _open: capture, save and copy work (quick settings tile); region selection is missing._
- [ ] [P2] **Screensaver** after idle time: a few canvas screensavers (starfield, pipes-like, clock bounce), disabled during media playback.
- [ ] [P3] Konami code easter egg.

**2.10 Mobile shell**

- [x] [P1] Below ~768 px: one window at a time as a full-screen sheet, bottom app bar instead of dock, swipe up for the app switcher, swipe down from the top for notifications/quick settings, launcher as a full-screen grid.
- [x] [P1] Touch: long-press = context menu, large hit targets, no hover-only features.

### Phase 3 — System apps — `specs/03-system-apps.md`

**3.1 File Explorer**

- [x] [P1] Sidebar: favorites (Desktop, Documents, Downloads, Pictures, Music, Videos, Projects), Trash, tags, recent files; storage usage bar.
- [x] [P1] Views: icons (with thumbnails for images), list, details (sortable columns: name, size, type, modified), and column view.
- [x] [P1] Breadcrumb path bar (click to navigate, click empty space to type a path), back/forward/up, search within the current folder and below.
- [x] [P1] Operations: new folder/file, rename (F2), copy/cut/paste, drag & drop (within Explorer, to the desktop, to other apps, from the real OS), delete to trash, restore, permanent delete with confirm, properties dialog (size, dates, type, tags, default app).
- [x] [P1] Multi-select (Ctrl/Shift, box select), keyboard navigation (type-ahead), undo for the last operation.
- [x] [P1] "Open with…", "Set default app", "Download", "Copy path", "Open terminal here".
- [x] [P1] Preview pane: images, text/code (highlighted), Markdown (rendered), audio/video players, PDF (browser's built-in viewer if available).
- [ ] [P2] Tabs and split view (two folders side by side).
- [ ] [P2] Zip: compress selection, extract archive (if fflate is approved).
- [ ] [P2] Tags with colors, filter by tag.
- [ ] [P3] Batch rename with a pattern and preview.

**3.2 Terminal**

- [x] [P1] Proper terminal UI: monospace, ANSI colors, prompt with user@nexus and current path, scrollback, selection and copy, paste, `Ctrl+C` to cancel, `Ctrl+L` clear, tabs (multiple sessions).
- [x] [P1] History (up/down, `history`, `!n`, search with `Ctrl+R`), tab completion for commands, paths and app ids.
- [x] [P1] Shell features: quoting, escaping, pipes `|`, redirection `>`, `>>`, `<`, `&&`, `||`, `;`, environment variables (`$HOME`, `export`), aliases, `~` expansion, glob `*` in paths.
- [x] [P1] Built-in commands: `help`, `man <cmd>`, `ls` (`-la`), `cd`, `pwd`, `cat`, `less`, `head`, `tail`, `touch`, `mkdir -p`, `rm -r`, `mv`, `cp -r`, `find`, `grep` (regex, `-i -n -r`), `wc`, `sort`, `uniq`, `tree`, `echo`, `date`, `cal`, `clear`, `whoami`, `uptime`, `du`, `df`, `env`, `alias`, `history`, `open <app|file>`, `apps`, `kill <window>`, `theme <name>`, `wallpaper <file>`, `notify <text>`, `calc <expr>`, `nexusfetch` (system info with ASCII logo).
- [x] [P1] Apps can register their own commands (e.g. `notes new "Title"`, `task add "Buy milk" --due tomorrow`, `play snake`).
- [ ] [P2] Scripts: run `.nsh` files from the VFS (line-by-line with variables, `if`, `for`), and `~/.nexusrc` on start. _(`~/.nexusrc` done; `.nsh` with `if`/`for` open.)_
- [ ] [P2] A small text editor inside the terminal (`edit file.txt`, nano-like).
- [ ] [P3] `cowsay`, `fortune`, `sl`, `matrix`, and similar fun commands.

**3.3 Nexus Edit (text editor)**

- [x] [P1] Tabs, open/save from VFS, new file, "Save as", unsaved-changes indicator and protection on close.
- [x] [P1] Syntax highlighting for common languages (via CodeMirror 6 if approved), line numbers, word wrap toggle, find/replace (regex), go to line, font size zoom.
- [x] [P1] Status bar: line/column, encoding, language, line ending.
- [ ] [P2] Markdown preview side by side; minimap; multiple cursors. _(Markdown preview and multiple cursors done; minimap open.)_

**3.4 Settings**

- [x] [P1] Sections: Personalization (theme, accent, wallpaper, fonts, transparency, animations, sounds), Desktop & Dock, Windows (snapping, tiling, animations), Notifications, Shortcuts (view/rebind all), Language & Region, Profiles & Lock, Storage, Apps (per-app settings rendered from manifests, default apps for file types), Privacy (what is stored, clear history), Accessibility, Backup & Restore, Updates, About.
- [x] [P1] Settings search (finds individual settings, deep-links to them; also available from the command palette with `@`).
- [x] [P1] **Storage page:** usage per app and per VFS folder, clear app data (with confirm), clear caches, quarantine list, persistent-storage status and request button.
- [x] [P1] **Backup page:** export full backup (optional password), import with preview, automatic backup reminder (every N days).
- [x] [P1] **About page:** version, edition (web/Lite), build date, changelog, licenses of all bundled libraries and fonts, live URL, download link for Nexus Lite, link to GitHub.
- [x] [P1] **Accessibility page:** reduced motion, high contrast, font size, focus ring style, screen-reader hints, larger hit targets, disable sounds.

**3.5 System Monitor**

- [x] [P1] Tabs: Processes (open windows/apps with memory estimate where possible, CPU-ish frame time, "End task"), Performance (FPS graph, frame time, JS heap where supported, number of DOM nodes, active animation loops and workers), Storage (per app), Log (system log with filters and export), Network (online/offline, request log of user-initiated requests like AI/HTTP client).

**3.6 App Center**

- [x] [P1] Lists all built-in apps by category with icon, description, version, size estimate and permissions.
- [x] [P1] "Uninstall" built-in apps = hide them everywhere (launcher, dock, search) and optionally delete their data; "Install" = show again.
- [x] [P1] Per-app page: screenshots (taken by you during development and bundled), changelog, settings shortcut, "Clear data".
- [ ] [P2] Plugin section (filled in phase 13).

**3.7 Help**

- [x] [P1] Help app that renders every app's `help.md` plus general docs (getting started, keyboard shortcuts, offline, backups, privacy, FAQ), with search and a table of contents.
- [x] [P1] `F1` in any app opens Help for that app.

**3.8 Trash and recovery**

- [x] [P1] Trash in Explorer with original paths, restore, empty, auto-empty after N days (setting).

### Phase 4 — Productivity core — `specs/04-productivity.md`

**4.1 Nexus Notes**

- [x] [P1] Markdown editor (CodeMirror 6 if approved) with live preview; modes: edit, preview, split; synchronized scrolling.
- [x] [P1] Formatting toolbar and shortcuts (bold, italic, headings, lists, checklists, code, quote, link, table, horizontal rule).
- [x] [P1] Rendering: GitHub-flavored Markdown (tables, task lists, strikethrough, footnotes), syntax-highlighted code blocks, **math via KaTeX** (`$…$`, `$$…$$`), **Mermaid-like diagrams** only if a small library is approved, otherwise skip.
- [x] [P1] Images: paste or drop images → stored in the VFS next to the note and embedded.
- [x] [P1] Autosave with a configurable delay, "saved" indicator, conflict-safe if the note is open twice.
- [x] [P1] Notes are `.md` files in `Documents/Notes` (so Explorer, Terminal and other apps can use them), with front-matter for tags, favorite, created/updated.
- [x] [P1] Sidebar: folders (nested), tags, favorites, recent, trash; drag notes between folders.
- [x] [P1] Full-text search with highlighted results and filters (tag, folder, date).
- [x] [P1] Sort by title, created, updated; pin notes.
- [x] [P1] **Wiki links** `[[Note title]]` with autocomplete, backlinks panel, and creating a note from a missing link.
- [x] [P2] **Graph view** of note links (force-directed, on canvas), click to open.
- [x] [P2] Daily notes (one note per day, template), note templates (meeting, lecture, project).
- [x] [P2] Outline panel (headings), word/character count, reading time.
- [x] [P2] Turn a checklist item into a task in Tasks (via intent), and show linked tasks.
- [ ] [P3] Focus/typewriter mode, version history view (from VFS versions).
- [x] [P1] Optional encryption per note (master brief §7 rules): locked notes show a lock screen, content never stored unencrypted, auto-lock after N minutes.
- [x] [P1] Import: `.md`, `.txt`, a folder of Markdown files. Export: single note as `.md`/`.html`/print-to-PDF, all notes as zip (if fflate approved) or a JSON bundle.

**4.2 Tasks**

- [x] [P1] Projects (with color and icon), sections inside projects, an Inbox for unsorted tasks.
- [x] [P1] Tasks: title, description (Markdown), subtasks (nested, with their own progress), priority (4 levels), due date and time, start date, tags, estimate, attachments (VFS files), links to notes.
- [x] [P1] **Quick add** with natural language parsing in EN and DE: `Prepare presentation tomorrow 14:00 #uni !high` / `Präsentation vorbereiten morgen 14 Uhr #uni !hoch`. Show what was parsed before saving.
- [x] [P1] Recurring tasks (using the scheduler's recurrence rules), reminders.
- [x] [P1] Views: list (grouped by date/project/priority), **Kanban** (custom columns per project, drag & drop, WIP limits), **Today**, **Upcoming** (next 7 days), **Overdue**, and a calendar view.
- [x] [P1] Filters and saved filters (e.g. "#uni and due this week and not done").
- [x] [P1] Progress per project, completion animation and sound, undo complete.
- [x] [P1] **Statistics:** completed per day/week (chart), streak, average completion time, overdue rate, time tracked per project.
- [x] [P2] Time tracking per task (start/stop timer, linked with Focus sessions).
- [ ] [P2] Eisenhower matrix view (urgent/important).
- [ ] [P2] Dependencies (task B blocked by task A), shown on Kanban.
- [ ] [P3] Gantt/timeline view per project.

**4.3 Calendar**

- [x] [P1] Views: day, week, month, year, agenda; mini-month navigator; "today" button; week start setting (Monday by default in DE).
- [x] [P1] Events: title, location, description, all-day or timed, start/end with time zone, color/calendar, recurrence (full rules incl. exceptions: "edit this / this and following / all"), reminders (multiple per event).
- [x] [P1] Multiple calendars (Personal, Uni, Work …) with colors and visibility toggles.
- [x] [P1] Drag to create, drag to move, drag edges to resize events; keyboard creation.
- [x] [P1] Tasks with due dates and timetable entries (phase 5) appear as overlays that can be toggled.
- [x] [P1] **`.ics` import/export** (RFC 5545 subset: VEVENT, RRULE, EXDATE, VALARM), with unit tests.
- [x] [P1] Public holidays for Germany (by state, including Hesse) computed locally (Easter-based holidays included), toggleable; other countries optional.
- [x] [P2] Natural-language quick add ("Lunch with Max Friday 12:30").
- [x] [P2] Search events; print/export week as PDF via print styles.
- [ ] [P3] Show week numbers, moon phases, and sunrise/sunset (computed locally from a configured location, no network).

**4.4 Focus**

- [x] [P1] Pomodoro timer with configurable work/short break/long break lengths and rounds; big, beautiful timer UI (ring) and a compact mini-window/widget mode.
- [x] [P1] Link a session to a task; time is logged on the task.
- [x] [P1] Notifications and sounds at transitions (synthesized), optional auto-start of the next phase.
- [x] [P1] **Distraction blocking:** user picks "distracting" apps (default: all games); during a work session they can't be opened (a blocking overlay with remaining time and an "I really need it" override that is logged).
- [x] [P1] Do-not-disturb automatically during work sessions.
- [x] [P1] **Ambient sounds generated with Web Audio:** rain, thunderstorm, white/pink/brown noise, café murmur, fireplace crackle, ocean waves, forest/birds (procedural), binaural tones; mix several with individual volumes; save mixes.
- [x] [P1] Statistics: focus time per day/week (charts), sessions completed, longest streak, best time of day, per task/project.
- [x] [P2] Goals (e.g. 4 hours/day) with progress on the widget.
- [x] [P2] "Flow mode": a count-up timer instead of fixed Pomodoros.
- [x] [P3] Session journaling: a short note after each session ("What did you get done?").

### Phase 5 — Study & Life tools — `specs/05-study-and-life.md`

**5.1 Timetable (Stundenplan)**

- [x] [P1] Weekly grid of courses: name, type (lecture/tutorial/lab/seminar), lecturer, room, color, weekdays and times, weekly or biweekly (A/B weeks), start/end date.
- [x] [P1] Semesters: lecture period, lecture-free period, holidays; switch between semesters, archive old ones.
- [x] [P1] "Now and next" view and a desktop widget ("Next: Algorithms & Data Structures, 10:15, Room C 213").
- [x] [P1] Entries appear in the Calendar (as a read-only calendar layer).
- [x] [P1] Each course links to a notes folder, a task project and a flashcard deck (created on demand).
- [x] [P2] Attendance tracking per session; cancellation/room change marks.
- [x] [P2] Import/export as `.ics` and as JSON to share with classmates.

**5.2 Grade tracker (Notenrechner)**

- [x] [P1] Modules with ECTS/credit points, grade, attempt number, semester, status (planned, in progress, passed, failed), and whether the grade counts towards the final grade.
- [x] [P1] German scale (1.0–5.0, with 0.3/0.7 steps; 4.0 = pass) with **ECTS-weighted average**, and alternative scales (percentages, US GPA, UK classes, Swiss 6–1, Austrian 1–5) selectable per profile.
- [x] [P1] Dashboard: current weighted average, ECTS earned vs. required (e.g. 180 for a Bachelor), progress per semester (chart), best/worst modules.
- [x] [P1] **What-if calculator:** "What average do I need in my remaining modules to reach 2.0?" and "What happens if I get a 1.7 in this module?"
- [x] [P2] Exam attempts history and retake planning; final grade prediction range.
- [x] [P2] Partial grades within a module (e.g. 40 % exam, 30 % project, 30 % homework) with automatic module grade.

**5.3 Flashcards**

- [x] [P1] Decks and subdecks, cards with front/back in Markdown, **math (KaTeX)**, code blocks, images.
- [x] [P1] Card types: basic, basic + reversed, **cloze deletion** (`{{c1::text}}`), type-the-answer.
- [x] [P1] Spaced repetition with **FSRS** (or SM-2 as a first step; document which), daily new-card and review limits, learning steps, ease buttons, keyboard-only review (1–4, Space).
- [x] [P1] Study session UI: progress, remaining counts, undo last answer, flip animation.
- [x] [P1] Statistics: reviews per day, retention, forecast of upcoming reviews (chart), heatmap calendar, hardest cards.
- [x] [P1] Import CSV/TSV (column mapping), export CSV and JSON.
- [x] [P2] Create cards from a selected text in Notes (intent), and from AI in phase 12.
- [x] [P2] Cram mode (review everything regardless of schedule) and custom study by tag.
- [x] [P3] Anki `.apkg` import (sql.js needed; only if already approved for phase 8).

**5.4 Exam planner**

- [x] [P1] Exams with date, module, room, type, and topics checklist; countdown cards ("12 days until Theoretical CS").
- [x] [P1] Generate a study plan: distribute topics over the remaining days into Tasks, respecting other exams.
- [x] [P2] Readiness score per exam from checklist progress + flashcard retention for the linked deck.

**5.5 Habits**

- [x] [P1] Habits: daily, specific weekdays, or N times per week; yes/no or count (e.g. 8 glasses of water) or duration.
- [x] [P1] Check-in from the app, from a widget, from the command palette, and from the terminal (`habit done reading`).
- [x] [P1] Streaks, best streak, completion rate, a GitHub-style yearly heatmap per habit.
- [x] [P2] Reminders via the scheduler; skip days without breaking streaks (rest days).

**5.6 Journal**

- [x] [P1] One entry per day (more allowed), rich Markdown, mood (5-point scale with icons), tags, photos from VFS.
- [x] [P1] Calendar view of entries and mood, "On this day" (entries from previous years), search.
- [x] [P1] Optional encryption of the whole journal with its own password and auto-lock.
- [x] [P2] Writing prompts (bundled list, EN/DE), mood chart over time, word count stats.

**5.7 Budget**

- [x] [P1] Accounts (e.g. cash, bank), transactions (income/expense/transfer) with category, date, note, tags; recurring transactions (rent, subscriptions).
- [x] [P1] Monthly budgets per category with progress bars and warnings.
- [x] [P1] Reports: spending by category (donut), over time (bars), income vs. expenses, monthly balance.
- [x] [P1] CSV import with column mapping (to import bank exports), CSV export.
- [x] [P1] Currency formatting via `Intl` (EUR default for DE locale).
- [x] [P2] Savings goals with progress; subscription overview (total per month/year).
- [x] [P2] Split expenses with friends (simple "who owes whom" calculator).

**5.8 Calculator**

- [x] [P1] **Standard** and **scientific** modes (trig in deg/rad, logs, powers, roots, factorial, constants, memory, parentheses, history tape).
- [x] [P1] **Programmer mode:** bin/oct/dec/hex side by side, word size (8/16/32/64-bit), signed/unsigned, bitwise AND/OR/XOR/NOT/shifts/rotates, clickable bit grid.
- [x] [P1] An expression parser written by us (no `eval`), with unit tests; shared with the command palette's `=` mode.
- [x] [P2] **Graphing mode:** plot multiple functions, zoom/pan, trace values, find roots/intersections numerically.
- [x] [P2] Equation solver (linear systems, quadratic), matrix mode (add, multiply, determinant, inverse, transpose).
- [x] [P3] Statistics mode (mean, median, standard deviation, regression from a data list).

**5.9 Unit converter**

- [x] [P1] Length, area, volume, mass, temperature, time, speed, pressure, energy, power, angle, **data size (SI and IEC: kB vs KiB)**, data rate, frequency, fuel economy, cooking units.
- [x] [P1] Two-way live conversion, favorites, recent conversions.
- [x] [P2] Number bases and Roman numerals; shoe/clothing sizes.

**5.10 Clock**

- [x] [P1] World clock (cities with time zones from `Intl`), analog + digital.
- [x] [P1] Alarms (via the scheduler, honest about closed tabs), timers (multiple at once, named), stopwatch with laps and export.
- [x] [P2] Time-zone planner ("find a meeting time across these 3 cities").

**5.11 Password generator and vault**

- [x] [P1] Generator: length, character sets, exclude similar characters, passphrases from a bundled word list (EN and DE), strength estimate (entropy), copy with auto-clear of the clipboard after 30 s.
- [x] [P1] Vault: entries (title, username, password, URL, notes, TOTP secret), encrypted with a master password (master brief §7), auto-lock after inactivity, search, categories.
- [x] [P1] **TOTP code generator** (RFC 6238) with countdown, unit-tested against RFC test vectors.
- [x] [P1] Clear statement in the UI: this vault lives only in this browser; back it up.
- [x] [P2] Password health check (reused, weak, old passwords) — fully local.
- [x] [P2] Import/export CSV (with a strong warning about unencrypted exports).

**5.12 Bookmarks and reading list**

- [x] [P1] Bookmark collections with title, URL, tags, notes, favicon fallback (letter avatar, no network fetch); open in a new browser tab.
- [x] [P1] Import/export browser bookmarks HTML format.
- [x] [P2] Reading list with read/unread state.

**5.13 Clipboard manager**

- [x] [P1] History of everything copied inside Nexus (via the clipboard service), search, pin entries, paste with one click, clear history, exclude password fields/vault.
- [x] [P2] Snippets with variables (date, clipboard) and a shortcut to insert them.

### Phase 6 — Office & Creative — `specs/06-office-and-creative.md`

**6.1 Nexus Sheets (spreadsheet)**

- [x] [P1] Grid with virtual scrolling (handles 10,000 × 100 cells smoothly), column/row headers, resize columns/rows, freeze rows/columns, multiple sheets (tabs).
- [x] [P1] Selection (cells, ranges, whole rows/columns, keyboard extension with Shift+arrows), copy/paste (also to/from real spreadsheets as TSV), fill handle (drag to fill series and formulas).
- [x] [P1] **Formula engine written by us:** cell references (A1, $A$1, ranges, cross-sheet refs), operators, dependency graph with incremental recalculation, circular reference detection, error values (`#DIV/0!`, `#REF!`, `#NAME?`, `#VALUE!`).
- [x] [P1] Functions (at least): SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, COUNTIF, SUMIF, IF, IFS, AND, OR, NOT, ROUND, ABS, SQRT, POWER, MOD, CONCAT, LEFT, RIGHT, MID, LEN, UPPER, LOWER, TRIM, TODAY, NOW, DATE, YEAR, MONTH, DAY, VLOOKUP, XLOOKUP, INDEX, MATCH, AVERAGEIF, STDEV, MEDIAN, RAND, RANDBETWEEN. Each one unit-tested.
- [x] [P1] Formatting: number formats (number, currency, percent, date, custom decimals), bold/italic, text and fill color, alignment, borders, wrap.
- [x] [P1] Sort and filter ranges; find & replace.
- [x] [P1] File format: `.nsheet` (JSON) in the VFS; import/export CSV and TSV.
- [x] [P2] Charts from a selected range (line, bar, pie, scatter) placed on the sheet.
- [x] [P2] Conditional formatting (color scales, rules), data validation (dropdown lists).
- [x] [P2] Undo/redo history with at least 100 steps.
- [ ] [P3] `.xlsx` import/export (only with an approved library).

**6.2 Nexus Write (documents)**

- [x] [P1] Rich text editor: headings, bold/italic/underline/strike, lists, checklists, quotes, code blocks, links, tables, images, horizontal rules, text color and highlight.
- [x] [P1] Page view with margins and paper sizes (A4/Letter), print styles so "Print → Save as PDF" gives a clean document.
- [x] [P1] Document outline, word/character count, reading time.
- [x] [P1] Save as `.ndoc` (structured JSON) in the VFS; export HTML, Markdown and plain text; import Markdown and HTML.
- [x] [P2] Find & replace, spell check via the browser's built-in spell checker, footnotes, table of contents generation.
- [x] [P2] Document templates (letter in DIN 5008 layout, CV, report, lab report).
- [ ] [P3] Comments and suggestion mode.

**6.3 Whiteboard**

- [x] [P1] Infinite canvas with smooth pan/zoom (mouse, trackpad, pinch).
- [x] [P1] Tools: select/move, pen (pressure-sensitive on supported devices), highlighter, eraser, rectangle, ellipse, line, arrow (with connectors that stay attached to shapes), text, sticky notes, image.
- [x] [P1] Styling: stroke color/width, fill, opacity, font size; group/ungroup; layering (bring to front/back); alignment and distribution guides; snap to grid.
- [x] [P1] Undo/redo, copy/paste, duplicate, keyboard shortcuts for tools.
- [x] [P1] Save as `.nboard` in VFS; export PNG and SVG (selection or everything).
- [x] [P2] Hand-drawn style option (sketchy rendering), templates (flowchart, retro, SWOT, Kanban).
- [x] [P2] Presentation mode: frames as slides.
- [ ] [P3] Shape recognition (rough circle → perfect circle).

**6.4 Mind Map**

- [x] [P1] Central topic, child nodes, keyboard-first editing (Tab = child, Enter = sibling, Delete, arrows to navigate), drag to rearrange, collapse/expand.
- [x] [P1] Automatic layouts (radial, right-tree, org chart), node colors, icons, notes per node.
- [x] [P1] Save to VFS; export PNG/SVG and as Markdown outline; import from Markdown outline.
- [x] [P2] Turn a branch into tasks or into a note.

**6.5 Paint**

- [x] [P1] Canvas with layers (add, delete, reorder, hide, opacity, blend modes), brushes (round, soft, pencil, spray), eraser, fill bucket (tolerance), shapes, text, eyedropper, selection (rectangle, lasso) with move/copy.
- [x] [P1] Color picker with recent colors, palettes from Color Lab.
- [x] [P1] Image adjustments: brightness/contrast, hue/saturation, invert, grayscale, blur (in a worker for large images).
- [x] [P1] Undo/redo, zoom/pan, canvas resize/crop, open images from VFS, save as PNG/JPEG/WebP and as `.npaint` (layers kept).
- [x] [P2] Pressure sensitivity, symmetry mode, custom brushes.

**6.6 Pixel Art Studio**

- [x] [P1] Grid editor with configurable size (8×8 to 256×256), pencil, eraser, fill, line, rectangle, circle, mirror drawing, color palettes (preset retro palettes + custom).
- [x] [P1] **Animation frames** with onion skinning, frame duration, playback preview.
- [x] [P1] Export PNG (scaled), sprite sheet, and **animated GIF** (write a small GIF encoder or ask for a library).
- [x] [P2] Use sprites in the Code Playground or as a custom cursor/wallpaper/avatar via intents.

**6.7 Nexus Present (slides)**

- [x] [P2] Slides written in Markdown (`---` separates slides), themes matching the OS themes, code highlighting, math, images.
- [x] [P2] Presenter mode in a second window (notes, timer, next slide), full-screen presentation, keyboard/clicker navigation.
- [x] [P2] Export to a standalone HTML file and to PDF via print.

**6.8 Document scanner / PDF tools**

- [x] [P3] Combine images to a PDF, view PDFs (browser viewer), only if a small approved library makes it feasible. Otherwise skip and record the cut.

### Phase 7 — Developer Toolkit — `specs/07-dev-tools.md`

**7.1 Code Playground**

- [x] [P1] HTML, CSS and JavaScript editors (CodeMirror 6 if approved) with highlighting, autocomplete, bracket matching, Emmet-style HTML abbreviations if cheap, formatting (Prettier only if approved; otherwise a basic formatter).
- [x] [P1] Live preview in a **sandboxed iframe** (`sandbox="allow-scripts"`, no same-origin), auto-refresh with debounce or manual run (`Mod+Enter`).
- [x] [P1] Console panel that captures `console.log/warn/error/table`, uncaught errors with line numbers, and lets the user run expressions in the preview context.
- [x] [P1] Layouts: side-by-side, stacked, preview-only, editor-only; resizable panes.
- [x] [P1] Projects saved in the VFS (`Projects/<name>/index.html, style.css, script.js`); a project list with thumbnails.
- [x] [P1] Templates: blank, canvas game loop, CSS animation, fetch + JSON demo, Web Component, p5-like drawing helper (our own tiny one).
- [x] [P1] Export a project as a single HTML file; import a single HTML file (splitting into the three editors).
- [x] [P2] Additional library selection from **bundled** libraries only (no CDN), clearly listed.
- [x] [P2] Share as a URL (project compressed into the URL hash) — works offline for opening.

**7.2 Nexus Code (multi-file editor)**

- [x] [P1] A VS Code-like layout: file tree of a VFS folder, tabs, editor, status bar, command palette integration.
- [x] [P1] Search across files (with regex), go to file (`Mod+P`), go to line, multi-cursor, split editors.
- [x] [P1] Run web projects: an `index.html` in the folder is previewed in a sandboxed iframe with the other files served from the VFS (using a Service Worker route or blob URLs; document the approach).
- [x] [P2] Markdown preview, image preview, a built-in terminal panel (the Nexus Terminal) docked at the bottom.
- [x] [P2] Git-like local history: snapshots of the project folder with diff view (using the Diff Viewer component).
- [x] [P3] Run JavaScript files in a Worker with captured console ("node-lite").

**7.3 JSON Toolkit**

- [x] [P1] Format (indent options), minify, validate with exact error position and message, sort keys, escape/unescape.
- [x] [P1] Tree view with collapse/expand, path copy (`data.items[3].name`), search.
- [x] [P1] Convert: JSON ↔ CSV, JSON ↔ YAML (with an approved library or our own simple YAML subset — document limits), JSON → TypeScript types / JSDoc typedefs.
- [x] [P2] JSONPath queries; JSON Schema validation (with an approved library).
- [x] [P2] JSON diff (structural, using the Diff Viewer).

**7.4 Encoding & Crypto tools**

- [x] [P1] Base64 (text and file, URL-safe variant), Base32, hex, binary, URL encode/decode (component and full), HTML entities, Unicode escapes (`ä`), punycode.
- [x] [P1] Hashes: MD5 (own implementation, tested), SHA-1, SHA-256, SHA-384, SHA-512 (SubtleCrypto), CRC32; for text and files; compare against an expected hash.
- [x] [P1] HMAC (SHA-256/512) with key.
- [x] [P2] AES-GCM encrypt/decrypt text with a password (educational, using the same crypto helpers as the OS).
- [x] [P2] RSA/ECDSA key pair generation and export (PEM/JWK) via SubtleCrypto.

**7.5 Regex Tester**

- [x] [P1] Pattern input with flags (g, i, m, s, u, y, d), test text with live **match highlighting**, groups (numbered and named) in a table, match count, error messages.
- [x] [P1] Replace mode with live preview, including `$1`/`$<name>` references.
- [x] [P1] Cheat sheet panel and a library of common patterns (email, URL, IPv4/6, dates, German postal codes, IBAN format).
- [x] [P1] Runs matching in a Worker with a timeout, so catastrophic backtracking can't freeze the OS.
- [x] [P2] Regex explanation in plain English/German (token-by-token breakdown).
- [x] [P2] Unit test mode: list of strings that should / should not match.

**7.6 Diff Viewer**

- [x] [P1] Text diff side-by-side and inline, line and word level, ignore whitespace/case options, jump between changes.
- [x] [P1] Compare two VFS files, or pasted text.
- [x] [P2] Three-way view; export as unified diff (`.patch`).

**7.7 Color Laboratory**

- [x] [P1] Conversion between HEX, RGB(A), HSL(A), HSV, CMYK, **OKLCH** and CSS named colors; picker with color wheel and sliders; EyeDropper API where supported.
- [x] [P1] Palette generator: complementary, analogous, triadic, tetradic, monochromatic, shades/tints; random harmonious palettes; lock colors and regenerate others.
- [x] [P1] **Contrast checker** (WCAG 2.x AA/AAA for normal and large text; APCA as P2).
- [x] [P1] Save palettes; export as CSS variables, JSON, SCSS; "Use as OS accent" and "Create theme from palette" (feeds phase 13 theme editor).
- [x] [P2] Color blindness simulation; gradient generator (linear, radial, conic) with CSS output.
- [x] [P2] Extract a palette from an image in the VFS (k-means in a worker).

**7.8 Small dev tools**

- [x] **JWT decoder:** header/payload pretty-printed, expiry shown as a date with "expired" badge, signature verification for HS256 with a secret (P2: RS256 with a public key).
- [x] **UUID / ULID / nanoid generator:** bulk generation, versions v4 and v7, copy all.
- [x] **Timestamp converter:** Unix seconds/milliseconds ↔ ISO 8601 ↔ local time ↔ relative time, time zones.
- [x] **Number base converter:** any base 2–36, two's complement view, byte order.
- [x] **Cron expression tool:** explain an expression in plain EN/DE, show the next 10 run times, builder UI.
- [x] **Text tools:** case conversion (camel, snake, kebab, title …), slugify, sort/dedupe/reverse lines, count characters/words/lines/bytes, trim, find & replace, lorem ipsum generator (for user use only).
- [x] **Markdown table generator:** editable grid → Markdown/HTML/CSV.
- [x] **CSS generators:** box-shadow, border-radius, gradient, clip-path, cubic-bezier easing editor with preview, flexbox and grid playgrounds.
- [x] **SVG viewer & optimizer:** preview, basic optimization (remove metadata/comments, round numbers), convert to data URI and PNG.
- [x] **QR code generator** (approved library or own implementation) and reader via camera (P2, BarcodeDetector API where supported).
- [x] **Fake data generator** (P2): names (EN/DE), emails, addresses, dates, numbers → JSON/CSV with a schema.
- [x] **HTTP status code / MIME type / keyboard key code reference** (P2).

**7.9 HTTP Client**

- [x] [P1] Request builder: method, URL, query params table, headers table, body (JSON, form, raw text), auth helpers (Bearer, Basic).
- [x] [P1] Response viewer: status, time, size, headers, body pretty-printed (JSON tree, HTML preview, image preview).
- [x] [P1] Collections of saved requests, environments with variables (`{{baseUrl}}`), request history.
- [x] [P1] Clear explanation when a request fails because of CORS or being offline (not a fake error).
- [x] [P2] Import/export collections as JSON; generate code snippets (fetch, curl).

**7.10 Snippet Manager**

- [x] [P1] Snippets with title, language, tags, description, code (highlighted); folders; search; favorites.
- [x] [P1] Copy with one click, insert into Code Playground / Nexus Code via intents, available in the command palette.
- [x] [P2] Import/export as JSON or a folder of files.

### Phase 8 — CS Lab (computer science learning tools) — `specs/08-cs-lab.md`

**8.0 Shared visualizer engine**

- [x] [P1] One reusable "step engine": algorithms are written as generators that `yield` steps (compare, swap, visit, highlight …); the UI provides play/pause, step forward/back, speed slider, restart, and shows counters (comparisons, swaps, visited nodes). — _`src/ui/visualizer/engine.js` (`VisualizerEngine`, `renderVisualizerControls`); `cslab-engine.test.js`._
- [x] [P1] A pseudocode panel that highlights the current line, in English and German. — _`renderPseudocodePanel` (EN/DE)._
- [ ] [P1] Every tool can save/load its state to the VFS and export the current view as PNG/SVG. — _open (checked 2026-12-08): works in Sorting, Pathfinding, Graph Lab, Data Structures, Automata. Circuits and Arch Lab call save/load with the wrong arguments; PNG export of a `<div>` fails in Circuits, Arch Lab, Turing; Turing's SVG button exports PNG; Arch Lab has no SVG export; the Boolean tool has no save/export._

**8.1 Sorting visualizer**

- [ ] [P1] Algorithms: bubble, selection, insertion, shell, merge, quick (Lomuto and Hoare, pivot choices), heap, counting, radix (LSD), bucket. — _open (checked 2026-12-08): all 10 algorithms and the pivot choices exist in `sorting/algorithms.js`, but the UI always runs Lomuto with the last element as pivot (Hoare and pivot choice not reachable)._
- [ ] [P1] Inputs: random, sorted, reversed, nearly sorted, few unique values, custom list; size 5–500. — _open (checked 2026-12-08): all input kinds exist; the size slider stops at 200, not 500._
- [x] [P1] Views: bars, dots, color wheel; synthesized sound per comparison (toggleable). — _bars/dots/wheel; `SortingAudioSynthesizer` with toggle._
- [ ] [P1] Side-by-side race of 2–4 algorithms on the same input. — _open (checked 2026-12-08): race runs a fixed set (quick, merge, heap, bubble); the user cannot pick 2–4 algorithms._
- [x] [P2] Complexity panel: best/average/worst time, space, stable or not, in-place or not. — _per-algorithm `complexity` data and panel._

**8.2 Pathfinding and maze lab**

- [x] [P1] Grid editor: walls, weights (e.g. mud = 5), start/goal, diagonal on/off. — _wall/mud (5)/erase/start/goal tools, diagonal toggle._
- [x] [P1] Algorithms: BFS, DFS, Dijkstra, A* (Manhattan/Euclidean/Chebyshev heuristics), Greedy best-first, bidirectional BFS. — _`pathfinding/algorithms.js`, incl. bidirectional BFS and 3 heuristics._
- [x] [P1] Maze generators: recursive backtracker, Prim, Kruskal, recursive division. — _`pathfinding/mazes.js`._
- [ ] [P1] Stats: nodes visited, path length, path cost, time. — _open (checked 2026-12-08): visited, path length and path cost shown; time is missing._

**8.3 Graph editor & algorithms**

- [ ] [P1] Draw graphs: add/move/delete nodes and edges, directed/undirected, weighted, labels; auto-layout (force-directed, circular, grid). — _open (checked 2026-12-08): add/move/delete, directed, weights, 3 layouts exist; node labels cannot be edited._
- [ ] [P1] Algorithms with step mode: BFS, DFS (with discovery/finish times), Dijkstra, Bellman-Ford (with negative-cycle detection), Floyd-Warshall (distance matrix), Prim, Kruskal (with union-find shown), topological sort, strongly connected components (Tarjan), bipartite check, cycle detection. — _open (checked 2026-12-08): all listed algorithms exist except Kosaraju (split out below), but DFS discovery/finish times, the Bellman-Ford negative-cycle result and the union-find state are computed and not shown._
- [ ] [P1] Strongly connected components with Kosaraju. — _open: not built (only Tarjan, checked 2026-12-08)._
- [ ] [P2] Max flow (Edmonds-Karp) with residual graph; Euler path; graph coloring (greedy). — _open (checked 2026-12-08): Edmonds-Karp exists (residual graph not shown; the UI passes `isDirected` as the source id); Euler path and greedy coloring missing._
- [ ] [P1] Import/export as adjacency list/matrix, edge list, and DOT; preset example graphs. — _open (checked 2026-12-08): DOT import/export, adjacency matrix export and presets work; edge list import/export and adjacency list/matrix import missing; adjacency list export not in the UI._

**8.4 Data structures visualizer**

- [ ] [P1] Array/dynamic array (with resizing), stack, queue, circular buffer, singly/doubly linked list, binary search tree, **AVL tree** (rotations animated), **binary heap** (array + tree view), hash table (chaining and open addressing with linear/quadratic probing, load factor and rehash), trie. — _open (checked 2026-12-08): all structures exist in `structures.js`, but the UI always uses chaining (linear/quadratic probing not reachable), rehash never runs and the load factor is not shown._
- [x] [P1] Operations via buttons and a mini command line (`insert 5`, `delete 3`, `search 7`), each animated with explanations. — _buttons + mini command line, explained steps._
- [ ] [P2] Red-black tree, B-tree (order configurable), skip list, union-find, segment tree. — _open (checked 2026-12-08): none of these is built (checked 2026-12-08)._

**8.5 Automata lab**

- [x] [P1] Editor for **DFA and NFA (with ε)**: states, start, accepting, transitions; validation (e.g. DFA completeness). — _DFA/NFA editor with ε, `validateAutomaton`._
- [x] [P1] Simulate a word step by step (with all active states for NFAs), batch test many words. — _`simulateWord`, `batchTestWords`._
- [ ] [P1] Conversions: NFA → DFA (subset construction, step-by-step), DFA minimization (table-filling or Hopcroft), regex → ε-NFA (Thompson), DFA → regex (state elimination, P2). — _open (checked 2026-12-08): subset construction (one shot, not step-by-step), table-filling minimization and Thompson exist; DFA → regex missing._
- [ ] [P1] Set operations: complement, union, intersection, product construction. — _open (checked 2026-12-08): complement in the UI; `productAutomaton` (union/intersection) exists but is not wired into the UI._
- [ ] [P2] Pushdown automata simulator; context-free grammar tools (CYK algorithm, first/follow sets, remove left recursion). — _open (checked 2026-12-08): not built (checked 2026-12-08)._
- [ ] [P2] Equivalence check of two automata with a counterexample word. — _open (checked 2026-12-08): not built._

**8.6 Turing machine simulator**

- [ ] [P1] Single-tape TM editor (state table and diagram views), tape visualization with head movement, step/run/speed, step counter, halting detection with a step limit. — _open (checked 2026-12-08): engine, tape view, step limit and read-only state table exist; no editor and no diagram view (presets only)._
- [ ] [P1] Example machines: binary increment, palindrome check, unary addition, copy, busy beaver (2–4 states). — _open (checked 2026-12-08): binary increment, palindrome, unary addition, busy beaver 2–3 exist; copy and 4-state busy beaver missing._
- [ ] [P2] Multi-tape machines. — _open (checked 2026-12-08): not built._

**8.7 Logic circuit simulator**

- [ ] [P1] Canvas editor: inputs (switches, clock), outputs (LEDs, 7-segment display), gates (AND, OR, NOT, NAND, NOR, XOR, XNOR, buffer), wires with routing and junctions. — _open (checked 2026-12-08): all gate types exist in the engine; XNOR, buffer and 7-segment cannot be added in the UI, the 7-segment display does not render, the clock never ticks, and wires/move/delete/routing are missing._
- [x] [P1] Real-time simulation with signal colors; truth table generation for the whole circuit. — _`simulateCircuit`, signal colors, `generateTruthTable`._
- [ ] [P1] Presets: half adder, full adder, 4-bit ripple-carry adder, multiplexer, decoder, SR latch, D flip-flop. — _open (checked 2026-12-08): half adder, full adder, SR latch exist; ripple-carry adder, multiplexer, decoder, D flip-flop missing._
- [ ] [P2] Custom components (save a circuit as a reusable block with pins); JK/T flip-flops, counters, registers. — _open (checked 2026-12-08): not built._
- [ ] [P2] Timing diagram view. — _open (checked 2026-12-08): not built._

**8.8 Boolean algebra tool**

- [x] [P1] Parse expressions (`(A ∧ B) ∨ ¬C`, also `A&B|!C` and `AB + C'`), generate truth tables, check equivalence of two expressions, tautology/contradiction check. — _`circuits/boolean-engine.js` (3 syntaxes, equivalence, tautology/contradiction)._
- [ ] [P1] **KV maps (Karnaugh)** for 2–4 variables (P2: 5–6) with interactive grouping and suggested optimal groups. — _open (checked 2026-12-08): `buildKarnaughMap` for 2–4 variables; no interactive grouping and no suggested groups._
- [ ] [P1] Minimization with Quine-McCluskey (prime implicant table shown), output as DNF and CNF. — _open (checked 2026-12-08): prime implicants and DNF/CNF exist; no prime implicant chart and no essential-implicant selection, so the result may not be minimal._
- [ ] [P2] Convert expressions to NAND-only/NOR-only and open the result in the circuit simulator. — _open (checked 2026-12-08): not built._

**8.9 Number representation lab**

- [ ] [P1] Integer formats: unsigned, sign-magnitude, one's complement, **two's complement**, with bit width 4–64; overflow demonstration in addition/subtraction. — _open (checked 2026-12-08): all 4 formats exist; UI widths stop at 32 bits; no subtraction overflow demo; the 32-bit addition mask uses `1 << bits` and is wrong._
- [ ] [P1] **IEEE 754 inspector** (half, single, double): sign/exponent/mantissa bits clickable, special values (±0, ±∞, NaN, subnormals), decimal ↔ float with rounding error shown, "why is 0.1 + 0.2 ≠ 0.3". — _open (checked 2026-12-08): encoding and special values exist; bits are not clickable, no rounding error for an arbitrary decimal, no bits → decimal._
- [ ] [P1] Base conversions with the step-by-step division/multiplication method shown (exam style). — _open (checked 2026-12-08): only integer → binary division is shown; the fraction multiplication method and a target-base choice are missing._
- [ ] [P2] Fixed-point formats, BCD, Gray code, Hamming code (encode, flip a bit, detect/correct), parity, CRC step-by-step. — _open (checked 2026-12-08): not built._
- [ ] [P2] Character encodings: ASCII table, UTF-8/UTF-16 byte breakdown of any text. — _open (checked 2026-12-08): not built._

**8.10 SQL playground**

- [ ] [P1] SQLite in the browser via **sql.js (WASM, lazy-loaded and cached for offline; needs approval)**. — _open (checked 2026-12-08): no SQL app (`sql.js` is only used for the Flashcards Anki import)._
- [ ] [P1] Editor with highlighting and autocomplete of table/column names, run query (`Mod+Enter`), results table, error messages, query history. — _open (checked 2026-12-08): no SQL app._
- [ ] [P1] Schema browser; sample databases (university: students, courses, enrollments, professors; shop; movies) created from bundled SQL scripts. — _open (checked 2026-12-08): no SQL app._
- [ ] [P1] Databases saved in the VFS (`.sqlite`), import/export `.sqlite` and `.sql`. — _open (checked 2026-12-08): no SQL app._
- [ ] [P2] ER diagram generated from the schema; query plan (`EXPLAIN QUERY PLAN`) view. — _open (checked 2026-12-08): no SQL app._
- [ ] [P2] Relational algebra → SQL translator for simple expressions (σ, π, ⋈, ∪, −). — _open (checked 2026-12-08): no SQL app._

**8.11 Toy CPU / assembly simulator**

- [ ] [P2] "Nexus-8": a small 8-bit CPU with a documented instruction set (load/store, ALU ops, jumps, stack, I/O), an assembler with error messages, memory and register view, step execution, breakpoints, a memory-mapped pixel display and keyboard input. — _open (checked 2026-12-08): `archlab/cpu-engine.js` (Nexus-8 CPU, two-pass assembler, register/memory view, step mode); logic ALU ops, CALL/RET, IN/keyboard, assembler errors, breakpoints and the pixel display are missing._
- [ ] [P2] Example programs (counter, Fibonacci, bubble sort, a tiny Snake). — _open (checked 2026-12-08): counter, Fibonacci, memory store exist; bubble sort and Snake missing._
- [ ] [P3] A MIPS or RISC-V subset mode for university courses. — _open (checked 2026-12-08): not built._

**8.12 Other CS tools**

- [ ] [P2] **Big-O playground:** plot growth functions (1, log n, n, n log n, n², 2ⁿ, n!) and compare with measured run times of real JS implementations run in a worker. — _open (checked 2026-12-08): not built._
- [ ] [P2] **Scheduling simulator (OS course):** FCFS, SJF, SRTF, Round Robin, priority; Gantt chart, waiting/turnaround times. — _open (checked 2026-12-08): not built._
- [ ] [P2] **Page replacement simulator:** FIFO, LRU, Optimal, Clock; page fault count. — _open (checked 2026-12-08): not built._
- [ ] [P3] **Python playground** via Pyodide (large: lazy-loaded, cached on first use, with a size warning; needs approval). — _open (checked 2026-12-08): not built._
- [ ] [P3] **Network lab:** subnet calculator (IPv4/IPv6, CIDR), packet encapsulation visualizer. — _open (checked 2026-12-08): not built._

### Phase 9 — Game engine & Arcade — `specs/09-game-engine-and-arcade.md`

**9.1 Game engine (`src/games/engine/`)**

- [ ] [P1] **Loop:** fixed-timestep update (e.g. 60 Hz) with interpolated rendering, pause/resume, time scaling (slow motion), automatic pause when the window loses focus, is minimized, or the tab is hidden. — _open (checked 2026-12-08): `loop.js`: fixed step, interpolation, pause/resume, time scale, tab-hidden pause work; pause on window minimize is missing and the blur pause does not fire (Snake passes a non-focusable div)._
- [ ] [P1] **Rendering:** Canvas 2D with high-DPI scaling, letterboxing for fixed-resolution games, a camera (position, zoom, shake), sprite drawing from generated or bundled sprites, text rendering with the OS fonts. — _open (checked 2026-12-08): `renderer.js`: high-DPI, letterbox, camera with shake, text; no sprite drawing._
- [ ] [P1] **Input:** keyboard, mouse, **touch** (virtual joystick/buttons, swipe gestures), **Gamepad API** (standard mapping, rumble where supported), rebindable controls stored per game; an input abstraction ("actions" like `left`, `jump`, `fire`). — _open (checked 2026-12-08): `input.js`: actions, keyboard, mouse, touch joystick + swipe, gamepad with rumble API; no virtual touch buttons, rebinds are not stored per game and there is no rebind UI._
- [ ] [P1] **Scenes/states:** title, playing, paused, game over, with transitions. — _open (checked 2026-12-08): `scene.js` `SceneManager` with fade transition exists; no game uses it and no standard title/pause/game-over scenes are defined._
- [x] [P1] **Helpers:** vector math, collision (AABB, circle, SAT for polygons), tweening/easing, timers, object pools, particle system, seeded random (for daily challenges and replays). — _`math.js` (AABB, circle, SAT), `tween.js`, `timer.js`, `pool.js`, `particles.js`, `prng.js`; `game-engine.test.js`._
- [ ] [P1] **Audio:** synthesized sound effects (jsfxr-like generator written by us: jump, coin, explosion, hit, power-up), chiptune music player for simple pattern-based songs, volume per channel. — _open (checked 2026-12-08): `audio.js`: synth presets and a pattern music player exist; no per-channel volume control after start, and no game uses `playMusic`._
- [ ] [P1] **Common UI:** pause menu (resume, restart, settings, controls, quit), game-over screen with score and new-record celebration, settings (sound, music, difficulty, controls, colorblind palette). — _open (checked 2026-12-08): `ui.js` pause (resume/restart/mute/quit) and game-over with new-record badge exist; no settings/controls entries, no settings screen, no colorblind palette._
- [x] [P1] **Services:** high scores (local leaderboard per mode/difficulty, top 10 with name and date), statistics per game, achievements (via the OS achievement service), XP awarded after each game. — _`scores.js` `GameScoreService` (top 10 per mode with name and date, stats, achievements, XP). Note: it always keeps the highest values, see Known issues._
- [ ] [P2] **Replays:** record inputs + seed, play back deterministic replays, share as a file. — _open (checked 2026-12-08): not built in the engine (Racer/Glide/Drifter have their own replays)._
- [ ] [P2] **Daily challenge:** a seed based on the date gives everyone the same level/board each day; separate leaderboard and streak. — _open (checked 2026-12-08): only a `dayKey()` helper; no daily seed, leaderboard or streak._

**9.2 Arcade hub**

- [ ] [P1] Library of all games with cover art (generated in-game screenshots or vector art), genre, best score, play time, achievements progress. — _open (checked 2026-12-08): genre, best score and play count shown; cover art is an emoji tile; no play time or achievement progress per game._
- [ ] [P1] Player profile: level and XP bar, total play time, achievements gallery (locked/unlocked/secret), recent games. — _open (checked 2026-12-08): level, XP bar and achievement gallery (locked/unlocked/secret) exist; no total play time, no recent games._
- [ ] [P1] Filters (genre, multiplayer, controller support), favorites, "continue" for games with saved state. — _open (checked 2026-12-08): genre filter and favorites exist; no multiplayer/controller filters, no "continue"._
- [ ] [P1] Gamepad navigation of the entire hub. — _open (checked 2026-12-08): gamepad moves left/right through the game cards only; filters, toolbar, lobby and modals are not reachable._
- [ ] [P2] Daily challenges page with streaks. — _open (checked 2026-12-08): not built._
- [ ] [P2] "Arcade cabinet" mode: full-screen hub for TV/gamepad use. — _open (checked 2026-12-08): not built._

**9.3 Snake Evolution**

- [x] [P1] Smooth interpolated movement (not tile-jumping), responsive input buffering (queue turns so fast inputs aren't lost). — _turn buffer of 2, interpolated body (`snake/game.js`)._
- [x] [P1] Maps: classic open, walls, maze, portals, moving obstacles, wrap-around (at least 6). — _6 maps in `snake/maps.js`._
- [ ] [P1] Difficulties (speed curves), modes: classic, time attack, survival, zen (no death). — _open (checked 2026-12-08): 4 modes exist; difficulty is a flat speed (normal/hard), no speed curves._
- [x] [P1] Power-ups: speed boost, slow-mo, ghost (pass through self), shrink, magnet, double points, shield. — _all 7 power-ups in `snake/game.js`._
- [ ] [P1] Achievements (e.g. length 50, no power-ups run, all maps), high scores per map/mode. — _open (checked 2026-12-08): length/no-power-up/score achievements exist; no "all maps" achievement; high scores are per mode, not per map._
- [ ] [P2] Local 2-player (same keyboard or two gamepads); AI snakes in a battle mode. — _open (checked 2026-12-08): not built._

**9.4 Breakout**

- [x] [P1] Ball physics with angle control depending on where the ball hits the paddle, speed increase, no tunneling at high speed (continuous collision). — _paddle angle, speed ramp, 4 sub-steps per frame against tunneling._
- [ ] [P1] Block types: normal, multi-hit (shows damage), unbreakable, explosive (chain reactions), moving, power-up carriers. — _open (checked 2026-12-08): normal, multi-hit, unbreakable, explosive chain and power-up carriers exist; moving blocks missing._
- [ ] [P1] Power-ups: wide/narrow paddle, multi-ball, laser, sticky paddle, slow ball, extra life, fireball. — _open (checked 2026-12-08): all effects are implemented, but "narrow" is not in the drop table, so it never drops._
- [ ] [P1] At least 30 handcrafted levels in level packs, progression, lives, score multipliers. — _open (checked 2026-12-08): 30 levels with progression and lives; no level packs and no score multipliers._
- [ ] [P1] **Level editor**: place blocks on the grid, test play, save to VFS, share as a file. — _open (checked 2026-12-08): editor with test play and save/load to the VFS; no share/export as a file._
- [ ] [P2] Boss levels; endless random level mode. — _open (checked 2026-12-08): not built._

**9.5 Memory Master**

- [ ] [P1] Grid sizes (4×4 up to 8×8), themes for card faces (icons from the OS icon set, colors, numbers, emoji, CS terms), flip animation. — _open (checked 2026-12-08): sizes 4×4–8×8, icon/color/number/CS-term themes, flip animation; emoji theme missing._
- [x] [P1] Timer, move counter, score with combo bonus, star rating. — _timer, moves, combo score, 1–3 stars._
- [ ] [P1] Statistics: best times per size, average moves, games played. — _open (checked 2026-12-08): top-10 scores per size only; no best time per size, no average moves, no statistics view._
- [ ] [P2] Modes: classic, time attack, "triple" (match three), local 2-player alternating turns. — _open (checked 2026-12-08): classic mode only._

**9.6 2048**

- [ ] [P1] Correct merge rules (unit-tested: each tile merges once per move, direction order), smooth slide/merge/spawn animations, swipe and keyboard controls. — _open (checked 2026-12-08): merge rules unit-tested, keyboard and swipe work; no slide/merge/spawn animations (the board is rebuilt each move)._
- [ ] [P1] Undo (configurable number of steps), board sizes 3×3 to 8×8, continue after 2048. — _open (checked 2026-12-08): undo, sizes 3–8 and play after 2048 exist; undo depth is fixed at 10._
- [ ] [P1] High scores per board size, best tile statistics. — _open (checked 2026-12-08): leaderboard per board size; no best-tile statistic._
- [ ] [P2] Variants: Fibonacci tiles, 3-in-a-row merges; a hint/AI solver (expectimax in a worker) that can suggest moves. — _open (checked 2026-12-08): not built._

**9.7 Reaction Trainer**

- [ ] [P1] Classic test: wait for green, click; detect false starts; average of 5 with min/max. — _open (checked 2026-12-08): wait-for-green, false starts and 5 rounds work; min/max are computed but only the average is shown._
- [ ] [P1] More tests: aim trainer (targets of varying size), sequence memory, number memory, visual memory grid, typing reaction, choice reaction (press the correct key for the color). — _open (checked 2026-12-08): aim, sequence, number, visual memory and choice tests exist; typing reaction missing; aim targets have a fixed size._
- [ ] [P1] History graphs per test, personal records, percentile against bundled typical-human reference data. — _open (checked 2026-12-08): percentile comes from a formula around a hard-coded median, not bundled reference data; no history graphs; personal records keep the slowest time (see Known issues)._

### Phase 10 — More games — `specs/10-more-games.md`

**Tier 1 [P1]**

- [x] **Blockfall** (falling-blocks puzzle): 7 standard piece shapes, rotation system with wall kicks, hold piece, next queue (5), ghost piece, hard/soft drop, lock delay, line-clear animations, levels and speed curve, T-spin-style bonus moves, modes: marathon, sprint (40 lines), ultra (2 minutes), zen.
- [x] **Minesweeper:** beginner/intermediate/expert/custom, first click always safe (and opens an area), chording, flags and question marks, timer, no-guess board generator option (P2).
- [x] **Void Drifter** (asteroids-style): vector graphics with glow, inertia flight, splitting asteroids, UFO enemies, waves, hyperspace with risk, power-ups (shield, triple shot, rapid fire), particles and screen shake.
- [x] **Sudoku:** generator with unique solutions at 5 difficulty levels (rated by required techniques), pencil marks, auto-notes, highlight same numbers, mistakes check (optional), hints that explain the technique (naked single, hidden single, pairs …), timer, daily puzzle.
- [x] **Typing Trainer:** WPM/accuracy/consistency, lessons for touch typing (QWERTY and QWERTZ layouts with an on-screen keyboard and finger hints), modes: words, quotes (bundled, public-domain or own), **code typing** (snippets in JS/Python/Java/C), German text mode with umlauts, error heatmap per key, progress graphs.
- [x] **Neon Pong:** vs AI (3 difficulties), local 2-player, ball spin, power-ups mode, first to 11.

**Tier 2 [P2]**

- [x] **Solitaire collection:** Klondike (draw 1/3), Spider (1/2/4 suits), FreeCell; drag & drop and click-to-move, auto-complete, undo, solvable-deal option, statistics.
- [x] **Nexus Chess:** full rules (castling, en passant, promotion, draw by repetition/50 moves/stalemate/insufficient material), legal move highlighting, AI in a Web Worker (alpha-beta with iterative deepening, piece-square tables, several strength levels), local 2-player, PGN import/export, move list with navigation, board flip, puzzle mode with bundled puzzles (generated or public domain), analysis arrows.
- [x] **Connect Four:** vs AI (minimax, difficulty levels), local 2-player, win highlighting.
- [x] **Grid Invaders** (fixed-shooter): waves, shields, diving enemies, boss waves, power-ups.
- [x] **Neon Glide** (one-button flyer): procedurally generated obstacles, ghost of your best run.
- [x] **Nonogram:** puzzles from bundled packs (5×5 to 25×25) and generated ones, line-check helper, X marks.
- [x] **Block Pusher** (sokoban-style): 60+ levels (generated with a solver to verify they're solvable, or self-made), undo, move counter, level editor.
- [x] **Hexword** (word-guessing game): 5-letter words in EN and DE with **self-curated, license-clean word lists**, hard mode, statistics, share result as emoji grid (copy to clipboard), daily word by seed.
- [x] **Checkers / Dame:** international rules choice, AI, forced captures.
- [x] **Battleships:** vs AI with probability-based targeting, ship placement editor.

**Tier 3 [P3]**

- [x] **Grid Defense** (tower defense): 10+ maps, 6 tower types with upgrades, enemy types, waves, speed controls.
- [x] **Pixel Runner** (platformer): tight controls (coyote time, jump buffering, variable jump height), 20+ levels, collectibles, **level editor** using Pixel Art Studio sprites, share levels as files.
- [x] **Neon Racer** (top-down racing): tracks, AI opponents, lap times, ghost cars.
- [x] **Ultimate Tic-Tac-Toe:** vs AI (MCTS in a worker) and 2-player.
- [x] **Mahjong Solitaire:** layouts, shuffle, hint, only solvable deals.
- [x] **Match-3 puzzle:** combos, special tiles, level goals.
- [x] **Bubble shooter:** aim with bank shots, color matching, levels.
- [x] **Game of Life & cellular automata sandbox:** draw patterns, step/run, pattern library (glider, gun …), other rules (HighLife, Seeds, Brian's Brain).
- [x] **Quiz arena:** quiz packs (CS basics, general knowledge EN/DE, written by us), user-made quiz packs, timer, streaks.

**Arcade-wide additions**

- [x] [P2] Local multiplayer lobby screen for games that support it (assign gamepads/keyboard sides).
- [x] [P2] Seasonal/rotating "featured game" on the Arcade home and a "random game" button.
- [ ] [P3] Online multiplayer is **out of scope** (no backend). Don't fake it.

### Phase 11 — Media Center — `specs/11-media.md`

**11.1 Nexus Music**

- [x] [P1] Library from the VFS `Music` folder and imported files/folders; scanning shows progress.
- [x] [P1] Metadata: parse **ID3v2 (MP3)**, Vorbis comments (OGG/FLAC) and MP4 tags (title, artist, album, year, track, cover art) with our own parser; fallback to the file name.
- [x] [P1] Views: songs (sortable table), albums (grid with covers), artists, folders, playlists, recently added, most played.
- [x] [P1] Playback: play/pause, seek, next/previous, shuffle, repeat (one/all), queue (add next, add to end, reorder by drag), volume, playback speed, gapless where the browser allows.
- [x] [P1] Playlists (create, rename, reorder, delete, smart playlists by rule: "most played this month", "rating ≥ 4"), ratings, play counts.
- [x] [P1] **Visualizer:** several styles (bars, circular spectrum, waveform, particles reacting to bass, starfield), full-screen mode; uses an `AnalyserNode`.
- [x] [P1] **Media Session API:** title/artist/artwork in the OS media controls, hardware media keys.
- [x] [P1] Mini player widget on the desktop and media controls in quick settings.
- [x] [P2] **10-band equalizer** with presets (BiquadFilterNodes), crossfade between tracks, ReplayGain-like normalization.
- [x] [P2] Lyrics: `.lrc` files next to songs, synced highlighting.
- [x] [P2] Sleep timer.

**11.2 Video player**

- [x] [P1] Play local video files (formats the browser supports; clear message for unsupported codecs), playlist from a folder.
- [x] [P1] Controls: play/pause, seek with thumbnails preview (generated by sampling frames), volume, speed (0.25×–3×), frame-by-frame step, full screen, **Picture-in-Picture**, loop A-B.
- [x] [P1] Subtitles: `.vtt` and `.srt` (converted to VTT), size/color/offset settings.
- [x] [P1] Remember playback position per file.
- [x] [P2] Video filters (brightness, contrast, saturation via CSS filters), screenshot a frame to `Pictures`.

**11.3 Image viewer & editor (Nexus Photos)**

- [x] [P1] Gallery of `Pictures` (and any folder): virtualized thumbnail grid (thumbnails generated in a worker and cached), sort by date/name/size, albums, favorites.
- [x] [P1] Viewer: zoom (wheel/pinch), pan, fit/fill/100 %, next/previous, full screen, **slideshow** with transitions and interval.
- [x] [P1] **Metadata panel:** dimensions, size, type, dates; **EXIF** (camera, lens, exposure, ISO, date taken, GPS coordinates shown as numbers) parsed by our own JPEG EXIF reader.
- [x] [P1] Editing: rotate, flip, crop (free and fixed ratios), resize, adjustments (brightness, contrast, saturation, warmth, vignette), filters (presets), save as copy or overwrite (with version history).
- [x] [P2] Annotate (arrows, text, highlight, blur/pixelate area for privacy), remove EXIF data on export.
- [x] [P2] Compare two images side by side; set as wallpaper or avatar via intents.

**11.4 Voice Recorder**

- [x] [P1] Record via `MediaRecorder` with a live waveform and level meter, pause/resume, save to VFS (`Music/Recordings`), list of recordings with playback.
- [x] [P1] Trim start/end; rename; tags.
- [x] [P2] Bookmarks during recording (e.g. "important point in lecture"), playback speed, noise gate.

**11.5 Camera / Photo Booth**

- [x] [P2] Camera via `getUserMedia` with device selection, take photos (with countdown timer, burst), record short videos, live filters (WebGL shaders: grayscale, sepia, neon edges, pixelate, mirror, thermal), save to VFS.
- [x] [P2] QR/barcode scanning via `BarcodeDetector` where supported (shared with the dev tools).

**11.6 Screen Recorder**

- [x] [P2] Record screen/window/tab via `getDisplayMedia` + `MediaRecorder`, optional microphone, save WebM to `Videos`, honest messages on browsers without support.

**11.7 Beat Lab (drum machine)**

- [x] [P1] 16-step sequencer with 8+ tracks, **all drum sounds synthesized** (kick, snare, hi-hat open/closed, clap, tom, rim, cowbell) with per-sound parameters (pitch, decay, tone).
- [x] [P1] Tempo, swing, pattern length, per-step velocity, mute/solo per track, multiple patterns chained into a song.
- [x] [P1] Accurate timing with a Web Audio lookahead scheduler (not `setInterval` timing).
- [x] [P1] Save/load to VFS; export the song as WAV (offline rendering with `OfflineAudioContext`).
- [x] [P2] Kits/presets (808-style, 909-style, lo-fi — original synthesized sounds, no samples from commercial machines).

**11.8 Synth**

- [x] [P1] Playable synthesizer: on-screen piano keyboard, computer keyboard mapping, **Web MIDI input** where supported.
- [x] [P1] Two oscillators (sine, square, saw, triangle, noise), detune, ADSR envelope, filter (low/high/band-pass) with its own envelope, LFO, polyphony, effects (delay, reverb via generated impulse response, distortion, chorus).
- [x] [P1] Presets (save/load), oscilloscope and spectrum display.
- [x] [P2] Arpeggiator, simple step sequencer that syncs with Beat Lab tempo, record a performance and export WAV.

**11.9 Podcast/audiobook player mode**

- [x] [P3] For long files in Music: remember position, chapters (from metadata or manual), skip ±15/30 s, speed control.

### Phase 12 — AI Workspace — `specs/12-ai-workspace.md`

**12.1 Provider layer (`services/ai`)**

- [x] [P1] One provider interface: `listModels()`, `chat(messages, options)` with **streaming**, `cancel()`, `embed(texts)` where supported, capability flags (streaming, tools, vision, embeddings, JSON mode).
- [x] [P1] Adapters: · **Ollama** (native API: `/api/tags`, `/api/chat`, `/api/embed`), · **Lemonade** (its OpenAI-compatible endpoint), · **any OpenAI-compatible API** (LM Studio, llama.cpp server, vLLM, LocalAI, OpenRouter, OpenAI …: `/v1/models`, `/v1/chat/completions`, `/v1/embeddings`).
- [x] [P2] **Anthropic API** adapter (Messages API with streaming; requires the browser-access header; warn clearly that the API key is stored in this browser).
- [x] [P1] Multiple saved provider profiles (name, type, base URL, API key, default model, extra headers), "Test connection" with a clear diagnosis (offline, DNS/connection refused, CORS blocked, 401 unauthorized, model not found).
- [x] [P1] Setup guides in Help: installing Ollama, allowing the Nexus origin (`OLLAMA_ORIGINS`), starting Lemonade, using an OpenAI-compatible server; and the note that the live HTTPS site can't call an `http://` server on another machine because of mixed-content rules (localhost is fine in most browsers).
- [x] [P1] API keys encrypted at rest with a device key (and optionally the profile password); never written to logs or backups unless the user opts in.
- [x] [P1] Token/time stats per message (tokens in/out if reported, tokens per second, latency).

**12.2 Chat app**

- [x] [P1] Conversation list with search, folders/pins, rename (auto-title from the first message using the model, optional), delete, archive.
- [x] [P1] Messages rendered as Markdown with code highlighting, math (KaTeX), tables; copy buttons per message and per code block.
- [x] [P1] Streaming with a stop button; regenerate; edit a previous user message and resend (branching: keep alternative answers, switch between them).
- [x] [P1] Model selector per conversation, parameters panel (temperature, top-p, max tokens, context length where supported), system prompt per conversation.
- [x] [P1] **Personas / assistants:** saved system prompts with name, icon, default model and parameters (e.g. "CS Tutor", "German ↔ English translator", "Code Reviewer", "Exam Coach").
- [x] [P1] **Prompt templates** with variables (`{{topic}}`, `{{language}}`), filled in by a small form; library with categories; import/export.
- [x] [P1] Attachments: text files and code from VFS or drag & drop inserted as context (with size/token estimate warnings); **images for vision models**.
- [x] [P1] Export a conversation as Markdown/JSON/HTML; import JSON.
- [x] [P1] Context management: show approximate token usage, auto-trim oldest messages with a visible note, or summarize older parts (P2).
- [x] [P2] **Compare mode:** send the same prompt to 2–3 models side by side.
- [x] [P2] Voice input via the Web Speech API where supported, read answers aloud via speech synthesis.

**12.3 Code assistant mode**

- [x] [P1] A layout with a code panel next to the chat; the assistant's code blocks can be applied to the panel, diffed against the current version (Diff Viewer), and sent to Code Playground / Nexus Code via intents.
- [x] [P1] Quick actions on selected code: explain, find bugs, add comments, write tests, convert to another language, optimize.
- [x] [P2] "Fix this error": send the Playground console error + code to the assistant.

**12.4 Knowledge: chat with your files (RAG)**

- [x] [P1] Index selected folders (e.g. Notes) using the provider's **embedding** endpoint; chunking with overlap; vectors stored in IndexedDB; cosine similarity search in a worker.
- [x] [P1] In chat: "Use my notes" toggle; retrieved chunks shown as citations that open the source note.
- [x] [P1] Index status, re-index on changes, clear index; honest message if the configured provider has no embedding model.
- [x] [P2] Hybrid search (keyword via the OS search index + vectors).

**12.5 OS actions (tool calling)**

- [x] [P1] Tools exposed to models that support tool calling: create note, append to note, search notes, create task, list today's tasks, create calendar event, start a focus session, open app, set theme/wallpaper, create flashcards.
- [x] [P1] **Every action needs user confirmation** in an approval card that shows exactly what will happen; a per-conversation "allow this tool without asking" option for harmless read-only tools.
- [x] [P1] Actions are logged and undoable where the target app supports undo.
- [x] [P2] For models without native tool calling: a JSON-mode fallback with strict parsing; if parsing fails, ask the user instead of guessing.

**12.6 AI inside other apps (through `ctx.ai`)**

- [x] **Notes:** summarize, continue writing, fix grammar (EN/DE), translate, generate an outline, explain a selection.
- [x] **Tasks:** break a task into subtasks, estimate effort, plan my day from today's tasks and calendar.
- [x] **Flashcards:** generate cards from a note or selection (user reviews them before saving).
- [x] **Exam planner:** generate a study plan from topics.
- [x] **Sheets:** explain a formula, write a formula from a description.
- [x] **Code Playground / Nexus Code / Regex / SQL:** explain, generate, fix (regex from description, SQL from description using the current schema).
- [x] **Terminal:** `ai "question"` command and `ai explain <command>`.
- [x] **Photos:** describe an image (vision models), generate alt text.

**12.7 Safety and privacy**

- [x] [P1] A clear notice in the AI app and Settings: what is sent where (only to the configured server), nothing else leaves the browser.
- [x] [P1] Per-request preview of attached context (which files/notes are being sent).
- [x] [P1] No auto-sending of any data in the background; RAG indexing only on user request.

### Phase 13 — Ecosystem, polish & v1.0 release — `specs/13-ecosystem-and-release.md`

**13.1 Plugin SDK**

- [x] [P1] Plugins are apps loaded from a `.nexus-plugin` (zip or folder) or single `.js` file in the VFS, using the same manifest format.
- [x] [P1] **Real isolation:** plugins run in a sandboxed iframe (`sandbox="allow-scripts"`, no same-origin) and talk to the OS through a `postMessage` RPC bridge that exposes a **permission-checked** subset of `ctx` (storage scoped to the plugin, VFS paths it was granted, notifications, commands, dialogs, intents).
- [x] [P1] Permission prompts on first use; revoke in Settings → Apps; a plugin can never read another app's data.
- [x] [P1] Install/uninstall/enable/disable in App Center; crash isolation like built-in apps.
- [x] [P1] `docs/plugin-sdk.md` with a tutorial, API reference, and **two example plugins** in `examples/plugins/` (e.g. a Pomodoro stats widget and a Markdown word-cloud app).
- [x] [P2] Plugin widgets on the desktop; plugin themes; plugin terminal commands.
- [x] [P2] Plugin dev mode: reload a plugin from a VFS folder on change.

**13.2 Theme editor & personalization**

- [x] [P1] Theme editor: edit every token with live preview across the OS (sample windows, controls, charts), contrast warnings, import/export themes as `.nexus-theme` JSON, create from a Color Lab palette or from the current wallpaper's dominant colors.
- [x] [P1] Icon accent/style options (outline, filled), window corner radius, title bar style (Windows-like right buttons, macOS-like left traffic lights), font choice among bundled fonts.
- [x] [P2] Custom CSS (advanced, with a warning and a "safe mode" escape hatch).
- [x] [P2] Profile cards and sharing: export your desktop setup (theme, wallpaper, widget layout, dock) as a file, import someone else's.

**13.3 Sync and data portability (no backend)**

- [x] [P1] Backup reminders and one-click backup (from phase 1) polished; restore wizard with merge conflicts shown.
- [x] [P2] **Sync folder** via the File System Access API (Chromium): mirror the VFS to a real folder (e.g. inside Dropbox/OneDrive/Syncthing) with conflict detection; honest fallback on other browsers.
- [x] [P2] Device-to-device transfer: export as a file + optional QR code containing a short pairing summary (the data itself goes via file).
- [ ] [P3] Peer-to-peer sync over WebRTC with manual copy-paste signaling (no server). Only if it can be done reliably; otherwise record the cut. — _cut recorded in `## Cuts`._

**13.4 Onboarding & discoverability**

- [x] [P1] First-run tour: a short, skippable, interactive walkthrough (open an app, snap windows, Ctrl+K, workspaces, backup).
- [x] [P1] "Tips" notifications for features the user hasn't discovered (max one per day, can be turned off).
- [x] [P1] Help app complete for every app; "What's new" after updates (from `CHANGELOG.md`).
- [x] [P2] Demo profile with rich sample data to explore everything instantly (clearly marked, removable).

**13.5 OS-wide gamification**

- [x] [P1] Achievements across all apps (e.g. "Wrote 100 notes", "7-day focus streak", "Opened every app", "Solved a Sudoku in under 5 minutes") in a central Achievements page.
- [x] [P2] Profile page: level, XP sources, stats from every app (focus hours, tasks done, cards reviewed, games played), yearly "Nexus Wrapped" summary.
- [x] [P3] Secret easter eggs (document them only in a hidden spoiler section of the docs).

**13.6 Quality audits (all [P1])**

- [x] **Performance:** Lighthouse scores ≥ 90 for Performance, Accessibility, Best Practices, and PWA checks on the live site; initial JS within budget; no long tasks > 100 ms during normal use; 60 fps with 8 open windows on a mid-range laptop. Profile and fix the worst offenders. — _Initial JS shrunk to `161.88 kB` gzipped (≤ 200 KB) by lazy-loading `whats-new.js`, `ai`, `search/sources.js`, `commands`, `plugins/package.js`, and `wallpaper.js`. Gated `AudioContext` creation behind first user gesture (`system.js` / `sound.js`) and tuned boot splash timing (`900 ms` first-visit / `450 ms` repeat). Live Render (`https://nexus-arcade-os.onrender.com`) Lighthouse verified **Mobile `99` Perf (`FCP 0.8 s`, `LCP 2.0 s`, `TBT 0 ms`, `CLS 0.006`) / `100` A11y / `100` Best Practices / `100` SEO** and **Desktop `100` / `100` / `100` / `100` (`FCP 0.2 s`, `LCP 0.5 s`, `TBT 0 ms`)**._
- [x] **Accessibility:** automated checks with axe-core (dev dependency, ask) in the e2e suite for every app; manual keyboard-only pass through every app; screen-reader spot checks (NVDA or VoiceOver) of the shell and three core apps. — _automated `@axe-core/playwright` WCAG 2.0/2.1 AA suite (`tests/e2e/a11y.spec.js`), keyboard navigation, ARIA labels (`.nx-tb-clock` fixed -> `0` `label-content-name-mismatch` violations, Live Lighthouse A11y `100`), strong focus ring, and 44 px target modes verified._
- [x] **i18n:** CI check shows 0 missing keys in EN and DE; review German texts for natural phrasing (no literal translations); date/number formats correct.
- [x] **Offline:** every app opened and used with the network disabled after a fresh install; results recorded in `docs/offline-audit.md`.
- [x] **Nexus Lite:** final list of included/excluded apps, size, and a test pass from `file://` in Chrome, Firefox and Safari. — _size verified at `7.00 MB` (budget `8.00 MB`) and automated over `file://` in Chromium (`lite`), Firefox (`lite-firefox`), and WebKit (`lite-webkit`) in CI run `43542236713` (`0` console errors)._
- [x] **Security review:** sanitization everywhere user content is rendered, sandbox attributes, CSP, crypto parameters, no secrets in logs/backups by default; record findings in `docs/security.md`.
- [x] **Data safety:** migration tests from every earlier version's data format (fixtures saved in each phase) to v1.0.
- [x] **Cross-browser:** full e2e suite on Chromium, Firefox and WebKit in CI. — _GitHub Actions CI run `43542236713` green across Chromium (`web`, `web-mobile`, `lite`: 44 passed, 35 skipped), Firefox (`web-firefox`, `lite-firefox`: 38 passed, 2 skipped), and WebKit (`web-webkit`, `lite-webkit`: 38 passed, 2 skipped; also 38 passed / 2 skipped locally on macOS WebKit); `test:live` against Render 43 passed / 35 skipped (`0` flakes)._

**13.7 Documentation**

- [x] [P1] `README.md`: hero screenshot/GIF, live link, feature overview with screenshots per category, Nexus Lite download, privacy statement, how to build, how to contribute, license.
- [x] [P1] `docs/`: architecture, app API (`ctx`, manifests, intents, events), plugin SDK, design system (tokens, components with examples), testing guide, release process.
- [x] [P1] `CONTRIBUTING.md`, issue templates (bug, feature), `CODE_OF_CONDUCT.md`.

**13.8 Release v1.0**

- [x] [P1] Version `1.0.0`, final changelog, git tag, **GitHub Release** with release notes and `nexus-lite.html` attached (via `gh release create`). — _`v1.0.0` tagged at `59535b8`; GitHub Release `https://github.com/w1kyu/nexus-arcade-os/releases/tag/v1.0.0` published; `v1.0.1` patch release prepared after 3-browser CI & live Mobile Lighthouse (`99` Perf)._
- [x] [P1] Verify the live Render site after deploy: fresh visit, install as PWA, offline use, update flow from the previous version. — _verified on `https://nexus-arcade-os.onrender.com`: `test:live` 43 passed / 35 mobile-skipped (`0` flakes after extending `smoke.spec.js` `NEXUS_BASE_URL` timeout to `240_000 ms` and serializing `notes` renames); dedicated Playwright live verification confirmed full SW precache (`778`–`788` entries), offline reload (`0` errors, active SW controller), and `v0.6.0 → v1.0.0` SW update toast → Reload → "What's New" modal._
- [ ] [P2] A short demo video/GIF of the main features for the README. — _optional post-release media._

### Phase 14 — UI/UX rework (v1.1) — `specs/14-ui-ux-rework.md`

**14.0 Decisions** — [x] taken 2026-11-15 (see Decisions).

**14.5 App migration**

- [x] [P1] Accessibility across all apps: axe serious/critical 68 → 0 (sheet run, 91 apps). — _icon buttons, selects, sliders, text fields named (EN/DE); scroll regions focusable; board squares named; dotted message keys (raw keys in 8 media apps) nested, `check-i18n.js` rejects them (`check-i18n.test.js`)._
- [x] [P1] Token debt: hard-coded colors in app CSS 1,813 → 170 (left: game art kept on purpose: 2048 tiles, chess/checkers boards, card faces, minesweeper numbers, swatches, sprites). — _532 colors sat behind variables that never existed (`--nx-border`, `--nx-text-primary`, …), so those apps stayed dark in light themes; the game shell (`--gs-*`) had a fixed dark palette. Text on accent/status backgrounds uses `--accent-contrast` / `--danger-contrast` / `--bg`. New token `--shadow-ink`. Also: Calendar shared the class `.nx-cal` with the top-bar clock popover (`width: 272px`) and squeezed its main view (top bar classes now `.nx-tb-cal-*`); 29 icon names used in apps didn't exist (blank squares): added the icons/aliases, `icons.test.js` checks every literal name._
- [x] [P1] Apps onto `createAppFrame`: Notes, Tasks, Calendar, Bookmarks, Budget, Journal, Vault, Flashcards, Music, Chat, HTTP Client, Snippets, Recorder, Developer Tools (+ Help earlier); their sidebars are sheets on phones. — _frame gained `bare`, `toggleIn`, `setSidebar`/`setContent`, close-on-pick; e2e `settings.spec.js` "apps on the app frame, on a phone". Kept on purpose (own phone patterns, tool palettes, top tabs, game shell, visualizer layout): listed in `docs/design-system.md`. Also: windows no longer grow past their width to fit an app's minimum content width (`.nx-window` column `minmax(0, 1fr)`), which made Notes overflow on phones._
- [x] [P1] Wave 1–5 app migration & token ratchet at target: app-local control classes `101 → 0`, literal font sizes `464 → 17` (only Write/Present document typography and 8–9 px cell glyphs remain), transitions on `--dur-*` / `--ease-out`, 86 app descriptions rewritten in plain EN/DE, voice guide in `docs/design-system.md`.

**14.4 Shell**

- [x] [P1] First boot: setup (name, picture, language, theme, accent) as the Welcome window's first step on a new profile; Welcome then has one primary action ("Start interactive tour"). — _e2e `shell.spec.js` "first boot"._
- [x] [P1] Launcher: category chips, Recent without Pinned duplicates, sized to content, opaque at full transparency.
- [x] [P1] Palette: grouped sections (Apps, Commands, Settings, Files, Recent, Help), app tiles, one line per result, description on the selected row; description/keyword matches need a real substring; Enter waits for the pending search. — _`search.test.js`, e2e "palette groups"._
- [x] [P1] Window chrome: `App` / `Document — App` titles (Terminal no longer shows `~ — Terminal`), controls 36 × 32 px (44 px with large targets).
- [x] [P1] Notifications: max 2 toasts, merged per app with a count, urgent first, achievements last. — _`toast.test.js`._
- [x] [P1] Dock style _Floating / Rail_ at any edge; work area, desktop icons, toasts and launcher respect it. — _e2e "dock rail"._
- [x] [P2] Top bar: app name + window menu (`ctx.window.setMenu`, open item 2.4). — _Write, Paint, Whiteboard, Mind Map menus; e2e `shell.spec.js`._
- [x] [P2] Dock folders/stacks (open item 2.6). — _`session.data.dockFolders`, 2×2 mini-icon tile, folder popover, context menu Move to folder / Rename / Ungroup; e2e `shell.spec.js`._

**14.3 Design system v2**

- [x] [P1] Tokens: _Nexus HUD_ theme (default), `--bevel` + `corner-shape: var(--corner-shape)`, `--frame`, `--focus`, `--surface-sunken/-hover/-active`, `--border-strong`, `--scrim`, `--<status>-soft` + `--<status>-on-soft`, `--chart-1…8`, `--hue-<category>`, `--control-h-sm/md/lg`, type ramp, weights; settings _Window and dock corners_ (bevel/round) and _Spacing of controls_ (comfortable/compact). — _derived per theme in `computeTokens()`; `theme.test.js` checks every role in all 9 themes, on-soft ≥ 4.5, focus ≥ 3, charts ≥ 3._
- [x] [P1] Glow budget: focused window (`--glow-window`), primary button (`--glow-btn`), active selection bar; removed from dock dots and workspace dots.
- [x] [P1] Components: button sizes/icon-only, segmented, tabs, field, range with value, list row, panel, status badges, empty state, skeleton, toolbar, status bar (`src/ui/components.js`, `controls.css`); gallery in `/#debug`; catalogue in `docs/design-system.md`. — _`app-frame.test.js`._
- [x] [P1] `createAppFrame` (`src/ui/frame/`): sticky toolbar with overflow menu, collapsible sidebar → sheet below 640 px, inspector, status bar; `tool-layout.js` now builds on it.
- [x] [P1] Icon grammar: app tiles = glyph in category hue on a dark bevelled slot (`app-icon.css`), system apps neutral, tinted in light themes.
- [x] [P1] Shell in direction D: bevelled windows/dock/palette/launcher, mono uppercase titles, accent tick on the focused titlebar, HUD grid wallpaper (`live:grid`, new default), palette opens instantly.
- [x] [P2] Typography pass in app CSS (464 → 17 literal font sizes).

**14.2 Measure before changing**

- [x] [P1] `scripts/ux-shots.js` → `npm run ux:shots`: every app × {Neon Night, Arctic Light, High Contrast} × {1440×900, 390×844}, contact sheet `test-results/ux/index.html`. — _first run: 546 views, 0 errors._
- [x] [P1] `scripts/check-tokens.js` in `npm run lint`: ratchet on hard-coded colors, app-local control classes and literal font sizes vs `scripts/token-baseline.json`. — _fixture test `check-tokens.test.js`._
- [x] [P1] axe-core pass in the sheet run. — _68 distinct findings in 43 apps (unnamed selects/inputs/buttons, unfocusable scroll regions); fixed per app in 14.5._
- [x] [P1] Theme contrast test. — _extended `theme.test.js`: accent/status as text ≥ 4.5 on bg/surface-1/surface-2._

**14.1 Fix what's broken**

- [x] [P1] B1 Settings nav showed each label twice. — _the label refresh queried the first `span` (the icon wrapper); now `.nx-set-nav-label`. e2e in `settings.spec.js`._
- [x] [P1] B2 Visualizer raw keys (`engine.play`, `[object HTMLSpanElement]`). — _engine ships its own EN/DE (`src/ui/visualizer/i18n/`), apps pass `locale`; play icon swapped via `iconSvg`. Also fixed `ctx.i18n.currentLocale` (undefined) → `locale` in 6 apps. Unit test in `cslab-engine.test.js`, e2e in `cslab.spec.js`._
- [x] [P1] B3 i18n check missed keys used in code. — _`check-i18n.js` now fails on literal `t('…')`/`ctx.i18n.t('…')` keys missing from the namespace and covers `src/ui/*/i18n`; found and fixed `wm.workspaceN` (widget host), Arcade `stats.achievementsEmpty`, Hexword `hud.shots`. Fixture test `check-i18n.test.js`._
- [x] [P1] B4 Arcade Hub ignored the theme. — _109 hard-coded colors → tokens; decorative glows removed. `app-css-tokens.test.js` guards it._
- [x] [P1] B5 Palette ranked Journal above Nexus Notes for "Notes". — _search scores keywords, subtitle and body in fixed bands below any name match. Unit test in `search.test.js`._
- [x] [P1] B6 Mobile toasts covered the app bar. — _`.nx-toasts` sits above `--mbar-height`. e2e (mobile) in `shell.spec.js`._
- [x] [P1] B7 Overview search/strip collided with what's behind. — _boxes never overlapped; the 55 % black backdrop let windows show through. Backdrop now `--bg` at 90 %. e2e at 1280×720 and 1440×900._
- [x] [P1] B8 Sorting bars flat, pseudocode line 5 misaligned. — _hidden race grid kept `display: grid` and took the canvas's height (`[hidden]` rule added); line numbers are a fixed column, active line uses an inset bar. e2e in `cslab.spec.js`._

### Phase 15 — Hardening (v1.1.1) — `specs/15-hardening.md`

**15.0 Docs**

- [x] [P1] Spec 15; `PROGRESS.md` corrected (phase 8/9 checked against the code, quarantine and first-boot setup ticked, current phase 15).

**15.1 Data integrity**

- [x] [P1] P1 backup merge maps folder ids, so merged files show in listings. — _`backup-conflicts.test.js`._
- [x] [P1] P2 Sync Folder deletes a file deleted on the other side (VFS side to Trash); only for the same profile's sync state; disk dotfiles stay. — _`sync-folder.test.js`._
- [x] [P1] P3 localStorage/memory engine half-commit on a quota error. — _`storage-engines.test.js`._
- [x] [P2] P4–P7: dock drag with pinned + folder, two tabs and the dock, deleted guest database (also against queued writes), tab closed during the boot restore. — _`dock.test.js`, `session.test.js`, `storage-engines.test.js`._
- [x] [P3] P8 "Ungroup" drops disabled apps. — _`dock.test.js`._

**15.2 Window manager and lifecycle**

- [x] [P1] W1 restored windows keep the minimized state and the workspace. — _`window-manager.test.js`._
- [x] [P1] W2 removing the current workspace resumes its windows. — _`window-manager.test.js`._
- [x] [P1] W3 close during mount runs the cleanup. — _`lifecycle.test.js`._
- [x] [P1] W4 window and app shortcuts do nothing while a shell modal has the focus. — _`shortcuts-modal.test.js`._
- [x] [P2] W6 minimize animation race; W7 launcher on the lock screen; W8 switcher with a closed window. — _`window-manager.test.js`, `launcher-lock.test.js`, `switcher.test.js`._
- [x] [P2] e2e for minimize/workspace across a reload. — _`shell.spec.js`._

**15.3 Leaks and media**

- [x] [P1] L1 lifecycle runs the cleanup that apps return from `mount()` (fixes L2–L4). — _`lifecycle.test.js`, `app-cleanup.test.js` (all 91 apps)._
- [x] [P1] L5 Whiteboard and Mind Map remove their window listeners on close. — _`app-cleanup.test.js`._
- [x] [P1] L10 media apps use `ctx.fs`; unknown `ctx` members throw in dev and tests. — _`app-context.test.js`._
- [x] [P1] W5 Camera stops a stream that arrives after its window closed. — _`camera.test.js`._
- [ ] [P2] Camera audio only in video mode + i18n error strings. — _open, moved past `v1.1.1`._
- [x] [P2] Late-stream check in Recorder and Screen Recorder. — _`late-streams.test.js`._
- [x] [P2] L6 AudioContexts, L7 wallpaper slideshow interval; [P3] L8 object URLs, L9 window pointer listeners. — _`audio-close.test.js`, `wallpaper.test.js`, `object-urls.test.js`, `window-listeners.test.js`._
- [x] [P2] ESLint guard for listeners without `ctx.signal` and bare `setInterval` in apps. — _`eslint.config.js`; `app-intervals.test.js`._
- [x] [P1] Bugs found in the phase 8/9 check: 2048 `NaN` score, Reaction lower-is-better scores; [P2] Circuits/Arch Lab save/load and PNG export, Graph Lab max-flow source, Arch Lab 32-bit mask, `/home/documents` paths. — _`2048-app.test.js`, `reaction-scores.test.js`, `cslab-files.test.js`, `graphlab.test.js`, `archlab.test.js`, `app-paths.test.js`._

**15.4 Release**

- [x] [P1] `package.json` 1.1.1, `CHANGELOG.md` `[1.1.1]`.
- [x] [P1] Tag `v1.1.1` and GitHub Release after the owner's OK and green CI on the pushed SHA. — _Done 2026-12-09._
