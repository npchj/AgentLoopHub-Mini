# AgentLoopHub Mini Dependency Upgrade Plan

Window: AGENTLOOP-MINI-W008  
Stage: AGENTLOOP-MINI-P6-S008  
Stage name: DEPENDENCY-UPGRADE-PLAN-AND-COMPATIBILITY-MATRIX  
Scope: planning only. No Electron, Forge, node-pty, or xterm major upgrade was performed in this stage.

AgentLoopHub Mini is a generic AI project construction audit middleware. This plan must not import rules, code, directories, or assumptions from any older project.

## Current Versions

Versions are from `package.json`, `package-lock.json`, `npm ls`, `npx electron --version`, `npm view`, and `npm run deps:matrix`.

| Component | Manifest range | Installed / locked | Latest / target observed | Notes |
| --- | --- | --- | --- | --- |
| electron | `^31.7.7` | `31.7.7` | `42.1.0` | Audit remediation requires semver-major Electron upgrade. |
| @electron-forge/cli | `^7.4.0` | `7.11.1` | `7.11.1` | Latest stable observed is already installed through the range. |
| @electron-forge/maker-squirrel | `^7.4.0` | `7.11.1` | Not separately queried | Installed through Forge 7 line. |
| @electron-forge/maker-zip | `^7.4.0` | `7.11.1` | Not separately queried | Installed through Forge 7 line. |
| @electron/rebuild | transitive | `3.7.2` | Not directly queried | Pulled by Electron Forge core/core-utils/shared-types. |
| @electron/node-gyp | transitive | `10.2.0-electron.1` | Not directly queried | Pulled by @electron/rebuild. |
| node-pty | `^1.0.0` | `1.1.0` | Not queried in this stage | Native module; rebuild compatibility is the main risk. |
| xterm | `^5.3.0` | `5.3.0` | Not queried in this stage | Renderer terminal dependency; not an audit source here. |
| Node.js | n/a | `v24.14.0` | n/a | From `npm run deps:matrix`. |
| npm | n/a | `11.9.0` | n/a | From npm user agent during `npm run deps:matrix`. |

Network lookup status: `network_lookup_unavailable=false`. `npm outdated --json`, `npm view electron version`, `npm view electron@latest version`, `npm view @electron-forge/cli version`, and `npm view @electron-forge/cli@latest version` all returned results.

## npm Audit Current Summary

From `npm audit --json` and `npm audit`:

| Severity | Count |
| --- | ---: |
| total | 26 |
| low | 6 |
| moderate | 0 |
| high | 20 |
| critical | 0 |

Direct dependency vulnerability package entries:

- `electron`
- `@electron-forge/cli`
- `@electron-forge/maker-squirrel`
- `@electron-forge/maker-zip`

Transitive dependency vulnerability package entries:

- `@electron-forge/core`
- `@electron-forge/core-utils`
- `@electron-forge/maker-base`
- `@electron-forge/plugin-base`
- `@electron-forge/publisher-base`
- `@electron-forge/shared-types`
- `@electron-forge/template-base`
- `@electron-forge/template-vite`
- `@electron-forge/template-vite-typescript`
- `@electron-forge/template-webpack`
- `@electron-forge/template-webpack-typescript`
- `@electron/node-gyp`
- `@electron/rebuild`
- `@inquirer/editor`
- `@inquirer/prompts`
- `@tootallnate/once`
- `cacache`
- `external-editor`
- `http-proxy-agent`
- `make-fetch-happen`
- `tar`
- `tmp`

The audit report counts package-level vulnerability entries. The direct Electron package entry contains multiple upstream Electron advisories and currently resolves only through `electron@42.1.0`, which is semver-major from `31.7.7`.

## Vulnerability Source Classification

### Electron Direct Advisory

`electron@31.7.7` is a direct dev dependency and audit reports it vulnerable for ranges up to `<=39.8.4`. The fix path shown by npm is `electron@42.1.0` through `npm audit fix --force`, which is intentionally forbidden for this stage.

Production runtime relevance:

- Electron is the application shell used by `npm start` and smoke tests.
- The app currently keeps `webSecurity` enabled, `nodeIntegration=false`, and `contextIsolation=true`.
- CSP is local-only in `src/index.html`.
- Even with these mitigations, the direct Electron advisory remains a real shell dependency risk until an audited major upgrade is completed.

### Electron Forge Transitive

