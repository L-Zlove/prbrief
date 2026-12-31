import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.ts';
import { parseUnifiedDiff } from '../src/parse.ts';
import { COMMENT_MARKER, renderJson, renderMarkdown } from '../src/render.ts';

const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');

const messyDiff = parseUnifiedDiff(fixture('messy.diff'));
const messy = analyze(messyDiff, {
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

test('explain shows all 65 points even when findings are truncated', () => {
  // Reuse the fixture match in a document to isolate it from source-only debug checks.
  const path = messy.findings.find((f) => f.id === 'possible-secret')?.files?.[0];
  const sample = messyDiff.files.find((file) => file.path === path);
  assert.ok(sample);
  const files = [
    { ...sample, path: 'docs/[a|b].md', additions: 3, deletions: 0 },
    ...['a', 'b', 'c'].map((name) => ({
      path: `src/${name}.ts`, status: 'modified' as const, additions: 139, deletions: 0, binary: false,
    })),
  ];
  const brief = analyze({ files, additions: 420, deletions: 0 }, {}, { explain: true, maxFindings: 1 });
  assert.equal(brief.findings.length, 1);
  const md = renderMarkdown(brief);
  assert.ok(md.includes('possible-secret` | Triggered | 30 | +30 | docs/\\[a\\|b\\].md'));
  assert.match(md, /missing-tests` \| Triggered \| 26 \| \+26 \| 3 source files changed/);
  assert.match(md, /large-diff` \| Triggered \| 9 \| \+9 \| 420 changed lines/);
  assert.match(md, /thin-description` \| Skipped \| 6 \| 0 \| No PR metadata/);
  assert.match(md, /Total = 65 elevated/);
});

test('JSON explains every rule including informational findings, skipped alternatives and capped points', () => {
  const brief = analyze(messyDiff, {}, { explain: true });
  const { explain, risk } = JSON.parse(renderJson(brief)) as typeof brief;
  assert.ok(explain);
  assert.equal(explain.length, 19);
  assert.equal(new Set(explain.map((row) => row.id)).size, explain.length);
  assert.deepEqual(explain.filter((row) => row.triggered).map((row) => row.id), brief.findings.map((f) => f.id));
  for (const row of explain) {
    assert.ok(row.reason);
    assert.equal(row.points, row.triggered ? row.weight : 0);
  }
  assert.equal(explain.find((row) => row.id === 'todo-added')?.points, 0);
  assert.match(explain.find((row) => row.id === 'tests-shrunk')?.reason ?? '', /deletions take precedence/);
  const total = explain.reduce((sum, row) => sum + row.points, 0);
  assert.ok(total > risk.score);
  assert.equal(risk.score, 100);
  assert.ok(renderMarkdown(brief).includes(`Total = 100 high** (capped from ${total})`));
});

test('effective config preserves the possible-secret floor unless explicitly disabled', () => {
  const { explain } = analyze(messyDiff, {}, { explain: true });
  assert.ok(explain);
  const otherIds = explain.map((row) => row.id).filter((id) => id !== 'possible-secret');
  const config = { disable: otherIds, weights: { 'possible-secret': 0 } };
  const brief = analyze(messyDiff, {}, { config, explain: true });
  assert.equal(brief.risk.score, 30);
  assert.equal(brief.findings[0]?.weight, 30);
  assert.equal(brief.explain?.[0]?.points, 30);
  assert.equal(JSON.parse(renderJson(brief)).config.weights['possible-secret'], 30);
  assert.equal(config.weights['possible-secret'], 0);

  const disabled = analyze(messyDiff, {}, { config: { ...config, disable: [...otherIds, 'possible-secret'] } });
  assert.equal(disabled.risk.score, 0);
  assert.deepEqual(disabled.findings, []);
  assert.deepEqual(disabled.config?.weights, {});
});

test('clean diffs explain skips and disabling explain preserves both output formats', () => {
  const diff = parseUnifiedDiff(fixture('clean.diff'));
  const plain = analyze(diff);
  const disabled = analyze(diff, {}, { explain: false });
  assert.ok(!('explain' in plain));
  assert.equal(renderMarkdown(disabled), renderMarkdown(plain));
  assert.equal(renderJson(disabled), renderJson(plain));

  const explained = analyze(diff, {}, { explain: true });
  assert.ok(explained.explain?.every((row) => !row.triggered && row.points === 0));
  assert.match(renderMarkdown(explained), /Tests were added or updated/);
  assert.match(renderMarkdown(explained), /Total = 0 low/);
});
