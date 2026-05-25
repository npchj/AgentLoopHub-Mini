# AgentLoopHub Mini — 完整项目流程、最终目标与全链路审计报告

> 2026-05-24 | 只读分析 | 不做任何代码改动

---

## 一、最终目标

### 一句话定义

**让多个本地 AI CLI（OpenCode / Claude / Codex 等）像团队一样，在可见的三端终端面板中自动协作完成任意规模的编程项目。**

### 核心体验目标

| # | 目标 | 含义 |
|---|------|------|
| 1 | **左右两端真实 CLI 可见工作** | Worker 和 Reviewer 终端中运行真实 AI CLI（如 opencode.exe），输出实时可读，就像用户单独打开 CLI 一样 |
| 2 | **子进程可见可追溯** | CLI 自动执行的每一步（创建文件、运行测试等）都能在终端中看到，产生的结果文件可点击查看 |
| 3 | **每轮新对话** | Worker 和 Reviewer 每完成一轮任务后，PTY 会话被销毁重建，新轮次 = 全新 CLI 进程 = 零上下文污染 |
| 4 | **Supervisor 宽限轮次** | Supervisor（中间终端）可以跨多轮保持同一个对话，由 epoch 机制控制切换周期 |
| 5 | **前端不动** | 当前三栏布局、xterm 终端、设置面板、状态栏均为满意状态，不做 UI 改动 |
| 6 | **以目标为导向的无限工作流** | 只要 Token 配额够、磁盘空间够，项目多大都能通过 "Planner → Builder → Auditor → Supervisor → 下一轮" 的循环持续推进到完成 |

### 理想流程（用户视角）

```
1. 启动应用 → 三栏布局显示
2. 选择目录 → 三端同步
3. Worker 选 OpenCode, Reviewer 选 Claude, Supervisor 选 Mock
4. 点击 Worker "连接" → OpenCode CLI 在左终端启动，可见
5. 点击 Reviewer "连接" → Claude CLI 在右终端启动，可见
6. 填写项目目标 → 点击"开始"
7. 循环自动运行：
   Round 1:
     Planner(Reviewer) 规划 → 输出 first_builder_prompt
     Builder(Worker) 执行 → 左终端可见 CLI 在工作
     Auditor(Reviewer) 审查 → 右终端可见 CLI 在审查
     Supervisor 决策 → CONTINUE
   Round 2-5:
     Worker/Reviewer 终端被 kill 重建（新对话）
     Supervisor 保持同一对话
     重复 Builder → Auditor → Supervisor 循环
     Supervisor epoch 每 N 轮触发换代
8. 目标达成 → Supervisor 决策 DONE → 循环结束
```

---

## 二、项目架构全览

### 2.1 技术栈

| 层级 | 技术 |
|------|------|
| 桌面壳 | Electron 42.1.0 |
| 打包 | Electron Forge 7.4.0 (Squirrel.Windows + ZIP) |
| 终端 | xterm.js 5.3.0 + node-pty 1.1.0 |
| 后端 | Node.js CommonJS，主进程单文件 ~7000 行 |
| 前端 | 纯 HTML/CSS/JS (ES Module)，居中 ~2500 行 renderer.js |
| 模块系统 | 主进程 CommonJS，渲染进程 ES Module |
| 存储 | 文件系统 (workspace/ 目录) |

### 2.2 目录结构