Forge direct dependencies resolve to `7.11.1`, which is also the latest observed stable version. Audit still reports Forge package entries through shared transitive packages, especially `@electron/rebuild`.

Production runtime relevance:

- Forge is development and packaging tooling.
- It is not part of the mock Builder/Auditor runtime path.
- It matters for `npm run package` and `npm run make`, especially after Electron/node-pty changes.

### Rebuild / node-gyp Transitive

`@electron/rebuild@3.7.2` pulls `@electron/node-gyp@10.2.0-electron.1`. Audit noise reaches this chain through `tar`, `make-fetch-happen`, `cacache`, and fetch/build tooling.

Production runtime relevance:

- Rebuild/node-gyp are not app runtime UI code.
- They are critical when native modules such as `node-pty` must be rebuilt against Electron ABI.
- A failed rebuild can break terminal spawning even if JavaScript code is unchanged.

### tar / tmp / Fetch Tooling

Audit sources include:

- `tar@6.2.1`, with high severity archive path traversal advisories.
- `tmp@0.0.33`, through `external-editor` and `@inquirer/editor`.
- `make-fetch-happen@10.2.1`, `http-proxy-agent`, `@tootallnate/once`, and `cacache`.

Production runtime relevance:

- These are mostly dev-only install, prompt, fetch, rebuild, and packaging paths.
- They still matter because a compromised install/package workflow can affect generated application artifacts.

### Dev-Only Tooling

Most non-Electron findings are in Electron Forge CLI, prompt tooling, rebuild tooling, and packaging support packages. They do not enable real Claude, Codex, OpenCode, or Custom execution and do not change provider gate behavior.

### Production Runtime Relevance

Highest runtime relevance:

- Electron direct advisories.
- node-pty rebuild compatibility after Electron changes.
- CSP/preload/IPC behavior under a new Electron major.

Lower runtime but important release relevance:

- Electron Forge packaging.
- `@electron/rebuild` and `@electron/node-gyp`.
- `tar` and fetch tooling used during install/package/rebuild flows.

## Compatibility Matrix

| Area | Current state | Upgrade pressure | Main risk | Required verification |
| --- | --- | --- | --- | --- |
| Electron | `31.7.7` | High | Major API/Chromium/Node/ABI changes from 31 to 42 | CSP warning check, preload/IPC, smoke, provider gate, fresh process, UI panels |
| Electron Forge | `7.11.1` | Medium | Latest stable already installed, audit still noisy through transitive packages | `npm run package` / `npm run make` in a later packaging stage |
| @electron/rebuild | `3.7.2` | Medium | Native rebuild path may fail or remain audit-noisy | node-pty terminal spawn through smoke |
| @electron/node-gyp | `10.2.0-electron.1` | Medium | Windows native build toolchain and ABI mismatch risk | `npm install`, node-pty load, smoke |
| node-pty | `1.1.0` | Low direct audit pressure, high compatibility pressure | Native module must match Electron ABI | mock Builder/Auditor output reaches xterm after upgrade |
| xterm | `5.3.0` | Low | Renderer display regressions or deprecated package future migration | terminal panel rendering and smoke |

## Upgrade Path Options

### Option A: Conservatively Keep Current Versions

Pros:

- Preserves the currently passing mock, smoke, provider gate, archive, review panel, and fresh process behavior.
- Avoids node-pty rebuild failures.
- Avoids Electron 31 to 42 runtime behavior changes.

Cons:

- Leaves `npm audit` at 26 vulnerabilities.
- Leaves direct Electron advisories unresolved.
- Leaves Forge/rebuild transitive audit noise unresolved.

Applicable when:

- The project needs a stable baseline for more feature work before accepting Electron major risk.
- Packaging is not yet a release requirement.

Risk acceptance reason:

- Current app is local-only, mock-only, and keeps CSP, `webSecurity`, `nodeIntegration=false`, and `contextIsolation=true`.
- Real CLI integration remains disabled.
- This is acceptable only as a temporary planning baseline, not a release posture.

### Option B: Electron Patch / Current Major Range Upgrade

Feasibility:

- `npm outdated --json` reports current and wanted Electron as `31.7.7`.
- No newer current-range target was identified by the allowed lookup commands.

Expected audit reduction:

- None expected. Audit marks Electron vulnerable through `<=39.8.4`.

Risks:

