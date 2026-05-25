# AgentLoopHub Mini Pre-Arm Final Gate and Revocable Approval Control

Window: AGENTLOOP-MINI-W027
Stage: AGENTLOOP-MINI-P6-S027
Date: 2026-05-19

## Stage Goal

Build the final Pre-Arm Gate and Revocable Approval Control as the last security layer before potential future real CLI enablement. All dry-run only.

## Pre-Arm Final Gate

`src/loop/preArmFinalGate.js` - 14-state gate, evaluates all conditions:
- Mock: READY_DRY_RUN_ONLY
- Real-like: blocked (real CLI disabled), or WOULD_ARM_READY_FOR_NEXT_STAGE (if valid approval exists)
- Custom: always BLOCKED_CUSTOM
- Invalid/expired/revoked/consumed approval: blocked

Key invariants: actuallyArmed=false, actuallySpawned=false, requiresExternalChatGPTApproval=true

## Revocable Approval Control

`src/loop/revocableApprovalControl.js` extends manual approval protocol with:
- Provider binding enforcement
- Role binding enforcement
- Cross-provider reuse blocked
- Cross-role reuse blocked
- Revoke, consume, expire support
- Phrase always redacted

## Pre-Arm Readiness Report

Generated via IPC: `workspace/logs/prearm_readiness.json` and `prearm_readiness.md`
Contains all readiness fields, no secrets/tokens/cookies/config/PATH/full history.

## Files Created

- src/loop/preArmFinalGate.js
- src/loop/revocableApprovalControl.js
- scripts/pre_arm_final_gate_smoke.js
- scripts/revocable_approval_control_smoke.js
- scripts/pre_arm_readiness_smoke.js
- docs/prearm-final-gate-w027.md

## Files Modified

- electron/main.js (+3 IPC handlers)
- electron/preload.js (+preArm API)
- src/index.html (+Pre-Arm settings section)
- src/renderer.js (+pre-arm refresh)
- scripts/release_readiness_check.js (+17 checks)
- package.json (+3 scripts)
