# Running local-computer-mcp

[中文](#中文) | [English](#english)

## 中文

## 构建与诊断

```bash
npm ci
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

请单独安装 `cloudflared`。server 绝不会下载它。Quick Tunnel 要求已认证的 auth mode（`bearer`、`cloudflare-access` 或 `oauth`），并会创建公开可达的 URL：

```bash
node dist/cli.js tunnel --quick --port 8787 \
  --allow-public-insecure-tunnel \
  --risk-accepted-by "short-lived-debug-user"
```

启动前将 `auth.mode` 设置为 `bearer`、`cloudflare-access` 或 `oauth`。Bearer token 客户端发送：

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
npm ci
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

Install `cloudflared` separately. The server never downloads it. Quick Tunnel requires an authenticated auth mode (`bearer`, `cloudflare-access`, or `oauth`) and creates a publicly reachable URL:

```bash
node dist/cli.js tunnel --quick --port 8787 \
  --allow-public-insecure-tunnel \
  --risk-accepted-by "short-lived-debug-user"
```

Set `auth.mode` to `bearer`, `cloudflare-access`, or `oauth` before starting. A bearer token client sends:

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

## Gemini Cloud MCP 连接指南

Gemini web 客户端的 "Cloud MCP" 功能要求 OAuth 2.1 客户端凭证（Client ID + Client Secret）。以下是已验证可用的完整配置流程。

### 前提条件

1. `auth.mode` 设为 `"oauth"` 且 `auth.oauth.issuerUrl` 指向公网 HTTPS URL（Cloudflare Tunnel 域名）。
2. Server 通过 Cloudflare Tunnel 发布到该域名。
3. Express 设置 `trust proxy`（代码中已处理）。
4. OAuth 元数据与 token 端点通过 tunnel 可达（默认关闭公开 DCR `allowDynamicRegistration: false`，Gemini 使用本机 `oauth create-client` 签发的凭证；如需浏览器授权码流程，需在授权确认页输入本机服务端终端输出的一次性确认码或 `consentSecret`）。

### 步骤 1：生成 OAuth 客户端凭证

```bash
node dist/cli.js oauth create-client --name "Gemini MCP"
```

输出：
```json
{
  "client_id": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
  "client_secret": "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "token_endpoint": "https://mcp.example.com/token",
  "grant_type": "client_credentials"
}
```

### 步骤 2：在 Gemini 中配置

打开 Gemini → 设置 → 关联应用 → 自定义关联应用 → **Cloud MCP** 标签：

| 字段 | 填写内容 |
|------|----------|
| Server URL | `https://mcp.example.com/mcp` |
| OAuth 客户端 ID | 步骤 1 输出的 `client_id` |
| OAuth 客户端密钥 | 步骤 1 输出的 `client_secret` |

点击 **Next** 完成连接。

### 连接流程说明

1. Gemini 使用 Client ID + Secret 向 `/token` 端点发送 `grant_type=client_credentials` 请求。
2. Server 验证凭证（timing-safe 比较），签发短期 access_token（默认 1 小时）。
3. Gemini 使用 `Authorization: Bearer <token>` 调用 `/mcp` 端点。
4. Access token 过期后，Gemini 用已保存的 Client ID 和 Secret 重新请求 `/token`；`client_credentials` 响应没有 refresh token。

### 常见问题

| 症状 | 原因 | 解决 |
|------|------|------|
| "未能自动向此服务器注册" | 未填写 Client ID/Secret，或凭证已失效 | 使用 `oauth create-client` 生成新凭证 |
| 连接超时 | `issuerUrl` 与实际访问域名不匹配 | 检查 `auth.oauth.issuerUrl` 是否为 tunnel 域名 |
| MCP 工具调用 401 | access_token 过期 | 正常现象；Gemini 重新请求 `/token`，再用新 token 调用 |
| DCR 返回 500 | SDK rate limiter 看到代理转发的 `X-Forwarded-For`，但当前进程没有信任代理 | 使用本仓库当前代码；若自行修改 server，保留 `app.set("trust proxy", 1)` |

### 安全注意事项

- `client_secret` 是长期有效的凭证，请妥善保管，不要提交到版本控制。
- 如需撤销凭证，删除 `oauth-clients.json` 中对应的条目并重启 server。
- `client_credentials` 授予的 token 具有 `auth.oauth.defaultScopes` 和 `defaultRoots` 定义的权限范围。

## Gemini Cloud MCP setup guide

The Gemini web client's "Cloud MCP" feature requires OAuth 2.1 client credentials (Client ID + Client Secret). Below is the verified end-to-end setup.

### Prerequisites

1. `auth.mode` set to `"oauth"` with `auth.oauth.issuerUrl` pointing to a public HTTPS URL (Cloudflare Tunnel domain).
2. Server published through Cloudflare Tunnel to that domain.
3. Express `trust proxy` set (already handled in code).
4. OAuth metadata and token endpoints are reachable through the tunnel (public DCR `allowDynamicRegistration` defaults to `false`; Gemini uses credentials minted locally via `oauth create-client`, while browser authorization-code consent requires the one-time approval code printed in the local server terminal or the configured `consentSecret`).

### Step 1: Generate OAuth client credentials

```bash
node dist/cli.js oauth create-client --name "Gemini MCP"
```

### Step 2: Configure in Gemini

| Field | Value |
|-------|-------|
| Server URL | `https://mcp.example.com/mcp` |
| OAuth Client ID | `client_id` from Step 1 |
| OAuth Client Secret | `client_secret` from Step 1 |

Click **Next** to complete.

### Connection flow

1. Gemini sends `grant_type=client_credentials` with Client ID + Secret to `/token`.
2. Server verifies credentials (timing-safe) and issues a short-lived access_token (default 1 hour).
3. Gemini calls `/mcp` with `Authorization: Bearer <token>`.
4. When an access token expires, Gemini requests `/token` again with the saved Client ID and Secret; the `client_credentials` response does not include a refresh token.

### Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| "Failed to auto-register" | Missing/invalid Client ID/Secret | Generate new with `oauth create-client` |
| Connection timeout | `issuerUrl` doesn't match actual domain | Check `auth.oauth.issuerUrl` |
| 401 on tool calls | access_token expired | Expected; Gemini requests `/token` again, then calls with the new token |
| DCR returns 500 | The SDK rate limiter sees a proxied `X-Forwarded-For`, but the process does not trust the proxy | Use the current repository code; if you modify the server, keep `app.set("trust proxy", 1)` |

### Security notes

- `client_secret` is a long-lived credential; do not commit to version control.
- To revoke, remove the entry from `oauth-clients.json` and restart.
- `client_credentials` tokens are scoped by `auth.oauth.defaultScopes` and `defaultRoots`.