- Low technical risk if a current-major patch existed, but no useful patch target was observed.
- Would not address the direct Electron advisory set.

Testing requirements:

- Same verification as any Electron change: install, `npx electron --version`, mock tests, smoke, provider gate, and launch check.

### Option C: Electron Major Upgrade To Audit Recommended Version

Expected version:

- `electron@42.1.0`

Potential impact:

- Electron jumps from major 31 to 42.
- Chromium, Node, V8, Electron APIs, renderer behavior, permission defaults, and native module ABI can change.
- Existing preload, contextBridge, IPC, BrowserWindow options, CSP handling, and xterm rendering must be checked.

node-pty rebuild risk:

- `node-pty` is native.
- Electron 42 will require a compatible native build for its ABI.
- Windows toolchain or `@electron/rebuild` failures can break terminal process startup even when `node-pty` package version is unchanged.

Electron Forge compatibility risk:

- Forge `7.11.1` may package Electron 42, but the audit chain still involves `@electron/rebuild@3.7.2`.
- Packaging/make behavior must be verified separately after runtime smoke passes.

CSP / preload / IPC risk:

- CSP warning behavior can change across Electron/Chromium versions.
- `preload` and `contextBridge` APIs must continue exposing only the bounded IPC surface.
- `nodeIntegration` must remain false and `contextIsolation` must remain true.

Packaging risk:

- Squirrel/zip makers can fail independently from `npm start`.
- `asar`, native module unpacking, and node-pty runtime loading must be validated in a later packaging stage.

### Option D: Electron Forge Major / Minor Upgrade

Possible benefit:

- Could eventually reduce Forge/rebuild/transitive audit noise if a future stable Forge release updates rebuild, node-gyp, prompt, tar, and fetch tooling.

Current observation:

- `npm view @electron-forge/cli version` and `npm view @electron-forge/cli@latest version` both returned `7.11.1`.
- The project already resolves Forge packages to `7.11.1`.

Possible risk:

- A future major Forge upgrade may change config format, maker behavior, rebuild defaults, and packaging outputs.
- It may not solve Electron direct advisories.

Packaging risk:

- Squirrel maker, zip maker, and native module packaging must be retested.
- `npm run package` and `npm run make` are not required in this planning stage but should be mandatory in a later packaging validation stage.

## Next Stage Recommendation

Recommendation: enter a separate, explicit dependency upgrade stage for a controlled Electron major upgrade trial, but do not combine it with real CLI enablement, infinite loop work, or broad feature work.

Before changing versions, back up or record:

- `package.json`
- `package-lock.json`
- `SECURITY_NOTES.md`
- `docs/dependency-upgrade-plan.md`
- `scripts/dependency_matrix.js`
- `electron/main.js`
- `electron/preload.js`
- `src/index.html`
- `src/renderer.js`
- `src/style.css`
- `workspace/state.json`
- current outputs of `npx electron --version`, `npm audit --json`, `npm outdated --json`, `npm ls electron node-pty xterm @electron-forge/cli @electron-forge/maker-squirrel @electron-forge/maker-zip @electron/rebuild @electron/node-gyp --all`, and `npm run deps:matrix`

Suggested command sequence for the next stage:

1. Record baseline:
   - `npx electron --version`
   - `npm audit --json`
   - `npm outdated --json`
   - `npm run deps:matrix`
2. Upgrade Electron explicitly without `--force`:
   - `npm install electron@42.1.0 --save-dev`
3. Confirm installed version:
   - `npx electron --version`
   - `npm ls electron node-pty xterm @electron-forge/cli @electron-forge/maker-squirrel @electron-forge/maker-zip @electron/rebuild @electron/node-gyp --all`
4. Run runtime regression tests:
   - `npm run mock:builder`
   - `npm run mock:auditor`
   - `npm run smoke`
   - `node scripts/provider_gate_smoke.js`
   - `npm start` launch check
5. Re-run audit:
   - `npm audit --json`
   - `npm audit`
6. If runtime passes, defer package/make to the follow-up packaging validation stage:
   - `npm run package`
   - `npm run make`

Rollback plan:

- If install fails, restore `package.json` and `package-lock.json` from backup, remove `node_modules`, then run `npm install`.
- If `node-pty` fails to load or terminals fail in smoke, restore `package.json` and `package-lock.json`, reinstall, and keep Electron 31 until a native rebuild fix is planned.
- If CSP/preload/IPC behavior regresses, restore dependency files first, then inspect Electron 42 breaking changes in a dedicated stage.
- If provider gate behavior changes, roll back immediately. Real CLI and Custom command execution must remain disabled.
- If packaging fails but runtime passes, keep a separate packaging-risk note and decide whether to roll back based on release needs.

