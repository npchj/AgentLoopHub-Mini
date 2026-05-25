# AgentLoopHub Mini Control Panel Simplification

Window: AGENTLOOP-MINI-W015
Stage: AGENTLOOP-MINI-P6-S015
Stage name: CONTROL-PANEL-SIMPLIFICATION-AND-TOPBAR-RELAYOUT

## Changes

### Topbar
- Three buttons at the top of Control Panel: 设置 (Settings), 竞标模式 (Bidding), 预览 (Preview)
- Compact flex row, no wrapping

### Main Panel Simplified
- Removed 18 redundant status cards → now 6 essential cards (round, stage, status, audit result, fail count, progress)
- "开始循环" → "开始"
- Action bar: 6 buttons in 3-column grid (开始, 运行一轮, 暂停, 继续, 停止, 人工接管)

### Permission Row
- Single-row dropdown selector (无权限 / 允许本次 / 本阶段完全权限 / 本项目完全权限)
- "state-only" badge always visible
- Removed old big button grid for permissions

### Settings Panel
- Accessible from topbar "设置" button
- Contains: Archive Index backfill, memory/handoff/next prompt editors, review flags
- Hidden by default, toggleable

### Preview Panel
- Accessible from topbar "预览" button
- Shows current state summary and next builder prompt
- Refresh button

### Items Removed from Main Panel
- "回填 Archive Index" → moved to Settings
- "竞标模式" button → moved to Topbar
- "完全权限" button → replaced by permission dropdown
- Builder/Auditor custom command inputs → removed (redundant for mock-only mode)
- 12 redundant status metric cards

### Files Modified
- `src/index.html` - Complete restructure
- `src/renderer.js` - New UI handlers for topbar, settings, preview, permission dropdown
- `src/style.css` - Topbar, sub-panel, permission row, action bar styles
