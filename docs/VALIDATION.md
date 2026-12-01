# Runtime validation

## 2026-12-01 Linux and Claude Code smoke

### Environment

- Product build: 0.1.0 release candidate.
- Host: Linux x86_64.
- MCP client: Claude Code 2.1.326.
- Transport: local stdio and Streamable HTTP through a Cloudflare named Tunnel.
- Remote authorization: bearer token stored in a 0600 file outside the repository.
- Test roots: one temporary read/write directory containing `sentinel.txt`.

### Local MCP

Claude Code was launched with `--strict-mcp-config --mcp-config <temporary-file>` and `--permission-mode bypassPermissions`. The server was configured only with the temporary allowed root.

Verified:

- Claude Code loaded the MCP server.
- Claude Code called `fs_list`.
- The result contained exactly `sentinel.txt`.

### Named Tunnel setup

- `cloudflared tunnel login` completed interactively.
- A one-off tunnel was created separately from the existing production tunnel.
- `cloudflared tunnel route dns` created a temporary CNAME under a real account zone.
- The server used loopback HTTP only.
- Ingress routed the temporary hostname to `http://127.0.0.1:<port>`.
- `http2` registered four Cloudflare edge connections.

### Authentication checks

Through the public named-Tunnel hostname:

| Request | Expected | Result |
| --- | --- | --- |
| `GET /healthz` without bearer | 200 | PASS |
| `POST /mcp` without bearer | 401 | PASS |
| `POST /mcp` with invalid bearer | 401 | PASS |
| `POST /mcp` with valid bearer | 200 and session id | PASS |

### Remote MCP

Claude Code used a temporary HTTP MCP definition with an Authorization header.

Verified:

- Claude Code connected through Cloudflare.
- Claude Code called `fs_list` and returned exactly `sentinel.txt`.

### Disconnect and reconnect

| Disruption | Observed failure | Recovery action | Verification |
| --- | --- | --- | --- |
| Stopped `cloudflared` | Public endpoint returned Cloudflare 502 | Restarted the named tunnel | Four edge connections re-registered; Claude Code called `fs_read_text` successfully |
| Stopped the local HTTP origin | Public endpoint returned Cloudflare 502 | Restarted `local-computer-mcp serve` | Public health returned 200; Claude Code called `fs_stat` successfully |

### Cleanup

The temporary server and `cloudflared` processes were stopped. The one-off tunnel, test token, workspace, and tunnel credentials file were deleted after validation. Cloudflare's `route dns` command creates but does not delete the temporary CNAME; it points to the deleted tunnel and therefore cannot reach an origin.

### Remaining runtime validation

- Longer Cloudflare multi-edge disconnect/reconnect soak.
- macOS and Windows remote runtime regression.
- Docker/Podman sandbox smoke on a host with a container runtime.
