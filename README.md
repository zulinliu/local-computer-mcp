# local-computer-mcp

`local-computer-mcp` is a cross-platform MCP server for controlled local computer access: filesystem inspection/editing, ripgrep-backed search, shell sessions, process inspection, and Cloudflare quick Tunnel debugging.

> Status: early implementation baseline. The first commit targets M0-M3 plus stdio; HTTP/Tunnel integration is intentionally behind explicit CLI gates.

## Requirements

- Node.js 22+; Node.js 24 LTS is recommended.
- ripgrep (`rg`) on PATH, or configure `search.ripgrepPath`.
- `cloudflared` only for `tunnel --quick`.

## Install and build

```bash
npm install
npm run build
npm test
```

## Create a config

Create `~/.config/local-computer-mcp/config.jsonc` on Linux/macOS, or `%APPDATA%\local-computer-mcp\config.jsonc` on Windows:

```jsonc
{
  "server": { "name": "local-computer-mcp", "version": "0.1.0" },
  "roots": [
    { "name": "work", "path": "~/work", "mode": "rw" },
    { "name": "docs", "path": "~/Documents/reference", "mode": "ro" }
  ]
}
```

Run:

```bash
node dist/cli.js doctor
node dist/cli.js config validate
node dist/cli.js stdio
```

## MCP client configuration

```json
{
  "mcpServers": {
    "local-computer": {
      "command": "node",
      "args": ["/absolute/path/to/local-computer-mcp/dist/cli.js", "stdio"]
    }
  }
}
```

## Remote debug warning

Quick Tunnel exposes this server without authentication. It can read/write files and execute shell commands. Do not point it at a real user home without an isolated workspace. A future release will add OAuth/Access hardening after functional completion.

```bash
node dist/cli.js tunnel --quick \
  --allow-public-insecure-tunnel \
  --risk-accepted-by "your-name"
```

See `docs/DESIGN.md`, `docs/IMPLEMENTATION_PLAN.md`, and `docs/CONFIG.md`.
