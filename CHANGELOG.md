# Changelog

All notable changes to this project are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Render Markdown briefs and sticky comments in Simplified Chinese with `--lang zh-CN`. English remains the default.

## [0.3.0] - 2026-12-31

### Added

- `.prbriefrc.json` and `--config` support disabling rules, overriding weights and setting the failure threshold. JSON briefs record the effective settings (#3)
- `--comment` shows risk changes and new or resolved findings since the previous sticky brief in Markdown and JSON (#5)

## [0.2.0] - 2026-12-31

### Added

- `--explain` shows each rule's weight, points and reason in a Markdown score breakdown table or the JSON `explain` array
- `dependency-added` now extracts newly added dependencies from `Gemfile` and `pom.xml`

## [0.1.0] - 2026-12-30

First public release.

### Added

- `prbrief` CLI with five input modes: `--pr`, `--diff`, `--base`/`--head`, `--staged`, and working tree
- Unified diff parser tolerant of git, `gh`, and plain diffs
- Path classifier: source, test, docs, config, CI, lockfile, generated, assets
- 19 deterministic findings across 17 rules, from `possible-secret` (30) to `formatting-only` (0)
- Risk score (0–100) with four levels: low, moderate, elevated, high
- Markdown and JSON output, plus generated review checklist
- `--fail-on` for CI gating and `--github-output` for GitHub Actions outputs
- `--comment` to post or update a single sticky comment per pull request
- Composite GitHub Action (`action.yml`) and dogfooding workflow
- Zero runtime dependencies; Node 22.6+ standard library only
- Test suite (34 tests) on `node:test`, CI across Linux and Windows on Node 22 and 24

### Fixed

- `--comment` no longer fails the run when the token is read-only (fork pull requests): it warns, keeps the brief on stdout, and exits with the normal code

[Unreleased]: https://github.com/L-Zlove/prbrief/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/L-Zlove/prbrief/releases/tag/v0.3.0
[0.2.0]: https://github.com/L-Zlove/prbrief/releases/tag/v0.2.0
[0.1.0]: https://github.com/L-Zlove/prbrief/releases/tag/v0.1.0
