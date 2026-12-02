# local-computer-mcp Release notes

[中文](#中文) | [English](#english)

## 中文

## 1.0.0 - 2026-12-02

第一个稳定版。相对 0.2.0 的变化：

### 新增

- OAuth 2.1 客户端凭证（`client_credentials`）。Gemini 网页版 Cloud MCP 按 `docs/RUNNING.md` 的连接指南实测可用。
- `oauth create-client` 命令生成本地持久化的 Client ID/Secret。
- OAuth Protected Resource Metadata 端点。
- `docs/RUNNING.md` 新增 Gemini Cloud MCP 连接指南（中文、英文）。
- 品牌资产与 README 门面：首屏介绍图、连接原理图、社交预览图（`docs/images/`）。
- 发布与贡献流程更新：GitHub Release 说明改由 `docs/RELEASE_NOTES.md` 提供；本包保持 `private`，从源码安装，不经 npm 发布。

### 修复

- 重新添加 client_credentials 中间件，避免 client secret 泄漏。
- DCR 响应返回 `client_secret`，供 `client_credentials` 使用。
- 设置 `trust proxy`，支持 Cloudflare Tunnel 代理头部。
- OAuth issuer 主机名允许通过 DNS rebinding 验证。
- client store 文件变更时自动重新加载。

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

## English

## 1.0.0 - 2026-12-02

The first stable release. Changes since 0.2.0:

### Added

- OAuth 2.1 client credentials (`client_credentials`). The Gemini web app Cloud MCP flow was verified against the guide in `docs/RUNNING.md`.
- `oauth create-client` command that generates locally persisted Client ID/Secret pairs.
- OAuth Protected Resource Metadata endpoint.
- Gemini Cloud MCP setup guide in `docs/RUNNING.md` (Chinese and English).
- Brand assets and README facade: hero image, architecture diagram, and social preview (`docs/images/`).
- Release and contribution process updates: GitHub Release notes now come from `docs/RELEASE_NOTES.md`; the package stays `private`, installs from source, and is not published to npm.

### Fixed

- Re-added the client_credentials middleware to prevent client secret leakage.
- DCR responses return `client_secret` for `client_credentials`.
- `trust proxy` is set so Cloudflare Tunnel proxy headers work.
- OAuth issuer hostnames can pass DNS rebinding validation.
- The client store reloads automatically when its file changes.

### Version

- `package.json` and the config default version are aligned to `1.0.0`.

## 0.1.0 release candidate

### Functional baseline

This release candidate freezes the MVP tool surface and includes M7.1 transport/tool authorization.

### Supported transports

- Local MCP stdio.
- Local Streamable HTTP at loopback.
- Cloudflare quick Tunnel for explicitly accepted, short-lived remote debugging.

### Frozen tool surface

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

Any tool addition, removal, argument change, annotation change, or result-shape change is a breaking change and requires a new minor or major version plus test-baseline review.

### Platform behavior

- Linux/macOS: stable shell families are `zsh`, `bash`, and `posix`.
- Windows: stable shell families are `pwsh`, `powershell`, and `cmd`.
- The resolver rejects non-command shells such as `false`, `true`, `nologin`, `screen`, `tmux`, `git-shell`, and restricted `rbash`.
- ripgrep resolution order is configured path, PATH, then optional `@vscode/ripgrep`.
- Shell output uses disk-backed spooling with per-session and global caps.
- POSIX process termination uses `SIGTERM`, waits `killGraceMs`, then escalates to `SIGKILL`.
- Windows terminates process trees with `taskkill /PID <pid> /T /F`.

## Security baseline

- Local stdio remains the trusted local-owner transport.
- Loopback HTTP uses the trusted local subject; remote HTTP and quick Tunnel require bearer or Cloudflare Access authentication.
- HTTP bearer tokens support inline subjects or a separate JSON token file.
- Cloudflare Access JWTs verify signature, issuer, audience, and configured identity mapping.
- Subjects have scopes and optional configured-root subsets.
- Per-subject active shell/search quotas prevent one subject from consuming the global session pool.
- Shell/search sessions are isolated by subject; rate limits are enforced before execution. Shell command policy is evaluated at `shell_start`, not for later `shell_write` stdin.
- Optional command approval binds each `shell_start` invocation to a local subject, SHA-256 digest, and expiry.
- Optional Docker/Podman sandboxing applies to shell sessions only, with configured root mounts preserving `ro`/`rw` modes, networking disabled by default, CPU/memory/PID limits, and POSIX host uid/gid when available.
- This is still not an OS sandbox; commands inherit the server process's OS permissions.
- Filesystem/search tools and disabled-sandbox shells inherit the server process's OS permissions.
- Audit redaction covers common credential shapes but cannot reliably redact arbitrary credentials embedded in command text.
- Interactive shells started with a permitted command can execute policy-unreviewed stdin text.

## Known limitations

- This is not a sandbox. Shell commands can access paths outside configured roots using normal OS user permissions.
- There is no OAuth 2.1 authorization-code flow or per-subject OS-user delegation in 0.1.0. Optional local command approval and Docker/Podman shell sandboxing are available.
- Static bearer-token rotation and config/token changes require restart.
- Cloudflare quick Tunnel remains publicly reachable; subject authentication and scopes are required, but use only a deliberately granted workspace.
- Allowed roots are static and local-config only. MCP Roots are ignored.
- MCP Resources are not exposed.
- PTY/interactive TUI execution is not supported.
- Symlink deletion and symlink copy/move are intentionally rejected in this release.
- File edits support strict UTF-8 only.
- Content search does not index Office/PDF binary containers in this release.
- Windows path checks are functional guardrails; the OS can still expose junction/symlink race conditions outside the server's control.
- Non-command shells and experimental shells such as fish, nushell, csh, and tcsh are not stable interfaces.
- macOS system bash is old; scripts must not assume bash 4+ features unless the user configures a newer bash explicitly.

## Release gate

Before declaring 0.1.0 functional-complete, all of these must pass:

```bash
npm run release:check
```

and CI must pass on Ubuntu, macOS, and Windows with Node.js 22 and 24. The Linux suite was run locally. macOS/Windows results depend on CI remote execution.
