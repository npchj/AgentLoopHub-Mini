# AgentLoopHub Mini Native Rebuild Strategy

Window: AGENTLOOP-MINI-W011
Stage: AGENTLOOP-MINI-P6-S011
Scope: strategy document only. No rebuild, upgrade, or system-level installation is performed in this stage.

AgentLoopHub Mini is a generic AI project construction audit middleware. This plan does not import rules, code, directories, or assumptions from any older project.

## 1. Current Situation

### 1.1 Component Versions

| Component | Version | Notes |
| --- | --- | --- |
| node-pty | 1.1.0 | Native Node.js module for pseudo-terminal spawning |
| Electron | 42.1.0 | Application shell; native modules must match Electron ABI |
| Platform | Windows (win32) | x64 architecture |
| Node.js | v24.14.0 | Development runtime |
| npm | 11.9.0 | Package manager |

### 1.2 Current Package-Time Behavior

The project currently **skips package-time node-pty rebuild** via `package.json`:

```json
"rebuildConfig": {
  "ignoreModules": ["node-pty"]
}
```

This was implemented because the local Windows machine lacks Spectre-mitigated Visual C++ libraries required by the node-pty native build path. The initial package attempt failed with:

```
error MSB8040: This project requires Spectre-mitigated libraries.
Error: node-gyp failed to rebuild node-pty
```

### 1.3 Validation That Skip Works

Despite skipping package-time rebuild, `node scripts/package_smoke_check.js` (Stage S010) verified that the packaged app:

- Launches correctly
- Loads node-pty without errors
- Spawns mock Builder/Auditor processes through node-pty
- Displays output in xterm terminals

The key insight: the node-pty binary installed at `npm install` time was already compatible with the installed Node.js/Electron ABI because:
1. node-pty ships prebuilt binaries for common platforms
2. The prebuilt binary for win32/x64/node-118 (Node 24) is ABI-compatible with Electron 42's Node integration
3. `npm install` runs node-pty's install script, which downloads or builds the correct binary for the development Node version

## 2. Risks

### 2.1 This Machine Reproducibility

| Risk | Severity | Description |
| --- | --- | --- |
| Prebuilt binary availability | Medium | The node-pty prebuilt binary downloaded at install time may not be available on every machine or Node/Electron combination |
| Machine-specific build state | Medium | A different Windows system may trigger a different rebuild path, exposing the Spectre library issue |
| CI/CD divergence | High | If CI runs on a different OS, Node version, or toolchain configuration, the package may fail or produce different output |
| npm cache poisoning | Low | If npm cache is cleared or node_modules is rebuilt, a different prebuilt binary may be selected |

### 2.2 Electron ABI / Native Binding Risk

| Risk | Severity | Description |
| --- | --- | --- |
| Electron major upgrade ABI break | High | Upgrading Electron major version changes the V8/Node ABI; prebuilt binaries for the old Electron may not load |
| node-pty major upgrade ABI break | Medium | A future node-pty major version may introduce native code changes that break compatibility |
| Forge upgrade rebuild behavior change | Medium | A future Forge or @electron/rebuild version may change the ignoreModules behavior or enforce rebuild |

### 2.3 Prebuilt Binary Source Risk

| Risk | Severity | Description |
| --- | --- | --- |
| Binary provenance | Low | node-pty prebuilt binaries come from npm registry; trust is based on npm package integrity |
| Supply chain | Low | The prebuilt binary could differ from what a clean rebuild would produce |
| Debugging difficulty | Medium | If node-pty behaves differently in production than in dev, debugging a prebuilt binary is harder than debugging a locally rebuilt binary |

### 2.4 Windows Build Tools / Spectre Libraries Risk

| Risk | Severity | Description |
| --- | --- | --- |
| Toolchain installation burden | Medium | Installing Visual Studio Build Tools with Spectre-mitigated libraries is a multi-GB download requiring admin rights |
| Toolchain maintenance | Low | VS Build Tools need periodic updates; outdated toolchains may fail future node-pty builds |
| Path/environment pollution | Low | VS Build Tools modify system PATH and environment variables during install |

