# local-computer-mcp 0.1.0 release candidate

## Functional baseline

This release candidate freezes the MVP tool surface before the deferred security-hardening milestone.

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

## Known limitations

- This is not a sandbox. Shell commands can access paths outside configured roots using normal OS user permissions.
- There is no authentication, authorization, per-user isolation, rate limiting, approval workflow, or remote session ownership in 0.1.0.
- Cloudflare quick Tunnel is public and unauthenticated; use only for brief testing with a disposable workspace.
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
