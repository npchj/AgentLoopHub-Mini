# AgentLoopHub Mini Popup Layout Regression Fix

Window: AGENTLOOP-MINI-W014
Stage: AGENTLOOP-MINI-P6-S014
Stage name: POPUP-LAYOUT-REGRESSION-FIX

## Problem

User audit found: when the BLOCKED panel, overlays, or modals appeared, the left Auditor CLI panel horizontally overlapped and covered the middle Control Panel content. The static layout smoke from Stage W013 passed, but it only tested the default state without overlays.

## Root Cause

The Stage W013 CSS fix was **incomplete** - it appended new containment rules at the top of `src/style.css` but left the old uncontained CSS rules intact further down the file. Due to CSS cascade order, the later (duplicate) rules overrode the containment fixes:

```css
/* W013 fix (lines 29-61) - CORRECT but overridden */
.shell { overflow: hidden; ... }
.cli-panel, .control-panel { max-width: 100%; overflow: hidden; ... }

/* Old rules (lines 70-133) - OVERRODE the fix */
.shell { gap: 12px; padding: 12px; } /* no overflow:hidden */
.cli-panel, .control-panel { min-width: 0; } /* no max-width, no overflow */
```

Additionally, xterm internal elements (`xterm-helper-textarea`, `xterm-screen`) were not contained.

## Fix

### CSS: Complete Rewrite
- Removed ALL duplicate CSS rules
- Single authoritative rule set for each selector
- All panels: `contain: layout paint`, `isolation: isolate`
- Shell: `isolation: isolate`
- Control panel: `z-index: 2` (above side panels)
- Terminal container: `contain: strict`
- xterm internal: `max-width: 100%`, `overflow: hidden`
- xterm helper textarea: `position: absolute`, `left: 0`
- xterm viewport: `overflow-x: hidden`
- BLOCKED panel: `contain: layout paint`, `max-width: 100%`
- Review panel: `overflow: hidden`
- No negative margins, no unsafe z-index masking

### Test: Comprehensive Popup Layout Smoke
New `scripts/popup_layout_smoke_check.js` tests all states:
- A: Static default layout
- B: BLOCKED panel open
- C: Review Panel expanded with content
- D: Heavy terminal output (200 lines)
- E: Control Panel scrolled to bottom
- F: Narrow window (1100x720)

Each state verifies:
- No horizontal panel overlap
- xterm helper textarea contained within terminal
- xterm viewport contained within terminal
- BLOCKED panel within Control Panel
- Control Panel independently scrollable
- Run button visible

## Files Changed

- `src/style.css` - Complete rewrite to eliminate duplicate rules and add comprehensive containment
- `scripts/popup_layout_smoke_check.js` - New comprehensive layout test
- `scripts/release_readiness_check.js` - Added layout regression checks
- `package.json` - Added `layout:popup:smoke` script
- `docs/popup-layout-regression-fix.md` - This document