## 3. Option A: Continue Using Skip-Rebuild Strategy

### Description

Keep `rebuildConfig.ignoreModules=["node-pty"]` and rely on the prebuilt binary that comes from `npm install`.

### Pros

- Zero toolchain installation burden on developers or CI.
- Works today: packaged smoke proved node-pty loads and runs.
- No package-time build failures.
- Fastest package/build cycle.
- No Spectre library dependency.

### Cons

- Not reproducible: relies on npm-installed prebuilt binary availability.
- Future Electron or node-pty upgrades may break silently.
- Binary provenance is not independently verified.
- Cannot guarantee identical behavior on all machines.

### Applicable Scenarios

- Development and internal testing.
- Single-machine or single-team workflows.
- Scenarios where packaged app is not distributed broadly.
- Temporary baseline before implementing a proper rebuild strategy.

### Release Risk

- **Medium**: For release distribution, relying on an opaque prebuilt binary is not recommended. Different Windows installations may get different node-pty binaries. A clean rebuild on a known CI environment is preferred for release artifacts.

## 4. Option B: Install Windows Build Tools + Spectre Libraries, Restore Package-Time Rebuild

### Description

Install the full Windows native build toolchain, remove node-pty from `ignoreModules`, and allow Electron Forge to rebuild node-pty against the Electron ABI during packaging.

### Required Manual Installation

The user must install (this document does NOT automate any installation):

1. **Visual Studio Build Tools 2022** (or 2019)
   - Download from: https://visualstudio.microsoft.com/downloads/#build-tools-for-visual-studio-2022
   - During installation, select workload: "Desktop development with C++"
   - In "Individual components" tab, ensure these are checked:
     - MSVC v143 - VS 2022 C++ x64/x86 Spectre-mitigated libs
     - Windows 10/11 SDK
     - C++ CMake tools for Windows

2. **Python 3.x** (if not already installed)
   - Required by node-gyp
   - Install from: https://www.python.org/downloads/

3. **npm windows-build-tools** (alternative, lighter option):
   ```
   npm install --global windows-build-tools
   ```
   Note: This package is deprecated but may still work for basic needs. VS Build Tools is the recommended path.

### Verification Commands

After installation, verify the toolchain:

```powershell
# Check MSBuild is available
where msbuild

# Check Spectre libraries are present
# Path typically: C:\Program Files\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC\{version}\lib\x64
# Look for spectre directories in the lib path
```

### Package Configuration Change

In `package.json`, remove or comment out:
```json
"rebuildConfig": {
  "ignoreModules": ["node-pty"]
}
```

### Validation After Rebuild

```powershell
npm run package
node scripts/package_smoke_check.js
npm run mock:builder
npm run mock:auditor
npm run smoke
node scripts/provider_gate_smoke.js
```

### Failure Rollback

If rebuild fails:
1. Restore `rebuildConfig.ignoreModules=["node-pty"]` in `package.json`
2. Run `npm run package` again
3. Run `node scripts/package_smoke_check.js` to verify the skip strategy still works
4. Document the failure reason and affected toolchain version

### Pros

- Reproducible: every package run rebuilds node-pty against the exact Electron ABI.
- Binary provenance: the binary is built from source on the build machine.
- Future-proof: survives Electron/node-pty upgrades automatically.
- Release-quality: CI can produce identical artifacts.

### Cons

- Large toolchain installation (several GB).
- Requires admin rights for VS Build Tools installation.
- Slower package time due to native rebuild.
- Spectre library requirement adds an uncommon VS component.
- If VS Build Tools are updated or change, rebuild may break.

## 5. Option C: Use CI Build Environment

### Description

