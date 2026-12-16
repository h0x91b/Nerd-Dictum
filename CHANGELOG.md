# Changelog

## 2026-12-16

[2026-12-16] Dev — `bun run dev` no longer needs `concurrently` or `wait-on` (17 packages, including axios, joi and rxjs, plus the `shell-quote` override that only `concurrently`'s exact pin required). The new `scripts/dev.ts` starts Vite, polls its URL until it answers with 2xx, then starts Electron with `NODE_ENV=development`. Whichever process exits first decides the exit code and the other is stopped (SIGTERM, SIGKILL after 5 s), so closing Electron stops Vite as before (`--kill-others --success first`). Ctrl+C stops both and exits with 130. `runTogether` is covered by `scripts/dev.test.ts`. Resolved tree: 375 → 358 packages.
[2026-12-16] Dev — Smaller dependency footprint and a ~10x smaller `app.asar`. (1) `react`, `react-dom`, `electron-log` and `electron-updater` moved from `dependencies` to `devDependencies`: `bun build` already inlines `electron-log`/`electron-updater` into `dist/main/main.js` (the bundle requires only Node built-ins and `electron`) and Vite inlines React into `dist/renderer`, yet electron-builder still copied all four plus their tree (20 packages, 10.5 MB of the 11.5 MB asar in 0.11.0) into `app.asar`, where nothing loaded them. A packaged build now ships a 1.0 MB asar with no `node_modules`; `app-update.yml` is unchanged and the update check still runs (`[AutoUpdater] Up to date: 0.11.1`). (2) Dropped `@vitejs/plugin-react` and with it all of Babel (40 packages): Vite's built-in esbuild compiles JSX with `esbuild: { jsx: 'automatic' }`. Trade-off: no React Fast Refresh in `bun run dev`, an edit reloads the page. (3) Removed the direct `happy-dom` entry; nothing imports it and `@happy-dom/global-registrator` already pulls `happy-dom@^21.0.4`. (4) Removed tracked files that `.gitignore` already covers: a stale root `main.js` bundle nothing referenced, `playwright-report/index.html`, `test-results/.last-run.json` and four `.playwright-mcp/*.png` screenshots. Resolved tree: 415 → 375 packages.
[2026-12-16] Dev — Drop the temporary `@babel/core` 7.29.19 pin from `overrides`. Upstream has since published `@babel/helpers` 7.29.20, so CI resolves 7.29.20 cleanly again, and the exact pin was breaking fresh installs against registry mirrors that do not carry 7.29.19 yet.
[2026-12-16] UX — The widget's ⋮ / right-click menu now ends with a separator and **Quit Nerd Dictum** (⌘Q shown as its shortcut, macOS-style). It quits through the same `quitApp()` path as the tray menu's Quit (destroy tray, destroy all windows, `app.quit()`), so cleanup is identical; each quit logs `[Quit] Requested from widget menu` / `from tray`. The menu template moved to `src/main/widget-menu.ts` (`buildWidgetMenuTemplate`) and is covered by `widget-menu.test.ts`.
[2026-12-16] Bug — A wrong OpenAI API key showed "Network error - check connection" instead of an invalid-key message. Cause (verified with curl and live in the app with a bogus key): OpenAI's CORS preflight allows any origin, but its 401 response carries no `Access-Control-Allow-Origin`, so Chromium hid the response from the renderer's `fetch`, which rejected with `TypeError: Failed to fetch`. Main now adds `Access-Control-Allow-Origin: *` to provider responses that lack it (`src/main/provider-cors.ts`, via `session.webRequest.onHeadersReceived` for api.openai.com, openrouter.ai and generativelanguage.googleapis.com), so the real status reaches the app. HTTP errors now carry their provider and are classified by status: 401/403 (and Gemini's 400 `API_KEY_INVALID`) → "Invalid OpenAI / OpenRouter / Gemini API key"; 402 or OpenAI's 429 `insufficient_quota` → "Out of <provider> credits - top up balance"; other 429s → "<provider> rate limit - wait and retry". A real connection failure still says "Network error" (checked live by breaking DNS for api.openai.com). Every failed transcription now writes `[Transcribe] Failed { message, errorType, provider, statusCode, errorCode }` to `main.log`; the response body is not logged, because it can echo a masked key.

[2026-12-16] Security — Force `semver` to ^7.8.6 via top-level `overrides` to clear CVE-2026-137201 (MEDIUM, ReDoS in range parsing), which failed the `Block merge on Trivy findings` gate on every PR. Trivy flagged the transitive `semver` 7.7.4 (fixed in 7.8.6; also 6.3.2 / 5.7.3 for older lines). Bun only honours top-level overrides, so this collapses every copy onto 7.8.6, including the `semver@^6` used by `@babel/core`, `@babel/helper-compilation-targets` and `@electron/get` and the `^5` used by `tiny-async-pool`. Those consumers call only `satisfies`, `lt`, `gt`, `valid`, `parse` and `intersects`, which behave the same in 7.x. Tests and `bun run build` (which runs Babel through `@vitejs/plugin-react`) pass.
[2026-12-16] Feature — Cheaper OpenRouter (GPT-6.3 Astra) transcription, about −19% per request on real traffic and −24% on a 5-clip test set (same transcripts). Measured: text prompt tokens cost the same as audio ($8/M), and the full prompt was ~385 tokens, about 30% of a typical dictation. (1) The OpenRouter path now uses `buildOpenRouterPrompt` (`src/lib/openrouter-prompt.ts`): the same rules (domain, speaker perspective, clarification, languages, keywords, 3 previous transcripts) in ~217 instead of ~385 tokens, each keyword listed once (`CLAUDE.md` and `WIX` used to appear twice). The Gemini path keeps `buildPrompt` unchanged. (2) The WAV sent to OpenRouter drops leading/trailing silence (`src/lib/audio-trim.ts`, RMS < 0.01, keeps 300 ms before and 400 ms after the speech). Every recording ended with the 2.5 s that silence detection waits for, and audio is billed by duration (~21 tokens/s; 8 kHz or MP3 cost the same), so this removes ~55 tokens per request. Logged as `[AudioTrim] 14.97s -> 12.28s`. A side effect: long dictations stay under 1024 input tokens longer, below which Astra bills the input at $8/M instead of $10/M.

[2026-12-16] Feature — Run GPT-6.3 Astra directly on the OpenAI API with your own key, next to the OpenRouter route. Pick **GPT-6.3 Astra (OpenAI)** in Settings → Model (id `openai:gpt-6.3-astra`; the `openai:` prefix routes to OpenAI, `vendor/model` still routes to OpenRouter) and set the new **OpenAI API Key** field (stored in `settings.json` like the other keys; `OPENAI_API_KEY` env var is the fallback). Requests go to the Responses API (`POST /v1/responses`, the route OpenAI documents for Astra audio input) as an `input_audio` data URL with the same compact prompt (`buildOpenRouterPrompt`), the same silence-trimmed 16 kHz mono WAV, `reasoning.effort: "low"`, `max_output_tokens: 16384`, `store: false` and `prompt_cache_options: { mode: "explicit" }`. OpenAI returns no price, so the cost is computed from `usage` (ordinary / cached / cache-write input, output incl. reasoning, long-context and Fast-tier rates) with the price table in `src/lib/openai.ts` (source: OpenAI pricing page); it is logged as `[Cost] … (computed)` and counted in **API spend (OpenRouter + OpenAI)** in Stats. Prompt, audio format, effort and output cap now live in `src/lib/openai-audio-request.ts`, and the retry/timeout policy in `src/lib/json-post-retry.ts`, both shared by the OpenRouter and OpenAI routes. Measured on the same 7 s clips: identical tokens and identical cost on both routes ($0.0061 per request; the computed OpenAI cost matched OpenRouter's reported upstream cost to the cent, cache-write case included). Gemini paths and the default model are unchanged.
[2026-12-16] Cost — Both GPT-6.3 Astra routes (OpenRouter and OpenAI direct) now send `prompt_cache_options: { mode: "explicit" }` with no breakpoints (`OPENAI_MODEL_PROMPT_CACHE_OPTIONS` in `src/lib/openai-audio-request.ts`). Without it, once a request passes 1024 input tokens (dictations longer than ~25-40 s) OpenAI writes the whole message to the prompt cache at 1.25x the input price ($10/M instead of $8/M), and a one-shot dictation never reads it back. Measured on a 60 s clip, same tokens on both routes: $0.025664 by default, $0.022360 with the opt-out (-13%); OpenRouter forwards the field unchanged.

## 2026-12-15

[2026-12-15] Feature — Track what transcription costs. Each OpenRouter response's exact `usage.cost` (USD), token counts and generation id now flow from `transcribe()` through the `record-transcription-stats` IPC into `stats.json` (`totalCostUsd`, per-day `costUsd`), and every request writes one `[Cost] <model>: $0.005256 (527 in / 26 out tokens) gen-…` line to `main.log`. The Stats window shows **API spend (OpenRouter)** and **API spend today**. Gemini responses carry no price, so they are logged as `cost n/a` and do not change the spend; older stats files without the new fields load as $0. Measured: a ~6 s dictation on GPT-6.3 Astra costs about $0.005.

[2026-12-15] Bug — OpenRouter transcription failed with 402 "requires more credits, or fewer max_tokens … requested up to 65536" on keys with a spend limit. The request sent no `max_tokens`, so OpenRouter reserved credit for the model maximum. Requests now send `max_tokens: 16384` (`OPENROUTER_MAX_TOKENS` in `src/lib/openrouter.ts`) — enough for a 15-minute multilingual dictation plus low-effort reasoning.

[2026-12-15] Security — Clear the 29 Trivy findings (23 HIGH, 6 MEDIUM) that failed the `Block merge on Trivy findings` gate on every PR. All of them were transitive packaging/test deps with no patched release inside their current major: `glob` 7.2.3 (fixed in 14.0.6), `minimatch` 9.0.9/10.2.6 (11.0.8), `tar` 7.5.24 (8.0.2) — all pulled in by `electron-builder@26.18.0`, the latest stable — and `happy-dom` 20.14.6 (21.0.4). Bun supports only top-level `overrides` (nested overrides and scoped `resolutions` are silently ignored), so the fix forces whole packages: `@electron/asar` ^4.3.4 and `@electron/universal` ^3.0.6 (the versions electron-builder 27 moves to; app-builder-lib already loads both through `dynamicImport`, and they drop the old glob/minimatch chains), plus `glob` ^14.0.6 (last user is `electron-winstaller → temp → rimraf@2`, i.e. Squirrel.Windows, which this app does not build), `minimatch` ^11.0.8 and `tar` ^8.0.2. `happy-dom` and `@happy-dom/global-registrator` bumped to ^21.0.4 directly (tests only). None of the overridden packages ship inside `app.asar`; a universal macOS build produces the same 395-file asar as before.
[2026-12-15] UX — The floating widget is now a 112×28 strip instead of the 80×100 box (about 40 % of the old area). Left to right: a 22 px mic button (record / stop / cancel, same states as before), a status line, and a ⋮ menu button. The status line shows the hotkey hint when idle, a 5-bar level meter plus an elapsed-time counter while recording, "Working…" while transcribing and "Copied" on success. Drag the window by the status line. The four corner buttons (Stats, Hide, Help/Info, Settings), the hotkey and the version label now live in a native menu that the ⋮ button or a right-click on the strip opens (new `widget-show-menu` IPC). Removed `StatsButton`, `HideButton`, `InfoButton`, `SettingsButton` and `AudioLevelRing`.

[2026-12-15] Bug — Flash messages ("Copied to clipboard", error text with "(details)" / "(tap to retry)") were never visible: `.flash-message` was positioned at `bottom: -30px`, outside the 80×100 window. They now render inline in the strip. While a message is showing, the window grows to 256×28 so the text fits on one line (new `widget-set-expanded` IPC). Near the right screen edge it grows leftwards and the strip mirrors itself, so the mic button stays where it was. If you drag the strip while it is expanded, it keeps that position when it shrinks back (`src/main/widget-bounds.ts`). The window is now transparent so the pill's rounded corners show through.
[2026-12-15] Feature — GPT-6.3 Astra via OpenRouter as a transcription model. Pick **GPT-6.3 Astra (OpenRouter)** in Settings → Model (slug `openai/gpt-6.3-astra`) and set the new **OpenRouter API Key** field (stored in `settings.json` like the Gemini key; `OPENROUTER_API_KEY` env var is the fallback). Requests go to OpenRouter's `/api/v1/chat/completions` with the audio as an `input_audio` part and `reasoning: { effort: "low" }`, using the exact same prompt builder as the Gemini path (`buildPrompt` is now exported from `src/lib/gemini.ts`). Any `vendor/model` id routes to OpenRouter; Gemini ids and the default model are unchanged. Recorders started for an OpenRouter model also keep 16 kHz mono PCM and send WAV, because OpenAI audio input does not accept the default webm/opus. New `src/lib/openrouter.ts` (request building, response parsing, retry) and `src/lib/transcription.ts` (routes by model, picks the right key). The settings onboarding no longer blocks when only an OpenRouter key is set.

## 2026-08-29

[2026-08-29] Feature — A failed transcription no longer costs you the recording. When Gemini returns 503 (or anything else fails) the audio is written to `<userData>/failed-recordings/recording-<ISO timestamp>.<ext>` before the error is shown, and the error window now carries a **Retry** button plus a clickable file name that reveals the file in Finder. Retry sends the path back to the widget via the new `retry-transcription` IPC message and re-runs the normal transcription flow. The error window now opens for **every** failed transcription, not only those with an API response body — previously a network error just flashed a 4-second toast and the audio was dropped on the next recording. New `src/main/failed-recordings.ts` keeps the 20 most recent files and prunes the rest. Audio is also persisted when transcription is blocked by a missing API key.

[2026-08-29] Dev — `bun run dev:mac:stop` now runs `scripts/stop-app.ts`, which kills **every** running Nerd Dictum (the installed `/Applications` copy included) and waits for the process to actually exit before returning. Electron's single-instance lock is keyed on userData, which both copies share, so a running installed copy made `bun run dev:mac` launch and quit again silently. The old `pkill -f` only matched the `release/mac-arm64` build.

[2026-08-29] Dev — Fix the documented log path. `electron-log` writes to `~/Library/Logs/nerd-dictum/main.log` — the directory is `app.name` from package.json, not `productName` — but `bun run dev:mac:logs`, `AGENTS.md` and two source comments all pointed at `~/Library/Logs/Nerd Dictum/main.log`, a stale directory last written to in January. Tailing it made a perfectly healthy app look dead. All five references corrected, and startup now logs `[App] Log file: <path>` so the question cannot come up again.

## 2026-06-12

[2026-06-12] Security — Force `shell-quote` to ^1.8.4 via `overrides` in package.json to fix CVE-2026-9277 (shell command injection, CRITICAL) flagged by Trivy. The vulnerable 1.8.3 was pinned exactly by `concurrently@9.2.1`; since `bun.lock` is gitignored and CI resolves fresh on every run, an override is the only way to guarantee the fixed version.
[2026-06-12] Dev — Block auto-merge when Trivy finds vulnerabilities or secrets: new `Block merge on Trivy findings` CI step runs `scripts/trivy-gate.ts` after the PR comment is posted and fails the `build-and-test` job (a required status check) whenever the report is dirty. Reuses the same clean/dirty detection as the PR comment logic (`hasBlockingFindings` in `scripts/trivy-pr-comment.js`); a missing results file fails closed. Previously the scan ran with `exit-code: '0'` + `continue-on-error: true`, so CRITICAL findings still allowed auto-merge.

## 2026-05-16

[2026-05-16] Remove — Clipboard history / multi-clipboard feature: the 20-entry "Previous Clipboard" tray submenu and the `Cmd+Shift+V` global shortcut to restore the prior clipboard are gone. Deleted `src/main/clipboard-history.ts` (and its tests) and stripped `captureCurrentClipboard` / `addTranscriptionToHistory` / `restoreClipboardEntry` / `getClipboardHistory` / `getEntryLabel` and the `RESTORE_CLIPBOARD_SHORTCUT` registration from `main.ts`. Recognition still copies the transcript to the system clipboard and auto-pastes — that flow is untouched; only the side-history is removed.

## 2026-05-09

[2026-05-09] Feature — Auto-paste the transcript into the active window via `osascript` (`key code 9 using command down`, the `key code` form so Electron-based targets like Cursor/VS Code accept it). New `autoPasteEnabled` setting, **default off**. Toggle lives in Settings → General; flipping it on triggers `systemPreferences.isTrustedAccessibilityClient(true)` so the macOS Accessibility prompt surfaces immediately instead of after a silently-failed paste. Adds `com.apple.security.automation.apple-events` entitlement and `NSAppleEventsUsageDescription`. Based on @diverru's PR (commit 307cc74) with default flipped to off and explicit permission request on enable.
[2026-05-09] UX — Hook up `playStartSound` to the recording-start path in `App.tsx` so the new ascending blip from the May 6 audio-feedback redesign now actually plays when recording starts (previously the helper was exported but unused). Also revert `playSuccessSound` back to the original two-note ascending chime (800 → 1200 Hz sine) — the band-pass click from the May 6 redesign was less pleasant.
[2026-05-09] Dev — Stop CI Trivy from spamming PR comments with clean reports: when the Trivy summary table shows `0`/`-` for all targets in both Vulnerabilities and Secrets columns, skip the PR comment and add a 👍 reaction to the PR instead; if findings reappear later, the reaction is removed and a fresh comment is posted. Earlier "skip empty file" logic missed reports that contained only the summary table with zero counts
[2026-05-09] Security — Upgrade Electron from 35.7.5 to 42.0.1 to fix 13 vulnerabilities reported by Trivy on PR #11 (4 HIGH, 9 MEDIUM): CVE-2026-34769 through CVE-2026-34779 — covers RCE/security-bypass via undocumented command-line switches, multiple use-after-free issues (PowerMonitor, permission requests, offscreen rendering), HTTP response header injection, protocol handler hijacking, IPC channel spoofing, AppleScript injection in `app.moveToApplicationsFolder`, and information disclosure via crafted second-instance message and iframe origin handling
[2026-05-09] Settings — Default Gemini model changed from `gemini-3-flash-preview` to `gemini-3.1-flash-lite`. Affects `DEFAULT_SETTINGS`, `get-model`/`get-settings` IPC fallbacks, `transcribeAudio()` default param, the SettingsPage placeholder/hint, and the `GEMINI_MODEL` env-var default in README. Existing users with a saved `model` value are unaffected.

## 2026-04-24

[2026-04-24] Bug — Tighten the Gemini transcription prompt so commands addressed to another person stay in the speaker's perspective and imperative mood instead of being rewritten as first-person assistant responses
## 2026-05-06 (diverru fork)

[2026-05-06] Audio — Switched the recorder output format from raw WAV PCM to opus (`audio/webm;codecs=opus`, 24 kbps) for ~10× smaller uploads to Gemini. Optional `retainPcmForWav` flag still produces a 16 kHz mono WAV for downstream local pipelines.

[2026-05-06] UX — Redesigned audio feedback: a new ascending blip on record start (600→900 Hz), a band-pass-filtered noise burst on success (subtle click), and a low double-blip square wave on error.

[2026-05-06] Settings — Dynamic Gemini model list. Settings now fetches `generativelanguage.googleapis.com/v1beta/models` and surfaces a dropdown filtered to entries that support `generateContent` and start with `gemini-`. "Refresh model list" button to re-fetch; manual override remains available.

## 2026-04-22

[2026-04-22] Bug — Fix `PROHIBITED_CONTENT` safety-filter false positives from Gemini: on safety block, automatically flush the `<previous_transcripts>` context and retry the request once without it before surfacing the error
[2026-04-22] Dev — Surface transcription failures: log every failed Gemini attempt with name/message/statusCode/responseBody (first 2000 chars) in renderer console, and log the final classified error in `App.tsx` — previously errors were silently swallowed between retries
[2026-04-22] Dev — Pass permissive `safetySettings` (`BLOCK_NONE` on all categories) in Gemini requests to reduce spurious safety blocks, and handle `promptFeedback.blockReason` / candidate `finishReason` in the response so blocks produce actionable error messages instead of "Empty response from API"

## 2026-03-29

[2026-03-29] Dev — Stop the CI Trivy PR comment from posting "no vulnerabilities found" noise; empty reports now skip PR comments and delete any stale Trivy comment instead
[2026-03-29] Revert — Remove Gemini Live transcription mode and restore the classic batch-only Gemini transcription flow; deletes live-specific settings, audio playback, and live session handling introduced on 2026-03-28

## 2026-03-27

[2026-03-27] Dev — Switch the macOS release job from a self-hosted runner to the standard GitHub-hosted `macos-15` runner now that the repository is public, and update release/auto-update GitHub config (`release.yml`, `package.json`, `dev-app-update.yml`, `main.ts`) from private to public
[2026-03-27] Dev — Change `bun run dev:mac:tmux` to keep the logs pane in a top/bottom tmux layout by using `split-window -v` with `select-layout even-vertical` instead of the side-by-side `even-horizontal` layout
[2026-03-27] Docs — Update `AGENTS.md` to require immediate commits for completed code/config/docs changes unless the user explicitly asks not to commit yet
[2026-03-27] Docs — Update `AGENTS.md` to require terminal-only Git editors during rebase/merge/commit flows; agents must avoid opening GUI editors and prefer non-interactive Git commands such as `-m`, `--no-edit`, or `GIT_EDITOR=true`
[2026-03-27] Dev — Add `LOCAL_DEV_BUILD` runtime mode for packaged local macOS builds: disables auto-updates, shows `dev` version label, and adds `bun run dev:mac` / `bun run dev:mac:build` workflow; `dev:mac` now launches via `open -W`, captures stdout/stderr to `.dev3/tmp`, stops an existing packaged dev instance before restart, and kills it again when the dev-server process exits, while `dev:mac:tmux` opens a split tmux pane for live logs; update `.dev3/config.json` to use the packaged dev app flow and stop deleting the committed `build/` directory during cleanup

## 2026-02-08

[2026-02-08] Feature — Drag-and-drop file support: drop MP3, WAV, or OGG files onto the widget to transcribe them via Gemini; drop any other file to copy its full path to clipboard with success feedback

## 2026-02-03

[2026-02-08] Security — Upgrade Electron from 33.4.11 to 35.7.5 to fix CVE-2025-55305 (ASAR Integrity Bypass via resource modification)
[2026-02-08] Feature — API error detail popup: when API returns an error (including HTML responses), clicking the error flash message opens a dedicated window showing the HTTP status code, error message, and full response body; HTML responses are rendered in a sandboxed iframe for readability
[2026-02-03] Bug — Fix crash on quit: remove call to undefined stopKeyboardHook() left over from uiohook-napi removal
[2026-02-03] Bug — Fix macOS microphone indicator staying active when opening Settings; properly release MediaStream after enumerating audio devices
[2026-02-03] Feature — Auto-lower volume during recording: lowers system volume to 10% when recording starts, restores original level after transcription completes (macOS only); works universally with any app playing audio
[2026-02-03] Feature — Add usage statistics: track total transcriptions, words, characters, recording time with 30-day activity graph; view stats via bar chart button (left of widget); includes streak counter, most active day, time saved estimate, and reset option

## 2026-02-01

[2026-02-01] Feature — Add hold-to-record mode: hold a modifier key (Right Command by default) to record, release to transcribe; works alongside the toggle hotkey (⌘⇧R); configurable in Settings > General with support for left/right variants of Command, Option, Control, and Shift keys
[2026-02-01] Feature — Add Google Analytics 4 integration for real-time usage tracking: app_start, recording_start, recording_stop, transcription_success, transcription_error events
[2026-02-01] Feature — Add "Forever" option to hide popup: hide widget permanently until manually shown via tray menu
[2026-02-01] Feature — Add "Hide widget permanently" setting in General tab: disable widget visibility persistently across restarts

## 2026-01-28

[2026-01-28] Feature — Expand conversation context: include last 3 transcripts (instead of 1) for better accuracy in ongoing conversations
[2026-01-28] Feature — Add customizable global hotkey: change the recording shortcut from default ⌘⇧R to any key combination; configure in Settings > General
[2026-01-28] Feature — Add hide button (eye icon) with popup menu to temporarily hide widget for 10 minutes, 1 hour, 3 hours, or until end of day; widget automatically reappears after selected duration

## 2026-01-27

[2026-01-27] Feature — Add sound feedback on transcription completion: success chime when text is copied to clipboard, error tone on failure; toggle in Settings > General

## 2026-01-25

[2026-01-25] Feature — Enforce single instance: prevent multiple app instances from running simultaneously; second launch focuses existing window instead
[2026-01-25] UX — Add explicit cancel indication during transcription: hover shows ✕ icon over spinner, tooltip "Click to cancel", improved accessibility with aria-label
[2026-01-25] UX — Split settings page into 4 tabs: General (API key, model, launch at startup), Languages, Appearance (theme), Advanced (speech domain, clarification, keywords, microphone, silence detection); improves navigation in large settings page
[2026-01-25] UX — Add confirmation dialog when canceling settings with unsaved changes; prevents accidental data loss via Cancel button or window close
[2026-01-25] UX — Improve language selection: add search field to filter languages, group by popularity (Popular first, then alphabetical), unified search+add UX for custom languages
[2026-01-25] Bug — Fix race condition in transcribeWithRetry: abort existing transcription before starting new one, ensure atomic request ID assignment to prevent duplicate API calls under rapid user interaction
[2026-01-25] Feature — Add "Use previous transcript as context" setting (enabled by default) to include the last transcription as context for Gemini API, improving accuracy for related speech
[2026-01-25] Performance — Move update check and microphone permission request to background; UI now appears instantly on startup instead of waiting for these operations
[2026-01-25] Feature — Add Clarification setting (enabled by default) to clean up speech disfluencies (uh, um, stutters, filler words) for clearer transcription output
[2026-01-25] Feature — Add custom language input and reorderable selected languages list; users can now add any language and arrange priority order
[2026-01-25] Feature — Rename onboarding screen to "Welcome"; add "Reset Welcome Screen" button in Settings to re-show it
[2026-01-25] Feature — Add clipboard history (20 entries): saves previous clipboard content (text/images) and transcriptions; access via tray menu "Previous Clipboard" (newest at bottom) or Cmd+Shift+V shortcut

## 2026-01-24

[2026-01-24] Bug — Fix macOS microphone indicator staying active after recording stops; add cleanup on component unmount and window close
[2026-01-24] Bug — Fix auto-updater not quitting app after user clicks "Restart Now"; add tray/window cleanup, proper quitAndInstall args, and 5-second force quit timeout

## 2026-01-23

[2026-01-23] Feature — Add GitHub Actions release workflow for cross-platform builds (macOS, Windows, Linux) without code signing
[2026-01-23] Bug — Fix quitAndInstall not working on macOS: properly close tray and windows before installing update

## 2026-01-22

[2026-01-22] Bug — Debounce silence/sound state logs to reduce console spam
[2026-01-22] Feature — Add custom keyword glossary to bias transcription with user-defined terms and aliases
[2026-01-22] Feature — Add onboarding screen with step-by-step instructions for getting Google Gemini API key; opens AI Studio link in user's browser via shell.openExternal
[2026-01-22] Feature — Add info button (i) in bottom-right corner opening separate window with usage instructions
[2026-01-22] Feature — Update retry logic: 30s timeout for first attempt, 2min timeout for retry (1 retry max)
[2026-01-22] Bug — Fix Settings and Info windows moving together with main widget when dragging (removed parent window dependency)
[2026-01-22] Feature — Add "Developer Tools" toggle in system tray menu; removed auto-open DevTools in dev mode
[2026-01-22] Feature — Settings and Info windows now appear in Cmd+Tab (dynamic dock visibility); dock hides when only widget is open
[2026-01-22] UI — Replace mic button tooltip with permanent "⌘⇧R" shortcut hint between settings/info buttons
[2026-01-22] Bug — Fix window titles to show "Nerd Dictum — Settings" and "Nerd Dictum — How to Use"
[2026-01-22] Bug — Fix dock icon not appearing correctly for Info window (await dock.show before setIcon)
[2026-01-22] Feature — Settings and Info windows now open on the same screen as the widget (multi-monitor support)
[2026-01-22] Feature — Add auto-update support via electron-updater with GitHub Releases; checks hourly and on startup; tray menu shows "Check for Updates" or "Install Update" when ready

## 2026-01-21

[2026-01-21] Feature — Add success state with green checkmark icon (pop animation) that fades to idle over 5 seconds after transcription
[2026-01-21] Feature — Expand settings: speech domain selector (programming, cooking, medical, etc.), microphone device picker, silence detection toggle with adjustable duration slider (1-10s)
[2026-01-21] Refactor — Replace system prompt field with custom domain hint (max 500 chars); add "Custom" option to speech domain selector for free-text domain hints
[2026-01-21] Feature — Add "Launch at startup" option in Settings; uses Electron's setLoginItemSettings API for macOS/Windows auto-launch
[2026-01-21] Refactor — Centralize window-position validation, reuse WAV encoding helpers, and simplify transcription/options helpers
[2026-01-21] Feature — Add theme selector (light/dark/system) with preview swatches, cross-window sync, and a softer light palette
[2026-01-21] Feature — Add real-time audio level visualization as tachometer arc around mic button (7-to-5 o'clock), with theme support and easeOut smoothing
[2026-01-21] Feature — Allow canceling in-progress transcription from the widget button
[2026-01-21] Refactor — Replace deprecated ScriptProcessorNode with AudioWorkletNode for audio capture

## 2026-01-20

[2026-01-20] Feature — Initial project skeleton with Electron + React + Vite setup
[2026-01-20] Bug — Fix invisible window by adding background color to widget container
[2026-01-20] Feature — Implement audio recording with Web Audio API (WAV, PCM 16-bit mono 16kHz)
[2026-01-20] Feature — Add WAV encoding utility with base64 support for Gemini API
[2026-01-20] Bug — Fix window dragging by applying -webkit-app-region to visible widget instead of transparent body
[2026-01-20] Bug — Increase widget padding to 20px for larger drag region around button
[2026-01-20] Refactor — Remove widget padding/border, implement manual drag via IPC on button with click/drag detection
[2026-01-20] Bug — Fix drag using global window events, add CSS fallbacks for button styling
[2026-01-20] Bug — Fix dragging and styling: circular widget with CSS drag region, hardcoded dark colors, button with no-drag
[2026-01-20] Bug — Disable transparent window, use dark background, full-size circular button for recording
[2026-01-20] Feature — Add draggable "Voice" title bar above mic button, window resized to 100x120
[2026-01-20] Refactor — Replace text title with grip dots drag handle for better UX
[2026-01-20] Bug — Fix widget to fill window, remove side borders, resize window to 80x100
[2026-01-20] Feature — Integrate audio recording with transcription API, copy result to clipboard
[2026-01-20] Feature — Add audio validation (min 250ms, max 15 minutes) with user-facing error messages
[2026-01-20] Feature — Add error handling with user-friendly messages, error/success flash styling, and retry capability for transient errors
[2026-01-20] Test — Add comprehensive unit tests (errors.test.ts, App.test.tsx) and E2E tests (voice-widget.spec.ts) for error handling feature
[2026-01-20] Feature — Add global keyboard shortcut (Cmd/Ctrl+Shift+R) to toggle recording
[2026-01-20] Feature — Add settings UI with gear icon to configure Gemini API key and model, persisted to disk
[2026-01-20] Bug — Fix settings to open in separate window instead of inside tiny widget, fix gear icon clickable area
[2026-01-20] Feature — Add custom system prompt and multi-language selection in settings for better transcription
[2026-01-20] Feature — Add system tray integration with Show/Hide, Settings, Quit menu; app runs in tray when window closed
[2026-01-20] Feature — Remember window position across restarts (ignores saved position if monitor configuration changed)
[2026-01-20] Feature — Auto-stop recording after 1.5 seconds of silence (silence detection)
[2026-01-20] Bug — Fix silence callback firing multiple times
[2026-01-20] Feature — Change silence duration from 1.5s to 2.5s for more natural pauses
[2026-01-20] Bug — Fix silence auto-stop not working (stale closure issue with state); add unit tests for silence detection
[2026-01-25 12:00] Feature — Add clipboard history: saves previous clipboard content (text and images) before overwriting; access via tray menu "Previous Clipboard" submenu or Cmd+Shift+V shortcut
[2026-01-25 12:00] Feature — Add clipboard history (20 entries): saves previous clipboard content (text/images) and transcriptions; access via tray menu "Previous Clipboard" (newest at bottom) or Cmd+Shift+V shortcut
[2026-01-24 21:30] Bug — Fix macOS microphone indicator staying active after recording stops; add cleanup on component unmount and window close
[2026-01-24 00:25] Bug — Fix auto-updater not quitting app after user clicks "Restart Now"; add tray/window cleanup, proper quitAndInstall args, and 5-second force quit timeout
[2026-01-20 12:40] Feature — Initial project skeleton with Electron + React + Vite setup
[2026-01-20 12:45] Bug — Fix invisible window by adding background color to widget container
[2026-01-20 14:25] Feature — Implement audio recording with Web Audio API (WAV, PCM 16-bit mono 16kHz)
[2026-01-20 13:15] Feature — Add WAV encoding utility with base64 support for Gemini API
[2026-01-20 13:15] Bug — Fix window dragging by applying -webkit-app-region to visible widget instead of transparent body
[2026-01-20 13:18] Bug — Increase widget padding to 20px for larger drag region around button
[2026-01-20 13:25] Refactor — Remove widget padding/border, implement manual drag via IPC on button with click/drag detection
[2026-01-20 13:30] Bug — Fix drag using global window events, add CSS fallbacks for button styling
[2026-01-20 13:35] Bug — Fix dragging and styling: circular widget with CSS drag region, hardcoded dark colors, button with no-drag
[2026-01-20 13:40] Bug — Disable transparent window, use dark background, full-size circular button for recording
[2026-01-20 15:40] Feature — Add draggable "Voice" title bar above mic button, window resized to 100x120
[2026-01-20 15:45] Refactor — Replace text title with grip dots drag handle for better UX
[2026-01-20 15:50] Bug — Fix widget to fill window, remove side borders, resize window to 80x100
[2026-01-20 16:05] Feature — Integrate audio recording with transcription API, copy result to clipboard
[2026-01-20 17:15] Feature — Add audio validation (min 250ms, max 15 minutes) with user-facing error messages
[2026-01-20 16:55] Feature — Add error handling with user-friendly messages, error/success flash styling, and retry capability for transient errors
[2026-01-20 17:35] Test — Add comprehensive unit tests (errors.test.ts, App.test.tsx) and E2E tests (voice-widget.spec.ts) for error handling feature
[2026-01-20 16:30] Feature — Add global keyboard shortcut (Cmd/Ctrl+Shift+R) to toggle recording
[2026-01-20 18:30] Feature — Add settings UI with gear icon to configure Gemini API key and model, persisted to disk
[2026-01-20 19:30] Bug — Fix settings to open in separate window instead of inside tiny widget, fix gear icon clickable area
[2026-01-20 19:34] Feature — Add custom system prompt and multi-language selection in settings for better transcription
[2026-01-20 19:29] Feature — Add system tray integration with Show/Hide, Settings, Quit menu; app runs in tray when window closed
[2026-01-20 21:05] Feature — Remember window position across restarts (ignores saved position if monitor configuration changed)
[2026-01-20 20:15] Feature — Auto-stop recording after 1.5 seconds of silence (silence detection)
[2026-01-20 20:30] Bug — Fix silence callback firing multiple times
[2026-01-20 20:45] Feature — Change silence duration from 1.5s to 2.5s for more natural pauses
[2026-01-20 21:00] Bug — Fix silence auto-stop not working (stale closure issue with state); add unit tests for silence detection
[2026-01-21 14:20] Feature — Add success state with green checkmark icon (pop animation) that fades to idle over 5 seconds after transcription
[2026-01-21 14:30] Feature — Expand settings: speech domain selector (programming, cooking, medical, etc.), microphone device picker, silence detection toggle with adjustable duration slider (1-10s)
[2026-01-21 15:00] Refactor — Replace system prompt field with custom domain hint (max 500 chars); add "Custom" option to speech domain selector for free-text domain hints
[2026-01-21 16:30] Feature — Add "Launch at startup" option in Settings; uses Electron's setLoginItemSettings API for macOS/Windows auto-launch
[2026-01-21 20:39] Refactor — Centralize window-position validation, reuse WAV encoding helpers, and simplify transcription/options helpers
[2026-01-21 21:27] Feature — Add theme selector (light/dark/system) with preview swatches, cross-window sync, and a softer light palette
[2026-01-21 21:07] Feature — Add real-time audio level visualization as tachometer arc around mic button (7-to-5 o'clock), with theme support and easeOut smoothing
[2026-01-21 21:31] Feature — Allow canceling in-progress transcription from the widget button
[2026-01-21 21:37] Feature — Allow canceling in-progress transcription from the widget button (log cancellation)
[2026-01-21 21:54] Refactor — Replace deprecated ScriptProcessorNode with AudioWorkletNode for audio capture
[2026-01-22 14:47] Bug — Debounce silence/sound state logs to reduce console spam
[2026-01-22 18:35] Feature — Update retry logic: 30s timeout for first attempt, 2min timeout for retry (1 retry max)
[2026-01-22 14:54] Feature — Add custom keyword glossary to bias transcription with user-defined terms and aliases
[2026-01-22 16:55] Feature — Add onboarding screen with step-by-step instructions for getting Google Gemini API key; opens AI Studio link in user's browser via shell.openExternal
[2026-01-22 17:05] Feature — Add info button (i) with popup explaining how to use the app
[2026-01-22 17:05] Feature — Add info button (i) in bottom-right corner opening separate window with usage instructions
[2026-01-22 22:35] Bug — Fix Settings and Info windows moving together with main widget when dragging (removed parent window dependency)
[2026-01-22 22:15] Feature — Add "Developer Tools" toggle in system tray menu; removed auto-open DevTools in dev mode
[2026-01-22 19:45] Feature — Settings and Info windows now appear in Cmd+Tab (dynamic dock visibility); dock hides when only widget is open
[2026-01-22 19:45] UI — Replace mic button tooltip with permanent "⌘⇧R" shortcut hint between settings/info buttons
[2026-01-22 19:45] Bug — Fix window titles to show "Nerd Dictum — Settings" and "Nerd Dictum — How to Use"
[2026-01-22 19:45] Bug — Fix dock icon not appearing correctly for Info window (await dock.show before setIcon)
[2026-01-22 23:10] Feature — Settings and Info windows now open on the same screen as the widget (multi-monitor support)
[2026-01-22 23:45] Feature — Add auto-update support via electron-updater with GitHub Releases; checks hourly and on startup; tray menu shows "Check for Updates" or "Install Update" when ready
[2026-01-23 21:30] Bug — Fix quitAndInstall not working on macOS: properly close tray and windows before installing update
[2026-01-23 23:45] Feature — Add GitHub Actions release workflow for cross-platform builds (macOS, Windows, Linux) without code signing
## 2026-02-03

[2026-02-08] Feature — API error detail popup: when API returns an error (including HTML responses), clicking the error flash message opens a dedicated window showing the HTTP status code, error message, and full response body; HTML responses are rendered in a sandboxed iframe for readability
[2026-02-03] Bug — Fix crash on quit: remove call to undefined stopKeyboardHook() left over from uiohook-napi removal
[2026-02-03] Bug — Fix macOS microphone indicator staying active when opening Settings; properly release MediaStream after enumerating audio devices
[2026-02-03] Feature — Auto-lower volume during recording: lowers system volume to 10% when recording starts, restores original level after transcription completes (macOS only); works universally with any app playing audio
[2026-02-03] Feature — Add usage statistics: track total transcriptions, words, characters, recording time with 30-day activity graph; view stats via bar chart button (left of widget); includes streak counter, most active day, time saved estimate, and reset option

## 2026-02-01

[2026-02-01] Feature — Add hold-to-record mode: hold a modifier key (Right Command by default) to record, release to transcribe; works alongside the toggle hotkey (⌘⇧R); configurable in Settings > General with support for left/right variants of Command, Option, Control, and Shift keys
[2026-02-01] Feature — Add Google Analytics 4 integration for real-time usage tracking: app_start, recording_start, recording_stop, transcription_success, transcription_error events
[2026-02-01] Feature — Add "Forever" option to hide popup: hide widget permanently until manually shown via tray menu
[2026-02-01] Feature — Add "Hide widget permanently" setting in General tab: disable widget visibility persistently across restarts

## 2026-01-28

[2026-01-28] Feature — Expand conversation context: include last 3 transcripts (instead of 1) for better accuracy in ongoing conversations
[2026-01-28] Feature — Add customizable global hotkey: change the recording shortcut from default ⌘⇧R to any key combination; configure in Settings > General
[2026-01-28] Feature — Add hide button (eye icon) with popup menu to temporarily hide widget for 10 minutes, 1 hour, 3 hours, or until end of day; widget automatically reappears after selected duration

## 2026-01-27

[2026-01-27] Feature — Add sound feedback on transcription completion: success chime when text is copied to clipboard, error tone on failure; toggle in Settings > General

## 2026-01-25

[2026-01-25] Feature — Enforce single instance: prevent multiple app instances from running simultaneously; second launch focuses existing window instead
[2026-01-25] UX — Add explicit cancel indication during transcription: hover shows ✕ icon over spinner, tooltip "Click to cancel", improved accessibility with aria-label
[2026-01-25] UX — Split settings page into 4 tabs: General (API key, model, launch at startup), Languages, Appearance (theme), Advanced (speech domain, clarification, keywords, microphone, silence detection); improves navigation in large settings page
[2026-01-25] UX — Add confirmation dialog when canceling settings with unsaved changes; prevents accidental data loss via Cancel button or window close
[2026-01-25] UX — Improve language selection: add search field to filter languages, group by popularity (Popular first, then alphabetical), unified search+add UX for custom languages
[2026-01-25] Bug — Fix race condition in transcribeWithRetry: abort existing transcription before starting new one, ensure atomic request ID assignment to prevent duplicate API calls under rapid user interaction
[2026-01-25] Feature — Add "Use previous transcript as context" setting (enabled by default) to include the last transcription as context for Gemini API, improving accuracy for related speech
[2026-01-25] Performance — Move update check and microphone permission request to background; UI now appears instantly on startup instead of waiting for these operations
[2026-01-25] Feature — Add Clarification setting (enabled by default) to clean up speech disfluencies (uh, um, stutters, filler words) for clearer transcription output
[2026-01-25] Feature — Add custom language input and reorderable selected languages list; users can now add any language and arrange priority order
[2026-01-25] Feature — Rename onboarding screen to "Welcome"; add "Reset Welcome Screen" button in Settings to re-show it
[2026-01-25] Feature — Add clipboard history (20 entries): saves previous clipboard content (text/images) and transcriptions; access via tray menu "Previous Clipboard" (newest at bottom) or Cmd+Shift+V shortcut

## 2026-01-24

[2026-01-24] Bug — Fix macOS microphone indicator staying active after recording stops; add cleanup on component unmount and window close
[2026-01-24] Bug — Fix auto-updater not quitting app after user clicks "Restart Now"; add tray/window cleanup, proper quitAndInstall args, and 5-second force quit timeout

## 2026-01-23

[2026-01-23] Feature — Add GitHub Actions release workflow for cross-platform builds (macOS, Windows, Linux) without code signing
[2026-01-23] Bug — Fix quitAndInstall not working on macOS: properly close tray and windows before installing update

## 2026-01-22

[2026-01-22] Bug — Debounce silence/sound state logs to reduce console spam
[2026-01-22] Feature — Add custom keyword glossary to bias transcription with user-defined terms and aliases
[2026-01-22] Feature — Add onboarding screen with step-by-step instructions for getting Google Gemini API key; opens AI Studio link in user's browser via shell.openExternal
[2026-01-22] Feature — Add info button (i) in bottom-right corner opening separate window with usage instructions
[2026-01-22] Feature — Update retry logic: 30s timeout for first attempt, 2min timeout for retry (1 retry max)
[2026-01-22] Bug — Fix Settings and Info windows moving together with main widget when dragging (removed parent window dependency)
[2026-01-22] Feature — Add "Developer Tools" toggle in system tray menu; removed auto-open DevTools in dev mode
[2026-01-22] Feature — Settings and Info windows now appear in Cmd+Tab (dynamic dock visibility); dock hides when only widget is open
[2026-01-22] UI — Replace mic button tooltip with permanent "⌘⇧R" shortcut hint between settings/info buttons
[2026-01-22] Bug — Fix window titles to show "Nerd Dictum — Settings" and "Nerd Dictum — How to Use"
[2026-01-22] Bug — Fix dock icon not appearing correctly for Info window (await dock.show before setIcon)
[2026-01-22] Feature — Settings and Info windows now open on the same screen as the widget (multi-monitor support)
[2026-01-22] Feature — Add auto-update support via electron-updater with GitHub Releases; checks hourly and on startup; tray menu shows "Check for Updates" or "Install Update" when ready

## 2026-01-21

[2026-01-21] Feature — Add success state with green checkmark icon (pop animation) that fades to idle over 5 seconds after transcription
[2026-01-21] Feature — Expand settings: speech domain selector (programming, cooking, medical, etc.), microphone device picker, silence detection toggle with adjustable duration slider (1-10s)
[2026-01-21] Refactor — Replace system prompt field with custom domain hint (max 500 chars); add "Custom" option to speech domain selector for free-text domain hints
[2026-01-21] Feature — Add "Launch at startup" option in Settings; uses Electron's setLoginItemSettings API for macOS/Windows auto-launch
[2026-01-21] Refactor — Centralize window-position validation, reuse WAV encoding helpers, and simplify transcription/options helpers
[2026-01-21] Feature — Add theme selector (light/dark/system) with preview swatches, cross-window sync, and a softer light palette
[2026-01-21] Feature — Add real-time audio level visualization as tachometer arc around mic button (7-to-5 o'clock), with theme support and easeOut smoothing
[2026-01-21] Feature — Allow canceling in-progress transcription from the widget button
[2026-01-21] Refactor — Replace deprecated ScriptProcessorNode with AudioWorkletNode for audio capture

## 2026-01-20

[2026-01-20] Feature — Initial project skeleton with Electron + React + Vite setup
[2026-01-20] Bug — Fix invisible window by adding background color to widget container
[2026-01-20] Feature — Implement audio recording with Web Audio API (WAV, PCM 16-bit mono 16kHz)
[2026-01-20] Feature — Add WAV encoding utility with base64 support for Gemini API
[2026-01-20] Bug — Fix window dragging by applying -webkit-app-region to visible widget instead of transparent body
[2026-01-20] Bug — Increase widget padding to 20px for larger drag region around button
[2026-01-20] Refactor — Remove widget padding/border, implement manual drag via IPC on button with click/drag detection
[2026-01-20] Bug — Fix drag using global window events, add CSS fallbacks for button styling
[2026-01-20] Bug — Fix dragging and styling: circular widget with CSS drag region, hardcoded dark colors, button with no-drag
[2026-01-20] Bug — Disable transparent window, use dark background, full-size circular button for recording
[2026-01-20] Feature — Add draggable "Voice" title bar above mic button, window resized to 100x120
[2026-01-20] Refactor — Replace text title with grip dots drag handle for better UX
[2026-01-20] Bug — Fix widget to fill window, remove side borders, resize window to 80x100
[2026-01-20] Feature — Integrate audio recording with transcription API, copy result to clipboard
[2026-01-20] Feature — Add audio validation (min 250ms, max 15 minutes) with user-facing error messages
[2026-01-20] Feature — Add error handling with user-friendly messages, error/success flash styling, and retry capability for transient errors
[2026-01-20] Test — Add comprehensive unit tests (errors.test.ts, App.test.tsx) and E2E tests (voice-widget.spec.ts) for error handling feature
[2026-01-20] Feature — Add global keyboard shortcut (Cmd/Ctrl+Shift+R) to toggle recording
[2026-01-20] Feature — Add settings UI with gear icon to configure Gemini API key and model, persisted to disk
[2026-01-20] Bug — Fix settings to open in separate window instead of inside tiny widget, fix gear icon clickable area
[2026-01-20] Feature — Add custom system prompt and multi-language selection in settings for better transcription
[2026-01-20] Feature — Add system tray integration with Show/Hide, Settings, Quit menu; app runs in tray when window closed
[2026-01-20] Feature — Remember window position across restarts (ignores saved position if monitor configuration changed)
[2026-01-20] Feature — Auto-stop recording after 1.5 seconds of silence (silence detection)
[2026-01-20] Bug — Fix silence callback firing multiple times
[2026-01-20] Feature — Change silence duration from 1.5s to 2.5s for more natural pauses
[2026-01-20] Bug — Fix silence auto-stop not working (stale closure issue with state); add unit tests for silence detection
[2026-01-25 12:00] Feature — Add clipboard history: saves previous clipboard content (text and images) before overwriting; access via tray menu "Previous Clipboard" submenu or Cmd+Shift+V shortcut
[2026-01-25 12:00] Feature — Add clipboard history (20 entries): saves previous clipboard content (text/images) and transcriptions; access via tray menu "Previous Clipboard" (newest at bottom) or Cmd+Shift+V shortcut
[2026-01-24 21:30] Bug — Fix macOS microphone indicator staying active after recording stops; add cleanup on component unmount and window close
[2026-01-24 00:25] Bug — Fix auto-updater not quitting app after user clicks "Restart Now"; add tray/window cleanup, proper quitAndInstall args, and 5-second force quit timeout
[2026-01-20 12:40] Feature — Initial project skeleton with Electron + React + Vite setup
[2026-01-20 12:45] Bug — Fix invisible window by adding background color to widget container
[2026-01-20 14:25] Feature — Implement audio recording with Web Audio API (WAV, PCM 16-bit mono 16kHz)
[2026-01-20 13:15] Feature — Add WAV encoding utility with base64 support for Gemini API
[2026-01-20 13:15] Bug — Fix window dragging by applying -webkit-app-region to visible widget instead of transparent body
[2026-01-20 13:18] Bug — Increase widget padding to 20px for larger drag region around button
[2026-01-20 13:25] Refactor — Remove widget padding/border, implement manual drag via IPC on button with click/drag detection
[2026-01-20 13:30] Bug — Fix drag using global window events, add CSS fallbacks for button styling
[2026-01-20 13:35] Bug — Fix dragging and styling: circular widget with CSS drag region, hardcoded dark colors, button with no-drag
[2026-01-20 13:40] Bug — Disable transparent window, use dark background, full-size circular button for recording
[2026-01-20 15:40] Feature — Add draggable "Voice" title bar above mic button, window resized to 100x120
[2026-01-20 15:45] Refactor — Replace text title with grip dots drag handle for better UX
[2026-01-20 15:50] Bug — Fix widget to fill window, remove side borders, resize window to 80x100
[2026-01-20 16:05] Feature — Integrate audio recording with transcription API, copy result to clipboard
[2026-01-20 17:15] Feature — Add audio validation (min 250ms, max 15 minutes) with user-facing error messages
[2026-01-20 16:55] Feature — Add error handling with user-friendly messages, error/success flash styling, and retry capability for transient errors
[2026-01-20 17:35] Test — Add comprehensive unit tests (errors.test.ts, App.test.tsx) and E2E tests (voice-widget.spec.ts) for error handling feature
[2026-01-20 16:30] Feature — Add global keyboard shortcut (Cmd/Ctrl+Shift+R) to toggle recording
[2026-01-20 18:30] Feature — Add settings UI with gear icon to configure Gemini API key and model, persisted to disk
[2026-01-20 19:30] Bug — Fix settings to open in separate window instead of inside tiny widget, fix gear icon clickable area
[2026-01-20 19:34] Feature — Add custom system prompt and multi-language selection in settings for better transcription
[2026-01-20 19:29] Feature — Add system tray integration with Show/Hide, Settings, Quit menu; app runs in tray when window closed
[2026-01-20 21:05] Feature — Remember window position across restarts (ignores saved position if monitor configuration changed)
[2026-01-20 20:15] Feature — Auto-stop recording after 1.5 seconds of silence (silence detection)
[2026-01-20 20:30] Bug — Fix silence callback firing multiple times
[2026-01-20 20:45] Feature — Change silence duration from 1.5s to 2.5s for more natural pauses
[2026-01-20 21:00] Bug — Fix silence auto-stop not working (stale closure issue with state); add unit tests for silence detection
[2026-01-21 14:20] Feature — Add success state with green checkmark icon (pop animation) that fades to idle over 5 seconds after transcription
[2026-01-21 14:30] Feature — Expand settings: speech domain selector (programming, cooking, medical, etc.), microphone device picker, silence detection toggle with adjustable duration slider (1-10s)
[2026-01-21 15:00] Refactor — Replace system prompt field with custom domain hint (max 500 chars); add "Custom" option to speech domain selector for free-text domain hints
[2026-01-21 16:30] Feature — Add "Launch at startup" option in Settings; uses Electron's setLoginItemSettings API for macOS/Windows auto-launch
[2026-01-21 20:39] Refactor — Centralize window-position validation, reuse WAV encoding helpers, and simplify transcription/options helpers
[2026-01-21 21:27] Feature — Add theme selector (light/dark/system) with preview swatches, cross-window sync, and a softer light palette
[2026-01-21 21:07] Feature — Add real-time audio level visualization as tachometer arc around mic button (7-to-5 o'clock), with theme support and easeOut smoothing
[2026-01-21 21:31] Feature — Allow canceling in-progress transcription from the widget button
[2026-01-21 21:37] Feature — Allow canceling in-progress transcription from the widget button (log cancellation)
[2026-01-21 21:54] Refactor — Replace deprecated ScriptProcessorNode with AudioWorkletNode for audio capture
[2026-01-22 14:47] Bug — Debounce silence/sound state logs to reduce console spam
[2026-01-22 18:35] Feature — Update retry logic: 30s timeout for first attempt, 2min timeout for retry (1 retry max)
[2026-01-22 14:54] Feature — Add custom keyword glossary to bias transcription with user-defined terms and aliases
[2026-01-22 16:55] Feature — Add onboarding screen with step-by-step instructions for getting Google Gemini API key; opens AI Studio link in user's browser via shell.openExternal
[2026-01-22 17:05] Feature — Add info button (i) with popup explaining how to use the app
[2026-01-22 17:05] Feature — Add info button (i) in bottom-right corner opening separate window with usage instructions
[2026-01-22 22:35] Bug — Fix Settings and Info windows moving together with main widget when dragging (removed parent window dependency)
[2026-01-22 22:15] Feature — Add "Developer Tools" toggle in system tray menu; removed auto-open DevTools in dev mode
[2026-01-22 19:45] Feature — Settings and Info windows now appear in Cmd+Tab (dynamic dock visibility); dock hides when only widget is open
[2026-01-22 19:45] UI — Replace mic button tooltip with permanent "⌘⇧R" shortcut hint between settings/info buttons
[2026-01-22 19:45] Bug — Fix window titles to show "Nerd Dictum — Settings" and "Nerd Dictum — How to Use"
[2026-01-22 19:45] Bug — Fix dock icon not appearing correctly for Info window (await dock.show before setIcon)
[2026-01-22 23:10] Feature — Settings and Info windows now open on the same screen as the widget (multi-monitor support)
[2026-01-22 23:45] Feature — Add auto-update support via electron-updater with GitHub Releases; checks hourly and on startup; tray menu shows "Check for Updates" or "Install Update" when ready
[2026-01-23 21:30] Bug — Fix quitAndInstall not working on macOS: properly close tray and windows before installing update
[2026-01-23 23:45] Feature — Add GitHub Actions release workflow for cross-platform builds (macOS, Windows, Linux) without code signing
## 2026-02-03

[2026-02-03] Bug — Fix crash on quit: remove call to undefined stopKeyboardHook() left over from uiohook-napi removal
[2026-02-03] Bug — Fix macOS microphone indicator staying active when opening Settings; properly release MediaStream after enumerating audio devices
[2026-02-03] Feature — Auto-lower volume during recording: lowers system volume to 10% when recording starts, restores original level after transcription completes (macOS only); works universally with any app playing audio
[2026-02-03] Feature — Add usage statistics: track total transcriptions, words, characters, recording time with 30-day activity graph; view stats via bar chart button (left of widget); includes streak counter, most active day, time saved estimate, and reset option

## 2026-02-01

[2026-02-01] Feature — Add hold-to-record mode: hold a modifier key (Right Command by default) to record, release to transcribe; works alongside the toggle hotkey (⌘⇧R); configurable in Settings > General with support for left/right variants of Command, Option, Control, and Shift keys
[2026-02-01] Feature — Add Google Analytics 4 integration for real-time usage tracking: app_start, recording_start, recording_stop, transcription_success, transcription_error events
[2026-02-01] Feature — Add "Forever" option to hide popup: hide widget permanently until manually shown via tray menu
[2026-02-01] Feature — Add "Hide widget permanently" setting in General tab: disable widget visibility persistently across restarts

## 2026-01-28

[2026-01-28] Feature — Expand conversation context: include last 3 transcripts (instead of 1) for better accuracy in ongoing conversations
[2026-01-28] Feature — Add customizable global hotkey: change the recording shortcut from default ⌘⇧R to any key combination; configure in Settings > General
[2026-01-28] Feature — Add hide button (eye icon) with popup menu to temporarily hide widget for 10 minutes, 1 hour, 3 hours, or until end of day; widget automatically reappears after selected duration

## 2026-01-27

[2026-01-27] Feature — Add sound feedback on transcription completion: success chime when text is copied to clipboard, error tone on failure; toggle in Settings > General

## 2026-01-25

[2026-01-25] Feature — Enforce single instance: prevent multiple app instances from running simultaneously; second launch focuses existing window instead
[2026-01-25] UX — Add explicit cancel indication during transcription: hover shows ✕ icon over spinner, tooltip "Click to cancel", improved accessibility with aria-label
[2026-01-25] UX — Split settings page into 4 tabs: General (API key, model, launch at startup), Languages, Appearance (theme), Advanced (speech domain, clarification, keywords, microphone, silence detection); improves navigation in large settings page
[2026-01-25] UX — Add confirmation dialog when canceling settings with unsaved changes; prevents accidental data loss via Cancel button or window close
[2026-01-25] UX — Improve language selection: add search field to filter languages, group by popularity (Popular first, then alphabetical), unified search+add UX for custom languages
[2026-01-25] Bug — Fix race condition in transcribeWithRetry: abort existing transcription before starting new one, ensure atomic request ID assignment to prevent duplicate API calls under rapid user interaction
[2026-01-25] Feature — Add "Use previous transcript as context" setting (enabled by default) to include the last transcription as context for Gemini API, improving accuracy for related speech
[2026-01-25] Performance — Move update check and microphone permission request to background; UI now appears instantly on startup instead of waiting for these operations
[2026-01-25] Feature — Add Clarification setting (enabled by default) to clean up speech disfluencies (uh, um, stutters, filler words) for clearer transcription output
[2026-01-25] Feature — Add custom language input and reorderable selected languages list; users can now add any language and arrange priority order
[2026-01-25] Feature — Rename onboarding screen to "Welcome"; add "Reset Welcome Screen" button in Settings to re-show it
[2026-01-25] Feature — Add clipboard history (20 entries): saves previous clipboard content (text/images) and transcriptions; access via tray menu "Previous Clipboard" (newest at bottom) or Cmd+Shift+V shortcut

## 2026-01-24

[2026-01-24] Bug — Fix macOS microphone indicator staying active after recording stops; add cleanup on component unmount and window close
[2026-01-24] Bug — Fix auto-updater not quitting app after user clicks "Restart Now"; add tray/window cleanup, proper quitAndInstall args, and 5-second force quit timeout

## 2026-01-23

[2026-01-23] Feature — Add GitHub Actions release workflow for cross-platform builds (macOS, Windows, Linux) without code signing
[2026-01-23] Bug — Fix quitAndInstall not working on macOS: properly close tray and windows before installing update

## 2026-01-22

[2026-01-22] Bug — Debounce silence/sound state logs to reduce console spam
[2026-01-22] Feature — Add custom keyword glossary to bias transcription with user-defined terms and aliases
[2026-01-22] Feature — Add onboarding screen with step-by-step instructions for getting Google Gemini API key; opens AI Studio link in user's browser via shell.openExternal
[2026-01-22] Feature — Add info button (i) in bottom-right corner opening separate window with usage instructions
[2026-01-22] Feature — Update retry logic: 30s timeout for first attempt, 2min timeout for retry (1 retry max)
[2026-01-22] Bug — Fix Settings and Info windows moving together with main widget when dragging (removed parent window dependency)
[2026-01-22] Feature — Add "Developer Tools" toggle in system tray menu; removed auto-open DevTools in dev mode
[2026-01-22] Feature — Settings and Info windows now appear in Cmd+Tab (dynamic dock visibility); dock hides when only widget is open
[2026-01-22] UI — Replace mic button tooltip with permanent "⌘⇧R" shortcut hint between settings/info buttons
[2026-01-22] Bug — Fix window titles to show "Nerd Dictum — Settings" and "Nerd Dictum — How to Use"
[2026-01-22] Bug — Fix dock icon not appearing correctly for Info window (await dock.show before setIcon)
[2026-01-22] Feature — Settings and Info windows now open on the same screen as the widget (multi-monitor support)
[2026-01-22] Feature — Add auto-update support via electron-updater with GitHub Releases; checks hourly and on startup; tray menu shows "Check for Updates" or "Install Update" when ready

## 2026-01-21

[2026-01-21] Feature — Add success state with green checkmark icon (pop animation) that fades to idle over 5 seconds after transcription
[2026-01-21] Feature — Expand settings: speech domain selector (programming, cooking, medical, etc.), microphone device picker, silence detection toggle with adjustable duration slider (1-10s)
[2026-01-21] Refactor — Replace system prompt field with custom domain hint (max 500 chars); add "Custom" option to speech domain selector for free-text domain hints
[2026-01-21] Feature — Add "Launch at startup" option in Settings; uses Electron's setLoginItemSettings API for macOS/Windows auto-launch
[2026-01-21] Refactor — Centralize window-position validation, reuse WAV encoding helpers, and simplify transcription/options helpers
[2026-01-21] Feature — Add theme selector (light/dark/system) with preview swatches, cross-window sync, and a softer light palette
[2026-01-21] Feature — Add real-time audio level visualization as tachometer arc around mic button (7-to-5 o'clock), with theme support and easeOut smoothing
[2026-01-21] Feature — Allow canceling in-progress transcription from the widget button
[2026-01-21] Refactor — Replace deprecated ScriptProcessorNode with AudioWorkletNode for audio capture

## 2026-01-20

[2026-01-20] Feature — Initial project skeleton with Electron + React + Vite setup
[2026-01-20] Bug — Fix invisible window by adding background color to widget container
[2026-01-20] Feature — Implement audio recording with Web Audio API (WAV, PCM 16-bit mono 16kHz)
[2026-01-20] Feature — Add WAV encoding utility with base64 support for Gemini API
[2026-01-20] Bug — Fix window dragging by applying -webkit-app-region to visible widget instead of transparent body
[2026-01-20] Bug — Increase widget padding to 20px for larger drag region around button
[2026-01-20] Refactor — Remove widget padding/border, implement manual drag via IPC on button with click/drag detection
[2026-01-20] Bug — Fix drag using global window events, add CSS fallbacks for button styling
[2026-01-20] Bug — Fix dragging and styling: circular widget with CSS drag region, hardcoded dark colors, button with no-drag
[2026-01-20] Bug — Disable transparent window, use dark background, full-size circular button for recording
[2026-01-20] Feature — Add draggable "Voice" title bar above mic button, window resized to 100x120
[2026-01-20] Refactor — Replace text title with grip dots drag handle for better UX
[2026-01-20] Bug — Fix widget to fill window, remove side borders, resize window to 80x100
[2026-01-20] Feature — Integrate audio recording with transcription API, copy result to clipboard
[2026-01-20] Feature — Add audio validation (min 250ms, max 15 minutes) with user-facing error messages
[2026-01-20] Feature — Add error handling with user-friendly messages, error/success flash styling, and retry capability for transient errors
[2026-01-20] Test — Add comprehensive unit tests (errors.test.ts, App.test.tsx) and E2E tests (voice-widget.spec.ts) for error handling feature
[2026-01-20] Feature — Add global keyboard shortcut (Cmd/Ctrl+Shift+R) to toggle recording
[2026-01-20] Feature — Add settings UI with gear icon to configure Gemini API key and model, persisted to disk
[2026-01-20] Bug — Fix settings to open in separate window instead of inside tiny widget, fix gear icon clickable area
[2026-01-20] Feature — Add custom system prompt and multi-language selection in settings for better transcription
[2026-01-20] Feature — Add system tray integration with Show/Hide, Settings, Quit menu; app runs in tray when window closed
[2026-01-20] Feature — Remember window position across restarts (ignores saved position if monitor configuration changed)
[2026-01-20] Feature — Auto-stop recording after 1.5 seconds of silence (silence detection)
[2026-01-20] Bug — Fix silence callback firing multiple times
[2026-01-20] Feature — Change silence duration from 1.5s to 2.5s for more natural pauses
[2026-01-20] Bug — Fix silence auto-stop not working (stale closure issue with state); add unit tests for silence detection
- Feature — Add hold-to-record mode: hold a modifier key (Right Command by default) to record, release to transcribe; configurable in Settings > General
- Feature — Add Google Analytics 4 integration for usage tracking: app_start, recording_start, recording_stop, transcription_success, transcription_error events
- Feature — Add "Forever" option to hide popup: hide widget permanently until manually shown via tray menu
- Feature — Add "Hide widget permanently" setting in General tab

## 2026-01-28

[2026-01-28] Feature — Expand conversation context: include last 3 transcripts (instead of 1) for better accuracy in ongoing conversations
[2026-01-28] Feature — Add customizable global hotkey: change the recording shortcut from default ⌘⇧R to any key combination; configure in Settings > General
[2026-01-28] Feature — Add hide button (eye icon) with popup menu to temporarily hide widget for 10 minutes, 1 hour, 3 hours, or until end of day; widget automatically reappears after selected duration

## 2026-01-27

[2026-01-27] Feature — Add sound feedback on transcription completion: success chime when text is copied to clipboard, error tone on failure; toggle in Settings > General

## 2026-01-25

[2026-01-25] Feature — Enforce single instance: prevent multiple app instances from running simultaneously; second launch focuses existing window instead
[2026-01-25] UX — Add explicit cancel indication during transcription: hover shows ✕ icon over spinner, tooltip "Click to cancel", improved accessibility with aria-label
[2026-01-25] UX — Split settings page into 4 tabs: General (API key, model, launch at startup), Languages, Appearance (theme), Advanced (speech domain, clarification, keywords, microphone, silence detection); improves navigation in large settings page
[2026-01-25] UX — Add confirmation dialog when canceling settings with unsaved changes; prevents accidental data loss via Cancel button or window close
[2026-01-25] UX — Improve language selection: add search field to filter languages, group by popularity (Popular first, then alphabetical), unified search+add UX for custom languages
[2026-01-25] Bug — Fix race condition in transcribeWithRetry: abort existing transcription before starting new one, ensure atomic request ID assignment to prevent duplicate API calls under rapid user interaction
[2026-01-25] Feature — Add "Use previous transcript as context" setting (enabled by default) to include the last transcription as context for Gemini API, improving accuracy for related speech
[2026-01-25] Performance — Move update check and microphone permission request to background; UI now appears instantly on startup instead of waiting for these operations
[2026-01-25] Feature — Add Clarification setting (enabled by default) to clean up speech disfluencies (uh, um, stutters, filler words) for clearer transcription output
[2026-01-25] Feature — Add custom language input and reorderable selected languages list; users can now add any language and arrange priority order
[2026-01-25] Feature — Rename onboarding screen to "Welcome"; add "Reset Welcome Screen" button in Settings to re-show it
[2026-01-25] Feature — Add clipboard history (20 entries): saves previous clipboard content (text/images) and transcriptions; access via tray menu "Previous Clipboard" (newest at bottom) or Cmd+Shift+V shortcut

## 2026-01-24

[2026-01-24] Bug — Fix macOS microphone indicator staying active after recording stops; add cleanup on component unmount and window close
[2026-01-24] Bug — Fix auto-updater not quitting app after user clicks "Restart Now"; add tray/window cleanup, proper quitAndInstall args, and 5-second force quit timeout

## 2026-01-23

[2026-01-23] Feature — Add GitHub Actions release workflow for cross-platform builds (macOS, Windows, Linux) without code signing
[2026-01-23] Bug — Fix quitAndInstall not working on macOS: properly close tray and windows before installing update

## 2026-01-22

[2026-01-22] Bug — Debounce silence/sound state logs to reduce console spam
[2026-01-22] Feature — Add custom keyword glossary to bias transcription with user-defined terms and aliases
[2026-01-22] Feature — Add onboarding screen with step-by-step instructions for getting Google Gemini API key; opens AI Studio link in user's browser via shell.openExternal
[2026-01-22] Feature — Add info button (i) in bottom-right corner opening separate window with usage instructions
[2026-01-22] Feature — Update retry logic: 30s timeout for first attempt, 2min timeout for retry (1 retry max)
[2026-01-22] Bug — Fix Settings and Info windows moving together with main widget when dragging (removed parent window dependency)
[2026-01-22] Feature — Add "Developer Tools" toggle in system tray menu; removed auto-open DevTools in dev mode
[2026-01-22] Feature — Settings and Info windows now appear in Cmd+Tab (dynamic dock visibility); dock hides when only widget is open
[2026-01-22] UI — Replace mic button tooltip with permanent "⌘⇧R" shortcut hint between settings/info buttons
[2026-01-22] Bug — Fix window titles to show "Nerd Dictum — Settings" and "Nerd Dictum — How to Use"
[2026-01-22] Bug — Fix dock icon not appearing correctly for Info window (await dock.show before setIcon)
[2026-01-22] Feature — Settings and Info windows now open on the same screen as the widget (multi-monitor support)
[2026-01-22] Feature — Add auto-update support via electron-updater with GitHub Releases; checks hourly and on startup; tray menu shows "Check for Updates" or "Install Update" when ready

## 2026-01-21

[2026-01-21] Feature — Add success state with green checkmark icon (pop animation) that fades to idle over 5 seconds after transcription
[2026-01-21] Feature — Expand settings: speech domain selector (programming, cooking, medical, etc.), microphone device picker, silence detection toggle with adjustable duration slider (1-10s)
[2026-01-21] Refactor — Replace system prompt field with custom domain hint (max 500 chars); add "Custom" option to speech domain selector for free-text domain hints
[2026-01-21] Feature — Add "Launch at startup" option in Settings; uses Electron's setLoginItemSettings API for macOS/Windows auto-launch
[2026-01-21] Refactor — Centralize window-position validation, reuse WAV encoding helpers, and simplify transcription/options helpers
[2026-01-21] Feature — Add theme selector (light/dark/system) with preview swatches, cross-window sync, and a softer light palette
[2026-01-21] Feature — Add real-time audio level visualization as tachometer arc around mic button (7-to-5 o'clock), with theme support and easeOut smoothing
[2026-01-21] Feature — Allow canceling in-progress transcription from the widget button
[2026-01-21] Refactor — Replace deprecated ScriptProcessorNode with AudioWorkletNode for audio capture

## 2026-01-20

[2026-01-20] Feature — Initial project skeleton with Electron + React + Vite setup
[2026-01-20] Bug — Fix invisible window by adding background color to widget container
[2026-01-20] Feature — Implement audio recording with Web Audio API (WAV, PCM 16-bit mono 16kHz)
[2026-01-20] Feature — Add WAV encoding utility with base64 support for Gemini API
[2026-01-20] Bug — Fix window dragging by applying -webkit-app-region to visible widget instead of transparent body
[2026-01-20] Bug — Increase widget padding to 20px for larger drag region around button
[2026-01-20] Refactor — Remove widget padding/border, implement manual drag via IPC on button with click/drag detection
[2026-01-20] Bug — Fix drag using global window events, add CSS fallbacks for button styling
[2026-01-20] Bug — Fix dragging and styling: circular widget with CSS drag region, hardcoded dark colors, button with no-drag
[2026-01-20] Bug — Disable transparent window, use dark background, full-size circular button for recording
[2026-01-20] Feature — Add draggable "Voice" title bar above mic button, window resized to 100x120
[2026-01-20] Refactor — Replace text title with grip dots drag handle for better UX
[2026-01-20] Bug — Fix widget to fill window, remove side borders, resize window to 80x100
[2026-01-20] Feature — Integrate audio recording with transcription API, copy result to clipboard
[2026-01-20] Feature — Add audio validation (min 250ms, max 15 minutes) with user-facing error messages
[2026-01-20] Feature — Add error handling with user-friendly messages, error/success flash styling, and retry capability for transient errors
[2026-01-20] Test — Add comprehensive unit tests (errors.test.ts, App.test.tsx) and E2E tests (voice-widget.spec.ts) for error handling feature
[2026-01-20] Feature — Add global keyboard shortcut (Cmd/Ctrl+Shift+R) to toggle recording
[2026-01-20] Feature — Add settings UI with gear icon to configure Gemini API key and model, persisted to disk
[2026-01-20] Bug — Fix settings to open in separate window instead of inside tiny widget, fix gear icon clickable area
[2026-01-20] Feature — Add custom system prompt and multi-language selection in settings for better transcription
[2026-01-20] Feature — Add system tray integration with Show/Hide, Settings, Quit menu; app runs in tray when window closed
[2026-01-20] Feature — Remember window position across restarts (ignores saved position if monitor configuration changed)
[2026-01-20] Feature — Auto-stop recording after 1.5 seconds of silence (silence detection)
[2026-01-20] Bug — Fix silence callback firing multiple times
[2026-01-20] Feature — Change silence duration from 1.5s to 2.5s for more natural pauses
[2026-01-20] Bug — Fix silence auto-stop not working (stale closure issue with state); add unit tests for silence detection
