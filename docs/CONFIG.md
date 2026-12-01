# Configuration

## Default location

- Linux/macOS: `~/.config/local-computer-mcp/config.jsonc`
- Windows: `%APPDATA%\local-computer-mcp\config.jsonc`

Override with `--config <path>`.

## Minimal example

```jsonc
{
  "server": {
    "name": "local-computer-mcp",
    "version": "0.1.0"
  },
  "roots": [
    {
      "name": "work",
      "path": "~/projects/work",
      "mode": "rw"
    }
  ]
}
```

## Rules

- JSONC comments are allowed.
- Relative root paths resolve against the config file directory.
- `~/` expands to the OS user home directory.
- Root names must be unique.
- At least one root is required.
- `mode: "ro"` rejects mutating file tools.
- Config changes require restart.

## Full defaults

```jsonc
{
  "server": {
    "name": "local-computer-mcp",
    "version": "0.1.0"
  },
  "roots": [],
  "fs": {
    "readResponseLimitBytes": 1048576,
    "readMaxFileSizeBytes": 104857600,
    "writeRequestLimitBytes": 5242880
  },
  "search": {
    "ripgrepPath": "",
    "defaultMaxResults": 500,
    "maxResultsPerPage": 5000,
    "timeoutMs": 120000,
    "maxTimeoutMs": 900000,
    "maxActiveSessions": 8,
    "resultRetentionBytes": 52428800
  },
  "shell": {
    "defaultFamily": "",
    "defaultExecutable": "",
    "callWaitTimeoutMs": 50000,
    "hardTimeoutMs": 900000,
    "maxHardTimeoutMs": 7200000,
    "outputCallLimitBytes": 524288,
    "outputRetentionBytes": 52428800,
    "globalSpoolBytes": 1073741824,
    "readDefaultLines": 1000,
    "maxActiveSessions": 16,
    "maxCompletedHistory": 100,
    "killGraceMs": 5000,
    "pty": false
  },
  "process": {
    "allowExternalKill": false
  },
  "sandbox": {
    "enabled": false,
    "provider": "none",
    "image": "",
    "network": "none",
    "memory": "512m",
    "cpus": 1,
    "pidsLimit": 128,
    "extraArgs": []
  },
  "auth": {
    "mode": "none",
    "subjects": [],
    "tokenFile": "",
    "cloudflareAccess": {
      "teamDomain": "",
      "issuer": "",
      "audience": "",
      "jwksUri": ""
    }
  },
  "security": {
    "defaultScopes": [
      "fs:read",
      "fs:write",
      "search:run",
      "shell:run",
      "process:list",
      "process:kill",
      "diagnostics:read"
    ],
    "rateLimit": {
      "windowMs": 60000,
      "maxRequests": 120,
      "toolOverrides": {}
    },
    "commandPolicy": {
      "allowPatterns": [],
      "denyPatterns": [],
      "maxPatternLength": 20000
    },
    "commandApproval": {
      "enabled": false,
      "approvalFile": "approvals.json",
      "maxAgeMs": 86400000
    },
    "maxActiveShellSessionsPerSubject": 4,
    "maxActiveSearchSessionsPerSubject": 2
  },
  "audit": {
    "enabled": true,
    "maxFileSizeBytes": 10485760,
    "maxFiles": 5
  },
  "remoteInsecure": {
    "allowPublic": false,
    "acceptedBy": "",
    "acceptedAt": ""
  }
}
```

`remoteInsecure` exists for diagnostics only. Enabling a public remote mode always requires explicit CLI flags; config alone cannot start an unauthenticated public server.

## Authentication and subjects

HTTP mode `none` is only for local loopback clients and gives the request the trusted local subject. Non-loopback binds and quick Tunnel mode require `auth.mode` to be `bearer` or `cloudflare-access`; stdio remains the trusted local-owner transport.

Bearer subjects can be defined inline or loaded from a separate JSON token file:

```jsonc
{
  "auth": {
    "mode": "bearer",
    "tokenFile": "./tokens.json",
    "subjects": [
      {
        "id": "gemini-local",
        "scopes": ["fs:read", "fs:write", "search:run", "shell:run"],
        "roots": ["work"]
      }
    ]
  }
}
```

`tokens.json` must be an object keyed by subject id and should have `0600` permissions:

```json
{
  "gemini-local": "generate-a-long-random-token"
}
```

For Cloudflare Access, verify the team domain or explicit issuer, the Access application audience, and map the JWT `email`/`sub` identity to a configured subject:

```jsonc
{
  "auth": {
    "mode": "cloudflare-access",
    "subjects": [
      { "id": "user@example.com", "scopes": ["fs:read", "search:run"], "roots": ["work"] }
    ],
    "cloudflareAccess": {
      "teamDomain": "example.cloudflareaccess.com",
      "audience": "cloudflare-access-aud-tag"
    }
  }
}
```

Token files and subject configuration are loaded once at startup. Rotating a token requires restart.

## Security policy

- Every tool maps to one scope: `fs:read`, `fs:write`, `search:run`, `shell:run`, `process:list`, `process:kill`, or `diagnostics:read`.
- A subject may restrict the configured root names it can access. Path checks run before filesystem execution and before shell/search session creation.
- Shell and search sessions are owned by the authenticated subject. Another subject cannot list, read, write, stop, or kill them.
- Rate limits are fixed windows keyed by subject and tool; `toolOverrides` can tighten or loosen an individual tool.
- `commandPolicy` applies JavaScript regular expressions to shell `command`, or space-joined `argv`, at session start; `allowPatterns` becomes an allowlist when nonempty. It does not parse later `shell_write` stdin, so interactive shells bypass command review.
- `commandApproval.enabled` requires every `shell_start` invocation to match a local approval record. `approvals.json` entries contain `subjectId`, the SHA-256 `commandDigest`, and `approvedAt`. The digest binds command text or argv boundaries, cwd, and env; argv never collides with a differently split command string. Records expire after `maxAgeMs`. This is a local-operator control and does not make `shell_write` stdin safe.
- `sandbox.enabled` wraps `shell_start` in Docker or Podman with subject-visible roots mounted at their original absolute paths while preserving `ro`/`rw` root modes. Network defaults to `none`; selecting `default` intentionally removes network isolation. Search and direct filesystem tools remain outside the container. Install `docker` or `podman` separately and choose an image containing the configured shell. `extraArgs` is trusted local configuration; avoid `--privileged` unless explicitly accepted.
- Authenticated HTTP sessions are bound to one subject; reusing that MCP session with another subject is rejected.
