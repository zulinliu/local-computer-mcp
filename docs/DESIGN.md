# Local Computer MCP Design Baseline

[中文](#中文) | [English](#english)

## 中文

本文记录 `local-computer-mcp` 经过评审的设计基线。安全加固被有意安排到功能基线完成并通过测试之后，其中包含 Cloudflare Tunnel 远程调试。防止意外暴露的安全门控属于功能设计的一部分。

## 产品边界

- 单用户/单团队本地执行 server。
- 跨平台：Linux、macOS、Windows。
- MVP 不包含多租户、SaaS control plane 或远程身份模型。
- 文件、搜索、shell、进程和 diagnostics 工具通过 MCP tools 暴露。
- 本地配置是 allowed roots 的唯一来源。
- server 必须在一次性 workspace 中保持可用，同时对有风险的远程暴露保持明确。

## 运行时与协议

- 支持 Node.js 22+。
- Node.js 24 LTS 是默认 development/build/CI target。
- TypeScript ESM。
- Model Context Protocol TypeScript SDK。
- 本地普通客户端使用 stdio。
- 本地/远程调试使用 Streamable HTTP。
- MVP 没有 legacy SSE fallback。
- 不读取 MCP Roots。
- MVP 不暴露 MCP Resources。

## 配置

默认路径：

- Linux/macOS：`~/.config/local-computer-mcp/config.jsonc`
- Windows：`%APPDATA%\local-computer-mcp\config.jsonc`

配置是 JSONC，支持注释。配置中的相对路径相对于 config 文件所在目录解析。Root names 必须唯一。Roots 必须是绝对路径，或可从 `~` 展开。重叠 roots 使用最严格者生效的语义。

server 不支持 hot reload。修改配置后，请重启 server 并运行 `doctor`。

## Allowed roots

每个 root 的结构为：

```jsonc
{ "name": "work", "path": "~/work", "mode": "rw" }
```

路径检查：

1. 拒绝 NUL 和无效的平台路径构造。
2. 展开 `~/`。
3. 相对路径以 config 目录解析。
4. 检查词法包含关系。
5. 对已存在路径使用 `realpath` 解析。
6. 对不存在路径，通过最近的已存在父路径解析。
7. 拒绝解析后落在 allowed roots 外的 symlinks。
8. 拒绝写入只读 roots。

Windows 还拒绝：

- NTFS alternate data streams（`file.txt:stream`）。
- 保留设备名（`CON`、`PRN`、`AUX`、`NUL`、`COM1` 等）。
- 以点或空格结尾的路径组件。
- 不明确的 drive-letter casing，除非解析后的 real path 位于 configured root 内。
- 未明确配置的可疑 UNC/device 形式。

这些检查是功能护栏，不是沙箱。除非后续添加 OS 级 sandbox executor，否则 shell 命令仍可访问 allowed roots 外的路径。

## 工具

### 文件系统

```text
fs_list
fs_tree
fs_stat
fs_read_text
fs_read_media
fs_write_file
fs_create_directory
fs_delete
fs_edit_blocks
fs_copy
fs_move
```

语义：

- 文本工具使用 strict UTF-8。
- 保留 UTF-8 BOM。
- 使用 byte cursors；不会拆分 multi-byte sequences。
- 拒绝 FIFO/socket/device files。
- 写入使用同目录临时文件和 atomic rename。
- edit 要求 `oldText` 唯一；可选输出 unified diff。
- copy/move 默认不覆盖。
- MVP 拒绝 symlink sources/targets。
- 跨 filesystem move 回退为 copy + rename。
- delete 默认针对文件或空目录；递归删除需要 `recursive: true`。
- 只读 roots 拒绝具有修改效果的文件工具。

Windows 特有路径构造会在使用前被拒绝。文件系统护栏不约束 shell 命令内部可访问的内容。

### 搜索

```text
search_start
search_more
search_stop
```

Search 使用 ripgrep。它支持：

- 文件搜索和内容搜索。
- include/exclude globs。
- literal 或 regex mode。
- case sensitivity 控制。
- 包含 hidden files。
- gitignore handling 控制。
- session pagination。
- timeout、concurrency、result-count 和 disk-spool 限制。
- partial、skipped、timeout 和 completion 状态。

Resolver 顺序：

1. 已配置的 `search.ripgrepPath`
2. PATH 中的 `rg`
3. 已安装时的 package-provided ripgrep fallback

### Shell

```text
shell_start
shell_read
shell_write
shell_kill
shell_list
```

MVP 使用 pipes，而不是 PTY。优先使用 `argv` mode，因为它不调用 shell parser。显式 `shell` mode 支持 pipes 和 compound commands。

Shell 选择顺序：

1. per-call family/executable
2. 已配置的 default family/executable
3. 属于稳定 family 的 `$SHELL` / account default shell
4. 平台 fallback list

稳定的 Unix families：

```text
zsh
bash
posix
```

稳定的 Windows families：

```text
pwsh
powershell
cmd
``+
`fish`、`nushell`、`csh` 和 `tcsh` 不是稳定的 MVP 接口。

默认 Unix 选择：

- 如果 `$SHELL` 或 account default shell 是稳定 shell，则选择它。
- macOS fallback：`/bin/zsh`、`/bin/bash`、`/bin/sh`。
- Linux fallback：`/bin/bash`、`/bin/zsh`、`/bin/sh`。

默认 Windows 选择：

1. `pwsh.exe`
2. `powershell.exe`
3. `cmd.exe`

默认调用不加载 profile：

```text
bash: bash --noprofile --norc -c <command>
zsh:  zsh -f -c <command>
posix: sh -c <command>
pwsh: pwsh -NoProfile -NonInteractive -Command <command>
cmd:  cmd.exe /d /s /c <command>
```

`cwd` 必须解析到 allowed root 内。Shell 命令本身不做路径沙箱限制。

Environment variables 使用平台 whitelist 加显式 additions。Windows 会以大小写不敏感方式规范化 environment keys。

输出存储在 disk-backed spool files 中，而不是完全保存在内存里。每个 session 有 byte cap，global spool 也有独立 cap。Session IDs 是不透明 UUID，绝不会把 PID 当作标识符暴露。已完成进程的元数据单独保留，并具有有界历史。

POSIX 进程终止使用 detached process groups、`SIGTERM`、grace period 和 `SIGKILL`。Windows 使用 `taskkill /PID <pid> /T /F`。Kill failures 会准确返回。

### 进程与诊断

```text
system_info
process_list
process_kill
```

`system_info` 返回 platform、runtime、resolved shell、account shell、available shells、roots、ripgrep、cloudflared、transport 和 risk state。

`process_list` 在 Unix 上使用 `ps`，在 Windows 上使用 `tasklist`。`process_kill` 默认只终止 server-owned sessions；任意 PID kill 需要显式配置。

## 资源限制

默认值：

```text
shell.callWaitTimeoutMs        50s
shell.hardTimeoutMs            15m
shell.maxHardTimeoutMs         2h
shell.outputCallLimitBytes     512 KiB
shell.outputRetentionBytes     50 MiB
shell.readDefaultLines         1000
shell.maxActiveSessions        16
shell.maxCompletedHistory      100
shell.globalSpoolBytes         1 GiB

fs.readResponseLimitBytes      1 MiB
fs.readMaxFileSizeBytes        100 MiB
fs.writeRequestLimitBytes      5 MiB

search.defaultMaxResults       500
search.maxResultsPerPage       5000
search.timeoutMs               120s
search.maxTimeoutMs            15m
```

所有限制都可通过配置覆盖。

## Result format

每个工具都返回 MCP `structuredContent` 和 JSON text fallback：

```json
{
  "ok": true,
  "data": {},
  "warnings": [],
  "truncated": false,
  "nextCursor": null,
  "sessionId": null,
  "error": null
}
```

Tool annotations 声明 read-only、destructive 和 open-world 提示。

## Audit

Audit logs 是 config state directory 下的 JSONL。默认限制为每个文件 10 MiB，保留五个文件。日志包含 transport、subject、tool、args、decision、duration、result summary 和 session id。不记录完整文件主体或完整 stdout/stderr。Redaction 覆盖常见 bearer/JWT、AWS、Google API、Slack、URL-userinfo、API-token、private-key 和 password-key 形态；它无法可靠地 redact 嵌入 command text 中的任意凭证。

Audit 是调试基础设施，不是身份认证或授权边界。

## 远程暴露

普通模式只 bind 到 loopback。

Quick Tunnel 的调用方式为：

```bash
cloudflared tunnel --url http://127.0.0.1:<port>
```

server 从 `cloudflared` 输出中解析临时 `trycloudflare.com` URL。Quick Tunnel 要求 MCP 身份认证。

Quick Tunnel risk mode 需要：

```text
--allow-public-insecure-tunnel
--risk-accepted-by <name>
```

任何非回环 HTTP bind 也需要该门控。server 无法自动识别 Named Tunnel；因此文档将用户管理的 named Tunnel 流量视为远程暴露。

当前门控只在 CLI 中。接受风险后，配置条目会记录诊断信息，但仅凭配置绝不会启用公开暴露。远程暴露还要求 bearer 或 Cloudflare Access 身份认证。

`cloudflared` 不会被自动下载。server 或 tunnel 退出时，相关 child processes 会被清理。

## 安全架构（M7 进行中）

安全现在有两个显式层：

1. Transport authentication。MCP HTTP requests 在 initialization 或复用既有 session 前完成认证。`none` 只限本地；remote HTTP/Tunnel 要求 bearer 或 Cloudflare Access。既有 Streamable HTTP sessions 固定到经过认证的 subject id。
2. Tool authorization。共享的 `SecurityPolicy` 在工具执行前检查 tool scope、subject root subset、按 subject/tool 的 fixed-window rate limit 和 command policy。Shell/search sessions 记录 subject owner，manager APIs 在 read/write/list/stop/kill 操作时强制 owner identity。

Subjects 是 server 配置的身份，不是 OS users。Stdio 是可信 local owner，因为它已经继承 launcher 的 OS identity。HTTP bearer identities 可以只映射 roots 和 tool scopes 的子集。Cloudflare Access JWT signature、issuer、audience 和 configured identity mapping 使用 provider JWKS 验证。

按 subject 的配额限制活跃 shell/search sessions，并叠加在 global manager limits 之上。这防止一个认证身份耗尽整个 session pool。Filesystem/search tools 和非沙箱 shells 仍以 server process OS identity 运行；container sandboxing 会映射 server 的 primary POSIX uid/gid，但不按 HTTP subject 委托不同 OS user。

Command policy 是在 shell/search session 启动时评估的应用层护栏。它不解析之后通过 `shell_write` 写入的 stdin；因此 interactive shells 可以执行未经过 policy 的 stdin text。可选 command approval 和 container sandboxing 能缩小该风险，但在沙箱禁用时，shell commands 仍继承 server process 的 OS permissions。

`commandApproval.enabled` 为每次 `shell_start` 调用增加 local-operator approval gate。Approval records 只暴露 SHA-256 digest，并在本地 JSON 文件中绑定 subject id、command/argv 边界、cwd、env 和 wall-clock expiry。重放 digest 无法批准不同调用，直接编辑文件无需重启即可生效。它仍只审查 session startup，不审查后续 stdin。

可选 shell sandboxing 只让 `shell_start` 运行在 Docker/Podman 中。它把 subject 可见的 roots 挂载到 configured absolute paths，保留 root modes，固定 container working directory，默认使用非默认 network，应用 CPU/memory/PID limits，并在可用时使用 POSIX host uid/gid。Search 和 filesystem tools 继续在 server process 中执行；因此 sandboxing 缩小 shell 暴露面，但不会隔离所有工具。

## Hardening roadmap

剩余加固工作包括：

- OAuth 2.1 authorization-code support。
- 在可行处实现 per-subject OS-user delegation。
- 对嵌入 command text 的任意凭证提供更强的 redaction。
- 更丰富的远程专用 read-only 或 limited profiles。

## English

This document records the reviewed design for `local-computer-mcp`. Security hardening is deliberately postponed until the functional baseline is complete and tested, including Cloudflare Tunnel remote debugging. Safety gates that prevent accidental exposure are part of the functional design.

## Product boundary

- Single-user / single-team local execution server.
- Cross-platform: Linux, macOS, Windows.
- No multi-tenancy, SaaS control plane, or remote identity model in MVP.
- File, search, shell, process, and diagnostics tools are exposed through MCP tools.
- Local configuration is the only source of allowed roots.
- The server must remain useful in a disposable workspace while remaining explicit about risky remote exposure.

## Runtime and protocol

- Node.js 22+ is supported.
- Node.js 24 LTS is the default development/build/CI target.
- TypeScript ESM.
- Model Context Protocol TypeScript SDK.
- stdio for normal local clients.
- Streamable HTTP for local/remote debugging.
- No legacy SSE fallback in MVP.
- MCP Roots are not read.
- MCP Resources are not exposed in MVP.

## Configuration

Default paths:

- Linux/macOS: `~/.config/local-computer-mcp/config.jsonc`
- Windows: `%APPDATA%\local-computer-mcp\config.jsonc`

Configuration is JSONC and supports comments. Relative paths in config resolve against the directory containing the config file. Root names are unique. Roots must be absolute or expandable from `~`. Overlapping roots use most-restrictive-wins semantics.

The server does not support hot reload. Modify config, restart the server, and run `doctor`.

## Allowed roots

Each root has:

```jsonc
{ "name": "work", "path": "~/work", "mode": "rw" }
```

Path checks:

1. Reject NUL and invalid platform path constructs.
2. Expand `~/`.
3. Resolve relative paths against config directory.
4. Check lexical containment.
5. Resolve existing paths with `realpath`.
6. Resolve nonexistent paths through their nearest existing parent.
7. Reject symlinks that resolve outside allowed roots.
8. Reject writes to read-only roots.

Windows additionally rejects:

- NTFS alternate data streams (`file.txt:stream`).
- Reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`, etc.).
- Path components ending with a dot or space.
- Ambiguous drive-letter casing unless the resolved real path is inside a configured root.
- Suspicious UNC/device forms not explicitly configured.

