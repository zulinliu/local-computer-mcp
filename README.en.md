# local-computer-mcp

[![local-computer-mcp: let Gemini read and edit files and run terminal commands on your computer](docs/images/hero.png)](docs/images/hero.png)

[中文](README.md) | English

[![CI](https://github.com/zulinliu/local-computer-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/zulinliu/local-computer-mcp/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)

The Gemini web app can't reach your computer. Install this MCP server and it can read your project files, edit code, and run commands.

`local-computer-mcp` runs on your own machine and exposes those capabilities to MCP clients: filesystem read/write, ripgrep-backed search, shell sessions, process management, and remote access through a Cloudflare Tunnel. Linux, macOS, and Windows on Node.js 22.12+, 22 tools in total.

> Status: stable 1.1.2. The tool surface is frozen and security hardening is implemented for authentication, authorization, subject isolation, rate limits, command policy, optional approval, and optional container sandboxing. It is not an OS-level sandbox by itself. Unreleased changes on `main` are listed under `Unreleased` in [`CHANGELOG.en.md`](CHANGELOG.en.md).

The Gemini web app setup steps (OAuth client credentials) are in the "Gemini Cloud MCP setup guide" section of [`docs/RUNNING.md`](docs/RUNNING.md).

## Project documentation

- Running, stdio/HTTP, and Cloudflare Tunnel: [`docs/RUNNING.md`](docs/RUNNING.md)
- Configuration, authentication, scopes, approval, and sandboxing: [`docs/CONFIG.md`](docs/CONFIG.md)
- Design baseline and historical snapshots: [`docs/DESIGN.md`](docs/DESIGN.md)
- Validation records: [`docs/VALIDATION.md`](docs/VALIDATION.md)
- Release process: [`docs/RELEASING.md`](docs/RELEASING.md)
- Version history: [`CHANGELOG.en.md`](CHANGELOG.en.md); detailed release notes: [`docs/RELEASE_NOTES.en.md`](docs/RELEASE_NOTES.en.md)
- Governance and contribution: [`AUTHORS.en.md`](AUTHORS.en.md), [`GOVERNANCE.en.md`](GOVERNANCE.en.md), [`CONTRIBUTING.en.md`](CONTRIBUTING.en.md), [`SECURITY.en.md`](SECURITY.en.md), [`SUPPORT.en.md`](SUPPORT.en.md)
- Agent entry point: [`AGENTS.md`](AGENTS.md); full context: [`docs/AGENT_CONTEXT.md`](docs/AGENT_CONTEXT.md)

## Requirements

- Node.js 22.12+; Node.js 24 LTS is recommended.
- ripgrep (`rg`) on PATH, or configure `search.ripgrepPath`.
- `cloudflared` only for `tunnel --quick`.
- Docker or Podman only when enabling the optional shell sandbox.

## Install and build

```bash
git clone https://github.com/zulinliu/local-computer-mcp.git
cd local-computer-mcp
npm ci
npm run build
npm test
```

CI covers Ubuntu, macOS, and Windows on Node.js 22 and 24.

Full release check:

```bash
npm run release:check
```

## Create a config

Create `~/.config/local-computer-mcp/config.jsonc` on Linux/macOS, or `%APPDATA%\local-computer-mcp\config.jsonc` on Windows:

Workspace access is determined by explicit `roots`; the code does not automatically expose the whole home directory as a default workspace.

```jsonc
{
  "server": { "name": "local-computer-mcp", "version": "1.1.2" },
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

Loopback Streamable HTTP and authenticated remote modes are documented in [`docs/RUNNING.md`](docs/RUNNING.md). Remote HTTP and Tunnel modes require `auth.mode` to be `bearer`, `cloudflare-access`, or `oauth`.

![How it connects: the Gemini web app reaches your machine through a Cloudflare Tunnel](docs/images/architecture.png)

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

## Tool surface

The frozen MCP tools are:

```text
fs_copy fs_create_directory fs_delete fs_edit_blocks fs_list fs_move
fs_read_media fs_read_text fs_stat fs_tree fs_write_file
search_more search_start search_stop
shell_kill shell_list shell_read shell_start shell_write
process_kill process_list system_info
```

Schemas, defaults, scopes, quotas, approval, and sandbox options are documented in [`docs/CONFIG.md`](docs/CONFIG.md).

## Security model

- Local stdio uses the trusted local-owner subject.
- Loopback HTTP uses the trusted local subject; remote HTTP and Tunnel require authentication.
- Subjects have tool scopes and optional configured-root subsets.
- Shell/search sessions are isolated by subject and have per-subject quotas.
- Rate limits and command policy run before tool execution.
- Optional local approvals bind command/argv boundaries, cwd, environment, subject, and expiry.
- Optional Docker/Podman sandboxing applies only to shell sessions; filesystem and search tools still run with the server OS identity.

Tools run with the current operating-system user's permissions. Keep roots narrow, prefer read-only roots, avoid granting remote subjects `fs:write` or `shell:run` unless required, and never expose an unisolated home directory. See [`SECURITY.en.md`](SECURITY.en.md).

## Contributing

Bug reports, feature proposals, documentation improvements, and code contributions are welcome. Read [`CONTRIBUTING.en.md`](CONTRIBUTING.en.md), use GitHub Issues, and follow the [`CODE_OF_CONDUCT.en.md`](CODE_OF_CONDUCT.en.md).

## License

Released under the [Apache License 2.0](./LICENSE).
