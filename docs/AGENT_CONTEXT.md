# Agent Context

> 最后核对：2026-12-03。本文给后续 Agent 恢复上下文，不替代代码、配置和运行结果。当前事实以 `README.md`、`CHANGELOG.md`、`docs/CONFIG.md` 和源码为准；本文负责解释它们为什么长成现在这样。

## 1. 这份文档怎么用

先读项目根目录的 `AGENTS.md`。它只保留每次都要遵守的规则、命令和入口。需要理解背景、排查历史问题、做跨模块改动或接手发布时，再读本文。

本文是单一上下文源，不复制完整配置表和 API schema：

- 当前配置事实看 `docs/CONFIG.md`。
- 当前运行方式看 `docs/RUNNING.md`。
- 设计评审时的原始方案看 `docs/DESIGN.md`。
- 里程碑状态看 `docs/IMPLEMENTATION_PLAN.md`。
- 验证证据看 `docs/VALIDATION.md`。
- 版本叙事看 `CHANGELOG.md` 和 `docs/RELEASE_NOTES.md`。

## 2. 项目一句话和边界

`local-computer-mcp` 是一个跨平台 MCP server，把本机文件读写、ripgrep 搜索、shell 会话、进程管理和诊断暴露给 MCP 客户端。首要场景是 Gemini 网页版：它本身不能访问用户电脑，通过 Cloudflare Tunnel 连回运行在本机的 server，获得类似本地 agent 的文件和终端能力。

项目边界：

- 单用户、单团队、本地执行；不是多租户 SaaS。
- 远程访问是明确接受风险后的能力，不是默认安全边界。
- 本项目不是 OS 级沙箱。工具继承 server 进程的系统用户权限。
- 可选 Docker/Podman 沙箱只包装 `shell_start`；文件系统和搜索工具仍在容器外。
- 工具面已冻结，破坏 schema、result shape 或配置兼容性需要明确的版本决策。

## 3. 当前状态快照

截至 2026-12-03：

- 稳定版：`v1.1.2`（在 `v1.1.1` 后收紧 `shell_read`/`search_more` 游标边界校验，并治理测试临时目录清理）。
- 未发布内容以 `CHANGELOG.md` 的 `Unreleased` 为准；本地测试现为 18 个测试文件 / 61 个用例，0 失败。
- 工具面：22 个 tools。
  - `fs_*` 11 个。
  - `search_*` 3 个。
  - `shell_*` 5 个。
  - `process_*` 2 个。
  - `system_info` 1 个。
- 传输：本地 stdio；回环 Streamable HTTP；经过认证的远程 HTTP 和 Cloudflare Tunnel。
- 认证模式：`none`、`bearer`、`cloudflare-access`、`oauth`。
- 远程 HTTP/Tunnel 必须认证；`none` 只用于回环。
- CI：Ubuntu、macOS、Windows，Node.js 22 和 24。
- 发布方式：GitHub Release；npm 包保持 `private`，从源码安装，不发布到 npm。
- 作者：只有 `zulinliu <20635344+zulinliu@users.noreply.github.com>`。

## 4. 架构和运行模型

入口：

- `src/cli.ts`：命令行解析、配置加载、stdio/HTTP/tunnel 启动。
- `src/server.ts`：MCP server、HTTP transport、OAuth 路由、session 和 subject 绑定。
- `src/config/`：JSONC schema、默认值、路径解析和 OAuth 路径校验。
- `src/fs/`：allowed-root path guard 和文件工具。
- `src/search/`：ripgrep 解析、分页搜索会话。
- `src/shell/`：shell 解析、spawn、会话、输出 spool、可选沙箱。
- `src/security/`：subject、scope、rate limit、command policy、审批、OAuth provider。
- `src/system/`：进程和诊断工具。
- `src/transport/tunnel.ts`：quick tunnel 启动。

运行时事实：

