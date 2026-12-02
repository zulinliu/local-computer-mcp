# Contributing to local-computer-mcp

[中文](CONTRIBUTING.md) | English

Thank you for helping improve `local-computer-mcp`. This project accepts bug reports, documentation improvements, tests, and focused feature proposals through GitHub Issues and pull requests.

## Prerequisites

- Node.js 22 or 24.
- npm with the repository lockfile.
- ripgrep for search tests.
- Docker or Podman only when working on the optional sandbox runtime path.

## Development workflow

1. Fork the repository or create a feature branch from `main`.
2. Install dependencies with `npm ci`.
3. Make a focused change and update documentation and tests.
4. Run:

```bash
npm run typecheck
npm test
npm run build
npm audit --omit=dev
```

5. Open a pull request that describes the problem, solution, and validation evidence.

CI runs on Ubuntu, macOS, and Windows with Node.js 22 and 24. A change should not rely on behavior that works on only one platform unless that limitation is explicit and tested.

## Design and compatibility

- The MCP tool names, input schemas, annotations, and result shapes are release compatibility surfaces. Breaking changes require a documented major or appropriate minor version bump and a release-notes entry.
- Security behavior must fail closed, preserve subject/session isolation, and document residual risk.
- Do not add credentials, personal paths, private hostnames, or real tunnel URLs to tests, examples, logs, or documentation.

## Commit and pull request expectations

- The Git author, committer, and tagger must be [zulinliu](AUTHORS.en.md). External contributions are not preserved as Git authors; accepted changes are recommitted by zulinliu with attribution documented when appropriate.
- Dependabot is disabled. Dependency updates are manually validated, changed, and committed by zulinliu.
- Keep commits and pull requests focused; prefer imperative commit subjects such as `fix: reject...`.
- Include tests for behavior changes and reproduce defects before fixing them.
- Update `README.md`, `docs/`, `CHANGELOG.md`, and schema-related documentation together when user-facing behavior changes.
- Ensure text is clear for both Linux/macOS and Windows users where platform behavior differs.

## Licensing

By contributing, you agree that your contributions are licensed under the repository's [Apache License 2.0](LICENSE). You retain copyright ownership where applicable and grant the project the right to distribute your contribution under that license.
