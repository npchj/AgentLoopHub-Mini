# AgentLoopHub Mini Self-Contained Mock Runner

Window: AGENTLOOP-MINI-W013
Stage: AGENTLOOP-MINI-P6-S013
Stage name: SELF-CONTAINED-MOCK-RUNNER-AND-UI-LAYOUT-FIX

## Problem

Prior to this stage, the packaged app's mock execution relied on PATH `node` to execute `scripts/mock_builder.js` and `scripts/mock_auditor.js`:
```
node scripts/mock_builder.js
node scripts/mock_auditor.js
```

This meant the packaged Windows app could not run mock rounds on machines without Node.js installed. The built-in internal mock runner removes this dependency.

## Solution

`src/loop/internalMockRunner.js` generates mock Builder and Auditor output directly in the Electron main process, without spawning any external processes.

### Key Functions

- `createMockBuilderOutput(roundId, stageId)` - Generates equivalent BUILDERRESULTPACKET output
- `createMockAuditorOutput(roundId, stageId)` - Generates equivalent AUDITORRESULTPACKET output  
- `runInternalMockRole(sender, role, outputText, outputBuffers)` - Streams output chunks to renderer xterm
- `runInternalMockRound(sender, roundId, stageId, stateManager, outputBuffers)` - Runs full mock round

### Output Format

The internal mock runner produces the same packet format as the dev mock scripts:
- `BUILDER_RESULT_PACKET_START` / `BUILDER_RESULT_PACKET_END`
- `AUDITOR_RESULT_PACKET_START` / `AUDITOR_RESULT_PACKET_END`
- `AUDIT_RESULT=PASS`
- `NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE`
- `HANDOFF_PACKET`

### Trigger

The internal mock runner activates when both Builder and Auditor are set to "Mock". The `isInternalMock` flag in `electron/main.js` runOneRound detects this and routes to the internal runner instead of node-pty.

### What It Does NOT Do

- Does NOT spawn node.exe, powershell, cmd, or any external process
- Does NOT access files outside the project directory
- Does NOT read secrets
- Does NOT bypass the provider gate
- Does NOT enable real CLI or Custom commands

### State Fields

| Field | Default | Description |
| --- | --- | --- |
| mock_runner_mode | internal | Runner mode: internal or external |
| packaged_mock_uses_path_node | false | Whether PATH node was used |
| internal_mock_runner_enabled | true | Whether internal runner is active |
| last_mock_runner_result | '' | Result of last mock run |
| last_mock_runner_checked_at | '' | Timestamp of last check |
| fresh_mock_context_each_round | true | Fresh session each round |
| mock_session_id | '' | UUID of current mock session |

### Original Mock Scripts Preserved

`scripts/mock_builder.js` and `scripts/mock_auditor.js` are preserved unchanged. They remain available for:
- Dev/testing reference
- Manual execution via `npm run mock:builder` and `npm run mock:auditor`
- Future comparison if output format needs to be verified
