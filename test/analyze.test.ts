import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { analyze, addedDependencies } from '../src/analyze.ts';
import { parseUnifiedDiff } from '../src/parse.ts';
import type { Diff, FileChange } from '../src/types.ts';

const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');

function file(partial: Partial<FileChange> & { path: string }): FileChange {
  return {
    status: 'modified',
    additions: 0,
    deletions: 0,
    binary: false,
    ...partial,
  };
}

function diffOf(files: FileChange[]): Diff {
  return {
    files,
    additions: files.reduce((s, f) => s + f.additions, 0),
    deletions: files.reduce((s, f) => s + f.deletions, 0),
  };
}

test('a small, tested, documented change scores low', () => {
  const brief = analyze(parseUnifiedDiff(fixture('clean.diff')), {
    title: 'feat: format kilobytes',
    body: 'Adds a KB branch to formatBytes and covers it with a test.',
  });
  assert.equal(brief.risk.level, 'low');
  assert.ok(brief.risk.score < 20, `score was ${brief.risk.score}`);
  assert.deepEqual(brief.findings, []);
  assert.equal(brief.stats.files, 3);
  assert.equal(brief.stats.additions, 7);
  assert.deepEqual(
    brief.breakdown.map((b) => b.category),
    ['source', 'test', 'docs'],
  );
});

test('source changes without tests are flagged', () => {
  const brief = analyze(diffOf([file({ path: 'src/parser.ts', additions: 40, deletions: 5 })]));
  const ids = brief.findings.map((f) => f.id);
  assert.ok(ids.includes('missing-tests'));
  const finding = brief.findings.find((f) => f.id === 'missing-tests');
  assert.equal(finding?.severity, 'medium');
});

test('a test file in the diff clears the missing-tests finding', () => {
  const brief = analyze(
    diffOf([
      file({ path: 'src/parser.ts', additions: 40, deletions: 5 }),
      file({ path: 'test/parser.test.ts', additions: 30, deletions: 0 }),
    ]),
  );
  assert.ok(!brief.findings.some((f) => f.id === 'missing-tests'));
});

test('a messy diff triggers the expected findings', () => {
  const brief = analyze(parseUnifiedDiff(fixture('messy.diff')), {
    title: 'wip: payments',
    body: '',
    author: 'someone',
  });
  const ids = new Set(brief.findings.map((f) => f.id));
  for (const expected of [
    'missing-tests',
    'tests-deleted',
    'dependency-added',
    'possible-secret',
    'debug-leftovers',
    'sensitive-path',
    'binary-changed',
    'todo-added',
    'thin-description',
  ]) {
    assert.ok(ids.has(expected), `expected finding ${expected}, got ${[...ids].join(', ')}`);
  }
  assert.equal(brief.risk.level, 'high');
  assert.ok(brief.risk.score <= 100);
  assert.ok(brief.findings.length > 0);
  // Findings are sorted by weight, descending.
  for (let i = 1; i < brief.findings.length; i += 1) {
    assert.ok((brief.findings[i - 1]?.weight ?? 0) >= (brief.findings[i]?.weight ?? 0));
  }
});

test('new dependencies are extracted from package.json', () => {
  const diff = parseUnifiedDiff(fixture('messy.diff'));
  const names = addedDependencies(diff.files).map((d) => d.name);
  assert.ok(names.includes('left-pad'));
  assert.ok(names.includes('node-fetch'));
  assert.ok(!names.includes('express'), 'existing dependency must not be reported');
});