```
AgentLoopHub Mini/
├── electron/
│   ├── main.js          # 主进程 (6965行) - 窗口、IPC、3套循环引擎
│   ├── preload.js       # 上下文桥接 (206行) - 暴露 ~200 个 IPC 通道
│   └── ptyManager.js    # PTY 管理 (958行) - 会话、CLI检测、看门狗
├── src/
│   ├── index.html       # 三栏 UI (667行)
│   ├── renderer.js      # 渲染进程逻辑 (2476行)
│   ├── style.css        # 样式 (1694行)
│   ├── terminal/
│   │   ├── terminalPanel.js    # xterm 封装 (214行)
│   │   ├── outputRenderer.js   # ESM 输出渲染
│   │   └── outputRenderer.cjs  # CJS 输出渲染（主进程用）
│   ├── core/            # W081 Supervisor-as-Agent 核心模块
│   │   ├── controlPlane.js     # 总控 (365行)
│   │   ├── mailboxStore.js     # 文件证据层 (267行)
│   │   ├── eventBus.js         # 事件总线 (178行)
│   │   ├── supervisorEpochManager.js  # 换代管理 (146行)
│   │   ├── supervisorToolApi.js       # 工具 API (156行)
│   │   ├── permissionGuard.js  # 权限守卫 (168行)
│   │   ├── artifactCleaner.js  # 清理器 (483行)
│   │   └── slotRuntime.js      # 槽位 PTY (263行)
│   ├── loop/            # 循环控制模块 (25+ 文件)
│   │   ├── providerDoctor.js   # CLI 检测/发现 (1155行)
│   │   ├── fileMailboxLoop.js  # 文件邮箱调度状态机 (833行)
│   │   ├── oneShotRunner.js    # One-shot 执行器 (451行)
│   │   ├── providerAdapter.js  # Provider 适配器 (161行)
│   │   ├── runLifecycle.js     # 生命周期/门控 (586行)
│   │   ├── sessionLifecycle.js # 会话/上下文守卫 (266行)
│   │   ├── internalMockRunner.js # Mock 执行器 (170行)
│   │   ├── providerGate.js     # Provider 门控 (297行)
│   │   ├── blockedController.js # BLOCKED 处理 (271行)
│   │   ├── promptBuilder.js    # Prompt 构造 (235行)
│   │   ├── packetParser.js     # 包解析 (179行)
│   │   ├── fix19TargetEvidence.js # 文件证据 (349行)
│   │   ├── archiveIndex.js     # 归档索引 (263行)
│   │   ├── loopController.js   # 前端桩 (31行)
│   │   ├── roleSessionManager.js # 角色会话 (73行)
│   │   ├── slotRegistry.js     # 槽位注册 (131行)
│   │   ├── uiEventLog.js       # UI 事件日志 (111行)
│   │   └── ... (w030-w052 等阶段特定模块)
│   ├── state/
│   │   ├── stateManager.js     # 状态持久化 (193行)
│   │   └── workspaceFiles.js   # 文件白名单 (144行)
│   ├── security/
│   │   └── autoExecutionGuard.js # 安全守卫 (279行)
│   ├── policy/
│   │   └── policyEngine.js     # 策略引擎 (172行)
│   ├── cli/
│   │   └── cliDiscovery.js     # CLI 发现 (267行)
│   └── providerRegistry.js     # Provider 注册表 (213行)
├── scripts/             # 测试/维护脚本 (60+)
├── workspace/           # 运行时数据/日志/归档
└── package.json
```

### 2.3 模块依赖图（主流程）

```
用户点击"开始"
  │
  ▼
renderer.js: start-loop click
  │
  ├─► api.loop.start(options)
  │     │
  │     ▼
  │   preload.js: ipcRenderer.invoke('loop:start', options)
  │     │
  │     ▼
  │   main.js: ipcMain.handle('loop:start')  ← 第4927行
  │     │
  │     ▼
  │   runOneShotFileMailboxLoop(event, options)  ← 第3793行
  │     │
  │     ├─► providerDoctor.detectAllCapabilities()  ← CLI 检测
  │     │
  │     ├─► autoCapable 检查  ← 阻塞点1（行3861-3876）
  │     │
  │     ├─► PLANNING 阶段
  │     │   ├─► fileMailboxLoop.buildPlanningInput()
  │     │   └─► runOneShotProviderTask() 或 runPtyPromptResultFileStep()
  │     │         │
  │     │         └─► ptyManager.spawnDirectRelayPty()  ← DIRECT_RELAY 模式
  │     │
  │     └─► BUILDER-AUDITOR 循环 (while loop, 行4030)
  │           │
  │           ├─► BUILDER ROUND
  │           │   ├─► fileMailboxLoop.buildBuilderInput()
  │           │   └─► runPtyPromptResultFileStep() / runDirectRelayStep() / runOneShotProviderTask()
  │           │
  │           ├─► AUDITOR REVIEW
  │           │   ├─► fileMailboxLoop.buildAuditorReviewInput()
  │           │   └─► runPtyPromptResultFileStep() / runOneShotProviderTask()
  │           │
  │           └─► fileMailboxLoop.decideNextPhase() → CONTINUE / DONE / BLOCKED
  │
  └─► 结果返回到 renderer → updateGlobalStatusBar()
```

---

## 三、三套循环引擎对照

`main.js` 中存在 **三套独立、互不联通的循环执行引擎**：

