# AgentLoopHub Mini

AgentLoopHub Mini is a generic AI project construction audit middleware. It is not a quant project, OpenClaw project, or any specific business system.

This repository is a low-budget foundation scaffold only. It creates the Electron shell, three-panel UI, xterm.js terminal containers, node-pty process hooks, mock builder/auditor scripts, workspace files, logs/archive folders, and a minimal state file.

## Install

```bash
npm install
```

`node-pty` is a native module. If installation or rebuild fails on Windows, install the required Visual Studio Build Tools / Python toolchain or defer native-module repair to the next implementation stage. Do not spend this foundation stage on long packaging or native compile debugging.

Electron also downloads a platform binary during install. If `npx electron --version` reports that Electron failed to install correctly, rerun `npm install` or configure an approved local npm/Electron mirror for the project shell only, then retry. Do not modify global shell profiles, PATH, system environment variables, or global CLI configuration.

Windows project-local recovery commands:

```powershell
npm cache clean --force
Remove-Item -LiteralPath .\node_modules -Recurse -Force
Remove-Item -LiteralPath .\package-lock.json -Force
npm install
node node_modules/electron/install.js
npx electron --version
```

If the Electron binary download stalls from the default host, use a temporary per-shell mirror only:

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
npm install electron --save-dev
npx electron --version
```

The mirror variable above is intentionally process-local. Do not persist it to system environment variables, PATH, shell profiles, or global npm configuration during this scaffold stage.

## Run

```bash
npm start
```

The app opens three columns:

- left: Auditor CLI terminal
- center: Control Panel
- right: Builder CLI terminal

Click `运行一轮` to start the mock builder and mock auditor. The app kills any existing process for the same role before starting a fresh one, which preserves the intended fresh-context-per-round structure for later real CLI wiring.

Mock is the only runnable provider mode in this stage. OpenCode, Codex, Claude, and Custom are treated as real-like providers and are blocked by the provider gate before any process starts.

## Mock Commands

```bash
npm run mock:builder
npm run mock:auditor
npm run smoke
```

These commands print fixed builder/auditor result packets. They do not call Claude, Codex, OpenCode, or any remote service.

`npm run smoke` starts Electron through the local project dependency, checks the three-panel UI, clicks `运行一轮`, confirms mock Builder/Auditor output reaches the xterm panels through node-pty, triggers a second round, then closes Electron.
It also exercises the Review / Handoff Panel load/save controls, next prompt review mark/clear controls, and archive index backfill.

## Minimal Persistence

`运行一轮` now calls the main-process `loop:runOneRound` IPC handler. The main process owns node-pty, output capture, archive writing, log writing, packet parsing, and state updates. The renderer only displays terminal output and refreshed state.

Each round writes:

- `workspace/archive/builder_output_round_XXX.md`
- `workspace/archive/auditor_output_round_XXX.md`
- `workspace/logs/loop_round_XXX.log`
- `workspace/archive/archive_index.json`
- `workspace/archive/archive_index.md`

The latest handoff files are also refreshed each round:

- `workspace/memory_latest.md`
- `workspace/handoff_latest.md`
- `workspace/next_builder_prompt.md`
- `workspace/current_builder_prompt.md`
- `workspace/current_auditor_prompt.md`

The center panel includes a Review / Handoff Panel for bounded manual edits of:

- `workspace/memory_latest.md`
- `workspace/handoff_latest.md`
- `workspace/next_builder_prompt.md`

Saving those files writes only to workspace-whitelisted paths. Marking or clearing next-prompt review updates `next_prompt_reviewed` and `next_prompt_reviewed_at` in `workspace/state.json`. When a next prompt exists but is not reviewed, the UI reports `NEXT_PROMPT_PENDING_REVIEW`. Mock rounds still run, but each loop log records `next_prompt_reviewed=true` or `next_prompt_reviewed=false` for a later hard gate.

## Provider Gate

The current hard gate rules are intentionally conservative:

- Mock / Mock is allowed, even when `next_prompt_reviewed=false`.
- Any OpenCode, Codex, Claude, or Custom selection is real-like.
- A real-like selection with `next_prompt_reviewed=false` is blocked with `REAL_PROVIDER_REVIEW_REQUIRED`.
- A real-like selection with `next_prompt_reviewed=true` is still blocked with `REAL_PROVIDER_NOT_ENABLED`, because `real_cli_integration_enabled=false` in this stage.
- Custom is always treated as real-like, so custom commands are not started.

When the gate blocks a run, the main process does not call node-pty, does not start a real CLI, and does not create builder/auditor archive files for that attempted round. It writes a gate log under `workspace/logs/gate_blocked_round_*.log` and updates `workspace/state.json` with `last_gate_result`, `gate_status`, `attempted_real_provider`, and `blocked_reason`.

The `回填 Archive Index` button and `scripts/backfill_archive_index.js` scan existing `workspace/archive/*_round_XXX.md` and `workspace/logs/loop_round_XXX.log` files, add missing rounds to `workspace/archive/archive_index.json`, and rewrite `workspace/archive/archive_index.md`. Existing index fields are preserved unless empty.

The mock Auditor packet updates `workspace/state.json` with the minimal result rules:

- `PASS`: `last_audit_result=PASS`, `fail_count=0`, `status=READY_FOR_NEXT_ROUND`
- `FAIL`: `last_audit_result=FAIL`, `fail_count += 1`, `status=NEEDS_FIX`
- `BLOCKED`: `last_audit_result=BLOCKED`, `blocked=true`, `status=BLOCKED`
- `FINISHED`: `last_audit_result=FINISHED`, `finished=true`, `status=FINISHED`

If `fail_count` reaches `max_fail_count`, the state is blocked. Every role launch still goes through `startTerminal`, which first calls `stopTerminal(role)` and kills any old pty before spawning a fresh process.

Auditor packet fields are preferred for latest memory, handoff, and next-builder prompt content. If an Auditor field is missing, the app falls back to the Builder memory/handoff blocks. If both sides are missing required memory or handoff content, the loop log records `PACKET_INCOMPLETE` and `workspace/state.json` sets `last_packet_status=PACKET_INCOMPLETE`.

## Packaging

```bash
npm run package
npm run make
```

Packaging is configured with Electron Forge. Electron 42 package/make validation currently produces:

- `out/AgentLoopHub Mini-win32-x64/AgentLoopHub Mini.exe`
- `out/make/squirrel.windows/x64/AgentLoopHub Mini-0.1.0 Setup.exe`
- `out/make/squirrel.windows/x64/agentloophub_mini-0.1.0-full.nupkg`
- `out/make/squirrel.windows/x64/RELEASES`
- `out/make/zip/win32/x64/AgentLoopHub Mini-win32-x64-0.1.0.zip`

`node-pty` and local mock scripts are unpacked from asar so the packaged app can load the native terminal module and run mock Builder/Auditor scripts. The packaged app writes its validation workspace beside the packaged executable under `out/AgentLoopHub Mini-win32-x64/workspace`.

Packaged app validation:

```bash
node scripts/package_smoke_check.js
```

This starts the packaged app, checks the three-panel UI and xterm terminal areas, runs a mock round through node-pty, verifies workspace/archive/log/state writes, checks Review / Handoff Panel save behavior, and confirms the provider gate still blocks OpenCode, Codex, Claude, and Custom.

## Connecting Real CLIs Later

The main process exposes the future connection point in `electron/main.js`:

- `startTerminal(role, command)`
- `stopTerminal(role)`
- `terminal:start`
- `terminal:stop`
- `terminal:write`
- `terminal:onData`

The Control Panel already includes provider selectors for Mock, OpenCode, Codex, Claude, and Custom. In a later stage, map selected providers to safe local commands, write prompts into `workspace/current_builder_prompt.md` and `workspace/current_auditor_prompt.md`, then start each role with a fresh process per round.

Before any real provider is enabled in a future stage, the operator must manually review `workspace/next_builder_prompt.md` and mark `next_prompt_reviewed=true`. Real CLI integration should remain disabled until a separate audited stage explicitly enables it.

## Security Notes

Renderer CSP is declared in `src/index.html` with a local-only policy:

```text
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none';
```

The policy allows local project resources, local xterm.js scripts/styles, and `data:` images/fonts only. It does not allow remote scripts or remote CDN resources. `style-src` keeps `'unsafe-inline'` because Electron/xterm style injection and local UI styling can require runtime style attributes; scripts still remain restricted to local files and do not allow `'unsafe-eval'`.

`webSecurity` is not disabled, `nodeIntegration` remains `false`, and `contextIsolation` remains `true`.

`npm audit` currently reports vulnerabilities in Electron and Electron Forge transitive development tooling. The safe non-force dry run for `npm audit fix` reports zero package changes, so this stage does not run a no-op fix or force a major Electron/Forge upgrade. See `SECURITY_NOTES.md` for the current audit classification and deferred items.

## Current Boundaries

Implemented:

- Electron desktop window
- three-column UI
- xterm.js terminal panel wrapper
- node-pty IPC hooks
- mock builder and auditor scripts
- minimal state manager for `workspace/state.json`
- placeholder prompt builder, packet parser, and loop controller
- workspace, logs, archive, and handoff files
- Review / Handoff Panel for memory, handoff, and next-builder prompt
- next prompt manual review state
- archive index backfill for older workspace rounds
- real-like provider review gate with real CLI integration disabled

Not implemented in this foundation stage:

- full automatic loop
- full PASS / FAIL / BLOCKED / FINISHED state machine
- robust packet parser
- real Claude / Codex / OpenCode login or execution
- execution of Custom provider commands
- test framework
- production hardening

## Safety Boundary

This scaffold does not modify global Claude, OpenCode, or Codex configuration. It does not modify PATH, shell profiles, system environment variables, MCP global config, registry settings, or remote repositories. It does not read, store, or upload API keys, tokens, cookies, or passwords.