- 配置文件默认在 `~/.config/local-computer-mcp/config.jsonc`，Windows 在 `%APPDATA%\local-computer-mcp\config.jsonc`。
- 配置、roots、静态 bearer token、subject 和 OAuth token store 在启动时加载；修改后需要重启。
- `roots` 至少一个，且必须是显式配置。代码不会自动把 home directory 当默认工作区。
- `state/` 和 `logs/` 创建在配置文件所在目录。
- `dist/` 是构建产物，不直接编辑。

## 5. 认证和远程访问

### Bearer

静态 token，适合 CLI、脚本、CI 和单人调试。支持内联 subject 或单独 token file。轮换需要重启。

### Cloudflare Access

验证 Cloudflare Access JWT 的 signature、issuer（兼容带或不带尾斜杠两种形式）、audience 和 identity mapping。适合已经用 Cloudflare Access 管理身份的场景。

### OAuth 2.1

同时保留两类流程：

- authorization code + PKCE，带操作员认证的授权确认页（`/authorize/consent` 强制校验本机服务端终端输出的一次性确认码或 `auth.oauth.consentSecret`、CSRF token、3 次错误销毁，仅接受 POST body 并返回纯文本错误以消除反射型 XSS）。
- `client_credentials`，用于 Gemini 网页版 Cloud MCP；仅允许本机 CLI `oauth create-client` 创建的机密客户端。
- 动态客户端注册（`/register`）默认关闭（`auth.oauth.allowDynamicRegistration: false`）；即使显式开启也强制非空 `redirect_uris` 且仅签发无 `client_secret` 的公开 PKCE 客户端，不可用于 `client_credentials`。

Gemini 的实际路径是 `client_credentials`：

1. `node dist/cli.js oauth create-client --name "Gemini MCP"` 生成长期 Client ID/Secret。
2. Gemini 用 Client ID/Secret 向 `/token` 换短期 access token。
3. Gemini 用 `Authorization: Bearer <token>` 调用 `/mcp`。
4. access token 过期后，Gemini 用保存的 Client ID/Secret 重新请求 `/token`；`client_credentials` 响应没有 refresh token。

OAuth 存储：

- `clientStoreFile` 保存注册 client 和 secret。
- `tokenStoreFile` 保存 access/refresh token。
- 两者使用 JSON、0600 权限和原子写入。
- `clientStoreFile` 在查找 client 时自动吸收新增记录；已有 client 的修改或撤销仍需重启。
- `tokenStoreFile` 在启动时加载。

Cloudflare Tunnel 与 HTTP 传输：

- Quick Tunnel 需要 `cloudflared`、认证模式和两个显式 risk flags，启动后自动将临时 `trycloudflare.com` 主机名加入 HTTP `Host` 白名单。
- Named Tunnel 由用户自己管理 DNS、credentials 和 ingress；server 不读取 Cloudflare credentials。非 OAuth 模式通过 Named Tunnel 或反向代理暴露时，通过 `http.allowedHosts` 声明允许的 `Host` 主机名（回环 `127.0.0.1`、`localhost`、`[::1]` 与 OAuth `issuerUrl` 主机名自动放行）。
- HTTP 服务直接使用 `express()` + `hostHeaderValidation` + `express.json({ limit: "10mb" })`（不再套用 SDK `createMcpExpressApp` 默认 100 KiB JSON 解析器），并设置 `app.set("trust proxy", 1)`，避免 SDK rate limiter 在代理头下误判。
- 远程暴露仍然是高风险能力；必须保持最小 roots 和最小 scopes。

## 6. 安全模型和已知限制

已实现：

