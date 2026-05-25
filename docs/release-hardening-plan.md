# AgentLoopHub Mini Release Hardening Plan

Window: AGENTLOOP-MINI-W011
Stage: AGENTLOOP-MINI-P6-S011
Stage name: FORGE-REBUILD-AUDIT-AND-RELEASE-HARDENING-PLAN
Scope: planning and audit only. No major upgrades, no real CLI enablement, no release distribution.

AgentLoopHub Mini is a generic AI project construction audit middleware. This plan does not import rules, code, directories, or assumptions from any older project.

## 1. npm Audit Classification

### 1.1 Summary Count

| Severity | Count |
| --- | ---: |
| total | 25 |
| low | 6 |
| moderate | 0 |
| high | 19 |
| critical | 0 |

Audit date: 2026-05-19. Data from `npm audit --json`.

### 1.2 Vulnerability Source Classification

#### Electron Forge Direct (3)

| Package | Severity | fixAvailable | Notes |
| --- | --- | --- | --- |
| @electron-forge/cli | high | true | Direct dev dependency; chain through core, core-utils, prompts |
| @electron-forge/maker-squirrel | high | false | Direct dev dependency; fix requires Forge shared-types chain update |
| @electron-forge/maker-zip | high | false | Direct dev dependency; fix requires Forge shared-types chain update |

#### Electron Forge Transitive (11)

| Package | Severity | fixAvailable | Notes |
| --- | --- | --- | --- |
| @electron-forge/core | high | true | Transitive through cli |
| @electron-forge/core-utils | high | true | Transitive through cli, template-base |
| @electron-forge/maker-base | high | true | Transitive through maker-squirrel, maker-zip |
| @electron-forge/plugin-base | high | true | Transitive through core |
| @electron-forge/publisher-base | high | true | Transitive through core |
| @electron-forge/shared-types | high | false | Core dependency; fix blocked by @electron/rebuild chain |
| @electron-forge/template-base | high | true | Transitive through core |
| @electron-forge/template-vite | high | true | Transitive through core |
| @electron-forge/template-vite-typescript | high | true | Transitive through core |
| @electron-forge/template-webpack | high | true | Transitive through core |
| @electron-forge/template-webpack-typescript | high | true | Transitive through core |

#### @electron/rebuild Transitive (1)

| Package | Severity | fixAvailable | Notes |
| --- | --- | --- | --- |
| @electron/rebuild | high | false | Transitive; depends on @electron/node-gyp and tar; fix blocked |

#### @electron/node-gyp Transitive (1)

| Package | Severity | fixAvailable | Notes |
| --- | --- | --- | --- |
| @electron/node-gyp | high | false | Transitive; depends on make-fetch-happen and tar; fix blocked |

#### tar Related (2)

| Package | Severity | fixAvailable | Notes |
| --- | --- | --- | --- |
| tar | high | false | 6 separate CVEs: GHSA-34x7 (arbitrary file write, CVSS 8.2), GHSA-8qq5 (symlink poisoning), GHSA-83g3 (file read/write, CVSS 7.1), GHSA-qffp (drive-relative path traversal), GHSA-9ppj (symlink path traversal), GHSA-r6q2 (race condition, CVSS 8.8). No fix available in current chain. |
| cacache | high | true | Depends on vulnerable tar |

#### Fetch / Proxy / Prompt Tooling (5)

| Package | Severity | fixAvailable | Notes |
| --- | --- | --- | --- |
| make-fetch-happen | high | true | Used by @electron/node-gyp for fetch during rebuild |
| http-proxy-agent | low | true | Depends on @tootallnate/once |
| @tootallnate/once | low | true | Incorrect control flow scoping (CVSS 3.3) |
| @inquirer/prompts | low | true | Electron Forge CLI interactive prompt tooling |
| @inquirer/editor | low | true | Depends on external-editor |

#### tmp Related (2)

| Package | Severity | fixAvailable | Notes |
| --- | --- | --- | --- |
| tmp | low | true | Symbolic link arbitrary temp file write (CVSS 2.5) |
| external-editor | low | true | Depends on vulnerable tmp |

### 1.3 Impact Assessment

#### Affects dev/build/make only

All 25 vulnerabilities are in dev/build/packaging dependencies. None appear in production dependency chain (node-pty@1.1.0, xterm@5.3.0).

Electron Forge packages (14 entries): used only for `npm run package` and `npm run make`.
@electron/rebuild, @electron/node-gyp (2 entries): used only for native module rebuild during packaging.
tar, cacache (2 entries): used only in npm install, package extraction, rebuild flows.
make-fetch-happen, http-proxy-agent, @tootallnate/once (3 entries): used only in npm fetch and rebuild download flows.
@inquirer/prompts, @inquirer/editor, external-editor, tmp (4 entries): used only in interactive Forge CLI prompts.

