# local-computer-mcp Release notes

中文 | [English](RELEASE_NOTES.en.md)


## 1.1.0 - 2026-12-03

安全加固与核心稳定性次版本，包含 4 项 P0 安全漏洞修复、16 项 P1 核心缺陷修复、审计正则 ReDoS 修复及治理/文档对齐。

### 重要安全加固

- **OAuth 2.1 DCR 默认关闭与权限隔离**：新增 `auth.oauth.allowDynamicRegistration`（默认 `false`），默认关闭公开 `POST /register`；即使显式开启也仅签发无 `client_secret` 的公开 PKCE 客户端并强制非空 `redirect_uris`。`/token` 的 `client_credentials` 仅允许本机 `oauth create-client` 创建的机密客户端。
- **OAuth 授权确认页操作员认证与 XSS 消除**：`/authorize/consent` 强制校验服务端本机终端输出的一次性随机确认码（或可选 `auth.oauth.consentSecret`）及 CSRF token，3 次错误即销毁，仅接受 POST body 提交，错误响应改为纯文本并附加 `CSP`/`X-Frame-Options: DENY`。
- **Shell 环境变量守卫与沙箱隔离**：`shell_start` 拦截 `LD_*`、`DYLD_*`、`DOCKER_*`、`PODMAN_*`、`PATH`、`BASH_ENV`、`NODE_OPTIONS` 等高危变量；容器沙箱隔离宿主机 `docker`/`podman` CLI 环境，改用 `0600` 临时 `--env-file` 传入容器变量，默认启用 `--cap-drop ALL` 与 `--security-opt no-new-privileges`。
- **Ripgrep 选项注入防护**：`search_start` 统一以 `--` 隔断模式/路径并通过 `--glob=` 绑定与校验参数。

### 关键缺陷修复与性能加固

- **HTTP 传输与 Host 校验**：新增 `http.allowedHosts`，自动放行 `[::1]`、绑定地址与 Quick Tunnel 域名；移除 SDK 默认 100 KiB JSON 限制覆盖，使 10 MiB 请求体真正生效。
- **文件系统与文本编辑**：修复 `root://<name>/<path>` 解析、多字节 UTF-8 / BOM 分页与 `maxBytes` 钳制、CRLF 多行编辑与 `$&`/`$$` 替换误展开、`fs_copy`/`fs_move` 同路径/父子目录防自删、文件覆盖保留权限及无目标时拒绝 `expectedSha256`。
- **搜索、Shell 与审计**：修复 `search_start(type: "files")` 返回 0 条结果、串行写入队列与分页截断；修复 `ShellManager` 大输出分页、`spawn` 失败配额泄漏及后台 `hardTimeoutMs`；修复 Cloudflare Access 无尾斜杠 `iss` 兼容、Windows `.cmd`/`.bat` 元字符转义、`config validate` 完整干跑校验及 `AuditLogger` 长文本 ReDoS。
- **治理与工程质量**：新增唯一作者校验 `check:author`、`AGENTS.md` 与 `docs/AGENT_CONTEXT.md`，并修复 `test/shellManager.test.ts` 测试孤儿进程泄漏。

### 升级与迁移说明

- **Gemini 网页版 Cloud MCP（`client_credentials`）**：无需修改配置，重启服务即可平滑升级。
- **浏览器 OAuth 授权码流程**：如依赖公开动态注册，需显式设置 `auth.oauth.allowDynamicRegistration: true`；批准授权时需输入本机服务端终端打印的一次性确认码，或配置 `auth.oauth.consentSecret`。
- **非 OAuth 模式的 Named Tunnel / 反向代理**：请在配置中补充 `http.allowedHosts: ["mcp.example.com"]`。
- **本机已运行的服务**：构建后请重启 `local-computer-mcp` 进程使新版本生效。

## 1.0.0 - 2026-12-03

第一个稳定版。相对 0.2.0 的变化：

### 新增

- OAuth 2.1 客户端凭证（`client_credentials`）。Gemini 网页版 Cloud MCP 按 `docs/RUNNING.md` 的连接指南实测可用。
- `oauth create-client` 命令生成本地持久化的 Client ID/Secret。
- OAuth Protected Resource Metadata 端点。
- `docs/RUNNING.md` 新增 Gemini Cloud MCP 连接指南（中文、英文）。
- 品牌资产与 README 首屏视觉：首屏介绍图、连接原理图、社交预览图（`docs/images/`）。
- 发布与贡献流程更新：GitHub Release 说明取自 `CHANGELOG.md`，需要展开的版本再在 `docs/RELEASE_NOTES.md` 补充详细说明；本包保持 `private`，从源码安装，不经 npm 发布。

### 修复

- 重新添加 client_credentials 中间件，避免 client secret 泄漏。
- DCR 响应返回 `client_secret`，供 `client_credentials` 使用。
- 设置 `trust proxy`，支持 Cloudflare Tunnel 代理头部。
- OAuth issuer 主机名允许通过 DNS rebinding 验证。
- client store 文件变更时自动吸收新增 client；已有 client 的修改或撤销仍需重启。