These checks are functional guardrails, not a sandbox. Shell commands can still access paths outside allowed roots unless a later OS-level sandbox executor is added.

## Tools

### Filesystem

```text
fs_list
fs_tree
fs_stat
fs_read_text
fs_read_media
fs_write_file
fs_create_directory
fs_delete
fs_edit_blocks
fs_copy
fs_move
```

Semantics:

- strict UTF-8 for text tools.
- preserve UTF-8 BOM.
- byte cursors; multi-byte sequences are not split.
- reject FIFO/socket/device files.
- write with same-directory temp file plus atomic rename.
- edit requires unique `oldText`; optional unified diff.
- copy/move default to no overwrite.
- symlink sources/targets are rejected in MVP.
- cross-filesystem move falls back to copy + rename.
- delete defaults to file or empty directory; recursive delete requires `recursive: true`.
- read-only roots reject mutating file tools.

Windows-specific path constructs are rejected before use. Filesystem guardrails do not constrain what a shell command can access internally.

### Search

```text
search_start
search_more
search_stop
```

Search uses ripgrep. It supports:

- file search and content search.
- include/exclude globs.
- literal or regex mode.
- case sensitivity control.
- hidden-file inclusion.
- gitignore handling control.
- session pagination.
- timeout, concurrency, result-count, and disk-spool limits.
- partial, skipped, timeout, and completion status.

