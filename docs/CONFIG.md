# Configuration

[中文](#中文) | [English](#english)

## 中文

## 默认位置

- Linux/macOS：`~/.config/local-computer-mcp/config.jsonc`
- Windows：`%APPDATA%\local-computer-mcp\config.jsonc`

可使用 `--config <path>` 覆盖。

## 最小示例

```jsonc
{
  "server": {
    "name": "local-computer-mcp",
    "version": "1.0.0"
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

## 规则

- 允许 JSONC 注释。
- 相对 root 路径会相对于 config 文件所在目录解析。
- `~/` 展开为当前 OS 用户 home directory。
- Root names 必须唯一。
- 至少需要一个 root。
- `mode: "ro"` 会拒绝具有修改效果的文件工具。
- 修改配置后必须重启。
- 通过 Named Tunnel 或反向代理暴露非 OAuth HTTP 服务时，可在 `http.allowedHosts` 中配置允许的 `Host` 主机名（例如 `["mcp.example.com"]`）；回环地址（`127.0.0.1`、`localhost`、`[::1]`）、OAuth `issuerUrl` 主机名和 Quick Tunnel 域名会自动放行。

## 完整默认值

```jsonc
{
  "server": {
    "name": "local-computer-mcp",
    "version": "1.0.0"
  },
  "roots": [],
  "http": {
    "allowedHosts": []
  },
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

`remoteInsecure` 只用于诊断。启用公开远程模式始终需要显式 CLI flags；仅凭配置无法启动未认证的公开 server。

## 身份认证与 subjects

HTTP mode `none` 只服务本地回环客户端，并将请求视为可信本地 subject。非回环 bind 和 quick Tunnel mode 要求 `auth.mode` 为 `bearer`、`cloudflare-access` 或 `oauth`；stdio 仍是可信本地所有者 transport。

Bearer subjects 可以内联定义，也可以从单独的 JSON token 文件加载：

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

`tokens.json` 必须是以 subject id 为键的对象，并应具有 `0600` 权限：

```json
{
  "gemini-local": "generate-a-long-random-token"
}
```

对于 Cloudflare Access，需要验证 team domain 或显式 issuer、Access application audience，并将 JWT `email`/`sub` 身份映射到已配置的 subject：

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

静态 Bearer token file、subject configuration 和 OAuth token store 只在启动时加载一次；轮换这些凭证需要重启。`clientStoreFile` 会在查找 client 时自动吸收新增记录，但已有 client 的修改或撤销仍需重启。

### OAuth 2.1 授权

`auth.mode: "oauth"` 启用 OAuth 2.1：支持 authorization code + PKCE，也支持 `client_credentials`。Gemini 网页版 Cloud MCP 使用 `client_credentials`；需要浏览器授权的客户端使用 authorization code + PKCE。Bearer 静态 token 在 OAuth 模式下仍然生效（`tokenFile` 中的 token 与 OAuth 签发的 token 通过同一入口验证）：

```jsonc
{
  "auth": {
    "mode": "oauth",
    "tokenFile": "/absolute/path/to/tokens.json",
    "subjects": [{ "id": "cli", "token": "long-static-token-here", "roots": ["work"] }],
    "oauth": {
      "issuerUrl": "https://mcp.example.com",
      "accessTokenTtlSeconds": 3600,
      "refreshTokenTtlSeconds": 604800,
      "allowedRedirectUris": ["https://gemini.google.com/callback"],
      "defaultScopes": ["fs:read", "fs:write", "search:run", "shell:run"],
      "defaultRoots": ["work"],
      "clientStoreFile": "/absolute/path/to/oauth-clients.json",
      "tokenStoreFile": "/absolute/path/to/oauth-tokens.json"
    }
  }
}
```

| 字段 | 必填 | 说明 |
|------|------|------|
| `issuerUrl` | 是 | 公网 HTTPS URL（通过 Cloudflare Tunnel 发布时设为 tunnel 域名）。SDK 强制校验 HTTPS |
| `accessTokenTtlSeconds` | 否 | access_token 有效期，默认 3600 秒 |
| `refreshTokenTtlSeconds` | 否 | refresh_token 有效期，默认 604800 秒 |
| `allowedRedirectUris` | 是 | OAuth 客户端回调地址白名单，DCR 注册时校验 |
| `allowDynamicRegistration` | 否 | 是否开放 `POST /register` 动态客户端注册，默认 `false`；即使开启也只签发无 `client_secret` 的公开 PKCE 客户端，不可用于 `client_credentials` |
| `consentSecret` | 否 | 可选的本机操作员审批密钥（至少 16 字符）；未配置时，每次 `/authorize` 会在本机服务端终端输出一次性随机确认码 |
| `defaultScopes` | 否 | OAuth 客户端默认授予的 ToolScope 列表 |
| `defaultRoots` | 否 | OAuth 客户端默认可访问的 root names |
| `clientStoreFile` | 否 | DCR 注册客户端持久化文件路径，默认 `./oauth-clients.json` |
| `tokenStoreFile` | 否 | OAuth token 持久化文件路径，默认 `./oauth-tokens.json` |

Gemini 的 `client_credentials` 响应只返回 access_token，不返回 refresh token；access token 过期后，Gemini 用保存的 Client ID/Secret 重新请求 `/token`。即使只使用 `client_credentials`，`allowedRedirectUris` 仍需满足 schema 的非空要求。

`clientStoreFile` 和 `tokenStoreFile` 的父目录必须存在。文件以 JSON 格式存储（权限 0600），支持原子写入。

## 安全策略

- 每个工具对应一个 scope：`fs:read`、`fs:write`、`search:run`、`shell:run`、`process:list`、`process:kill` 或 `diagnostics:read`。
- Subject 可以限制其可访问的 configured root names。路径检查在文件系统执行前，以及 shell/search 会话创建前运行。
- Shell 和 search sessions 属于经过认证的 subject。其他 subject 不能 list、read、write、stop 或 kill 这些会话。
- Rate limits 是按 subject 和 tool 作为键的固定窗口；`toolOverrides` 可以收紧或放宽单个工具的限制。
- `commandPolicy` 在会话启动时对 shell `command` 或空格连接的 `argv` 应用 JavaScript regular expressions；`allowPatterns` 非空时会成为 allowlist。它不解析之后通过 `shell_write` 写入的 stdin，因此 interactive shells 会绕过命令审查。
- `commandApproval.enabled` 要求每次 `shell_start` 调用都匹配本地 approval record。`approvals.json` 条目包含 `subjectId`、SHA-256 `commandDigest` 和 `approvedAt`。digest 绑定 command text 或 argv 边界、cwd 和 env；argv 不会与拆分方式不同的 command string 混淆。记录在 `maxAgeMs` 后过期。这是 local-operator 控制，不会使 `shell_write` stdin 变得安全。
- `shell_start` 的 `env` 会校验变量名并拦截高危宿主/运行时变量（如 `LD_*`、`DYLD_*`、`PATH`、`BASH_ENV`、`NODE_OPTIONS`、`DOCKER_*`、`PODMAN_*` 等）。
- `sandbox.enabled` 使用 Docker 或 Podman 包装 `shell_start`，默认附加 `--cap-drop ALL` 与 `--security-opt no-new-privileges`，把 subject 可见的 roots 挂载到原始绝对路径并保留 `ro`/`rw` 模式；调用方传入的安全 `env` 通过 `0600` 临时 `--env-file` 传入容器，绝不混入宿主机 `docker`/`podman` 进程环境。Network 默认为 `none`；选择 `default` 会刻意移除网络隔离。Search 和直接 filesystem tools 仍在容器外运行。请单独安装 `docker` 或 `podman`，并选择包含已配置 shell 的 image。`extraArgs` 属于可信本地配置；除非明确接受风险，否则避免 `--privileged`。
- 认证后的 HTTP sessions 绑定到一个 subject；另一个 subject 复用该 MCP session 会被拒绝。

## English

## Default location

- Linux/macOS: `~/.config/local-computer-mcp/config.jsonc`
- Windows: `%APPDATA%\local-computer-mcp\config.jsonc`

Override with `--config <path>`.

## Minimal example

```jsonc
{
  "server": {
    "name": "local-computer-mcp",
    "version": "1.0.0"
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
- When exposing a non-OAuth HTTP server behind a Named Tunnel or reverse proxy, list permitted `Host` hostnames in `http.allowedHosts` (for example `["mcp.example.com"]`); loopback hosts (`127.0.0.1`, `localhost`, `[::1]`), the OAuth `issuerUrl` hostname, and Quick Tunnel hostnames are allowed automatically.

## Full defaults

```jsonc
{
  "server": {
    "name": "local-computer-mcp",
    "version": "1.0.0"
  },
  "roots": [],
  "http": {
    "allowedHosts": []
  },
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

HTTP mode `none` is only for local loopback clients and gives the request the trusted local subject. Non-loopback binds and quick Tunnel mode require `auth.mode` to be `bearer`, `cloudflare-access`, or `oauth`; stdio remains the trusted local-owner transport.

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

Static bearer token files, subject configuration, and the OAuth token store are loaded once at startup; rotating those credentials requires a restart. `clientStoreFile` picks up newly added client records on lookup, but changes or revocation of an existing client still require a restart.

### OAuth 2.1 authorization

`auth.mode: "oauth"` enables OAuth 2.1 with both authorization code + PKCE and `client_credentials`. Gemini web Cloud MCP uses `client_credentials`; browser-authorized clients use authorization code + PKCE. Static Bearer tokens remain active in OAuth mode (tokens from `tokenFile` and OAuth-issued tokens are verified through the same entry point):

```jsonc
{
  "auth": {
    "mode": "oauth",
    "tokenFile": "/absolute/path/to/tokens.json",
    "subjects": [{ "id": "cli", "token": "long-static-token-here", "roots": ["work"] }],
    "oauth": {
      "issuerUrl": "https://mcp.example.com",
      "accessTokenTtlSeconds": 3600,
      "refreshTokenTtlSeconds": 604800,
      "allowedRedirectUris": ["https://gemini.google.com/callback"],
      "defaultScopes": ["fs:read", "fs:write", "search:run", "shell:run"],
      "defaultRoots": ["work"],
      "clientStoreFile": "/absolute/path/to/oauth-clients.json",
      "tokenStoreFile": "/absolute/path/to/oauth-tokens.json"
    }
  }
}
```

| Field | Required | Description |
|-------|----------|-------------|
| `issuerUrl` | Yes | Public HTTPS URL (set to the tunnel domain when publishing through Cloudflare Tunnel). The SDK enforces HTTPS |
| `accessTokenTtlSeconds` | No | access_token lifetime, default 3600 seconds |
| `refreshTokenTtlSeconds` | No | refresh_token lifetime, default 604800 seconds |
| `allowedRedirectUris` | Yes | OAuth client callback URI whitelist, validated during DCR registration |
| `allowDynamicRegistration` | No | Enable public `POST /register` dynamic client registration, default `false`; even when enabled, DCR only issues public PKCE clients without `client_secret` and cannot use `client_credentials` |
| `consentSecret` | No | Optional local-operator consent secret (at least 16 chars); if unset, each `/authorize` prints a one-time approval code to the local server terminal |
| `defaultScopes` | No | Default ToolScope list granted to OAuth clients |
| `defaultRoots` | No | Default accessible root names for OAuth clients |
| `clientStoreFile` | No | DCR client persistence file path, default `./oauth-clients.json` |
| `tokenStoreFile` | No | OAuth token persistence file path, default `./oauth-tokens.json` |

Gemini's `client_credentials` response returns an access_token but no refresh token. When the access token expires, Gemini requests `/token` again with the saved Client ID/Secret. Even for a `client_credentials`-only deployment, `allowedRedirectUris` must still satisfy the schema's non-empty requirement.

The parent directory of `clientStoreFile` and `tokenStoreFile` must exist. Files are stored as JSON (0600 permission) with atomic write support.

## Security policy

- Every tool maps to one scope: `fs:read`, `fs:write`, `search:run`, `shell:run`, `process:list`, `process:kill`, or `diagnostics:read`.
- A subject may restrict the configured root names it can access. Path checks run before filesystem execution and before shell/search session creation.
- Shell and search sessions are owned by the authenticated subject. Another subject cannot list, read, write, stop, or kill them.
- Rate limits are fixed windows keyed by subject and tool; `toolOverrides` can tighten or loosen an individual tool.
- `commandPolicy` applies JavaScript regular expressions to shell `command`, or space-joined `argv`, at session start; `allowPatterns` becomes an allowlist when nonempty. It does not parse later `shell_write` stdin, so interactive shells bypass command review.
- `commandApproval.enabled` requires every `shell_start` invocation to match a local approval record. `approvals.json` entries contain `subjectId`, the SHA-256 `commandDigest`, and `approvedAt`. The digest binds command text or argv boundaries, cwd, and env; argv never collides with a differently split command string. Records expire after `maxAgeMs`. This is a local-operator control and does not make `shell_write` stdin safe.
- `shell_start` validates `env` names and rejects dangerous host/runtime variables (such as `LD_*`, `DYLD_*`, `PATH`, `BASH_ENV`, `NODE_OPTIONS`, `DOCKER_*`, and `PODMAN_*`).
- `sandbox.enabled` wraps `shell_start` in Docker or Podman with `--cap-drop ALL` and `--security-opt no-new-privileges`, mounting subject-visible roots at their original absolute paths while preserving `ro`/`rw` modes; caller-supplied safe `env` values are passed to the container via a `0600` temporary `--env-file` and are never injected into the host `docker`/`podman` CLI environment. Network defaults to `none`; selecting `default` intentionally removes network isolation. Search and direct filesystem tools remain outside the container. Install `docker` or `podman` separately and choose an image containing the configured shell. `extraArgs` is trusted local configuration; avoid `--privileged` unless explicitly accepted.
- Authenticated HTTP sessions are bound to one subject; reusing that MCP session with another subject is rejected.