- subject 隔离、tool scopes、configured-root 子集。
- shell/search session 按 subject 归属。
- 按 subject/tool 的 fixed-window rate limit。
- `shell_start` 时的 command policy 与高危环境变量拦截（`src/shell/envGuard.ts` 阻断 `LD_*`、`DYLD_*`、`DOCKER_*`、`PODMAN_*`、`PATH`、`BASH_ENV`、`NODE_OPTIONS` 等宿主/运行时变量）。
- 可选本地 command approval，绑定 command/argv、cwd、env、subject 和 expiry。
- 可选 Docker/Podman shell sandbox，保留 root 的 `ro`/`rw` 模式，默认无网络，默认附加 `--cap-drop ALL` 与 `--security-opt no-new-privileges`；调用方安全 `env` 经 `0600` 临时 `--env-file` 传入容器，绝不混入宿主机 `docker`/`podman` 进程环境。
- `search_start` 经 `buildRipgrepArgs` 使用 `--` 隔断模式/路径并通过 `--glob=` 绑定参数，防止 ripgrep 命令行选项注入。
- 审计日志和常见凭证形态脱敏（URL/私钥正则已加前置短路与长度边界，防大文本 ReDoS）。

必须记住的限制：

- 不是 OS 沙箱。shell 命令继承 server 进程的系统用户权限。
- 文件系统和搜索工具不受 shell sandbox 保护。
- `shell_write` 写入的 stdin 不经过 `shell_start` 的 command policy；交互式 shell 可以执行未审查输入。
- 审计脱敏无法可靠识别任意嵌入 command text 的凭证。
- 静态 bearer token 轮换需要重启。
- OAuth client store 只自动吸收新增 client；已有 client 的修改/撤销需要重启。
- 不支持 PTY/interactive TUI。
- 不暴露 MCP Resources；忽略 MCP Roots。
- Windows 路径检查是功能护栏，junction/symlink race 仍受 OS 影响。

## 7. 跨平台 shell

稳定 family：

- Linux/macOS：`zsh`、`bash`、`posix`。
- Windows：`pwsh`、`powershell`、`cmd`。

解析顺序：显式配置的 family/executable，然后 `$SHELL` 或账户默认 shell，最后平台 fallback。

平台注意：

- Linux `/bin/sh` 可能是 dash，归类为 `posix`，不是 bash。
- macOS 现代 zsh 是默认；系统 bash 较旧，不要假设 bash 4+。
- Windows 保留 `SystemRoot`、`PATHEXT`、`ProgramData` 等变量；`.cmd`/`.bat` 通过受控 `cmd.exe /d /s /c` 启动。
- 非命令 shell（如 `false`、`true`、`nologin`、`screen`、`tmux`、`git-shell`、受限 `rbash`）会被拒绝。
- `fish`、`nushell`、`csh`、`tcsh` 不是稳定接口。

进程终止：

- POSIX：向 detached process group 发 `SIGTERM`，等待 `killGraceMs`，再发 `SIGKILL`。
- Windows：`taskkill /PID <pid> /T /F`。

## 8. 测试、CI 和发布

本地完整门禁：

```bash
npm ci
npm run release:check
```

`release:check` 依次执行 typecheck、作者检查、build、test 和 `npm pack --dry-run`。

CI：

- `author / sole-author` 独立检查作者身份。
- 三平台 × Node.js 22/24 的 `release:check` 和 `npm audit --omit=dev`。
- Release workflow 由 `v*` tag 触发，GitHub Release 说明取自 `CHANGELOG.md`。

发布规则：

- `package.json`、config 默认版本、README、SECURITY、tag 和 GitHub Release 版本必须一致。
- `CHANGELOG.md` 是唯一 changelog；`docs/RELEASE_NOTES.md` 只放需要展开的版本说明。
- 人类阅读文档拆中英双文件；技术文档可保持单文件双语。
- 不发布到 npm；用户从源码安装。

## 9. 迭代时间线

本文所有日期均按 Asia/Shanghai（UTC+8）记录，Git 提交和 GitHub Release 用同一口径。

### 2026-12-01：功能基线

