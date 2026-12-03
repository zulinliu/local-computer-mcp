# Security Policy

[中文](SECURITY.md) | English

## Supported version

Version 1.0.0 and the default `main` branch are supported. Always update to the latest `main` or tagged release before reporting a regression.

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
- Require bearer, Cloudflare Access, or OAuth authentication for every remote HTTP/Tunnel mode.
- Grant each subject only required scopes and configured roots.
- Prefer separate least-privilege OS/service accounts; the filesystem/search tools and non-sandbox shells run with the server OS identity.
- Keep command policy and command approval narrow; `shell_write` stdin is not parsed by command policy.
- Use the optional Docker/Podman sandbox when shell commands require additional isolation, and review its limitations in [`docs/DESIGN.md`](docs/DESIGN.md).
- Do not expose a home directory, credential store, or development environment through a public tunnel.

## Scope

The security scope includes authentication, subject authorization, session ownership, root-path enforcement, resource controls, command policy/approval logic, sandbox launch integration, secret redaction, and transport lifecycle handling. Kernel/container escapes, dependency vulnerabilities in optional components, and compromise of the host running the server should be reported with clear environment context and may be triaged according to their reproducible project impact.
