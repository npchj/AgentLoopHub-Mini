# AgentLoopHub Mini Session Lifecycle and Fresh Context Guard

Window: AGENTLOOP-MINI-W019
Stage: AGENTLOOP-MINI-P6-S019
Date: 2026-05-19

## Stage Goal

Implement CLI session lifecycle tracking, Fresh Context Guard, and Input Contract validation to enforce the core architectural rule: every round must create new Builder/Auditor sessions, previous sessions must be destroyed, and no historical full-text can be injected into the next round's context.

## Session Lifecycle

`src/loop/sessionLifecycle.js` implements:
- `createSession({role, providerId, roundId, contextId})` - Creates a new session with unique sessionId/contextId
- `destroySession(sessionId)` - Destroys a session and marks destroyedAt
- `getAllActiveSessions()` - Returns all non-destroyed sessions
- `freshContextGuard()` - Validates no previous sessions for the same role are still alive
- `validateInputContract()` - Validates only allowed inputs are passed between rounds
- `writeLifecycleAudit()` - Writes audit to workspace/session_lifecycle.json and workspace/session_lifecycle.md

### Session Data Model

Each session records: sessionId, role, providerId, roundId, contextId, createdAt, destroyedAt, status, processKind, pid (mock), reusedFromPreviousRound, previousSessionDestroyedBeforeCreate, allowedInputFiles, forbiddenHistoricalContextInjected, archiveOnlyHistory, auditEventWritten.

### Fresh Context Guard

Enforces:
- Builder sessionId changes every round
- Auditor sessionId changes every round
- Builder contextId changes every round
- Auditor contextId changes every round
- Previous sessions must be destroyed before new round can start
- Session reuse is BLOCKED
- Previous session not destroyed is BLOCKED
- Full permission CANNOT bypass Fresh Context Guard

### Input Contract

Allowed inputs (only these 4): memory_latest.md, handoff_latest.md, current_stage_prompt.md, current_round_required_output

Blocked: archive_full_text, logs_full_text, previous_terminal_transcript, old_conversation_full_text, full_history_text, all_archive_files, all_log_files

## Integration

Integrated into `electron/main.js` runOneRound:
1. Before round: destroy previous sessions, run Fresh Context Guard, validate Input Contract
2. During round: create new sessions for builder and auditor
3. After round: complete sessions, destroy them, write lifecycle audit

## Files Created

- `src/loop/sessionLifecycle.js` - Core lifecycle module
- `scripts/session_lifecycle_smoke.js` - CDP test for 2-round lifecycle
- `scripts/fresh_context_guard_smoke.js` - Unit test for guard
- `scripts/input_contract_smoke.js` - Unit test for contract
- `docs/session-lifecycle-w019.md` - This document

## Files Modified

- `electron/main.js` - Session lifecycle integration in runOneRound + IPC handlers
- `electron/preload.js` - Added session:lifecycleState and session:inputContract APIs
- `src/state/stateManager.js` - Added session lifecycle default state fields
- `src/index.html` - Added session lifecycle section to Preview
- `src/renderer.js` - Added session lifecycle refresh in Preview
- `scripts/release_readiness_check.js` - Added 17 session checks
- `package.json` - Added 3 new test scripts
