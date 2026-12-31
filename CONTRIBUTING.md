# Contributing to prbrief

Thanks for considering a contribution. This project is small on purpose: a single package, zero runtime dependencies, and one test command. You should be able to go from `git clone` to a merged pull request without reading much.

## Setup

Requires Node 22.6 or newer (the test suite runs TypeScript directly via Node's type stripping).

```bash
git clone https://github.com/L-Zlove/prbrief.git
cd prbrief
npm ci
npm run check   # typecheck + tests + build
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm test` | Runs `node --test` over `test/*.test.ts` |
| `npm run typecheck` | Type-checks `src/` and `test/` with no emit |
| `npm run build` | Compiles `src/` to `dist/` |
| `npm run check` | All three, in order |

`dist/` is committed because the GitHub Action runs straight from the repository. **If you change anything in `src/`, run `npm run build` and commit `dist/` in the same pull request.** CI fails otherwise.

## Project layout

```
src/
  cli.ts        argument parsing, input selection, exit codes
  analyze.ts    rules, weights, risk score, checklist
  classify.ts   path → category (source, test, docs, config, lockfile, generated, …)
  parse.ts      unified diff parser
  render.ts     markdown and json output
  git.ts        local git diffs
  github.ts     GitHub API: fetch a PR, upsert the sticky comment
  types.ts      the Brief shape (public JSON contract)
test/
  fixtures/     hand-written diffs used by the tests
```

## Adding a rule

A rule returns a result for each finding it can produce. Include a reason even when it skips a finding so `--explain` can account for every rule.

1. Write the rule in `src/analyze.ts`:

   ```ts
   function ruleTooManyFiles(ctx: Ctx): RuleResult[] {
     const rule = { id: 'too-many-files', weight: 8 };
     if (ctx.files.length <= 50) return [{ ...rule, reason: 'At most 50 files changed.' }];
     return [
       makeFinding(
         rule,
         `${ctx.files.length} files changed.`, // short reason for --explain
         'Too many files', // short title, shown in the brief
         'More than 50 files changed in one pull request.', // one sentence of why it matters
       ),
     ];
   }
   ```

2. Register it in the `RULES` array. Use a stable kebab-case ID and a weight of 0 for info, 4–9 for low, 10–19 for medium, or 20+ for high.
3. Add a test to `test/analyze.test.ts` covering both the firing and the not-firing case.
4. If the rule should produce a checklist item, add it in `buildChecklist`.
5. Update the rule table in `README.md` and add a line to `CHANGELOG.md`.

Rules must be deterministic, side-effect free, and must not perform I/O or network calls. If a rule needs a new file type, extend `classify.ts` and add cases to `test/classify.test.ts`.

## Guidelines

- **Keep the diff small.** One concern per pull request. This project's own tool will tell you if it is not.
- **Test behaviour, not implementation.** Assert on findings, scores, and rendered output.
- **No new runtime dependencies.** If you believe one is necessary, open an issue first and explain why the standard library is not enough.
- **Weights are a judgement call.** Justify a new weight in the pull request description; expect it to be discussed.
- **Commit messages** follow [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `test:`, `chore:`.
- **Formatting** is enforced by `.editorconfig`: two spaces, LF line endings, UTF-8.

## Pull request process

1. Open an issue first for anything larger than a bug fix or a new rule.
2. Fill in the pull request template — the "what and why" matters more than the diff.
3. Make sure `npm run check` passes and `dist/` is current.
4. A maintainer reviews within a few days. Reviews focus on: is the rule sound, is it tested, is the weight defensible.

## Reporting bugs

Open an issue with the [bug report template](.github/ISSUE_TEMPLATE/bug_report.yml) and include a minimal diff that reproduces the problem. `prbrief --diff repro.diff --format json` output is ideal.

## Code of conduct

Participation is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