#### Could affect packaged runtime

- **tar**: The tar vulnerabilities are in npm's own tar package, not in application runtime code. Risk is during `npm install` of malicious packages, not during the packaged app's execution.
- **@electron/rebuild / @electron/node-gyp**: These affect the ability to rebuild native modules against Electron ABI. If a rebuild produces a compromised binary, the packaged app could be affected. However, with the current `rebuildConfig.ignoreModules=["node-pty"]` strategy, no rebuild runs at package time.
- **No runtime vulnerability**: node-pty and xterm are not in the audit report. The packaged app's runtime code surface is clean of audit-reported vulnerabilities.

#### Must handle before release

- **tar (high, 6 CVEs)**: Highest risk because adversary-crafted tarballs during npm operations could exploit path traversal. Mitigated by using only trusted registries and lockfiles, but should be resolved before release.
- **@electron/rebuild / @electron/node-gyp chain**: Must be resolved if package-time native rebuild is restored for release distribution reproducibility.

#### Can temporarily accept and record

- **tmp / external-editor / @inquirer/* (low)**: Interactive CLI prompt tooling used only during development. Low severity, fix available, and no interactive Forge prompts are used in automated workflows.
- **@tootallnate/once / http-proxy-agent (low)**: Proxy/fetch tooling used only during `npm install`. Low severity, fix available.
- **cacache / make-fetch-happen (high)**: Cache/fetch tooling used only during npm operations. Fix available through dependency chain update.
- **Electron Forge template packages (high)**: All fixAvailable=true. Only resolve when a Forge/rebuild chain upgrade is performed. No templates are used in the current project (no vite, webpack, or TypeScript template is active).

## 2. Currently Verified Release-Readiness

| Check | Status | Evidence |
| --- | --- | --- |
| Electron 42.1.0 | PASS | `npx electron --version` = v42.1.0 |
| npm run package | PASS | Stage S010 |
| npm run make | PASS | Stage S010 |
| Packaged app launch | PASS | package_smoke_check.js |
| Three-panel UI (packaged) | PASS | package_smoke_check.js |
| xterm render (packaged) | PASS | package_smoke_check.js |
| node-pty load (packaged) | PASS | package_smoke_check.js |
| Mock Builder/Auditor (packaged) | PASS | package_smoke_check.js |
| Workspace writes (packaged) | PASS | package_smoke_check.js |
| Review Panel load/save (packaged) | PASS | package_smoke_check.js |
| Provider Gate block (packaged) | PASS | package_smoke_check.js |
| CSP present | PASS | src/index.html meta tag |
| webSecurity not disabled | PASS | electron/main.js: no webSecurity:false |
| nodeIntegration=false | PASS | electron/main.js:67 |
| contextIsolation=true | PASS | electron/main.js:66 |
| Mock Builder PASS | PASS | npm run mock:builder |
| Mock Auditor PASS | PASS | npm run mock:auditor |
| Smoke PASS | PASS | npm run smoke |
| Provider Gate Smoke PASS | PASS | provider_gate_smoke.js |
| Package Smoke PASS | PASS | package_smoke_check.js |
| npm start launch check | PASS | Stage S010 |
| Real CLI disabled | PASS | real_cli_integration_enabled=false in all code paths |
| Custom command blocked | PASS | treated as real-like by providerGate |
| Infinite loop disabled | PASS | no loop automation enabled |
| Fresh process each round | PASS | runOneRound spawns new pty each time |
| Archive/log/state write | PASS | smoke and package_smoke checks |
| No secrets accessed | PASS | code audit |
| No global config modified | PASS | code audit |

## 3. Release Hardening Checklist

### 3.1 Must Complete Before Release

| # | Item | Rationale | Priority |
| --- | --- | --- | --- |
| 1 | Real Provider integration secondary confirmation | Provider Gate must be independently verified before any real CLI path is authorized | HIGH |
| 2 | BLOCKED dialog improvement | Current blocker is state-only; UI should show a clear blocking message to the user | HIGH |
| 3 | Full Permission state-only recording | Full Permission button should record state without enabling real CLI | HIGH |
| 4 | Custom command strict gate hardening | Custom command input must be validated, quoted, and restricted even if gate is somehow bypassed | HIGH |
| 5 | Workspace path strategy document | Packaged vs dev workspace paths and their isolation must be explicitly documented | MEDIUM |
| 6 | Packaged workspace path explanation | Users must know where packaged app writes state, archives, and logs | MEDIUM |
| 7 | node-pty rebuild strategy | Reproducible Windows native rebuild or documented skip strategy (see native-rebuild-strategy.md) | MEDIUM |
| 8 | Audit risk documentation | Remaining 25 vulnerabilities documented with accepted risk rationale | MEDIUM |
| 9 | Installer unsigned notice | Squirrel installer is not code-signed; users must be informed | MEDIUM |
| 10 | Release artifact no-auto-upload policy | out/ directory artifacts must not be auto-uploaded, published, or distributed without explicit approval | HIGH |

### 3.2 Must NOT Relax Before Release

| # | Restriction | Rationale |
| --- | --- | --- |
| 1 | CSP | Must remain in src/index.html; no remote scripts, styles, or CDN |
| 2 | contextIsolation | Must remain true |
| 3 | Preload IPC whitelist | Must remain bounded; no new channels without audit |
| 4 | Provider Gate | Must block all non-Mock providers until real CLI is explicitly enabled |
| 5 | Fresh process per round | Each round must spawn a new node-pty child; must kill old process first |
| 6 | Archive/log/audit | Must never be disabled or truncated silently |
| 7 | nodeIntegration | Must remain false |
| 8 | webSecurity | Must remain enabled (no webSecurity:false) |

### 3.3 Security Hardening Items

| # | Item | Status |
| --- | --- | --- |
| 1 | CSP meta present and restrictive | PASS |
| 2 | No remote CDN resources | PASS |
| 3 | webSecurity enabled | PASS |
| 4 | nodeIntegration disabled | PASS |
| 5 | contextIsolation enabled | PASS |
| 6 | Preload exposes bounded IPC only | PASS |
| 7 | Provider gate before any pty spawn | PASS |
| 8 | Real CLI integration disabled | PASS |
| 9 | Custom treated as real-like | PASS |
| 10 | Infinite loop disabled | PASS |
| 11 | Package artifacts not uploaded | PASS |
| 12 | No secrets, tokens, cookies stored | PASS |
| 13 | No global config modified | PASS |
| 14 | Workspace writes isolated to project/app directory | PASS |
| 15 | Audit trail through logs/archive | PASS |

## 4. Next Stage Recommendations

Three candidate options, presented with recommended execution order:

### Option A: BLOCKED dialog + Full Permission state recording (Recommended first)

**What**: Improve the UI to show a clear blocking dialog when the provider gate blocks a run, and implement Full Permission button to record state without enabling real CLI execution.

**Why first**:
- These are pure UI/state improvements with zero risk of enabling real CLI.
- They directly improve the user experience and audit trail.
- No dependency changes, no rebuild risk, no packaging changes.
- Can be verified with existing mock/smoke/provider gate tests.

**Effort**: Low
**Risk**: None

### Option B: Self-contained mock runner (Recommended second)

**What**: Eliminate the packaged mock's dependency on PATH `node` by bundling an internal script runner or using Electron main process to execute mock output directly.

**Why second**:
- Removes a real release distribution blocker (PATH node dependency).
- Does not enable real CLI or change security posture.
- Requires coding, testing, and packaging verification.
- Risk of regressing mock behavior is contained.

**Effort**: Medium
**Risk**: Low

### Option C: Forge/rebuild audit cleanup trial (Recommended third)

**What**: Attempt to resolve Forge/rebuild transitive audit vulnerabilities through targeted dependency upgrades, and attempt to restore package-time node-pty rebuild.

**Why third**:
- Highest risk of build breakage (native rebuild, Forge API changes, packaging behavior changes).
- node-pty rebuild requires Windows Spectre-mitigated VC++ libraries that are not installed locally.
- Forge major version changes can break packaging config format and maker behavior.
- Mock/smoke/provider gate behavior may be unaffected, but package/make output must be fully re-validated.
- Should only be attempted after Options A and B are stable.

**Effort**: High
**Risk**: Medium-High (build toolchain, Forge API, native ABI)

### Recommended Execution Order

```
A (BLOCKED dialog + Full Permission) → B (self-contained mock runner) → C (Forge/rebuild audit cleanup)
```

Rationale: Start with zero-risk UI improvements, then tackle the PATH node dependency removal (which is a real release blocker but contained in scope), and finally address the audit cleanup once the packaging pipeline is stable.

## 5. Planning Stage Result

This stage created a release hardening plan and full audit classification. It did not perform any upgrades, did not run `npm audit fix --force`, did not enable real CLI or Custom commands, and did not enable infinite loop behavior.

All existing tests (mock, smoke, provider gate, package smoke) remain passing. All security boundaries remain intact.
