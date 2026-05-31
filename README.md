# AgentLoopHub Mini

AgentLoopHub Mini 是一个 Electron 桌面应用，用三栏终端面板协调本地 AI CLI（OpenCode、Claude、Codex 等）协作完成编程任务。核心循环是 Builder（执行）-> Auditor（审查）-> Supervisor（决策），目标是在本机可观察、可审查地跑自动化开发流程。

## 当前状态

项目处于早期开源阶段。Mock 模式和基础桌面框架已经可用，真实 CLI 自动循环仍在持续打磨中。真实 CLI 模式依赖用户本机已经安装并登录对应 provider，本仓库不会包含任何账号、token 或本机运行状态。

## 下载

Windows 用户可以从 GitHub Releases 下载打包版本：

<https://github.com/npchj/AgentLoopHub-Mini/releases>

如果 Releases 里暂时没有安装包，可以从源码本地构建：

```bash
npm ci
npm run make
```

打包产物默认生成在 `out/` 目录。`out/` 是本地构建目录，不提交到源码仓库；发布安装包时请上传到 GitHub Releases。

## 技术栈

- Electron：桌面窗口框架
- xterm.js：终端模拟器
- node-pty：伪终端进程管理

## 前置要求

- Node.js v24+
- npm
- Windows 10/11（当前主要验证平台）

真实 CLI 模式还需要本机安装并配置对应 CLI，例如 OpenCode、Claude 或 Codex。Mock 模式不调用远程服务。

## 开发

```bash
npm ci
npm start
```

## 测试

常用快速检查：

```bash
npm run test:smoke:all
npm run release:check
npm audit --omit=dev
```

Mock 模式：

```bash
npm run mock:builder
npm run mock:auditor
npm run smoke
```

## 打包

```bash
npm run package
npm run make
```

Windows 安装包通常位于：

```text
out/make/squirrel.windows/x64/
```

发布新版本时建议在 GitHub Releases 创建 tag，例如 `v0.1.0`，然后上传安装包或 zip，不要把 `.exe`、`.zip`、`out/` 提交进源码仓库。

## 项目结构

| 目录 | 用途 |
|------|------|
| `electron/` | Electron 主进程、provider 门控、pty 管理和本地状态协调 |
| `src/` | 前端页面、renderer、样式和 Provider 注册表 |
| `scripts/` | 烟雾测试、Mock Runner、构建和发布前检查脚本 |
| `docs/` | 设计说明和阶段性文档 |
| `workspace/` | 本地运行时产物，已被 `.gitignore` 排除 |

## 安全与隐私

- 不要提交 `.env`、`local_config.json`、token、私钥或任何本机 provider 凭据。
- `workspace/`、`.agentloophub/`、`reports/`、`backups/`、`out/` 等运行产物默认被忽略。
- 真实 CLI 模式会调用用户本机已登录的工具，请先理解 provider 行为和项目目录权限。
- 更多说明见 [SECURITY_NOTES.md](SECURITY_NOTES.md)。

## 贡献

欢迎提交 issue 和 pull request。提交前请至少运行：

```bash
npm run test:smoke:all
npm run release:check
```

如果改动涉及真实 CLI、provider 门控、pty 会话或状态文件，请在 PR 中写明验证步骤和涉及的本地环境。

## 许可证

本项目使用 Apache License 2.0，详见 [LICENSE](LICENSE)。