test('new dependencies are extracted from requirements.txt and go.mod', () => {
  const py = parseUnifiedDiff(
    [
      'diff --git a/requirements.txt b/requirements.txt',
      '--- a/requirements.txt',
      '+++ b/requirements.txt',
      '@@ -1,2 +1,3 @@',
      ' requests==2.31.0',
      '+httpx==0.27.0',
      ' flask==3.0.0',
    ].join('\n'),
  );
  assert.deepEqual(addedDependencies(py.files).map((d) => d.name), ['httpx']);

  const go = parseUnifiedDiff(
    [
      'diff --git a/go.mod b/go.mod',
      '--- a/go.mod',
      '+++ b/go.mod',
      '@@ -3,3 +3,4 @@',
      ' require (',
      ' \tgithub.com/a/b v1.0.0',
      '+\tgithub.com/c/d v1.2.3',
      ' )',
    ].join('\n'),
  );
  assert.deepEqual(addedDependencies(go.files).map((d) => d.name), ['github.com/c/d']);
});

test('formatting-only changes are informational, not risk', () => {
  const patch = ['@@ -1,2 +1,2 @@', '-  const a = 1;', '-  const b = 2;', '+const a = 1;', '+const b = 2;'].join('\n');
  const brief = analyze(
    diffOf([
      file({ path: 'src/fmt.ts', additions: 2, deletions: 2, patch }),
      file({ path: 'test/fmt.test.ts', additions: 1, deletions: 0 }),
    ]),
  );
  const finding = brief.findings.find((f) => f.id === 'formatting-only');
  assert.ok(finding);
  assert.equal(finding.severity, 'info');
  assert.equal(finding.weight, 0);
  assert.ok(brief.risk.score < 20);
});

test('placeholder credentials are not reported as secrets', () => {
  const patch = ['@@ -1 +1,2 @@', '+const apiKey = "your_api_key_here_example";'].join('\n');
  const brief = analyze(diffOf([file({ path: 'src/config.ts', additions: 1, patch }), file({ path: 'test/config.test.ts', additions: 1 })]));
  assert.ok(!brief.findings.some((f) => f.id === 'possible-secret'));
});

test('real-looking credentials are reported', () => {
  const patch = ['@@ -1 +1,2 @@', '+const token = "ghp_0123456789abcdefghijklmnopqrstuvwxyz";'].join('\n');
  const brief = analyze(diffOf([file({ path: 'src/config.ts', additions: 1, patch }), file({ path: 'test/config.test.ts', additions: 1 })]));
  assert.ok(brief.findings.some((f) => f.id === 'possible-secret'));
});

test('maxFindings caps the list without changing the score', () => {
  const diff = parseUnifiedDiff(fixture('messy.diff'));
  const full = analyze(diff, { title: 'x', body: '' });
  const capped = analyze(diff, { title: 'x', body: '' }, { maxFindings: 2 });
  assert.equal(capped.findings.length, 2);
  assert.equal(capped.risk.score, full.risk.score);
  assert.ok(capped.checklist.length > 0);
});

test('an empty diff is low risk and says so', () => {
  const brief = analyze(diffOf([]));
  assert.equal(brief.risk.level, 'low');
  assert.equal(brief.risk.score, 0);
  assert.deepEqual(brief.findings, []);
  assert.ok(brief.checklist.some((item) => item.includes('small and scoped')));
});

test('deleted CI workflow is weighted above an edited one', () => {
  const edited = analyze(diffOf([file({ path: '.github/workflows/ci.yml', additions: 2, deletions: 1 })]));
  const deleted = analyze(diffOf([file({ path: '.github/workflows/ci.yml', status: 'deleted', additions: 0, deletions: 30 })]));
  const e = edited.findings.find((f) => f.id === 'ci-changed');
  const d = deleted.findings.find((f) => f.id === 'ci-changed');
  assert.ok(e && d);
  assert.ok(d.weight > e.weight);
});

test('a single huge file is flagged', () => {
  const brief = analyze(
    diffOf([
      file({ path: 'src/big.ts', additions: 900, deletions: 0 }),
      file({ path: 'test/big.test.ts', additions: 20, deletions: 0 }),
    ]),
  );
  assert.ok(brief.findings.some((f) => f.id === 'single-file-heavy'));
});
