# Phase 15 — Hardening (v1.1.1)

Goal: fix the bugs that lose data, leak listeners or leave the camera on, before any new feature. Each fix gets a regression test that fails before the fix. No new features in this phase.

Status: **15.0–15.3 partly done 2026-12-08** (the High and the reproduced Medium findings). The Low findings and the rest of the Medium findings stay open below. `v1.1.1` is versioned, not tagged.

---

## Audit (2026-12-08, `v1.1.0` at `31b5f2b`)

How: a fresh clone with `npm ci`, all gates, a read of the window manager, the lifecycle and the backup code, and throwaway Vitest repros. All gates were green, so none of these bugs showed in CI.

### Findings

| #   | Severity | Where                                                                             | What                                                                                                                          |
| --- | -------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| L1  | High     | `src/kernel/lifecycle.js`                                                         | 30 apps return a cleanup function from `mount()`. The lifecycle only called `.unmount`, so the cleanup never ran.             |
| L2  | High     | 2048                                                                              | After 2048 closed, W/A/S/D did nothing in any text field (ghost `keydown` handler, effect of L1).                             |
| L3  | High     | Engine games                                                                      | Blockfall, Breakout, Drifter, Pong, Snake, Memory kept their game loop running after close (effect of L1).                    |
| L4  | Medium   | Arcade                                                                            | Gamepad polling never stopped; A on a gamepad launched a game after Arcade closed (effect of L1).                             |
| L5  | High     | Whiteboard, Mind Map                                                              | No cleanup at all: window `resize`/`keydown` listeners stayed, Space was blocked in editors, Ctrl+S overwrote a closed board. |
| L10 | High     | 9 media apps                                                                      | Calls to `ctx.vfs`, which does not exist. Camera never saved a photo; the errors were silent.                                 |
| P1  | High     | `src/services/backup/backup.js`                                                   | "Merge" restore kept backup folder ids, so merged files pointed at folders that did not exist and vanished from listings.     |
| P2  | High     | `src/services/backup/sync-folder.js`                                              | Sync Folder copied a file back when the other side had deleted it.                                                            |
| W1  | Medium   | `window-manager.js`, `shell.js`                                                   | Minimized windows came back un-minimized after a reload; the saved current workspace was overridden.                          |
| W2  | Medium   | `window-manager.js`                                                               | Removing the current workspace froze every visible window (they stayed suspended).                                            |
| W3  | Medium   | `src/kernel/lifecycle.js`                                                         | Closing a window while its app was still mounting never ran the app's cleanup.                                                |
| W4  | Medium   | `src/services/commands/shortcuts.js`                                              | Window and app shortcuts fired while a shell modal (palette, dialog) had the focus.                                           |
| W5  | Medium   | `src/apps/camera/index.js`                                                        | Closing Camera during the permission prompt left the camera on.                                                               |
| W6  | Low      | `window-manager.js`                                                               | Minimize animation race: a fast unminimize/focus/close lets the old animation finish and hide the window.                     |
| W7  | Low      | `src/shell/launcher/launcher.js`                                                  | The modifier tap opens the launcher behind the lock screen.                                                                   |
| W8  | Low      | `src/shell/wm/switcher.js`                                                        | The switcher throws when a window in its list closes while it is open.                                                        |
| P3  | Medium   | `engine-memory.js`, `engine-localstorage.js`                                      | A quota error half-commits a transaction.                                                                                     |
| P4  | Medium   | `src/shell/dock.js`                                                               | Dock drag throws when a pinned app is also in a folder.                                                                       |
| P5  | Medium   | `src/shell/session.js`                                                            | Two tabs overwrite each other's dock state.                                                                                   |
| P6  | Medium   | `engine-idb.js`, `lock.js`                                                        | A deleted guest profile's database comes back (plausible, not reproduced).                                                    |
| P7  | Low      | `shell.js`                                                                        | A tab closed during the boot restore loses windows (plausible, not reproduced).                                               |
| P8  | Low      | `src/shell/dock.js`                                                               | Dock "Ungroup" drops disabled apps.                                                                                           |
| L6  | Medium   | Synth, Screen Recorder                                                            | `AudioContext`s are never closed.                                                                                             |
| L7  | Medium   | `src/shell/desktop/wallpaper.js`                                                  | The slideshow interval multiplies when `apply()` calls overlap.                                                               |
| L8  | Low      | Music, Recorder, Photos, lock screen                                              | Object URLs are never revoked.                                                                                                |
| L9  | Low      | Photos, Automata, Pathfinding, Graph Lab, Nonogram, Breakout editor, Life, Runner | Window-level pointer listeners per open keep the detached app DOM alive.                                                      |