Resolver order:

1. configured `search.ripgrepPath`
2. `rg` from PATH
3. package-provided ripgrep fallback, if installed

### Shell

```text
shell_start
shell_read
shell_write
shell_kill
shell_list
```

MVP uses pipes, not PTY. `argv` mode is preferred because it does not invoke a shell parser. Explicit `shell` mode supports pipes and compound commands.

Shell selection:

1. per-call family/executable
2. configured default family/executable
3. `$SHELL` / account default shell if it belongs to a stable family
4. platform fallback list

Stable Unix families:

```text
zsh
bash
posix
```

Stable Windows families:

```text
pwsh
powershell
cmd
```

`fish`, `nushell`, `csh`, and `tcsh` are not stable MVP interfaces.

Default Unix selection:

- If `$SHELL` or the account default shell is a stable shell, select it.
- macOS fallback: `/bin/zsh`, `/bin/bash`, `/bin/sh`.
- Linux fallback: `/bin/bash`, `/bin/zsh`, `/bin/sh`.

Default Windows selection:

1. `pwsh.exe`
2. `powershell.exe`
3. `cmd.exe`

Default invocation is non-profile:

```text
bash: bash --noprofile --norc -c <command>
zsh:  zsh -f -c <command>
posix: sh -c <command>
pwsh: pwsh -NoProfile -NonInteractive -Command <command>
cmd:  cmd.exe /d /s /c <command>
```