Failure stop points:

- Stop on failed `npm install`.
- Stop on failed `npx electron --version`.
- Stop on failed `npm run smoke`.
- Stop on any real-like provider process start.
- Stop if CSP is weakened, `webSecurity` is disabled, `nodeIntegration` becomes true, or `contextIsolation` becomes false.

## Required Regression Tests

Must pass after any dependency change:

- `npm run mock:builder`
- `npm run mock:auditor`
- `npm run smoke`
- `node scripts/provider_gate_smoke.js`
- `npm start` launch check
- fresh process check for Builder each round
- fresh process check for Auditor each round
- old process kill before new round
- provider gate check
- Review / Handoff Panel load and save check
- archive/log append check
- package/make check in a later packaging stage, not mandatory in this planning stage

## Forbidden During Upgrade Work

- Do not use `npm audit fix --force`.
- Do not enable real Claude, Codex, OpenCode, or Custom CLI execution.
- Do not enable infinite loop execution.
- Do not modify global Claude, OpenCode, or Codex configuration.
- Do not modify system environment variables.
- Do not modify PATH.
- Do not modify shell profiles.
- Do not modify MCP global configuration.
- Do not modify the registry.
- Do not read or store API keys, tokens, cookies, or passwords.
- Do not close CSP.
- Do not set `webSecurity=false`.
- Do not set `nodeIntegration=true`.
- Do not set `contextIsolation=false`.

## W009 Trial Update

Stage `AGENTLOOP-MINI-P6-S009` executed the recommended controlled Electron major upgrade trial.

Result:

- Electron upgraded from `31.7.7` to `42.1.0`.
- `npm audit` decreased from 26 vulnerabilities to 25 vulnerabilities.
- `package.json` changed only the `electron` dev dependency range.
- `@electron-forge/*`, `@electron/rebuild`, `@electron/node-gyp`, `node-pty`, and `xterm` remained unchanged.
- Mock Builder, Mock Auditor, smoke, provider gate, and `npm start` launch checks passed after upgrade.
- Rollback was not needed, but backups and rollback instructions exist under `backups/dependency-upgrade/w009-electron42-trial/`.

Updated recommendation:

- Keep Electron `42.1.0` as the current candidate.
- Run package/make validation in the next stage before treating Electron 42 as release-ready.
- Keep real CLI and Custom execution disabled until a separate audited stage explicitly enables them.
- Plan Forge/rebuild transitive audit cleanup after package/make validation.

## W010 Package / Make Update

Stage `AGENTLOOP-MINI-P6-S010` completed package/make validation on Electron `42.1.0`.

Result:

- `npm run package`: PASS after minimal package configuration fixes.
- `node scripts/package_smoke_check.js`: PASS.
- `npm run make`: PASS after adding required package author metadata for Squirrel.
- Packaged app starts from `out/AgentLoopHub Mini-win32-x64/AgentLoopHub Mini.exe`.
- Packaged node-pty loads and runs mock Builder/Auditor through xterm.
- Packaged workspace writes to `out/AgentLoopHub Mini-win32-x64/workspace`.
- Provider gate still blocks OpenCode, Codex, Claude, and Custom.

Packaging notes:

- `node-pty` is unpacked from asar.
- Mock scripts are unpacked from asar.
- Package-time rebuild skips `node-pty` because the local Windows toolchain lacks Spectre-mitigated VC++ libraries.
- This skip is backed by packaged smoke proof that node-pty loads and executes mock commands under the packaged Electron 42 app.

Updated next recommendation:

- Keep Electron `42.1.0` and the current package configuration as the candidate baseline.
- Plan a Forge/rebuild transitive audit cleanup stage.
- Separately decide whether packaged mock execution should remain PATH `node` based or move to a self-contained internal runner before release distribution.
- Keep generated artifacts local; do not publish until a release-hardening stage explicitly approves distribution.

## Planning Stage Result

This stage created a dependency plan and compatibility matrix only. It did not perform an Electron major upgrade, did not run `npm audit fix --force`, did not enable real CLI integration, did not enable Custom commands, and did not enable infinite loop behavior.
