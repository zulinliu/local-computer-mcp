# Governance

[中文](#中文) | [English](#english)

## 中文

## 角色

### 用户

用户运行本项目，可以报告缺陷、提出功能、改进文档，并参与公开项目讨论。

### 贡献者

贡献者提交 issue、文档、测试或 patch。被接受的贡献按照仓库的 Apache License 2.0 许可。

### Maintainers

Maintainers 负责对 issue 进行 triage、审查 pull requests、决定兼容性与安全取舍、准备发布，并执行 Code of Conduct。初始 maintainer 是 [@zulinliu](https://github.com/zulinliu)。

## 决策方式

普通修改在 maintainer 审查、CI 通过，并且文档和测试充分后接受。Bug fixes 和文档改进通常使用 patch releases；新增行为使用 minor releases；破坏 tool schema、result、configuration 或安全行为的变更需要合适的 major release，或使用明确记录并提供迁移指引的 minor release。

安全修复可以私下开发、与报告者协调，并在没有事先功能讨论的情况下发布。

## 治理变更

治理变更需要 pull request、审查期，以及当前 maintainer 的同意；在增加其他 maintainers 后，需要活跃 maintainers 的多数同意。

## English

## Roles

### Users

Users run the project and may report defects, propose features, improve documentation, and participate in public project discussions.

### Contributors

Contributors submit issues, documentation, tests, or patches. Accepted contributions are licensed under the repository's Apache License 2.0.

### Maintainers

Maintainers triage issues, review pull requests, decide compatibility and security tradeoffs, prepare releases, and enforce the Code of Conduct. The initial maintainer is [@zulinliu](https://github.com/zulinliu).

## Decision making

Normal changes are accepted after review by a maintainer, passing CI, and sufficient documentation and tests. Bug fixes and documentation improvements usually use patch releases; additive behavior uses minor releases; breaking tool-schema, result, configuration, or security behavior changes require an appropriate major or explicitly documented minor release with migration guidance.

Security fixes may be developed privately, coordinated with reporters, and released without a prior feature discussion.

## Changes to governance

Governance changes require a pull request, a review period, and agreement from the current maintainer or, after additional maintainers are added, majority agreement among active maintainers.
