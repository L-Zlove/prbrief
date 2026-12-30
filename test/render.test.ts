import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.ts';
import { parseUnifiedDiff } from '../src/parse.ts';
import { COMMENT_MARKER, renderJson, renderMarkdown } from '../src/render.ts';

const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');

const messy = analyze(parseUnifiedDiff(fixture('messy.diff')), {
  title: 'wip: payments',
  body: '',
  author: 'someone',
  repository: 'acme/demo',
  number: 7,
  baseRef: 'main',
  headRef: 'feature/payments',
  commits: 3,
});

test('markdown contains the core sections', () => {
  const md = renderMarkdown(messy);
  assert.match(md, /^## PR review brief/m);
  assert.match(md, /\*\*Risk: high \(\d+\/100\)\*\*/);
  assert.match(md, /### Findings/);
  assert.match(md, /### Review checklist/);
  assert.match(md, /- \[ \] /);
  assert.match(md, /acme\/demo#7/);
  assert.match(md, /@someone/);
  assert.match(md, /main ← feature\/payments/);
  assert.match(md, /\| Area \| Files \| \+ \| − \|/);
});

test('markdown carries the sticky comment marker only when asked', () => {
  assert.ok(!renderMarkdown(messy).includes(COMMENT_MARKER));
  assert.ok(renderMarkdown(messy, { marker: true }).startsWith(COMMENT_MARKER));
});

test('markdown escapes pipes in table cells', () => {
  const brief = analyze(
    {
      files: [{ path: 'src/a|b.ts', status: 'modified', additions: 1, deletions: 0, binary: false }],
      additions: 1,
      deletions: 0,
    },
    { title: 'pipe | title' },
  );
  const md = renderMarkdown(brief);
  assert.ok(md.includes('a\\|b.ts'));
});

test('json round-trips and is pretty printed', () => {
  const json = renderJson(messy);
  const parsed = JSON.parse(json) as typeof messy;
  assert.equal(parsed.schemaVersion, 1);
  assert.equal(parsed.risk.level, 'high');
  assert.equal(parsed.stats.files, 7);
  assert.ok(json.includes('\n  "meta": {'));
});

test('a clean brief says there are no findings', () => {
  const brief = analyze(parseUnifiedDiff(fixture('clean.diff')), { title: 'feat: kb', body: 'x'.repeat(60) });
  const md = renderMarkdown(brief);
  assert.match(md, /No findings/);
});