- 实现本机文件、搜索、shell、进程和 diagnostics 工具。
- 实现 stdio、回环 HTTP 和 Cloudflare quick tunnel。
- 加上 subject、scope、root 限制、rate limit、command policy、审批、可选容器沙箱和审计脱敏。
- 建立跨平台 CI、Apache-2.0 基线、issue/PR 模板和发布检查。

### 2026-12-02：OAuth、Gemini 和 1.0.0 发布准备

- 设计并实现 OAuth 2.1 authorization code + PKCE。
- 为 Gemini 网页版补 `client_credentials`、`oauth create-client` 和持久化 client store。
- 修复 Cloudflare Tunnel 下的 `trust proxy`、DCR、Protected Resource Metadata 和 issuer hostname 校验。
- 修复跨平台测试：macOS `/private/var`、Windows 短路径和文件权限断言。
- 完成 README 首屏、介绍图、连接原理图、品牌规范和双语文档拆分。

### 2026-12-03：1.0.0 发布、治理与全量安全/缺陷加固

- 00:35 发布 `v1.0.0`。
- 重写 Git 历史，移除当前 refs 中的真实域名和个人邮箱。
- 删除旧 Dependabot 分支；关闭 Dependabot，避免非唯一作者提交。
- 增加唯一作者声明、`check:author` 和独立 CI 作者检查。
- GitHub 平台仍保留旧 commit/PR 缓存，需要 GitHub Support 处理；这不代表当前 refs 仍有敏感内容。
- 完成一轮全项目深度评审与三阶段修复（已落库 6 个本地提交，待推送与发版）：
  - **阶段一（4 项 P0 安全漏洞）**：OAuth DCR 默认关闭且仅发公开 PKCE 客户端、`/authorize/consent` 强制操作员确认码/CSRF/3 次失败销毁并消除反射型 XSS、`shell_start` `envGuard` + 沙箱宿主机环境隔离与 `--env-file`/`--cap-drop ALL`、`search_start` ripgrep `--` 与 `--glob=` 防选项注入。
  - **阶段二（16 项 P1 缺陷 + 性能/进程治理）**：`http.allowedHosts` 与 10 MiB 请求体真正生效、`root://` 路径解析、UTF-8/BOM 分页与 `maxBytes` 钳制、CRLF/`$&` 安全编辑、`fs_copy`/`fs_move` 防自删与权限保留、`search_start(type: "files")` 与分页修复、`ShellManager` 分页与配额/超时修复、Windows `.cmd`/`.bat` 元字符转义、Cloudflare Access 无尾斜杠 `iss` 兼容、`config validate` 完整干跑校验、`AuditLogger` ReDoS 修复，以及清理 67 个宿主机孤儿测试进程并修复 `test/shellManager.test.ts` 泄漏。
  - **阶段三（文档与 Agent 规范）**：修复 `docs/CONFIG.md` 示例冲突、`docs/RUNNING.md` 中文指南归位、`docs/VALIDATION.md` 测试口径、`CHANGELOG` 无效 `v0.1.0` 链接、5 处英文互链、`NOTICE` 锚点、`SECURITY` 链接，并在 `AGENTS.md` 沉淀模块路由与安全不变量。
- 16:16 收紧 `shell_read` 和 `search_more` 的游标校验，必须使用上一次响应的 `nextCursor` 或等价的 JSONL 记录边界；同步补齐测试临时目录清理和慢 CLI 测试超时。
- 20:03 完成 `v1.1.2` Linux 发布前门禁；tag 触发的三平台 CI 和 GitHub Release 由 workflow 验证。

## 10. 关键决策和理由

