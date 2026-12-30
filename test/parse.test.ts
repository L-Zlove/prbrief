import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseUnifiedDiff, addedLines, removedLines } from '../src/parse.ts';

const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');

test('parses a messy multi-file diff', () => {
  const diff = parseUnifiedDiff(fixture('messy.diff'));
  assert.equal(diff.files.length, 7);

  const byPath = new Map(diff.files.map((f) => [f.path, f]));

  const session = byPath.get('src/auth/session.ts');
  assert.ok(session, 'session.ts present');
  assert.equal(session.status, 'modified');
  assert.equal(session.additions, 3);
  assert.equal(session.deletions, 0);
  assert.equal(session.binary, false);

  const charge = byPath.get('src/payments/charge.ts');
  assert.ok(charge, 'charge.ts present');
  assert.equal(charge.status, 'added');
  assert.equal(charge.additions, 13);
  assert.equal(charge.deletions, 0);

  const removedTest = byPath.get('tests/session.test.ts');
  assert.ok(removedTest, 'deleted test present');
  assert.equal(removedTest.status, 'deleted');
  assert.equal(removedTest.deletions, 6);
  assert.equal(removedTest.additions, 0);

  const pkg = byPath.get('package.json');
  assert.ok(pkg);
  assert.equal(pkg.additions, 2);

  const logo = byPath.get('assets/logo.png');
  assert.ok(logo);
  assert.equal(logo.binary, true);
  assert.equal(logo.additions, 0);

  const renamed = byPath.get('src/new-name.ts');
  assert.ok(renamed, 'renamed target present');
  assert.equal(renamed.status, 'renamed');
  assert.equal(renamed.oldPath, 'src/old-name.ts');
  assert.equal(renamed.additions, 1);
  assert.equal(renamed.deletions, 1);
});

test('totals equal the sum of per-file counts', () => {
  const diff = parseUnifiedDiff(fixture('messy.diff'));
  const additions = diff.files.reduce((s, f) => s + f.additions, 0);
  const deletions = diff.files.reduce((s, f) => s + f.deletions, 0);
  assert.equal(diff.additions, additions);
  assert.equal(diff.deletions, deletions);
});

test('does not count --- and +++ headers as content', () => {
  const diff = parseUnifiedDiff(
    [
      'diff --git a/a.txt b/a.txt',
      '--- a/a.txt',
      '+++ b/a.txt',
      '@@ -1 +1 @@',
      '-old',
      '+new',
    ].join('\n'),
  );
  assert.equal(diff.files.length, 1);
  assert.equal(diff.additions, 1);
  assert.equal(diff.deletions, 1);
});

test('handles a plain unified diff without git headers', () => {
  const diff = parseUnifiedDiff(['--- a/foo.ts', '+++ b/foo.ts', '@@ -1,2 +1,3 @@', ' const a = 1;', '+const b = 2;', ' export { a };'].join('\n'));
  assert.equal(diff.files.length, 1);
  const file = diff.files[0];
  assert.ok(file);
  assert.equal(file.path, 'foo.ts');
  assert.equal(file.additions, 1);
  assert.equal(file.deletions, 0);
});

test('ignores "\\ No newline at end of file" markers', () => {
  const diff = parseUnifiedDiff(
    ['diff --git a/a.txt b/a.txt', '--- a/a.txt', '+++ b/a.txt', '@@ -1 +1 @@', '-old', '\\ No newline at end of file', '+new', '\\ No newline at end of file'].join('\n'),
  );
  assert.equal(diff.files[0]?.additions, 1);
  assert.equal(diff.files[0]?.deletions, 1);
});

test('addedLines and removedLines strip diff markers', () => {
  const patch = ['@@ -1,2 +1,2 @@', ' keep', '-old', '+new'].join('\n');
  assert.deepEqual(addedLines(patch), ['new']);
  assert.deepEqual(removedLines(patch), ['old']);
});

test('empty input yields an empty diff', () => {
  const diff = parseUnifiedDiff('');
  assert.equal(diff.files.length, 0);
  assert.equal(diff.additions, 0);
});
