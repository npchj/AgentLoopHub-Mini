# AgentLoopHub Mini UI Layout Fix

Window: AGENTLOOP-MINI-W013
Stage: AGENTLOOP-MINI-P6-S013
Stage name: SELF-CONTAINED-MOCK-RUNNER-AND-UI-LAYOUT-FIX

## Problem

User screenshot confirmed: the left Auditor CLI panel was horizontally overlapping/invading the middle Control Panel, obscuring control panel content.

## Root Cause

The CSS grid layout allowed content overflow between columns:
- `grid-template-columns: minmax(300px, 1fr) 430px minmax(300px, 1fr)` with `gap: 12px` allowed the 1fr columns to grow beyond their intended boundaries
- Missing `overflow: hidden` on the shell container and individual panels
- Missing `contain` properties on terminal containers
- Missing `z-index` on the control panel

## Fix

### Shell Grid
- Changed to `grid-template-columns: minmax(300px, 1fr) minmax(420px, 560px) minmax(300px, 1fr)`
- Middle column now has a max-width (560px) to prevent it from being squished
- Added `overflow: hidden` to prevent overall layout overflow
- Removed `gap` and `padding` from shell; panels now handle their own internal padding

### Panel Containment
- All panels: `min-width: 0`, `max-width: 100%`, `overflow: hidden`, `position: relative`
- Control panel: `z-index: 1`, `overflow-y: auto`, `overflow-x: hidden`

### Terminal Containment
- `.terminal-container`: `overflow: hidden`, `contain: layout paint style`
- `.xterm-viewport`: `overflow-y: auto !important` (prevents horizontal overflow)

### Responsive Breakpoints
- `max-width: 1120px`: `minmax(280px, 1fr) minmax(380px, 480px) minmax(280px, 1fr)`
- `max-width: 960px`: `minmax(240px, 1fr) minmax(340px, 420px) minmax(240px, 1fr)`

## Verification

`scripts/layout_smoke_check.js` verifies:
1. Auditor panel rect.right <= Control panel rect.left + 2px tolerance
2. Builder panel rect.left >= Control panel rect.right - 2px tolerance
3. No horizontal overlap between any panels
4. Control panel elements visible (project goal, selects, status grid, BLOCKED panel, run button, review panel)
5. xterm viewports contained within their panels
6. Tests at default window size AND narrow window size