---

## 15.0 Docs

- [x] [P1] This spec. — _Done 2026-12-08._
- [x] [P1] `PROGRESS.md`: current phase 15; phase 8 and 9 checklists checked item by item against the code (done items ticked, the rest marked open with what is missing); Kosaraju split from Tarjan; quarantine (1.2) and first-boot setup (2.1) ticked. — _Done 2026-12-08._

## 15.1 Data integrity

- [x] [P1] P1 merge restore. — _Done: `mergeVfs()` handles VFS nodes by path depth and maps backup ids to local ids; a path that exists locally keeps its local id ("keep" skips it, "overwrite" replaces it); a new node whose id is in use gets a fresh id; content follows the id map. Test: `backup-conflicts.test.js` (listing after merge in both modes, restore into the same profile)._
- [x] [P1] P2 Sync Folder deletes. — _Done: a file on one side only that is in the previous manifest and unchanged is deleted on the other side (VFS: to Trash; disk: `removeEntry`); a changed file is still copied. The summary shows the count (EN/DE). Test: `sync-folder.test.js`._
- [x] [P1] P3 quota half-commit: serialize every touched store first, restore all of them on `QuotaExceededError`. — _Done: the persistence adapter has `saveAll()`; the localStorage adapter serializes all stores, then writes, and puts back the previous entries when a write throws. Header comment corrected. Test: `storage-engines.test.js` (quota error in the second store of a migration)._
- [x] [P2] P4 dock drag with a pinned app that is also in a folder. — _Done: the drop only measures pinned apps that have a dock button. Test: `dock.test.js`._
- [x] [P2] P5 two tabs: save only changed session keys; relay dock changes over the broadcast channel. — _Done: a save keeps the stored `pinned`/`dockFolders`/`recentApps` unless this tab changed or received them; `session:dock-changed` is relayed to the other tabs. Test: `session.test.js` (two tabs, shared store, fake BroadcastChannel)._
- [x] [P2] P6 deleted guest database: mark the engine closed after `deleteDatabase`. — _Done: every engine (IndexedDB, localStorage, memory) closes its open handles for a database it deletes; a later write rejects with `InvalidStateError` instead of re-creating it. Test: `storage-engines.test.js` (all three engines)._
- [x] [P2] P7 boot restore: pause session saves during the restore loop. — _Done: `session.pause()`/`resume()` around the restore loop in `shell.js`; a save asked for while paused runs after `resume()`. The restore queue was already cleared in `wm.endRestore()` (W1). Test: `session.test.js` (pagehide save during the loop writes nothing)._
- [x] [P3] P8 "Ungroup" keeps disabled apps. — _Done: "Ungroup" pins the apps of the saved folder, not the filtered copy the dock shows. Test: `dock.test.js`._

## 15.2 Window manager and lifecycle

- [x] [P1] W1 restore keeps minimized state and workspace. — _Done: `wm.beginRestore()`/`endRestore()` around the restore loop in `shell.js`; while restoring, focus only updates the MRU list; a window that starts minimized or on another workspace is suspended at once. Test: `window-manager.test.js` (jsdom, real lifecycle)._
- [x] [P1] W2 removing the current workspace. — _Done: `setWorkspaces()` reconciles suspend state for every window and emits `workspace:changed` when the current workspace changes. Test: `window-manager.test.js`._
- [x] [P1] W3 close during mount. — _Done with L1: the lifecycle runs the cleanup when the window closed while `mount()` was pending. Test: `lifecycle.test.js`._
- [x] [P1] W4 shortcuts under a shell modal. — _Done: `inShellModal()` in `shortcuts.js`; while the focus is in `[aria-modal="true"]` outside a window, only global shortcuts run, and `when` checks see no focused app (`commands.isAvailable(id, override)`). Test: `shortcuts-modal.test.js`._
- [x] [P2] W6 minimize animation race: keep the `Animation` on the window, cancel it on unminimize/focus/close. — _Done: `w.minimizing` holds the animation; `cancelMinimize()` runs in unminimize, focus and close, and a second minimize during the animation does nothing. Test: `window-manager.test.js` (fake `animate`, unminimize/focus/close during the animation)._
- [x] [P2] W7 no launcher on the lock screen. — _Done: `shortcuts.enabled` is readable; the Mod tap only counts while it is true. Test: `launcher-lock.test.js`._
- [x] [P2] W8 switcher: filter closed windows, cancel on blur. — _Done: `render()` drops closed windows (and runs on `window:closed`); window `blur` cancels. Test: `switcher.test.js`._
- [x] [P2] e2e: minimize, reload, still minimized; empty workspace 4 current, reload, workspace 4. — _Done: `shell.spec.js` "a minimized window and an empty current workspace survive a reload" (web project)._