| 引擎 | IPC 通道 | 入口函数 | 行号 | 触发按钮 |
|------|---------|---------|------|---------|
| **文件邮箱循环** | `loop:start` | `runOneShotFileMailboxLoop` | 3793 | "开始" |
| **看门狗直接巡查** | `loop:runOneRound` | `runAuditorDirectWatchLoopRound` | 1852 | "运行一轮" |
| **传统三端循环** | `loop:resume` 内调用 | `runOneRound` | 2039 | "继续" |

**之前所有改动集中在引擎 #3 和 providerGate，但引擎 #1 才是主路径。引擎 #1 完全不使用 providerGate.evaluateProviderGate，而是使用自己的 autoCapable 检查。**

---

## 四、主路径 (引擎 #1) 全链路阻塞点清单

### 阻塞点 A：autoCapable 检查（行 3861-3876）

```javascript
// main.js:3861
var reviewerAutoCapable = reviewerProviderId === 'mock' 
    || (reviewerCap && reviewerCap.autoCapable);

if (reviewerProviderId !== 'mock' && !reviewerAutoCapable) {
    return { 
        ok: false, blocked: true, 
        reason: 'REVIEWER_SETUP_REQUIRED: ' + reviewerProviderId 
    };
}
// worker 同理 (行3869)
```

`autoCapable` 的计算链：

```
providerDoctor.detectAllCapabilities()
  └─► detectOneShotWithRealShapeSmoke()  ← 对每个 CLI 实际执行探测
        ├─ Claude: spawnSync --help → 检查输出是否有 --print/--file
        │    └─ 有 → oneShotReady=true
        └─ OpenCode: 创建临时文件 → spawnSync opencode run --file ...
             └─ 检查是否创建了 probe 文件 → 有 → oneShotReady=true
             └─ 失败 → oneShotReady=false

providerDoctor.isAutoCapable(oneShotReady, automationAdapter, configuredStatus)
  ├─ oneShotReady=true → return true  ← 优先级1
  ├─ adapter=pty_prompt_resultfile AND configuredStatus NOT blocked → return true  ← 优先级2
  └─ 否则 → return false
```

| Provider | oneShotReady | automationAdapter | configuredStatus | autoCapable |
|----------|-------------|-------------------|-----------------|-------------|
| mock | - | mock_internal | test_only | **true** |
| Claude (有 --print) | true | claude_print | unknown | **true** |
| Claude (无 --print) | false | pty_prompt_resultfile | login_required | **false** |
| OpenCode (smoke 通过) | true | opencode-run | unknown | **true** |
| OpenCode (smoke 失败) | false | pty_prompt_resultfile | setup_required | **false** |
| Codex | false | pty_prompt_resultfile | login_required | **false** |
| Goose | false | pty_prompt_resultfile | setup_required | **false** |
| AGY | false | pty_prompt_resultfile | login_required | **false** |

### 阻塞点 B：configuredStatus 二次检查（行 3554-3562）

```javascript
// main.js:3554 (runPtyPromptResultFileStep 内部)
var configuredStatus = providerCap ? providerCap.configuredStatus : 'unknown';
if (['setup_required', 'login_required', 'model_required', 'api_key_required']
    .includes(configuredStatus)) {
    // BLOCKED - 写 blocked fallback result.json 并返回
}
```

即使通过 autoCapable，进入实际执行步骤时还会再检查一次 `configuredStatus`。

### 阻塞点 C：PTY 模式冲突（main.js:3569-3572 + ptyManager.js:679,761）

| 操作 | 函数 | 模式 | sessions Map 行为 |
|------|------|------|------------------|
| 用户点"连接" | `spawnPtyForRole` → `spawnProviderPty` | `PROVIDER_MODE` | `sessions.set(role, session)` |
| 循环自动执行 | `runPtyPromptResultFileStep` → `spawnDirectRelayPty` | `DIRECT_RELAY` | `sessions.set(role, session)` **覆盖** |

两个不同模式的会话使用同一个 Map key，后者直接覆盖前者。手动连接的 CLI 进程被替换，用户看到终端重置。

### 阻塞点 D：渲染器输出过滤（renderer.js:2385-2397）

```javascript
api.terminal.onData((role, data) => {
    if (realPtyActive[role] && !isMirror) {
        return;  // ← 当 PTY 激活时，丢弃 terminal:data 事件
    }
    terminals[role].appendData(data);
});

api.pty.onData((role, data) => {
    realPtyActive[role] = true;  // ← 只有 pty:data 事件才设 true
    terminals[role].appendData(data);
});
```