| 决策 | 理由 | 当前状态 |
|---|---|---|
| 项目名保持 `local-computer-mcp` | 用户明确不改名；工具属性清楚 | 已定 |
| 主场景聚焦 Gemini 网页版 | 解决 Gemini 网页版无法访问本机工作环境的问题 | 已定 |
| 不做竞品对标营销 | README 只解释能力和适配场景 | 已定 |
| Bearer 和 OAuth 都保留 | Bearer 适合 CLI/CI；OAuth 适配 Gemini 等云端客户端 | 已实现 |
| Gemini 使用 `client_credentials` | Gemini Cloud MCP 要求 Client ID + Secret；响应没有 refresh token | 已实测 |
| 不做 OS 级沙箱 | 先交付可用本地能力；用 scopes、roots、审批和可选容器缩小风险 | 已定 |
| 远程模式必须认证 | 远程暴露风险高；回环 `none` 只限本地 | 已实现 |
| 工作区显式配置 roots | 避免默认暴露整个 home；部署可把 `~` 配成 root，但那是用户选择 | 已实现 |
| 人类文档双语拆分，Agent 文档单语 | 人类阅读需要独立中英文件；Agent 文档减少维护分叉 | 已定 |
| 关闭 Dependabot | 作者只能是 zulinliu；依赖更新由本人验证并提交 | 已定 |
| 历史 tag 不回改代码 | `v0.2.0` 的 CI 失败是旧测试问题；当前 main 已修复 | 已定 |
| OAuth DCR 默认关闭且仅签发公开 PKCE 客户端 | 防止公网匿名注册拿到 `client_secret` 后直调 `client_credentials` 获取 RCE | 已实现 |
| 沙箱通过 `0600` `--env-file` 传参并隔离宿主机 CLI 环境 | 防止调用方经 `LD_*`/`DOCKER_*` 等变量劫持宿主机 `docker`/`podman` 进程 | 已实现 |
| 直接挂载 `hostHeaderValidation` + `express.json({ limit: "10mb" })` | 绕开 SDK `createMcpExpressApp` 隐式 100 KiB 限制，避免大文件写入被静默截断 | 已实现 |

## 11. 事故和教训

### 历史 tag 的 Release 失败

`v0.2.0` 的 Release workflow 在 macOS 和 Windows 失败：

- macOS 期望 `/var/...`，实际 `realpath` 返回 `/private/var/...`。
- Windows 期望短路径 `RUNNER~1`，实际是 `runneradmin`；同时旧测试在 Windows 断言 POSIX `0600`。

当前 main 已通过 `28e8a77` 修复，使用 `realpath(workspace)` 和平台感知断言。看到这个红色 run 时，不要把它当成当前 main 的回归，也不要为了旧 tag 变绿而修改历史代码。

### 敏感信息和历史重写

- 当前 `main` 和 tags 已清理真实域名、个人邮箱和本机路径。
- 本地备份包含旧历史和旧敏感数据，只能作为恢复点，不能公开或推送。
- GitHub 平台缓存、旧 commit 直链和已关闭 PR 快照可能仍保留旧对象；需要 GitHub Support 清理。
- 当前 refs 扫描无真实凭证；测试 fixture 中的 token 是假值。

### OAuth 重载边界

`clientStoreFile` 的自动重载只吸收新增 client。已有 client 的 secret 修改、删除或撤销不会自动生效，必须重启。静态 bearer token 和 OAuth token store 也是启动时加载。文档曾把这一点写成“所有 token 变更都自动生效”，现已修正。

### 默认工作区

代码要求显式 `roots`，没有内置“默认 home 工作区”。部署实例可以把 `~` 配成 root，但这是配置选择，不是代码默认行为。不要把“默认配置文件在 home 下”误写成“默认工作区是 home”。

### 测试孤儿进程泄漏（2026-12-03）

`test/shellManager.test.ts` 的 sandbox 竞态用例曾通过模拟 `child.emit("close")` 结束状态，未真实终止后台启动的 `while :; do sleep 1; done` 子进程，导致多次测试后在宿主机累积了 67 个孤儿进程。现已清理全部残留进程，并在测试 `finally` 中强制按进程组 `SIGKILL` 回收。

### 审计脱敏正则 ReDoS 与 SDK 100 KiB 隐藏限制（2026-12-03）

