# Governance

中文 | [English](GOVERNANCE.en.md)

## 角色

### 用户

用户运行本项目，可以报告缺陷、提出功能、改进文档，并参与公开项目讨论。

### 贡献者

贡献者提交 issue、文档、测试或 patch。被接受的贡献按照仓库的 Apache License 2.0 许可。

### Maintainers

Maintainers 负责对 issue 进行 triage、审查 pull requests、决定兼容性与安全取舍、准备发布，并执行 Code of Conduct。初始 maintainer 是 [@zulinliu](https://github.com/zulinliu)。

作者和维护者都只有 zulinliu。Git 作者、committer、tagger 和共享作者署名必须遵循 [AUTHORS.md](AUTHORS.md)；`check:author` 会强制执行这一约束。

## 决策方式

普通修改在 maintainer 审查、CI 通过，并且文档和测试充分后接受。Bug fixes 和文档改进通常使用 patch releases；新增行为使用 minor releases；破坏 tool schema、result、configuration 或安全行为的变更需要合适的 major release，或使用明确记录并提供迁移指引的 minor release。

安全修复可以私下开发、与报告者协调，并在没有事先功能讨论的情况下发布。

## 治理变更

治理变更需要 pull request、审查期，以及当前 maintainer 的同意；在增加其他 maintainers 后，需要活跃 maintainers 的多数同意。