`runPtyPromptResultFileStep` 通过 `sender.send('terminal:data', ...)` 发送输出。如果之前有 `pty:data` 事件设了 `realPtyActive=true`，则自动循环的输出在 UI 不可见。

### 阻塞点 E：新增 autoSpawnLoopProviderPty 的副作用（main.js:336-384）

之前改动中新增的函数，存在三个问题：
1. **破坏已连接会话**：`ptyManager.killSession(safeRole)` 无差别杀死
2. **回调叠加**：`ptyManager.onData` 叠加在已有回调上
3. **向 CLI 发 shell 命令**：`sendInitCommands` 对 PROVIDER_MODE 无效且有害

### 阻塞点 F：targetDir 三端同步不完整（main.js:6058）

`syncAllTerminalsToTargetDir` 只改 `session.cwd` 字段，不改 PTY 进程的实际工作目录。CLI 进程的 cwd 在 spawn 时设定，事后修改无效。

---

## 五、完整数据流追踪

### 5.1 手动连接流程（"连接"按钮）

```
用户点击 Worker "连接"
  │
  ▼
renderer.js: handleConnectToggle('builder')
  │
  ├─► api.role.connect('builder', { initialCols, initialRows })
  │     │
  │     ▼
  │   main.js: ipcMain.handle('role:connect')  ← 第6321行
  │     │
  │     ├─► stateManager.readState() → 读 selected_builder_provider
  │     │
  │     ├─► providerDoctor.discoverAllProviders() → 检测 CLI
  │     │
  │     └─► spawnPtyForRole(sender, 'builder', cwd, provider, cols, rows)  ← 第6273行
  │           │
  │           ├─► ptyManager.detectCli(providerId) → CLI 可用性
  │           │
  │           ├─► [real CLI] ptyManager.resolveProviderExecutable() → 解析 exe
  │           ├─► [real CLI] ptyManager.spawnProviderPty() → 启动 CLI 为 PTY 子进程
  │           ├─► [mock] ptyManager.spawnSession() → 启动 shell
  │           │
  │           └─► 注册回调：
  │               ├─► onData → sender.send('pty:data', role, data)  ← 到渲染器
  │               └─► onExit → sender.send('pty:exit', role, info)
  │
  ▼
renderer.js: api.pty.onData → terminals[role].appendData(data)
  → xterm 终端实时显示 CLI 输出
```

### 5.2 自动循环流程（"开始"按钮）

```
用户点击 "开始"
  │
  ▼
renderer.js: start-loop click (第2135行)
  │
  ├─► syncProjectDirBeforeLoop() → 同步 project_directory 到状态
  │
  └─► api.loop.start({ projectDir, reviewerProvider, workerProvider, ... })
        │
        ▼
      main.js: runOneShotFileMailboxLoop(event, options)  ← 第3793行
        │
        ├─► [阻塞点A] autoCapable 检查
        │     ├─ 失败 → 返回 BLOCKED → UI 显示 toast 警告
        │     └─ 通过 → 继续
        │
        ├─► 创建 runDir、初始化 scheduler
        │
        ├─► ──── PLANNING 阶段 ────
        │   ├─► buildPlanningInput() → input.md
        │   ├─► runOneShotProviderTask() 或 runPtyPromptResultFileStep()
        │   │     │
        │   │     └─► [PTY路径] spawnDirectRelayPty() → 启动 CLI
        │   │         → sendDirectRelayInstruction() → 注入指令
        │   │         → 轮询 result.json (240s超时)
        │   │         → 输出通过 sender.send('terminal:data') 到渲染器
        │   │           │
        │   │           └─► [阻塞点D] renderer 可能过滤 terminal:data
        │   │
        │   └─► decideNextPhase() → BUILDER_ROUND
        │
        └─► ──── BUILDER-AUDITOR 循环 ────
              │
              ├─► while (phase != DONE/BLOCKED/HUMAN_REQUIRED)
              │     │
              │     ├─► BUILDER ROUND:
              │     │   ├─► buildBuilderInput() → input.md
              │     │   ├─► runPtyPromptResultFileStep() / runOneShotProviderTask()
              │     │   │     │
              │     │   │     ├─► [阻塞点B] configuredStatus 二次检查
              │     │   │     └─► [阻塞点C] 覆盖手动连接的 PTY 会话
              │     │   │
              │     │   └─► decideNextPhase() → AUDITOR_REVIEW
              │     │
              │     ├─► AUDITOR REVIEW:
              │     │   ├─► buildAuditorReviewInput() → input.md
              │     │   ├─► runPtyPromptResultFileStep() / runOneShotProviderTask()
              │     │   └─► decideNextPhase() → NEXT_ROUND 或 DONE
              │     │
              │     └─► NEXT_ROUND:
              │           ├─► currentRound += 1
              │           └─► 检查 watchdog 上限
              │
              └─► finalizeMailboxLoop() → 写最终报告
```