在补齐 250 KiB 大文件 HTTP 写入回归测试时，连续暴露两处隐蔽问题：一是 `createMcpExpressApp()` 内部先挂载了默认 100 KiB 的 `express.json()`，使后挂载的 `10mb` 限制实际无效；二是 `src/audit/auditLogger.ts` 的 URL 脱敏正则在大段无 `://` 文本上触发 $O(N^2)$ 回溯，单次写入卡顿约 80 秒。两者均已修复并由 `test/http.test.ts` 回归锁定。

## 12. 文档地图和任务路由

| 任务 | 先读 | 再改/验证 |
|---|---|---|
| 配置、认证、OAuth | `docs/CONFIG.md` | `src/config/`、`src/security/`、`test/oauth.test.ts`、`test/security.test.ts` |
| 运行、HTTP、Tunnel | `docs/RUNNING.md` | `src/cli.ts`、`src/server.ts`、`src/transport/tunnel.ts`、`test/http.test.ts`、`test/tunnel.test.ts` |
| Shell、进程、平台 | `docs/RUNNING.md` 平台说明 | `src/shell/`（含 `envGuard.ts`、`sandbox.ts`）、`src/system/`、`test/shell*.test.ts`、`test/sandbox.test.ts` |
| 文件、搜索、路径 | `docs/CONFIG.md` | `src/fs/`、`src/search/`、`src/utils/fsPaths.ts`、`test/pathGuard.test.ts`、`test/fsTools.test.ts`、`test/searchSecurity.test.ts` |
| 审计脱敏与诊断 | `docs/CONFIG.md` | `src/audit/auditLogger.ts`、`src/diagnostics/`、`test/auditRedaction.test.ts` |
| 发布、版本、CI | `docs/RELEASING.md` | `CHANGELOG.md`、`.github/workflows/`、`scripts/release-check.mjs` |
| 设计历史、事故 | 本文 | `docs/DESIGN.md`、`docs/IMPLEMENTATION_PLAN.md`、`docs/VALIDATION.md` |
| 品牌、介绍图 | `design-demos/brand-spec.md` | `design-demos/`、`docs/images/` |
| 作者和治理 | `AUTHORS.md`、`GOVERNANCE.md` | `scripts/check-author.mjs`、`.github/workflows/ci.yml` |

## 13. 未完成和待确认

- 推送 `main`（本地领先 `origin/main` 6 个提交）并验证三平台 × 双 Node CI 矩阵（Ubuntu / macOS / Windows × Node 22 / 24）。
- 真实 Docker 守护进程复验新增的 `--cap-drop ALL`、`--security-opt no-new-privileges` 与 `--env-file` 沙箱参数（当前已由单元测试覆盖）。
- GitHub Support：清理旧 commit `cc796a10...`、`4d6a043...` 的缓存、PR #5 快照和不可达对象；当前 refs 已干净。
- GitHub Social preview：需要手动在仓库 Settings 上传 `docs/images/social-preview.png`。
- macOS/Windows 真机远程回归：暂缓，当前以 CI 和 Linux 实测为主。
- Podman sandbox 运行时冒烟：暂缓，等待有 Podman 的主机。
- 更长的 Cloudflare multi-edge 断连/重连 soak：暂缓。
- npm 发布：明确不做；项目保持 `private`，从源码安装。

## 14. Agent 工作约定

- 先读 `AGENTS.md`，再按任务路由读权威文档；不要把本文当成配置表或 API 参考。
- 修改运行时代码时同步更新 `docs/CONFIG.md` 或 `docs/RUNNING.md`，并补测试。
- 修改用户可见行为时同步更新双语 README、`CHANGELOG.md` 和 `CHANGELOG.en.md`。
- 修改历史文档时保留“历史快照”边界，不把旧状态改成当前事实。
- 交付前运行 `npm run release:check`；涉及提交身份时确认 `npm run check:author` 通过。
- 不自动提交、推送、force push、删除 refs 或联系外部平台；这些动作需要用户明确授权。
