# Governance

[中文](GOVERNANCE.md) | English

## Roles

### Users

Users run the project and may report defects, propose features, improve documentation, and participate in public project discussions.

### Contributors

Contributors submit issues, documentation, tests, or patches. Accepted contributions are licensed under the repository's Apache License 2.0.

### Maintainers

Maintainers triage issues, review pull requests, decide compatibility and security tradeoffs, prepare releases, and enforce the Code of Conduct. The initial maintainer is [@zulinliu](https://github.com/zulinliu).

zulinliu is also the sole author. Git authors, committers, taggers, and shared-author attributions must follow [AUTHORS.en.md](AUTHORS.en.md); `check:author` enforces this constraint.

## Decision making

Normal changes are accepted after review by a maintainer, passing CI, and sufficient documentation and tests. Bug fixes and documentation improvements usually use patch releases; additive behavior uses minor releases; breaking tool-schema, result, configuration, or security behavior changes require an appropriate major or explicitly documented minor release with migration guidance.

Security fixes may be developed privately, coordinated with reporters, and released without a prior feature discussion.

## Changes to governance

Governance changes require a pull request, a review period, and agreement from the current maintainer or, after additional maintainers are added, majority agreement among active maintainers.
