# Security Policy

[中文](#中文) | [English](#english)

## 中文

## 支持的版本

当前 release candidate 和默认 `main` 分支受支持。报告回归前，请始终先更新到最新的 `main` 或 tagged release。

## 报告漏洞

安全漏洞**不要**通过公开 issue 报告。

在该仓库可用时，请使用 GitHub 的 private vulnerability reporting；否则通过 GitHub 私下联系 [@zulinliu](https://github.com/zulinliu)。请包含：

- 最小复现步骤以及受影响的 commit 或版本。
- 平台、shell、transport 和相关的非敏感配置。
- 预期行为、实际行为和安全影响。
- 已隐去凭证、tunnel 主机名、token 和个人路径的日志。

在公开披露或约定的 embargo 结束前，请留出审查时间。

## 部署安全

`local-computer-mcp` 可以读写文件并执行 shell 命令。部署建议：

- 将允许的 roots 保持得尽可能窄，并优先使用 `mode: "ro"`。
- 不需要远程 subject 时使用 stdio 或回环 HTTP。
- 每个远程 HTTP/Tunnel 模式都要求 bearer 或 Cloudflare Access 身份认证。
- 只向每个 subject 授予必需的 scopes 和 configured roots。
- 优先使用独立的最低权限 OS/service 账户；filesystem/search 工具和非沙箱 shell 以 server 的 OS 身份运行。
- 保持 command policy 和 command approval 足够窄；`shell_write` 的 stdin 不会被 command policy 解析。
- 当 shell 命令需要额外隔离时，使用可选 Docker/Podman 沙箱，并在 `docs/DESIGN.md` 中审查其限制。
- 不要通过公开 tunnel 暴露 home directory、credential store 或开发环境。

## 范围

安全范围包括身份认证、subject 授权、会话所有权、root 路径强制、资源控制、command policy/approval 逻辑、沙箱启动集成、secret redaction 和 transport 生命周期处理。内核/容器逃逸、可选组件中的依赖漏洞以及运行 server 的主机被入侵也应附带清晰的环境上下文报告；项目可能根据可复现影响进行 triage。

## English

## Supported version

The current release candidate and the default `main` branch are supported. Always update to the latest `main` or tagged release before reporting a regression.

## Reporting a vulnerability

Do **not** open a public issue for a security vulnerability.

Use GitHub's private vulnerability reporting for this repository when available, or contact [@zulinliu](https://github.com/zulinliu) privately through GitHub. Include:

- A minimal reproduction and affected commit or version.
- Platform, shell, transport, and relevant non-secret configuration.
- Expected versus actual behavior and security impact.
- Logs with credentials, tunnel hostnames, tokens, and personal paths redacted.

Please allow time for review before public disclosure or expiration of any agreed embargo.

## Deployment safety

`local-computer-mcp` can read and write files and execute shell commands. Deployment guidance:

- Keep allowed roots as narrow as possible and prefer `mode: "ro"`.
- Use stdio or loopback HTTP when a remote subject is unnecessary.
- Require bearer or Cloudflare Access authentication for every remote HTTP/Tunnel mode.
- Grant each subject only required scopes and configured roots.
- Prefer separate least-privilege OS/service accounts; the filesystem/search tools and non-sandbox shells run with the server OS identity.
- Keep command policy and command approval narrow; `shell_write` stdin is not parsed by command policy.
- Use the optional Docker/Podman sandbox when shell commands require additional isolation, and review its limitations in `docs/DESIGN.md`.
- Do not expose a home directory, credential store, or development environment through a public tunnel.

## Scope

The security scope includes authentication, subject authorization, session ownership, root-path enforcement, resource controls, command policy/approval logic, sandbox launch integration, secret redaction, and transport lifecycle handling. Kernel/container escapes, dependency vulnerabilities in optional components, and compromise of the host running the server should be reported with clear environment context and may be triaged according to their reproducible project impact.
