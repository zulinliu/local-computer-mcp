# Running local-computer-mcp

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
