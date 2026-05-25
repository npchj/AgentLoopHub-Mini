# AgentLoopHub Mini Security Notes

Stage: AGENTLOOP-MINI-P6-S008

This project is a generic AI project construction audit middleware. These notes cover the CSP and npm audit cleanup stage only. No real Claude, Codex, OpenCode, or Custom provider execution was enabled.

## Electron CSP

`src/index.html` now declares this Content-Security-Policy:

```text
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none';
```

Rationale:

- Local scripts are required for `../node_modules/xterm/lib/xterm.js` and `./renderer.js`.
- Local styles are required for `../node_modules/xterm/css/xterm.css` and `./style.css`.
- `style-src 'unsafe-inline'` is retained for local Electron/xterm runtime styling behavior. No inline scripts, remote scripts, remote styles, or CDN resources are allowed.
- `object-src 'none'` and `form-action 'none'` reduce unused browser surface.

Security posture kept:

- `webSecurity` is not disabled.
- `nodeIntegration` remains `false`.
- `contextIsolation` remains `true`.
- The preload still exposes only the existing bounded IPC surface.

## npm Audit Baseline

Baseline commands:

- `npm install`: 26 vulnerabilities reported, 6 low and 20 high.
- `npm audit --json`: total 26 vulnerabilities, 6 low and 20 high.
- `npm audit`: total 26 vulnerabilities, 6 low and 20 high.

Final audit after CSP/docs/test verification remained 26 vulnerabilities, 6 low and 20 high.

`npm audit fix --dry-run --json` reported `changed: 0`, `added: 0`, and `removed: 0`. Because the dry run had no effective safe non-force remediation, this stage did not run a real `npm audit fix` and did not run `npm audit fix --force`.

## Dependency Classification

Production dependencies:

- `node-pty`: installed at 1.1.0 through the existing `^1.0.0` range; not listed by `npm audit` as vulnerable.
- `xterm`: installed at 5.3.0; not listed by `npm audit` as vulnerable.

Development and Electron shell dependencies:

- `electron`: direct dev dependency at 31.7.7. `npm audit` reports Electron advisories requiring a major upgrade to 42.1.0. This stage intentionally did not upgrade Electron because major Electron upgrades are out of scope.
- `@electron-forge/cli`, `@electron-forge/maker-squirrel`, and `@electron-forge/maker-zip`: direct dev dependencies resolved to 7.11.1. Audit findings remain through Electron Forge transitive packages and `@electron/rebuild`.

Transitive dependencies:

- `tar`: vulnerable through `@electron/rebuild`, `@electron/node-gyp`, and `cacache`; audit reports no safe fix available in the current chain.
- `@electron/node-gyp` and `@electron/rebuild`: transitive Electron Forge native rebuild tooling; audit reports no safe fix available for the current chain.
- `tmp`, `external-editor`, `@inquirer/editor`, and `@inquirer/prompts`: low severity chain under Electron Forge CLI prompts.
- `@tootallnate/once`, `http-proxy-agent`, and `make-fetch-happen`: low/transitive chain under Electron node-gyp fetch tooling.

Electron Forge related:

- Most non-Electron vulnerabilities are in Electron Forge packaging/rebuild tooling. These affect development and packaging workflows, not mock Builder/Auditor runtime logic.

Electron / node-pty / xterm related:

- Electron itself has direct audit findings and needs a planned major-version upgrade in a separate stage.
- `node-pty` and `xterm` are not current audit sources and were not removed or upgraded manually.

Major upgrade required:

- Electron audit remediation requires Electron 42.1.0, a semver-major upgrade from 31.7.7.
- Force remediation is not appropriate for this stage.

Safe automatic fix:

- No effective non-force automatic fix was identified. The dry run made zero package changes.

## Deferred Risk

Remaining audit count is expected to stay at 26 until a separate, explicit dependency upgrade stage evaluates Electron major-version compatibility and Electron Forge/rebuild transitive remediation.

Deferred items:

- Plan a dedicated Electron upgrade stage with UI, node-pty, provider gate, smoke, and packaging checks.
- Re-evaluate Electron Forge after Electron upgrade planning.
- Avoid `npm audit fix --force` unless the stage explicitly accepts Electron/Forge major-upgrade risk.

## Dependency Upgrade Planning Baseline

Stage `AGENTLOOP-MINI-P6-S008` added a bounded dependency upgrade plan without changing dependency versions. See `docs/dependency-upgrade-plan.md`.