---

## 六、修正方案（按优先级排）

### 第 1 层：打通主路径（2 处改动）

| # | 文件:行 | 改动 | 目的 |
|---|---------|------|------|
| 1 | `main.js:3861-3876` | `autoCapable` 检查放宽：provider 只要 CLI exe 存在就允许进入执行步骤，不做 `oneShotReady`/`configuredStatus` 拦截 | 解除主路径的第一道锁 |
| 2 | `main.js:3554-3562` | 去掉 `configuredStatus` 二次拦截，CLI 能否执行由实际 spawn 结果决定 | 解除主路径的第二道锁 |

### 第 2 层：统一 PTY 模式（3 处改动）

| # | 文件:行 | 改动 | 目的 |
|---|---------|------|------|
| 3 | `ptyManager.js:679-761` | `spawnDirectRelayPty` 不覆盖已有 `PROVIDER_MODE` 会话；若已有同 role 会话且为 `PROVIDER_MODE`，复用而非替换 | 防止手动连接被自动循环顶掉 |
| 4 | `main.js:3571` | `runPtyPromptResultFileStep` 中优先复用手动连接的 `PROVIDER_MODE` 会话 | 用户"连接"后的 CLI 直接用于自动循环 |
| 5 | `main.js:3595` | `sendDirectRelayInstruction` 改为对 `PROVIDER_MODE` 也适用（统一通过 `ptyProcess.write` 发送 prompt） | 统一指令注入逻辑 |

### 第 3 层：渲染器可见性（1 处改动）

| # | 文件:行 | 改动 | 目的 |
|---|---------|------|------|
| 6 | `renderer.js:2388-2391` | `terminal:data` 的 `realPtyActive` 跳过逻辑改为：只跳过非 `[PTY-AUTO]`/`[DIRECT]`/`[MIRROR]` 标记的输出 | 自动循环输出在终端可见 |

### 第 4 层：安全性与清理（3 处改动）

| # | 文件:行 | 改动 | 目的 |
|---|---------|------|------|
| 7 | `main.js:336-384` | 删除 `autoSpawnLoopProviderPty` 函数及调用点 | 移除有害的新增逻辑 |
| 8 | `main.js:2349-2354` | 删除 `runOneRound` 中的 `autoSpawnLoopProviderPty` 调用 | 同上 |
| 9 | `main.js:6058` | 删除 `dialog:selectProjectDir` 中新增的 `syncAllTerminalsToTargetDir` 调用，改为在渲染器 `handleConnectToggle` 中传 cwd | 修复同步时序问题 |

### 第 5 层：质量加固（4 处改动）

| # | 文件:行 | 改动 | 目的 |
|---|---------|------|------|
| 10 | `providerDoctor.js:734-912` | `detectAllCapabilities` 结果缓存 30 分钟，避免每次 `loop:start` 全量重扫 | 性能优化 |
| 11 | `ptyManager.js:82-122` | `detectCli` 补充 aider、gemini 的 `CLI_PATHS` | 覆盖更多 provider |
| 12 | `renderer.js:2116` | `select-project-dir` handler 中调用 `syncProjectDirBeforeLoop` 后触发 PTY 重启（发送 `pty:restart` IPC） | 选目录后三端真正同步 |
| 13 | `main.js:381-384` | 删除 `sendInitCommands` 对 PROVIDER_MODE 的调用 | 不向真实 CLI 发送 shell 命令 |

---

## 七、风险与边界

| 风险 | 说明 |
|------|------|
| CLI API Key 安全 | 应用不读取/存储凭证；CLI 的 API key 由用户自行在 CLI 中配置 |
| CLI 未安装 | 若所选 CLI 不在 PATH 或已知路径中，循环会在 capability 检测阶段返回 "NOT_FOUND" |
| node-pty 原生模块 | 需要正确的 Electron + Node.js 版本匹配才能编译；当前 Electron 42.1.0 + Node 24 组合需验证 |
| Token 消耗 | 无限循环依赖 Supervisor 的 epoch 上限 + watchdog 兜底 |
| 前端性能 | 三端 xterm 同时运行 3 个 CLI PTY 可能造成渲染压力 |