### 版本

- `package.json` 与配置默认版本对齐到 `1.0.0`。

## 0.1.0 release candidate

### 功能基线

这个 release candidate 冻结 MVP tool surface，并包含 M7.1 transport/tool authorization。

### 支持的 transports

- 本地 MCP stdio。
- 回环上的本地 Streamable HTTP。
- 用于明确接受风险、短时远程调试的 Cloudflare quick Tunnel。

### 冻结的工具接口

```text
fs_copy
fs_create_directory
fs_delete
fs_edit_blocks
fs_list
fs_move
fs_read_media
fs_read_text
fs_stat
fs_tree
fs_write_file
process_kill
process_list
search_more
search_start
search_stop
shell_kill
shell_list
shell_read
shell_start
shell_write
system_info
```

任何工具新增、移除、参数变化、annotation 变化或 result-shape 变化都是 breaking change，需要新的 minor 或 major version 以及 test-baseline review。

### 平台行为

- Linux/macOS：稳定 shell families 是 `zsh`、`bash` 和 `posix`。
- Windows：稳定 shell families 是 `pwsh`、`powershell` 和 `cmd`。
- Resolver 拒绝非命令 shell，例如 `false`、`true`、`nologin`、`screen`、`tmux`、`git-shell` 和受限的 `rbash`。
- ripgrep 解析顺序是 configured path、PATH，然后是可选的 `@vscode/ripgrep`。
- Shell output 使用 disk-backed spooling，并具有 per-session 和 global caps。
- POSIX 进程终止使用 `SIGTERM`，等待 `killGraceMs`，然后升级为 `SIGKILL`。
- Windows 使用 `taskkill /PID <pid> /T /F` 终止进程树。

## 安全基线

- 本地 stdio 仍是可信 local-owner transport。
- 回环 HTTP 使用可信本地 subject；远程 HTTP 和 quick Tunnel 需要 bearer 或 Cloudflare Access authentication。
- HTTP bearer tokens 支持内联 subjects 或单独的 JSON token file。
- Cloudflare Access JWTs 验证 signature、issuer、audience 和 configured identity mapping。
- Subjects 具有 scopes 和可选的 configured-root 子集。
- 按 subject 的活跃 shell/search quotas 防止一个 subject 耗尽 global session pool。
- Shell/search sessions 按 subject 隔离；rate limits 在执行前强制。Shell command policy 在 `shell_start` 时评估，不评估后续的 `shell_write` stdin。
- 可选 command approval 将每次 `shell_start` 调用绑定到本地 subject、SHA-256 digest 和 expiry。
- 可选 Docker/Podman sandboxing 只应用于 shell sessions，挂载 configured roots 并保留 `ro`/`rw` modes，默认禁用 networking，应用 CPU/memory/PID limits，并在可用时使用 POSIX host uid/gid。
- 这仍然不是 OS sandbox；commands 继承 server process 的 OS permissions。
- Filesystem/search tools 和禁用沙箱的 shells 继承 server process 的 OS permissions。
- Audit redaction 覆盖常见凭证形态，但无法可靠地 redact 嵌入 command text 中的任意凭证。
- 以允许命令启动的 interactive shells 可以执行未经 policy 审查的 stdin text。

## 已知限制

- 这不是 sandbox。Shell commands 可以使用普通 OS user permissions 访问 configured roots 外的路径。
- 0.1.0 没有 OAuth 2.1 authorization-code flow 或 per-subject OS-user delegation。可选本地 command approval 和 Docker/Podman shell sandboxing 可用。
- 静态 bearer-token rotation 以及 config/token 修改需要重启。
- Cloudflare quick Tunnel 仍会公开可达；subject authentication 和 scopes 是必需的，但只能使用刻意授权的 workspace。
- Allowed roots 是静态的，且仅来自 local-config。MCP Roots 被忽略。
- MCP Resources 未暴露。
- 不支持 PTY/interactive TUI execution。
- 本版本有意拒绝 symlink deletion 和 symlink copy/move。
- 文件编辑只支持 strict UTF-8。
- 本版本的 content search 不会索引 Office/PDF binary containers。
- Windows path checks 是功能护栏；junction/symlink race conditions 仍可能以 server 无法控制的方式由 OS 暴露。
- 非命令 shell 和实验性 shell（例如 fish、nushell、csh、tcsh）不是稳定接口。
- macOS 系统 bash 较旧；除非用户显式配置较新的 bash，脚本不得假设 bash 4+ features。

## Release gate

在宣布 0.1.0 功能完成前，以下命令必须全部通过：

```bash
npm run release:check
```

并且 CI 必须在 Ubuntu、macOS 和 Windows 的 Node.js 22 与 24 上通过。Linux suite 已在本地运行。macOS/Windows 结果依赖 CI remote execution。