## 15.3 Leaks and media

- [x] [P1] L1 lifecycle runs returned cleanups. — _Done: the lifecycle accepts an instance or a cleanup function from `mount()` (`AppCleanup` in `types.d.ts`) and runs it once on close and on crash. Tests: `lifecycle.test.js`; `app-cleanup.test.js` launches and closes all 91 apps, checks that each cleanup runs once and that no closed app still takes keys._
- [x] [P1] L2–L4 follow from L1. — _Done: the returned cleanups call `game.dispose()` (6 engine games) and cancel Arcade's gamepad loop; 2048 no longer blocks WASD (`app-cleanup.test.js`)._
- [x] [P1] L5 Whiteboard and Mind Map. — _Done: window listeners use `{ signal: ctx.signal }`. Test: `app-cleanup.test.js` (keys not blocked, no file write after close)._
- [x] [P1] L10 `ctx.vfs` → `ctx.fs`, strict ctx. — _Done: 23 apps fixed (also `ctx.params/intent/args`, `ctx.i18n.lang`, `ctx.notifications.notify`, `ctx.notify.*`, `ctx.clipboard.read/write`, `ctx.dialog.show*Dialog`, `ctx.storage.get/set`). In dev builds and tests `createAppContext` returns a strict proxy: an unknown member throws a `TypeError` that names it. ESLint `no-restricted-properties` names the fix for `ctx.vfs/params/intent/args`. Tests: `app-context.test.js` (strict proxy, Camera saves a photo, static scan of `ctx.<ns>.<member>`)._
- [x] [P1] W5 Camera after close. — _Done: a start token; a stream that arrives after close or after a newer start is stopped. Test: `camera.test.js`._
- [ ] [P2] Camera: request audio only in video mode; move the error strings to `i18n/{en,de}.json`.
- [x] [P2] Same late-stream check after `getUserMedia`/`getDisplayMedia` in Recorder and Screen Recorder. — _Done: both check `ctx.signal.aborted` after each prompt and stop the late streams (Screen Recorder also after the mic prompt); a `starting` flag ignores a second Record click while a prompt is open. Test: `late-streams.test.js`._
- [x] [P2] L6 close `AudioContext`s (Synth unmount, Screen Recorder stop/unmount). — _Done: Synth closes its context on unmount; Screen Recorder keeps the mic mixer and closes it on stop, unmount and a failed start. Test: `audio-close.test.js`._
- [x] [P2] L7 wallpaper: generation counter in `apply()`, anchored settings regex, revoke the previous object URL. — _Done: `apply()` and `showImage()` drop results of an older generation (no object URL is created for them); the slideshow timer starts before the first image loads; the settings regex is anchored, and Fit/Dim/Blur only restyle (`applyLook()`). Test: `wallpaper.test.js`._
- [x] [P3] L8 revoke object URLs on replace and in cleanup. — _Done: Music keeps one URL (the current track), Recorder revokes the player URL on the next pick and on close and the download URL after the click, Photos tracks its URLs and revokes them on close, the lock avatar revokes after load. Test: `object-urls.test.js`._
  _Found while fixing:_ Photos "Set as wallpaper" stored a blob URL, which the wallpaper does not read; it now stores `image:<path>`.