Move the packaging and native rebuild to a CI environment that has the full Windows build toolchain pre-installed. GitHub Actions `windows-latest` runner includes Visual Studio 2022 with C++ tools.

### GitHub Actions Windows Runner

The `windows-latest` runner includes:
- Visual Studio 2022 Enterprise
- MSVC v143 toolchain
- Windows SDK
- Python 3.x
- Node.js (configurable version)

A GitHub Actions workflow can:
1. Check out the repository
2. Run `npm ci`
3. Run `npm run package` (with rebuild enabled)
4. Run `npm run make`
5. Verify with `npm run mock:builder`, `npm run mock:auditor`, `npm run smoke`
6. Upload artifacts as workflow outputs

### Pros

- Reproducible: CI environment is defined in code and repeatable.
- No local toolchain burden on developers.
- Spectre libraries are likely pre-installed on the runner (needs verification).
- Artifacts are produced in a known, auditable environment.
- Can automate the full build-test-verify pipeline.

### Cons

- Requires GitHub Actions setup and maintenance.
- CI minutes may incur costs for private repositories.
- Network dependency: CI must download dependencies on every run or use caching.
- Spectre library availability on `windows-latest` runner must be verified.
- Artifacts must be downloaded from CI, not built locally.

### Status

Not executed in this stage. This is a planning option for a future stage.

## 6. Option D: Eliminate Packaged Mock PATH Node Dependency

### Description

The current packaged mock execution uses `node scripts/mock_builder.js` (or `node <unpacked-script-path>`), which depends on `node` being available on the system PATH. For a self-contained distribution, this dependency should be removed.

### Sub-Option D1: Electron Main Process Internal Mock Runner

Instead of spawning `node scripts/mock_builder.js` through node-pty, the Electron main process could:
1. Read the mock script content
2. Execute it in the main process (or a forked child process)
3. Stream the output to the xterm via IPC

**Pros**:
- No PATH node dependency.
- No external process spawning for mock.
- Output is directly controlled by the app.

**Cons**:
- Requires significant main-process refactoring.
- Mock output currently relies on console.log; needs adaptation.
- Changes the mock execution model from pty-based to IPC-based.
- Mock behavior may diverge from pty-based real provider behavior.

### Sub-Option D2: Bundle a Minimal Node.js Runtime

Bundle a portable Node.js executable with the packaged app and reference it instead of PATH `node`.

**Pros**:
- Preserves the current pty-based mock execution model.
- No refactoring of mock scripts needed.
- Can guarantee a specific Node version.

**Cons**:
- Adds ~50-80 MB to the packaged app size.
- Must manage the bundled Node lifecycle and ABI compatibility.
- Squirrel installer may not handle extra bundled executables well.

### Sub-Option D3: Convert Mock Scripts to Inline JS Executed by Electron

Replace mock scripts with inline JavaScript strings that are evaluated in a child process spawned through node-pty, but without depending on external script files.

**Pros**:
- No external script file dependency.
- Still uses node-pty (test surface matches real provider path).

**Cons**:
- Still depends on PATH node for the child process.
- Mock output format changes.

### Recommended Path for This Project

**D1 (Electron Main Process Internal Mock Runner)** is recommended for release because it:
- Completely removes PATH node dependency.
- Keeps the mock output consistent with current behavior.
- Does not require bundling a separate Node runtime.
- Is the most self-contained approach.

Implementation should be deferred to the "self-contained mock runner" stage (Option B in the release hardening plan).

## 7. Current Recommendation

For this stage (planning only, no execution):

1. **Keep Option A (skip rebuild)** as the active strategy for the current baseline.
2. **Plan Option B (restore rebuild)** as the release target, with documented toolchain requirements.
3. **Evaluate Option C (CI rebuild)** when release distribution is imminent.
4. **Implement Option D (self-contained mock)** before any public release to remove PATH node dependency.

The next immediate stage should focus on UI hardening (BLOCKED dialog, Full Permission state recording) before tackling native rebuild or mock runner changes.