Commands run for the planning baseline:

- `npm install`
- `npx electron --version`
- `npm audit --json`
- `npm audit`
- `npm outdated --json`
- `npm ls electron node-pty xterm @electron-forge/cli @electron-forge/maker-squirrel @electron-forge/maker-zip @electron/rebuild @electron/node-gyp --all`
- `npm view electron version`
- `npm view electron@latest version`
- `npm view @electron-forge/cli version`
- `npm view @electron-forge/cli@latest version`
- `npm run deps:matrix`

Baseline result:

- `npm audit` remains at 26 vulnerabilities: 6 low, 0 moderate, 20 high, 0 critical.
- `electron` remains `31.7.7`.
- The audit-recommended Electron target is `42.1.0`, a semver-major upgrade.
- `@electron-forge/cli`, `@electron-forge/maker-squirrel`, and `@electron-forge/maker-zip` remain resolved to `7.11.1`.
- `@electron/rebuild` remains a transitive dependency at `3.7.2`.
- `@electron/node-gyp` remains a transitive dependency at `10.2.0-electron.1`.
- `node-pty` remains `1.1.0`.
- `xterm` remains `5.3.0`.
- Node.js is `v24.14.0` and npm is `11.9.0` in the current shell.

Risk conclusion:

- Electron major upgrade risk is real and must be handled in a separate stage because it can affect Chromium/Electron runtime behavior, preload/contextBridge IPC, CSP behavior, and native module ABI.
- `node-pty` rebuild risk is high during any Electron major upgrade because it is a native module and must continue to spawn fresh Builder/Auditor processes.
- Forge packaging risk remains because Forge and `@electron/rebuild` own package/make and native rebuild workflows.
- The next dependency stage should trial `electron@42.1.0` explicitly and without `--force`, then run the full mock, smoke, provider gate, fresh process, and launch checks before any packaging stage.

Security boundaries preserved in the planning stage:

- No `npm audit fix --force` was run.
- No Electron major upgrade was performed.
- No Forge major upgrade was performed.
- No node-pty or xterm upgrade/removal was performed.
- CSP remains in place.
- `webSecurity` was not disabled.
- `nodeIntegration` remains disabled.
- `contextIsolation` remains enabled.
- Real Claude, Codex, OpenCode, and Custom execution remain disabled.
- Infinite loop behavior remains disabled.
- No global config, PATH, shell profile, system environment, MCP global config, registry, secret, token, cookie, remote repository, package registry, or release publishing action was used.

## Electron 42 Controlled Upgrade Trial

Stage `AGENTLOOP-MINI-P6-S009` performed a controlled Electron-only upgrade trial. See `docs/electron-42-upgrade-trial.md`.

Backup:

- `backups/dependency-upgrade/w009-electron42-trial/`
- `backups/dependency-upgrade/w009-electron42-trial/backup_manifest.json`

Upgrade command used:

```powershell
npm install electron@42.1.0 --save-dev
```

Result:

- Electron upgraded from `31.7.7` to `42.1.0`.
- `npm audit` changed from 26 vulnerabilities to 25 vulnerabilities: 6 low, 0 moderate, 19 high, 0 critical.
- `package.json` dependency changes were limited to `electron`.
- `@electron-forge/cli`, `@electron-forge/maker-squirrel`, and `@electron-forge/maker-zip` remained `7.11.1`.
- `@electron/rebuild` remained `3.7.2`.
- `@electron/node-gyp` remained `10.2.0-electron.1`.
- `node-pty` remained `1.1.0`.
- `xterm` remained `5.3.0`.

Regression status after Electron 42:

- `npm run mock:builder`: PASS.
- `npm run mock:auditor`: PASS.
- `npm run smoke`: PASS.
- `node scripts/provider_gate_smoke.js`: PASS.
- `npm start` launch check: PASS, with no leftover Electron/node/npm process.

Security boundaries preserved after Electron 42:

- No `npm audit fix --force` was run.
- Electron was the only major dependency upgraded.
- Forge, node-pty, and xterm were not upgraded.
- CSP remains present in `src/index.html`.
- No remote CDN was added.
- `webSecurity=false` was not introduced.
- `nodeIntegration=true` was not introduced.
- `contextIsolation=false` was not introduced.
- Real Claude, Codex, OpenCode, and Custom command execution remain disabled.
- Custom remains treated as real-like and blocked by the provider gate.
- Infinite loop behavior remains disabled.
- No global config, PATH, shell profile, system environment, MCP global config, registry, secret, token, cookie, remote repository, package registry, or release publishing action was used.

