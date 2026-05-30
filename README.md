# AgentLoopHub Mini

AgentLoopHub Mini 是一个 Electron 桌面应用，让多个本地 AI CLI（OpenCode/Claude/Codex 等）在三端可见的终端面板中自动协作完成编程项目。核心架构：Builder（执行）→ Auditor（审查）→ Supervisor（决策）的角色制衡循环。

## 技术栈

- **Electron** — 桌面窗口框架
- **xterm.js** — 终端模拟器（三栏面板）
- **node-pty** — 伪终端进程管理

## 前置要求

- Node.js v24+
- npm

## 安装

```bash
npm install
```

## 启动

```bash
npm start
```

## 打包

```bash
npm run package
npm run make
```

## Mock 模式测试

```bash
npm run mock:builder
npm run mock:auditor
npm run smoke
```

这些命令输出固定的 Builder/Auditor 结果包，不调用任何远程服务。

## 项目结构

| 目录 | 用途 |
|------|------|
| `electron/` | Electron 主进程入口、pty 管理器、preload 脚本 |
| `src/` | 前端页面（renderer、样式、Provider 注册表） |
| `scripts/` | 各类烟雾测试、Mock Runner、构建和验证脚本 |
| `workspace/` | 运行时产出物：Archive、Logs、Memory、Handoff、State 等 |

## 当前状态

框架已完成（Electron 窗口、三栏 UI、xterm 终端、node-pty 进程挂钩、Mock 模式）。真实 CLI 自动循环正在完善中。
