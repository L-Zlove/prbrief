# prbrief

**A deterministic first pass for pull requests.** Give it a diff, get back a risk score, a change breakdown, concrete findings, and a review checklist — in one page of Markdown.

[![CI](https://github.com/L-Zlove/prbrief/actions/workflows/ci.yml/badge.svg)](https://github.com/L-Zlove/prbrief/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/L-Zlove/prbrief?color=blue)](https://github.com/L-Zlove/prbrief/releases)
[![GitHub Marketplace](https://img.shields.io/badge/marketplace-prbrief-blue?logo=github)](https://github.com/marketplace/actions/prbrief)
[![node](https://img.shields.io/badge/node-22.6%2B-3c873a)](https://nodejs.org)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

```
npx github:L-Zlove/prbrief --pr owner/repo#42
```

---

## Why

Review queues are getting longer while reviewer attention is getting shorter. A growing share of pull requests arrive from agents and drive-by contributors: large, plausible-looking, and often missing the one thing a maintainer checks first — tests.

Existing review bots answer "does CI pass?". They do not answer **"what should I look at, and what is suspicious here?"**

`prbrief` does. It reads the diff, applies a fixed set of rules, and writes a short brief a maintainer can read in twenty seconds:

- **Risk score** — 0–100, from explicit weighted findings, never from a model
- **Change breakdown** — source vs. tests vs. docs vs. config vs. lockfiles vs. generated
- **Findings** — deleted tests, source changes with no tests, new dependencies, credential-looking strings, debug leftovers, CI edits, sensitive paths, and more
- **Review checklist** — checkboxes generated from the findings, not boilerplate

It runs offline on a local diff, needs no API key, and gives the same answer every time. That makes it safe to put in CI, and safe to reason about.

## Quick start

```bash
# A pull request on GitHub (public repos need no token)
npx github:L-Zlove/prbrief --pr owner/repo#42

# A local branch against main
npx github:L-Zlove/prbrief --base origin/main

# Staged changes only
npx github:L-Zlove/prbrief --staged

# Any unified diff, including from stdin
gh pr diff 42 | npx github:L-Zlove/prbrief --diff -
```

Install once (tarball attached to the [latest release](https://github.com/L-Zlove/prbrief/releases/latest)) to get the short form:

```bash
npm install -g https://github.com/L-Zlove/prbrief/releases/download/v0.3.0/prbrief-0.3.0.tgz
prbrief --pr owner/repo#42
```

## What you get

```markdown
## PR review brief

**wip: payments** — acme/demo#7

@someone · main ← feature/payments · 3 commits

**Risk: high (100/100)** · +22 −7 across 7 files

| Area | Files | + | − |
| --- | ---: | ---: | ---: |
| source | 3 | 17 | 1 |
| test | 1 | 0 | 6 |
| config | 1 | 2 | 0 |
| lockfile | 1 | 3 | 0 |
| assets | 1 | 0 | 0 |

### Findings

- **[high]** — Possible secret committed
  Added lines look like a provider API key. Block the merge until it is removed — and rotate the value if it was ever real.
  Files: `src/auth/session.ts`
- **[high]** — Test files deleted
  1 test file removed. Deletions in tests are the easiest place to hide a regression.
  Files: `tests/session.test.ts`
- **medium** — Source changed without test changes
  3 source files changed (18 lines) and no test file was added or updated. Ask for tests, or confirm why none are needed.

### Review checklist

- [ ] Ask for tests that fail before the change and pass after it.
- [ ] Block the merge until the credential-looking value is removed and rotated.
```

## GitHub Action

```yaml
name: prbrief
on: [pull_request]

permissions:
  contents: read
  pull-requests: write

jobs:
  brief:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: L-Zlove/prbrief@v1
        with:
          comment: 'true'   # post/update one sticky comment per PR
          fail-on: never    # or: low | moderate | elevated | high
```

The comment is updated in place on every push instead of piling up. `@v1` tracks the latest release; pin `@v0.3.0` if you want a frozen version.

Pull requests from forks receive a read-only token. In that case the comment cannot be posted, so `prbrief` prints a warning, still writes the brief to the job log, and exits normally — fork contributions do not turn your workflow red. Set `comment: 'false'` if you would rather not attempt it at all.

| Input | Default | Description |
| --- | --- | --- |
| `token` | `github.token` | Token used to read the PR and post the comment |
| `comment` | `true` | Post/update the sticky comment |
| `fail-on` | `never` | Fail the step when risk is at least this level |
| output `risk-level` | — | `low` / `moderate` / `elevated` / `high` |
| output `risk-score` | — | 0–100 |
| output `findings-count` | — | Number of findings reported |

### Risk since the last review

With `--comment`, prbrief compares the current brief with the one already posted on the PR.
For example, a change from 38 to 52 points might look like this.

```text
Risk: elevated (52/100) ↑ +14 since last review (was moderate)
- new: dependency-added (+10), tests-shrunk (+16)
- gone: single-file-heavy (-12)
```

The arrow shows the change in the total score, capped at 100. The lists compare
displayed findings by rule ID. A change in a rule's weight can move the score
without adding or removing a finding.

`--comment --format json` adds a `delta` object to the local output.

```json
{
  "previousScore": 38,
  "previousLevel": "moderate",
  "newFindings": [{ "id": "dependency-added", "weight": 10 }, { "id": "tests-shrunk", "weight": 16 }],
  "resolvedFindings": [{ "id": "single-file-heavy", "weight": 12 }]
}
```

The sticky comment is the only history. Older comments can lack exact weights,
so a resolved finding may have only an `id`. The first run, unreadable comments,
and runs without `--comment` omit the comparison.

## Rules

Every finding has a stable `id`. Some weights scale with the diff. The score is the sum of triggered weights, capped at 100. Scores below 20 are low, 20–44 moderate, 45–69 elevated, and 70 or more high.

Run `prbrief --staged --explain` to see the **Score breakdown** table. It lists every rule, including those beyond the findings limit. Each row shows the weight for this diff, the points contributed before the cap, and why the rule triggered or was skipped. Skipped rules contribute zero points. Informational findings also contribute zero, with a status of **Triggered**.

`prbrief --staged --explain --format json` adds an `explain` array with `id`, `triggered`, `weight`, `points`, and `reason` for each rule. The final score and level remain in `risk`.

| id | Weight | Triggers when |
| --- | ---: | --- |
| `possible-secret` | 30 | Added lines match a credential pattern (provider keys, GitHub tokens, AWS key ids, private keys, hardcoded passwords). Placeholder-looking values are skipped |
| `tests-deleted` | 28 | A test file is deleted |
| `missing-tests` | 10–26 | Source files changed and no test file was added or updated |
| `large-diff` | 4–21 | More than 60 changed lines (scaled by size) |
| `single-file-heavy` | 12–18 | One file changes by more than 700 lines |
| `tests-shrunk` | 16 | A test file loses more than twice what it gains (≥10 lines) |
| `wide-scope` | 10–16 | More than 25 files changed |
| `ci-changed` | 8–14 | CI or workflow files changed (higher when one is deleted) |
| `sensitive-path` | 12 | Files under `auth/`, `payments/`, `migrations/`, `crypto/`, `.env`, `Dockerfile`, key material |
| `dependency-added` | 10–16 | New entries in `package.json`, `requirements.txt`, `go.mod`, `Cargo.toml`, `pyproject.toml`, `Gemfile`, `pom.xml` |
| `debug-leftovers` | 7–12 | Added `console.log`, `debugger`, `fmt.Print`, Python `print(`, and friends in source files |
| `lockfile-without-manifest` | 7 | Lockfile changed with no manifest change |
| `binary-changed` | 6 | Binary files in the diff |
| `thin-description` | 6 | PR body is missing or under 40 characters |
| `manifest-without-lockfile` | 5 | Manifest changed with no lockfile change |
| `generated-committed` | 5 | `dist/`, `*.min.js`, `*.map`, `*.snap` and similar in the diff |
| `todo-added` | 0–5 | New `TODO`/`FIXME`/`HACK`/`XXX` markers |
| `commented-code` | 4 | Four or more added comment lines that look like code |
| `formatting-only` | 0 | Added and removed lines are identical once whitespace is ignored |

Adding a rule means adding a function to `RULES` in [`src/analyze.ts`](src/analyze.ts) and a test in [`test/analyze.test.ts`](test/analyze.test.ts). See [CONTRIBUTING.md](CONTRIBUTING.md).

## Configuration

Add an optional `.prbriefrc.json` at the root of the current Git checkout. For example, a project that commits its build output can skip that finding and give large diffs a fixed weight.

```json
{
  "disable": ["generated-committed", "manifest-without-lockfile"],
  "weights": { "large-diff": 4 },
  "failOn": "elevated"
}
```

The CLI looks in the current directory outside a Git checkout. Pass `--config <path>` to use a different file, relative to the working directory or absolute. This replaces the default file. Missing explicit files, invalid settings and unknown rule IDs exit with code 2.

All fields are optional.

- `disable` removes the listed rules from findings, scoring and the checklist. They appear as skipped in `--explain`.
- `weights` sets a fixed integer from 0 to 100 for each listed ID, overriding any scaling. A weight of 0 keeps an informational finding. `possible-secret` always contributes at least 30 points when triggered unless explicitly disabled.
- `failOn` sets the minimum risk level for exit code 1. Choose `low`, `moderate`, `elevated`, `high` or `never` (default). An explicit `--fail-on` takes precedence, including `--fail-on never`.

With a config file, `--format json` includes a `config` object with the disabled IDs, effective weight overrides and final exit threshold. Unlisted rules keep their built-in weights. Without a file, the JSON shape is unchanged.

## CLI reference

```
prbrief [options]

Input (default: working tree diff of the current repo)
  --pr <ref>          owner/repo#123 or a github.com pull request URL
  --diff <path>       Unified diff file, or "-" for stdin
  --base <ref>        Local base ref (diffs base...head)
  --head <ref>        Local head ref (default: HEAD)
  --staged            Diff the staged index

Output
  --format <fmt>      markdown (default) or json
  --lang <lang>       en (default) or zh-CN for Markdown output
  --explain           Show each rule's weight, points and reason
  --output <file>     Also write the brief to a file
  --config <path>     Read JSON settings instead of the repository's .prbriefrc.json
  --fail-on <level>   Exit 1 at or above low | moderate | elevated | high (never to disable)
  --comment           Post/update the sticky comment (needs --pr and a token)
  --github-output     Append risk-level, risk-score, findings-count to $GITHUB_OUTPUT

Other
  -h, --help          Show help
  -v, --version       Print the version
```

Use `prbrief --diff changes.diff --lang zh-CN` for Simplified Chinese Markdown,
including sticky comments. English is the default regardless of the system locale.
JSON, rule IDs, categories, weights and exit thresholds stay unchanged.
Library users can call `renderMarkdown(brief, { lang: 'zh-CN' })`.

Exit codes: `0` ok, `1` `--fail-on` threshold met, `2` usage or runtime error.

Environment: `GITHUB_TOKEN` or `GH_TOKEN` for `--pr` and `--comment`. Local diffs never touch the network.

## As a library

```ts
import { analyze, parseUnifiedDiff, renderMarkdown } from 'prbrief';

const brief = analyze(parseUnifiedDiff(diffText), { title: 'feat: x', body: '...' });
console.log(brief.risk.level, brief.risk.score);
console.log(renderMarkdown(brief));
```

`brief` is plain JSON — see the `Brief` type in [`src/types.ts`](src/types.ts).

Pass settings directly with `analyze(diff, meta, { config })`. The library does no file discovery.

## Design principles

1. **Deterministic.** Same diff in, same brief out. No model, no sampling, no drift.
2. **Offline by default.** The only network call is the GitHub API, and only when you ask for a PR or a comment.
3. **Zero runtime dependencies.** Node 22+ standard library only, so the supply chain is one package: this one.
4. **Advisory.** A low score is not an approval and a high score is not a rejection. The brief points; you decide.
5. **Explainable.** Every point in the score comes from a named finding with a published weight.

## Limitations

- Heuristics, not program analysis: it does not build a call graph or run tests.
- English-only output for now.
- Rules are tuned for mainstream web/backend repositories; expect rough edges on unusual layouts.
- It cannot tell whether the author is a human or an agent — and does not try to.

## Roadmap

- [x] Configuration file (`.prbriefrc.json`) to tune weights and disable rules
- [ ] More ecosystems: `Gemfile`, `pom.xml`, `build.gradle`, `pubspec.yaml`
- [x] Baseline comparison: show what changed in risk since the last push
- [ ] Localization (zh-CN first)

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); rule proposals are the easiest way in.

## License

[MIT](LICENSE)