Residual risk:

- Audit is not clean. The remaining 25 vulnerabilities are still concentrated in Electron Forge, `@electron/rebuild`, `@electron/node-gyp`, `tar`, `tmp`, prompt tooling, and fetch/cache tooling.
- Package/make behavior has not yet been validated on Electron 42.
- node-pty passed smoke under Electron 42, but packaged native-module behavior still needs a dedicated packaging stage.

## Electron 42 Package / Make Validation

Stage `AGENTLOOP-MINI-P6-S010` validated Electron 42 package and make behavior. See `docs/electron-42-package-validation.md`.

Packaging changes:

- `node-pty` and `scripts` are unpacked from asar with `packagerConfig.asar.unpackDir`.
- Electron Forge `rebuildConfig.ignoreModules` skips package-time `node-pty` rebuild because this local Windows toolchain is missing Spectre-mitigated VC++ libraries.
- Packaged workspace writes go to the packaged exe directory under `out/AgentLoopHub Mini-win32-x64/workspace`.
- Packaged Mock commands run unpacked mock scripts through `node`; no real Claude, Codex, OpenCode, or Custom command is enabled.
- Squirrel maker metadata now includes a package `author` field.

Validation result:

- `npm run package`: PASS.
- `node scripts/package_smoke_check.js`: PASS.
- `npm run make`: PASS after adding package author metadata.
- `npm run smoke`: PASS after package fixes.
- `node scripts/provider_gate_smoke.js`: PASS when run sequentially after package fixes.
- `npm start` launch check: PASS.

Packaged app verified:

- app launch.
- three-panel UI.
- xterm render.
- node-pty load.
- mock Builder and Auditor output.
- workspace, archive, log, and state writes.
- Review Panel load/save.
- provider gate blocks OpenCode, Codex, Claude, and Custom.

Security boundaries preserved:

- No `npm audit fix --force` was run.
- Electron Forge, node-pty, and xterm dependency versions were not upgraded.
- CSP remains present.
- No remote CDN was added.
- `webSecurity=false` was not introduced.
- `nodeIntegration=true` was not introduced.
- `contextIsolation=false` was not introduced.
- Real CLI execution remains disabled.
- Custom command execution remains disabled.
- Infinite loop behavior remains disabled.
- Generated package/make artifacts remain local and were not uploaded or published.

Remaining risk:

- `npm audit` remains at 25 vulnerabilities: 6 low, 0 moderate, 19 high, 0 critical.
- A future release-hardening stage should revisit reproducible native rebuilds for `node-pty` on Windows and Forge/rebuild transitive audit cleanup.

## Forge / Rebuild Audit and Release Hardening Plan

Stage `AGENTLOOP-MINI-P6-S011` performed a full audit classification and release hardening plan without upgrading any packages. See `docs/release-hardening-plan.md` and `docs/native-rebuild-strategy.md`.

### Audit Classification Result

Full `npm audit --json` classification confirmed 25 vulnerabilities:

| Category | Count | Severity | fixAvailable |
| --- | --- | --- | --- |
| Electron Forge direct (cli, maker-squirrel, maker-zip) | 3 | high | mixed |
| Electron Forge transitive (core, core-utils, templates, etc.) | 11 | high | mixed |
| @electron/rebuild | 1 | high | false |
| @electron/node-gyp | 1 | high | false |
| tar | 1 | high (6 CVEs) | false |
| cacache | 1 | high | true |
| make-fetch-happen | 1 | high | true |
| http-proxy-agent, @tootallnate/once | 2 | low | true |
| @inquirer/prompts, @inquirer/editor | 2 | low | true |
| tmp, external-editor | 2 | low | true |

All 25 vulnerabilities are in dev/build/packaging tooling. None are in the production dependency chain (node-pty@1.1.0, xterm@5.3.0).

### Root Cause Analysis

The core unfixable chain: `tar` → `@electron/node-gyp` → `@electron/rebuild` → `@electron-forge/shared-types` → all Forge direct dependencies.

`tar` has 6 high-severity CVEs (arbitrary file write, path traversal, symlink poisoning, race condition). No fix is available in the current dependency chain because:
- `@electron/node-gyp` pins a vulnerable `tar` version
- `@electron/rebuild` pins a vulnerable `@electron/node-gyp` version
- `@electron-forge/shared-types` pins a vulnerable `@electron/rebuild` version

