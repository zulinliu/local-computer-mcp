# Local Computer MCP Design Baseline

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

The command policy is an application-level guardrail evaluated when a shell/search session is started. It does not parse subsequent stdin written through `shell_write`; interactive shells can therefore execute stdin text that was not passed through policy. This limitation is the reason interactive-shell approval and OS sandboxing remain required later M7 work. Shell commands still inherit the server process's OS permissions. OS sandboxing, delegated OS users, approval workflows, and stronger remote profiles remain later M7 work.

`commandApproval.enabled` adds a local-operator approval gate for every `shell_start` invocation. Approval records expose only a SHA-256 digest and bind subject id, command/argv boundaries, cwd, env, and wall-clock expiry in a local JSON file. Replaying the digest cannot approve a different invocation, and file edits take effect without restart. It still reviews only session startup, not subsequent stdin.

Optional shell sandboxing runs only `shell_start` inside Docker/Podman. It mounts subject-visible roots at their configured absolute paths while preserving root modes, pins the container working directory, defaults to a non-default network, applies CPU/memory/PID limits, and uses a POSIX host uid/gid where available. Search and filesystem tools continue to execute in the server process; sandboxing therefore narrows shell exposure but does not isolate every tool.

## Original deferred-security notes

After functional completion and remote debugging tests pass, later milestones add:

- OAuth 2.1 authorization-code support.
- approval workflows.
- Docker/VM sandbox execution.
- stronger secret redaction.
- filesystem access below OS user identity where practical.
- remote-specific read-only or limited profiles.

Security is intentionally not bundled into the first implementation phase to keep the functional surface testable, but accidental public exposure is blocked by explicit gates.