- [x] [P3] L9 window pointer listeners get `{ signal: ctx.signal }`. — _Done: the 8 sites pass `{ signal: ctx.signal }`; the Breakout editor has its own AbortController that `destroy()` aborts (it opens many times per window). Test: `window-listeners.test.js`._
- [x] [P2] ESLint guard: `window`/`document.addEventListener` without options and bare `setInterval` in `src/apps/**`; the message names `ctx.signal` / `ctx.timers`. — _Done: `no-restricted-syntax` block in `eslint.config.js`. It flags the pre-L9 Photos listeners and the old Clock stopwatch. Of 49 hits: 24 listeners got `{ signal: ctx.signal }`; the Clock stopwatch and the Camera self-timer and QR scan moved to `ctx.timers` (the stopwatch ran on after close, the self-timer saved a photo after close); Reaction's choice test key handler was never removed (index.js now calls the test cleanup); the other 19 intervals carry a disable comment that names what clears them. Tests: `app-intervals.test.js`, `window-listeners.test.js` (Reaction)._

### Found during 15.0 (phase 8/9 check, not fixed)

- [x] [P1] 2048: `handleMove` adds `res.score`, but `moveBoard` returns `scoreGained`, so the score is `NaN` after the first move and the merge sound never plays. — _Done: reads `scoreGained`. Test: `2048-app.test.js` (score stays numeric and grows on a merge)._
- [x] [P1] Reaction Trainer: `GameScoreService` keeps the highest values, so for the millisecond tests (classic, aim, choice) the "best" is the slowest time. Add a lower-is-better option. — _Done: `GameScoreService(appId, ctx, { lowerIsBetter })` sorts those modes ascending (also a list stored in the old order) and gives a time the minimum XP; Reaction passes `LOWER_IS_BETTER` from `benchmarks.js`. Arcade's card reads the stored order, so it shows the fastest time. Test: `reaction-scores.test.js`._
- [x] [P2] Circuits and Arch Lab call the VFS save/load helpers with `(ctx, name)` instead of `(fs, path)`; PNG export gets a `<div>` (also Turing, whose SVG button exports PNG). — _Done: Save and Load use `ctx.dialog.saveFile/openFile` and `(ctx.fs, path)`; a file of the wrong shape or a failed action shows a notification (EN/DE). `exportPng` renders an HTML element through an SVG `<foreignObject>` with inline computed styles, loaded from a `data:` URL (a `blob:` URL taints the canvas in Chromium and WebKit); Circuits exports its circuit SVG, Arch Lab its editor and CPU panels; Turing's SVG button exports SVG. Exports go to `<home>/Pictures` (was `/home/pictures`, which does not exist) and show the path. Tests: `cslab-files.test.js`; e2e `cslab.spec.js` (PNG export in all three)._
- [x] [P2] Graph Lab max flow passes `isDirected` as the source node id. — _Done: `maxFlow(nodes, edges, directed, sourceId, sinkId)` like the other generators; the source is the start node, the sink the last other node; undirected edges carry capacity both ways. Test: `graphlab.test.js` (called the way the app calls it)._
- [x] [P2] _Found while fixing:_ 10 apps hard-code `/home/documents/…` (the home is `/home/<user>`): Save in Automata, Data Structures, Pathfinding, Graph Lab, Turing and Sorting always failed; the Save As default path in Write, Paint, Whiteboard and Mind Map pointed there too. — _Done: paths from `ctx.fs.home`. Tests: `app-paths.test.js` (static scan for `/home/<folder>` literals in `src/apps`, Turing saves to Documents)._
- [x] [P2] Arch Lab 32-bit integer addition: the mask uses `1 << bits`. — _Done: the mask is `2 ** bits - 1` (`0xffffffff` at 32 bits); operands are two's complement bit patterns (`(x & mask) >>> 0`), the sum is `(a + b & mask) >>> 0`, sign and overflow compare against `2 ** (bits - 1)`, bit steps use `>>>`. Negative operands now show their bit pattern instead of `-101`. Test: `archlab.test.js`._

## 15.4 Release `v1.1.1`

- [x] [P1] `package.json` 1.1.1; `CHANGELOG.md` `[1.1.1]` with a Fixed section. — _Done 2026-12-08; not tagged, not pushed._
- [ ] [P1] Tag and release after the owner's OK and green CI on the pushed SHA.

## Done when

- L1, L5, L10, P1, P2, W1–W5 are fixed with regression tests that fail before the fix. _(Done.)_
- Lint, typecheck, unit, build and e2e pass; initial JS ≤ 200 kB gzipped; Lite ≤ 8 MB.
- The open items above are fixed or moved to a later phase on purpose.