### Native Rebuild Strategy

Current strategy: skip package-time node-pty rebuild via `rebuildConfig.ignoreModules=["node-pty"]`. Packaged smoke proved node-pty loads and works. See `docs/native-rebuild-strategy.md` for four options (A: keep skip, B: restore rebuild, C: CI build, D: self-contained mock runner).

### Release Readiness Check

A read-only `scripts/release_readiness_check.js` script (`npm run release:check`) was added. It checks:
- Electron version
- package.json / package-lock.json presence
- CSP meta presence
- webSecurity / nodeIntegration / contextIsolation posture
- providerGate.js and source security patterns
- Required docs presence
- out/ directory presence (warn only)

### Release Hardening Recommendations

Recommended execution order:
1. BLOCKED dialog + Full Permission state recording (zero risk)
2. Self-contained mock runner (removes PATH node dep)
3. Forge/rebuild audit cleanup trial (highest risk, last)

### Security Boundaries Preserved

- No `npm audit fix --force` was run.
- No Electron Forge, node-pty, or xterm dependency versions were changed.
- CSP remains present.
- No remote CDN was added.
- `webSecurity=false` was not introduced.
- `nodeIntegration=true` was not introduced.
- `contextIsolation=false` was not introduced.
- Real CLI execution remains disabled.
- Custom command execution remains disabled.
- Infinite loop behavior remains disabled.
- No global config, PATH, shell profile, system environment, MCP global config, registry, secret, token, cookie, remote repository, package registry, or release publishing action was used.

### Commands Run in This Stage

- `npx electron --version`
- `npm audit --json`
- `npm audit`
- `npm run deps:matrix`
- `npm run release:check`
- `npm run mock:builder`
- `npm run mock:auditor`
- `npm run smoke`
- `node scripts/provider_gate_smoke.js`
- `node scripts/package_smoke_check.js`
- `npm start` launch check

### New Files Created

- `docs/release-hardening-plan.md`
- `docs/native-rebuild-strategy.md`
- `scripts/release_readiness_check.js`

### Modified Files

- `SECURITY_NOTES.md` (this update)
- `package.json` (added `release:check` script only)

## BLOCKED Dialog and Full Permission State

Stage `AGENTLOOP-MINI-P6-S012` added BLOCKED dialog/panel, BLOCKED resolution actions, full-permission state-only recording, and blocked history. No real CLI, Custom command, or infinite loop was enabled. See `docs/blocked-and-permission-model.md`.

### New Module

`src/loop/blockedController.js` manages blocked state resolution and history. Key invariants:
- `full_permission_state_only` is always `true`
- `real_cli_integration_enabled` is always `false`
- Provider gate is NEVER bypassed
- All actions only write to `workspace/state.json`, `workspace/blocked_history.json`, and `workspace/blocked_history.md`

### BLOCKED Actions

Six resolution actions:
1. **MANUAL_HANDLE** - Keep blocked, require manual intervention
2. **ALLOW_ONCE** - Clear blocked for current round only
3. **STAGE_FULL_PERMISSION** - Full permission for current stage (state-only)
4. **PROJECT_FULL_PERMISSION** - Full permission for project (state-only)
5. **STOP_PROJECT** - Stop project, no CLI started
6. **CLEAR_BLOCKED** - Clear blocked with no side effects

### New IPC Channels

- `blocked:getState` - Read current blocked state
- `blocked:resolveAction` - Resolve a blocked action
- `blocked:getHistory` - Read blocked history

All channels are read-only to workspace files. No arbitrary file access, no process spawning, no secret access.

### Blocked History

`workspace/blocked_history.json` and `workspace/blocked_history.md` record every blocked resolution. Each entry is immutable on write.

### Full Permission Forbidden Actions

Even with `full_permission_enabled=true`, the following remain prohibited:
- Real CLI integration (OpenCode, Codex, Claude)
- Custom command execution
- Provider gate bypass
- System configuration modification
- Secret access or storage
- Repository upload or publishing
- Audit/log/archive disable

### New State Fields

20+ new state fields added to `defaultState` in `stateManager.js` for blocked and permission tracking. All default to safe values (`false`, `'NONE'`, `''`, `0`).

### Security Boundaries Preserved