`cwd` must resolve inside an allowed root. Shell commands themselves are not path-sandboxed.

Environment variables use a platform whitelist plus explicit additions. Windows canonicalizes environment keys case-insensitively.

Output is stored in disk-backed spool files, not entirely in memory. Each session has a byte cap, and the global spool has its own cap. Session IDs are opaque UUIDs and never expose PIDs as identifiers. Completed process metadata is retained separately with bounded history.

POSIX process termination uses detached process groups, `SIGTERM`, a grace period, and `SIGKILL`. Windows uses `taskkill /PID <pid> /T /F`. Kill failures are returned accurately.

### Process and diagnostics

```text
system_info
process_list
process_kill
```

`system_info` returns platform, runtime, resolved shell, account shell, available shells, roots, ripgrep, cloudflared, transport, and risk state.

`process_list` uses `ps` on Unix and `tasklist` on Windows. `process_kill` defaults to server-owned sessions only; arbitrary PID kill requires explicit config.

## Resource limits

Defaults:

```text
shell.callWaitTimeoutMs        50s
shell.hardTimeoutMs            15m
shell.maxHardTimeoutMs         2h
shell.outputCallLimitBytes     512 KiB
shell.outputRetentionBytes     50 MiB
shell.readDefaultLines         1000
shell.maxActiveSessions        16
shell.maxCompletedHistory      100
shell.globalSpoolBytes         1 GiB

fs.readResponseLimitBytes      1 MiB
fs.readMaxFileSizeBytes        100 MiB
fs.writeRequestLimitBytes      5 MiB

search.defaultMaxResults       500
search.maxResultsPerPage       5000
search.timeoutMs               120s
search.maxTimeoutMs            15m
```

