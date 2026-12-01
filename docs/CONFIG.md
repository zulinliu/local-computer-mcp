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
