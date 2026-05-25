# AgentLoopHub Mini Package/Make Regression After Session Lifecycle

Window: AGENTLOOP-MINI-W020
Stage: AGENTLOOP-MINI-P6-S020
Date: 2026-05-19

## Stage Goal

Fresh package/make regression verification after W019 session lifecycle changes to electron/main.js, electron/preload.js, and src/state/stateManager.js.

## Results

| Check | Result |
| --- | --- |
| `npm run package` | PASS |
| `npm run make` | PASS |
| `out/` generated | PASS |
| Packaged exe | `out/AgentLoopHub Mini-win32-x64/AgentLoopHub Mini.exe` |
| Make outputs | Setup.exe, nupkg, RELEASES, ZIP |
| package_smoke_check | PASS (12 checks) |
| packaged app launch | PASS |
| packaged node-pty load | PASS |
| packaged xterm render | PASS |
| packaged three-column UI | PASS |
| packaged workspace writes | PASS |
| packaged provider gate | PASS |
| packaged real CLI blocked | PASS |
| packaged custom blocked | PASS |

## W019 Session Lifecycle Preserved

All session lifecycle tests pass after package/make:
- session IDs change each round (verified in session lifecycle smoke)
- context IDs change each round
- previous sessions destroyed before new round
- session_lifecycle.json: 28 audit events, no secrets
- session_lifecycle.md created and updated
- input contract: 24/24 unit tests pass
- fresh context guard: 12/12 unit tests pass

## W017 Provider Registry Preserved

- 8 providers, schema valid
- All real-like blocked, custom blocked
- wouldSpawn=0, actuallySpawned=0
- Gate dry-run: 7/7 checks pass

## W015 UI Preserved

- Topbar: 设置 / 竞标模式 / 预览
- Permission dropdown present
- Start label: "开始"
- 6 status cards, no overflow
- Layout smoke: PASS
- Popup layout smoke: PASS (6/6 states)
- UI smoke: PASS (28/28 checks)

## W018 Smoke Timing Preserved

- Smoke Run 1: PASS (2/2 rounds, 2623ms)
- Smoke Run 2: PASS (2/2 rounds, 2671ms)
- No timer-limited

## Dependency Status

All versions unchanged. npm audit: 25 (6 low, 0 moderate, 19 high, 0 critical).