All limits are config-overridable.

## Result format

Every tool returns MCP `structuredContent` and a JSON text fallback:

```json
{
  "ok": true,
  "data": {},
  "warnings": [],
  "truncated": false,
  "nextCursor": null,
  "sessionId": null,
  "error": null
}
```

Tool annotations declare read-only, destructive, and open-world hints.

## Audit

Audit logs are JSONL under the config state directory. Default limits are 10 MiB per file and five retained files. Logs include transport, subject, tool, args, decision, duration, result summary, and session id. Full file bodies and full stdout/stderr are not logged. Redaction covers common bearer/JWT, AWS, Google API, Slack, URL-userinfo, API-token, private-key, and password-key shapes; it cannot reliably redact arbitrary credentials embedded in command text.

Audit is debugging infrastructure, not an authentication or authorization boundary.

## Remote exposure

Normal modes bind only to loopback.

Quick Tunnel is invoked as:

```bash
cloudflared tunnel --url http://127.0.0.1:<port>
```

The server parses the ephemeral `trycloudflare.com` URL from `cloudflared` output. Quick Tunnel requires MCP authentication.

Quick Tunnel risk mode requires:

```text
--allow-public-insecure-tunnel
--risk-accepted-by <name>
```

Any non-loopback HTTP bind also requires this gate. Named Tunnel cannot be automatically identified by the server; documentation therefore treats user-managed named Tunnel traffic as remote exposure.

The current gate is CLI-only. A config entry records diagnostics after acceptance, but config alone never enables public exposure. Remote exposure additionally requires bearer or Cloudflare Access authentication.

`cloudflared` is not downloaded automatically. When server or tunnel exits, associated child processes are cleaned up.

## Security architecture (M7 in progress)

Security now has two explicit layers:

1. Transport authentication. MCP HTTP requests authenticate before initialization or use of an existing session. `none` is local-only; remote HTTP/Tunnel requires bearer or Cloudflare Access. Existing Streamable HTTP sessions are pinned to the authenticated subject id.
2. Tool authorization. A shared `SecurityPolicy` checks tool scope, subject root subset, per-subject/tool fixed-window rate limit, and command policy before tool execution. Shell/search sessions record the subject owner, and manager APIs enforce owner identity for read/write/list/stop/kill operations.

Subjects are server-configured identities, not operating-system users. Stdio is the trusted local owner because it already inherits the launcher's OS identity. HTTP bearer identities may be scoped to a subset of roots and tool scopes. Cloudflare Access JWT signature, issuer, audience, and configured identity mapping are verified with the provider JWKS.

Per-subject quotas cap active shell and search sessions in addition to global manager limits. This prevents one authenticated identity from consuming the entire session pool. Filesystem/search tools and non-sandbox shells continue to run with the server process OS identity; container sandboxing maps the server's primary POSIX uid/gid, but does not perform per-HTTP-subject OS-user delegation.

The command policy is an application-level guardrail evaluated when a shell/search session is started. It does not parse subsequent stdin written through `shell_write`; interactive shells can therefore execute stdin text that was not passed through policy. Optional command approval and container sandboxing narrow this risk, but shell commands still inherit the server process's OS permissions when sandboxing is disabled.

`commandApproval.enabled` adds a local-operator approval gate for every `shell_start` invocation. Approval records expose only a SHA-256 digest and bind subject id, command/argv boundaries, cwd, env, and wall-clock expiry in a local JSON file. Replaying the digest cannot approve a different invocation, and file edits take effect without restart. It still reviews only session startup, not subsequent stdin.

Optional shell sandboxing runs only `shell_start` inside Docker/Podman. It mounts subject-visible roots at their configured absolute paths while preserving root modes, pins the container working directory, defaults to a non-default network, applies CPU/memory/PID limits, and uses a POSIX host uid/gid where available. Search and filesystem tools continue to execute in the server process; sandboxing therefore narrows shell exposure but does not isolate every tool.

## Hardening roadmap

Remaining hardening work is:

- OAuth 2.1 authorization-code support.
- per-subject OS-user delegation where practical.
- stronger redaction for arbitrary credentials embedded in command text.
- richer remote-specific read-only or limited profiles.
