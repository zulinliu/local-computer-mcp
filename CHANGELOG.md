# Changelog

中文 | [English](CHANGELOG.en.md)


所有重要变更都记录在这里。格式遵循 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)；版本遵循 [Semantic Versioning](https://semver.org/)。日期为发布当天的 Asia/Shanghai（UTC+8）日期。

## [Unreleased]

## [1.1.2] - 2026-12-03

### 修复

- `shell_read` 与 `search_more` 现在校验 `cursor` 必须落在 JSONL 记录边界；无效游标会返回可操作的 `PATH_INVALID` 错误，而不是解析损坏记录。

### 变更

- 补齐多组测试的临时目录清理，并为较慢的 `config validate` CLI 测试放宽超时。

## [1.1.1] - 2026-12-03

### 修复

- 修复 `ShellManager` 在 `hardTimeoutMs` 触发超时后因 `status` 已置为 `"timeout"` 导致 `killSession` 提前返回、未真实终止子进程的问题（统一改为基于 `finalized` 判定存活、升级 `SIGKILL` 与容错）。
- 修复 `test/shellManager.test.ts` 在 Windows 下清理后台超时会话临时目录时的 `EBUSY` 竞态（轮询确认 `endedAt` 落盘并为 `rm` 增加重试）。

## [1.1.0] - 2026-12-03

### 新增

- `AUTHORS.md` 和 `AUTHORS.en.md` 声明 zulinliu 是唯一作者和维护者。
- `check:author` 在发布检查和 CI 中强制校验 Git 作者、committer、tagger、package author 和共享作者署名。
- `AGENTS.md` 和 `docs/AGENT_CONTEXT.md` 提供 Agent 工作入口、当前事实、决策记录和迭代脉络。

### 安全

- OAuth 2.1 动态客户端注册（`/register`）默认关闭（`auth.oauth.allowDynamicRegistration: false`）；即便显式开启也仅签发无 `client_secret` 的公开 PKCE 客户端并强制非空 `redirect_uris`，`/token` 的 `client_credentials` 仅允许本机 `oauth create-client` 创建的机密客户端。
- OAuth `/authorize/consent` 强制本机操作员认证（服务端终端一次性随机确认码或 `auth.oauth.consentSecret`）及 CSRF 校验、3 次失败销毁，仅接受 POST body 提交，错误响应改为纯文本并附加 `CSP`/`X-Frame-Options: DENY` 消除反射型 XSS。
- `shell_start` 新增高危环境变量拦截（`LD_*`、`DYLD_*`、`PATH`、`BASH_ENV`、`NODE_OPTIONS`、`DOCKER_*`、`PODMAN_*` 等）；容器沙箱隔离宿主机 `docker`/`podman` 进程环境，使用 `0600` 临时 `--env-file` 传入容器变量，并默认启用 `--cap-drop ALL` 与 `--security-opt no-new-privileges`。
- `search_start` 在 ripgrep 参数中使用 `--` 分隔模式与目标路径，并通过 `--glob=` 绑定与校验 glob，杜绝 `--pre=` 等命令行选项注入。

### 修复

- 修复 HTTP Host 校验与请求体限制：新增 `http.allowedHosts` 配置，自动放行 `[::1]`、绑定地址与 Quick Tunnel 域名；移除 `createMcpExpressApp` 默认 100 KiB 限制覆盖，使 10 MiB JSON 请求体真正生效。
- 修复 `root://<name>/<path>` 路径引用解析并延后字符校验，避免 Windows 下将 root 引用误判为 NTFS ADS。
- 修复 `fs_read_text` 在多字节 UTF-8 边界截断报错与 BOM 文件分页游标错位，并将 `maxBytes` 钳制在 `fs.readResponseLimitBytes`（且要求为正整数）。
- 修复 `fs_edit_blocks` 在 CRLF 文件中的多行匹配失败与 `$&`/`$$` 替换字符误展开，补齐编辑后体积校验与超长 diff 真实截断。
- 修复 `fs_copy`/`fs_move` 在同路径或父子目录场景下误删源数据的问题，并修复 `fs_move` 覆盖已有目录；`fs_write_file`/`fs_edit_blocks` 覆盖已有文件时保留原权限，且拒绝目标不存在时传入 `expectedSha256`。
- 修复 `search_start(type: "files")` 返回 0 条结果的问题；为 `SearchManager` 引入串行写入队列、落实 `maxResults` 上限、修复跨块分页截断与游标校验。
- 修复 `ShellManager` 输出分页在超过单次上限时截断 JSONL 导致的解析崩溃（接入 `outputCallLimitBytes`）、`spawn` 失败泄漏并发配额及后台会话绕过 `hardTimeoutMs` 的问题。
- 修复 Cloudflare Access JWT 校验对无尾斜杠 `iss` 的兼容性，并加固 Windows `.cmd`/`.bat` `argv` 参数转义以防止 `cmd.exe` 元字符注入。
- 修复 `config validate` 跳过路径、OAuth 与安全策略校验的问题，并在干跑校验时避免创建 `state/` 和 `logs/` 目录。
- 修复 `test/shellManager.test.ts` 中 sandbox 竞态用例未终止真实后台子进程导致宿主机孤儿进程残留的问题。

### 变更

- 关闭 Dependabot；依赖更新由 zulinliu 手工验证、修改并提交。
- 修复 `AuditLogger` URL/私钥脱敏正则在长文本下的灾难性回溯（ReDoS）。
- 版本对齐 `1.1.0`；详细安全升级与迁移说明见 [`docs/RELEASE_NOTES.md`](docs/RELEASE_NOTES.md)。

## [1.0.0] - 2026-12-03

### 新增

- OAuth 2.1 客户端凭证（`client_credentials`），Gemini web Cloud MCP 已按 [`docs/RUNNING.md`](docs/RUNNING.md) 的指南实测连通。
- `oauth create-client` 命令生成本地持久化的 Client ID/Secret。
- OAuth Protected Resource Metadata 端点。
- Gemini Cloud MCP 连接指南（中文、英文）。
- 品牌资产与 README 首屏视觉（`docs/images/`）。

### 修复

- 重新添加 client_credentials 中间件，避免 client secret 泄漏。
- DCR 响应返回 `client_secret`，供 `client_credentials` 使用。
- 设置 `trust proxy`，支持 Cloudflare Tunnel 代理头部。
- OAuth issuer 主机名允许通过 DNS rebinding 验证。
- client store 文件变更时自动吸收新增 client；已有 client 的修改或撤销仍需重启。

### 变更

- 版本对齐 `1.0.0`；本包保持 `private`，从源码安装，不经 npm 发布。
- 详细说明见 [`docs/RELEASE_NOTES.md`](docs/RELEASE_NOTES.md)。

## [0.2.0] - 2026-12-02

### 新增

- OAuth 2.1 授权码 + PKCE 认证模式（`auth.mode: "oauth"`），支持 Gemini web、Cursor 等需要 OAuth 的 MCP 客户端。
- Dynamic Client Registration、授权服务器元数据发现、token 刷新和撤销。
- 服务端授权确认页面（consent ID 安全流程，防止参数注入绕过）。
- OAuth token 文件持久化存储（0600 权限，原子写入，支持重启恢复）。
- HTTP server 从 raw `node:http` 迁移到 Express（MCP SDK `createMcpExpressApp`），body limit 恢复 10 MiB。
- Bearer Token 在 OAuth 模式下共存：静态 token 和 OAuth 签发 token 通过同一入口验证。
- `doctor` 增加 OAuth 元数据端点可达性检查。

- Apache-2.0 开源治理、贡献、支持、安全策略、行为准则以及 issue/PR templates。
- 针对 npm dependencies 和 GitHub Actions 的 Dependabot updates。
- Named Tunnel 运行时验证，以及 Claude Code 本地/远程 MCP smoke report。

### 修复

- 在 release gate 中，先构建 distributables，再运行 MCP client 和 stdio tests。

## [0.1.0] - Release candidate

### 新增

- 跨平台 MCP stdio 和 Streamable HTTP transports。
- 带有 allowed-root 检查的文件系统读取/编辑/移动/复制/删除工具。
- 基于 ripgrep 的分页搜索会话。
- 支持进程树终止和磁盘输出限制的 shell sessions。
- 带有明确远程暴露风险门控的 Cloudflare quick Tunnel launcher。
- Bearer 和 Cloudflare Access 身份认证、subject scopes/root 子集、HTTP session pinning、按 subject 配额、速率限制、command policy、本地 command approval，以及可选 Docker/Podman shell sandboxing。
- Doctor diagnostics 和带有凭证 redaction 的 audit logging。

[1.1.2]: https://github.com/zulinliu/local-computer-mcp/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/zulinliu/local-computer-mcp/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/zulinliu/local-computer-mcp/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/zulinliu/local-computer-mcp/compare/v0.2.0...v1.0.0
[0.2.0]: https://github.com/zulinliu/local-computer-mcp/releases/tag/v0.2.0
