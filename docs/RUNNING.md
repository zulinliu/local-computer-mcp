# Running local-computer-mcp

[中文](#中文) | [English](#english)

## 中文

## 构建与诊断

```bash
npm install
npm run build
node dist/cli.js doctor
node dist/cli.js config validate
```

`doctor` 报告 account shell、resolved shell、available shells、ripgrep、allowed roots、storage permissions 和 `cloudflared`。

## 本地 MCP clients

本地客户端使用 stdio：

```bash
node /absolute/path/to/dist/cli.js stdio --config /absolute/path/to/config.jsonc
```

只在必要时使用 Streamable HTTP：

```bash
node dist/cli.js serve --host 127.0.0.1 --port 8787
```

Endpoint 是 `http://127.0.0.1:8787/mcp`。回环 bind 不需要 risk gate。

## 远程调试

请单独安装 `cloudflared`。server 绝不会下载它。Quick Tunnel 现在要求已认证的 auth mode，并会创建公开可达的 URL：

```bash
node dist/cli.js tunnel --quick --port 8787 \
  --allow-public-insecure-tunnel \
  --risk-accepted-by "short-lived-debug-user"
```

启动前将 `auth.mode` 设置为 `bearer` 或 `cloudflare-access`。Bearer token 客户端发送：

```text
Authorization: Bearer <token>
```

Cloudflare Access clients 将 JWT 放在 `CF-Access-Jwt-Assertion` 中；server 也接受它作为 bearer value。只针对刻意授予该 subject 的 roots 运行。使用 `Ctrl+C` 停止。

非回环 HTTP bind 也需要同样的两个 risk flags：

```bash
node dist/cli.js serve --host 0.0.0.0 --port 8787 \
  --allow-public-insecure-tunnel \
  --risk-accepted-by "short-lived-debug-user"
```

bind/Tunnel risk gate 和 authenticated subject model 都是必需的。它们不能替代 OS-level sandbox。

## Named Tunnel

Named Tunnels 由你的 Cloudflare account 和 `cloudflared` 管理；这个 server 不创建 DNS records，也不读取 Cloudflare credentials。

先认证一次：

```bash
cloudflared tunnel login
cloudflared tunnel create local-computer-mcp
cloudflared tunnel route dns local-computer-mcp mcp.example.com
```

创建本地 ingress file：

```yaml
tunnel: <tunnel-id>
credentials-file: /absolute/path/to/<tunnel-id>.json
protocol: http2
ingress:
  - hostname: mcp.example.com
    service: http://127.0.0.1:8787
  - service: http_status:404
```

分别启动认证后的 MCP server 和 tunnel：

```bash
node dist/cli.js serve --host 127.0.0.1 --port 8787
cloudflared --protocol http2 tunnel --config /absolute/path/to/ingress.yml run local-computer-mcp
```

请保持 tunnel credentials 和 bearer token files 私密。调试时优先使用一次性 tunnel 和 token；测试后删除 tunnel。

## 平台说明

### Linux

- Resolver 遵循 `$SHELL` 和 `/etc/passwd`，然后 fallback 到 `bash`、`zsh` 和 `posix`。
- `/bin/sh` 可能是 dash；它被归类为 `posix`，而不是 bash。

### macOS

- 现代系统的预期默认 shell 是 zsh。
- Resolver 支持 zsh、legacy bash 和 POSIX shells。
- 避免假设 bash 4+ features；系统 bash 被有意视为独立的 compatibility surface。

### Windows

- 默认 shell 顺序是 `pwsh.exe`、`powershell.exe`，然后是 `%ComSpec%`。
- `cmd`、Windows PowerShell 和 `pwsh` 使用专用 spawn wrappers。
- `argv` 使用 `PATH` 和 `PATHEXT` 解析 executable；`.cmd` 和 `.bat` launchers 通过受控的 `cmd.exe /d /s /c` wrapper 启动。
- Windows environment variables 以大小写不敏感方式复制，并保留 `SystemRoot`、`PATHEXT`、`ProgramData` 及相关变量。

## Shell sessions

Sessions 保存在内存中，而 stdout/stderr events 追加到 disk-backed spool files。Session IDs 是 UUIDs。PIDs 仅作为 metadata。

列出：

```text
shell_list
```

启动：

```json
{ "cwd": "root://work", "argv": ["npm", "test"] }
```

读取输出：

```json
{ "sessionId": "<uuid>", "cursor": "0" }
```

写入 stdin：

```json
{ "sessionId": "<uuid>", "input": "yes" }
```

终止：

```json
{ "sessionId": "<uuid>" }
```

POSIX 终止会向 detached process group 发送 `SIGTERM`，等待 `shell.killGraceMs`，然后发送 `SIGKILL`。Windows 使用 `taskkill /PID <pid> /T /F` 终止进程树。

## English

## Build and diagnose

```bash
npm install
npm run build
node dist/cli.js doctor
node dist/cli.js config validate
```

`doctor` reports the account shell, resolved shell, available shells, ripgrep, allowed roots, storage permissions, and `cloudflared`.

## Local MCP clients

Use stdio for local clients:

```bash
node /absolute/path/to/dist/cli.js stdio --config /absolute/path/to/config.jsonc
```

Use Streamable HTTP only when necessary:

```bash
node dist/cli.js serve --host 127.0.0.1 --port 8787
```

The endpoint is `http://127.0.0.1:8787/mcp`. Loopback binds do not require a risk gate.

## Remote debugging

Install `cloudflared` separately. The server never downloads it. Quick Tunnel now requires an authenticated auth mode and creates a publicly reachable URL:

```bash
node dist/cli.js tunnel --quick --port 8787 \
  --allow-public-insecure-tunnel \
  --risk-accepted-by "short-lived-debug-user"
```

Set `auth.mode` to `bearer` or `cloudflare-access` before starting. A bearer token client sends:

```text
Authorization: Bearer <token>
```

Cloudflare Access clients send the JWT in `CF-Access-Jwt-Assertion`; the server also accepts it as a bearer value. Only run against roots intentionally granted to the subject. Stop with `Ctrl+C`.

A non-loopback HTTP bind also needs the same two risk flags:

```bash
node dist/cli.js serve --host 0.0.0.0 --port 8787 \
  --allow-public-insecure-tunnel \
  --risk-accepted-by "short-lived-debug-user"
```

The bind/Tunnel risk gate and authenticated subject model are both required. They do not replace an OS-level sandbox.

## Named Tunnel

Named Tunnels are managed with your Cloudflare account and `cloudflared`; this server does not create DNS records or read Cloudflare credentials.

Authenticate once:

```bash
cloudflared tunnel login
cloudflared tunnel create local-computer-mcp
cloudflared tunnel route dns local-computer-mcp mcp.example.com
```

Create a local ingress file:

```yaml
tunnel: <tunnel-id>
credentials-file: /absolute/path/to/<tunnel-id>.json
protocol: http2
ingress:
  - hostname: mcp.example.com
    service: http://127.0.0.1:8787
  - service: http_status:404
```

Start the authenticated MCP server and tunnel separately:

```bash
node dist/cli.js serve --host 127.0.0.1 --port 8787
cloudflared --protocol http2 tunnel --config /absolute/path/to/ingress.yml run local-computer-mcp
```

Keep the tunnel credentials and bearer token files private. Prefer a one-off tunnel and token for debugging; delete the tunnel after testing.

## Platform notes

### Linux

- The resolver honors `$SHELL` and `/etc/passwd`, then falls back to `bash`, `zsh`, and `posix`.
- `/bin/sh` may be dash; it is classified as `posix`, not bash.

### macOS

- zsh is the expected default on modern systems.
- The resolver supports zsh, legacy bash, and POSIX shells.
- Avoid assuming bash 4+ features; system bash is intentionally treated as a separate compatibility surface.

### Windows

- The default shell order is `pwsh.exe`, `powershell.exe`, then `%ComSpec%`.
- `cmd`, Windows PowerShell, and `pwsh` use dedicated spawn wrappers.
- `argv` resolves executables using `PATH` and `PATHEXT`; `.cmd` and `.bat` launchers run through a controlled `cmd.exe /d /s /c` wrapper.
- Windows environment variables are copied case-insensitively, and `SystemRoot`, `PATHEXT`, `ProgramData`, and related variables are retained.

## Shell sessions

Sessions are stored in memory, while stdout/stderr events are appended to disk-backed spool files. Session IDs are UUIDs. PIDs are metadata only.

List:

```text
shell_list
```

Start:

```json
{ "cwd": "root://work", "argv": ["npm", "test"] }
```

Read output:

```json
{ "sessionId": "<uuid>", "cursor": "0" }
```

Write stdin:

```json
{ "sessionId": "<uuid>", "input": "yes" }
```

Terminate:

```json
{ "sessionId": "<uuid>" }
```

POSIX termination sends `SIGTERM` to the detached process group, waits `shell.killGraceMs`, and then sends `SIGKILL`. Windows terminates the tree with `taskkill /PID <pid> /T /F`.