- No `npm audit fix --force` was run.
- No dependency versions were changed.
- `electron@42.1.0` unchanged.
- `@electron-forge/*` unchanged.
- `node-pty@1.1.0` unchanged.
- `xterm@5.3.0` unchanged.
- CSP remains present.
- `webSecurity=false` was not introduced.
- `nodeIntegration=true` was not introduced.
- `contextIsolation=false` was not introduced.
- Real CLI execution remains disabled.
- Custom command execution remains disabled.
- Infinite loop behavior remains disabled.
- Provider gate remains intact and is NOT bypassable.
- No global config, PATH, shell profile, system environment, MCP global config, registry, secret, token, cookie, remote repository, package registry, or release publishing action was used.

### New Files Created

- `src/loop/blockedController.js`
- `scripts/blocked_dialog_smoke.js`
- `docs/blocked-and-permission-model.md`

### Modified Files

- `electron/main.js` (added blocked IPC handlers)
- `electron/preload.js` (exposed blocked IPC channels)
- `src/index.html` (added BLOCKED panel, blocked metrics, blocked action buttons)
- `src/renderer.js` (added blocked panel rendering, blocked action handlers)
- `src/style.css` (added blocked panel styles, danger button styles)
- `src/state/stateManager.js` (added blocked/permission default state fields)
- `src/state/workspaceFiles.js` (added blocked_history files to allowed list)
- `scripts/release_readiness_check.js` (added blocked checks)
- `package.json` (added `blocked:smoke` script)
- `SECURITY_NOTES.md` (this update)

## Self-Contained Mock Runner and UI Layout Fix

Stage `AGENTLOOP-MINI-P6-S013` implemented a self-contained internal mock runner and fixed the three-panel UI layout overlap bug. See `docs/self-contained-mock-runner.md` and `docs/ui-layout-fix.md`.

### Internal Mock Runner

`src/loop/internalMockRunner.js` generates mock Builder/Auditor output directly in the Electron main process. No external `node.exe` is spawned for mock rounds.

Key changes in `electron/main.js`:
- Added `isInternalMock` flag: true when both Builder and Auditor are Mock
- When `isInternalMock=true`, the internal runner streams output to renderer xterm via IPC
- No node-pty spawn, no PATH node dependency
- outputBuffers are still populated for packet parsing
- All archive/log/state/memory/handoff/next prompt writes unchanged

Original `scripts/mock_builder.js` and `scripts/mock_auditor.js` are preserved as dev/test reference.

### UI Layout Fix

The three-panel CSS grid was fixed to prevent panel overlap:
- Shell grid: `minmax(300px, 1fr) minmax(420px, 560px) minmax(300px, 1fr)`
- All panels: `overflow: hidden`, `position: relative`, `max-width: 100%`
- Control panel: `z-index: 1`, `overflow-y: auto`, `overflow-x: hidden`
- Terminal container: `contain: layout paint style`
- xterm viewport: `overflow-y: auto !important`

### New State Fields

| Field | Default |
| --- | --- |
| mock_runner_mode | internal |
| packaged_mock_uses_path_node | false |
| internal_mock_runner_enabled | true |
| last_mock_runner_result | '' |
| last_mock_runner_checked_at | '' |
| fresh_mock_context_each_round | true |
| mock_session_id | '' |

### Security Boundaries Preserved

- No `npm audit fix --force` was run.
- No dependency versions were changed.
- No real CLI, Custom, or infinite loop was enabled.
- CSP, webSecurity, nodeIntegration, contextIsolation unchanged.
- Provider gate still blocks all real-like providers.
- Internal mock runner does NOT spawn node.exe, powershell, cmd, or any external process.
- Internal mock runner only accesses workspace directory.
- No global config, PATH, shell profile, system environment, MCP global config, registry, secret, token, cookie, remote repository, package registry, or release publishing action was used.

### New Files Created

- `src/loop/internalMockRunner.js`
- `scripts/internal_mock_runner_smoke.js`
- `scripts/layout_smoke_check.js`
- `docs/self-contained-mock-runner.md`
- `docs/ui-layout-fix.md`

### Modified Files

- `electron/main.js` (internal mock runner integration, isInternalMock flag)
- `src/state/stateManager.js` (mock runner state fields)
- `src/style.css` (three-panel layout fix)
- `scripts/release_readiness_check.js` (new checks)
- `package.json` (added layout:smoke, mock:internal:smoke scripts)
- `SECURITY_NOTES.md` (this update)
