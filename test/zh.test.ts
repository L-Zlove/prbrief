import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.ts';
import { parseUnifiedDiff } from '../src/parse.ts';
import { COMMENT_MARKER, parseComment, renderMarkdown } from '../src/render.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const diffText = [
  'diff --git a/src/example.ts b/src/example.ts',
  '--- a/src/example.ts',
  '+++ b/src/example.ts',
  '@@ -1 +1 @@',
  '-export const label = "old";',
  '+export const label = "new";',
  '',
].join('\n');
const han = /\p{Script=Han}/u;

function runCli(args: string[], input = diffText) {
  return spawnSync(process.execPath, [cli, '--diff', '-', ...args], {
    cwd: root,
    input,
    encoding: 'utf8',
    env: { PATH: process.env.PATH },
  });
}

test('CLI defaults to English, and explicit en preserves its bytes', () => {
  const implicit = runCli(['--explain']);
  const explicit = runCli(['--lang', 'en', '--explain']);
  assert.equal(implicit.status, 0);
  assert.equal(explicit.status, 0);
  assert.match(implicit.stdout, /^## PR review brief\b/m);
  assert.deepEqual(explicit.stdout, implicit.stdout);
});

test('CLI accepts zh-CN and translates the report without changing numeric data or paths', () => {
  const english = runCli(['--lang=en', '--explain']);
  const chinese = runCli(['--lang=zh-CN', '--explain']);
  assert.equal(english.status, 0);
  assert.equal(chinese.status, 0);
  assert.equal(chinese.stderr, '');
  assert.match(chinese.stdout.split('\n')[0]!, han);
  assert.notEqual(chinese.stdout, english.stdout);
  assert.match(chinese.stdout, /src\/example\.ts/);
  const brief = analyze(parseUnifiedDiff(diffText), {}, { explain: true });
  assert.ok(chinese.stdout.includes(`${brief.risk.score}/100`));
  assert.equal(
    chinese.stdout.split('\n').filter((line) => line.startsWith('### ')).length,
    english.stdout.split('\n').filter((line) => line.startsWith('### ')).length,
  );
});

test('invalid or missing --lang values are usage errors', () => {
  for (const args of [
    ['--lang', 'fr'],
    ['--lang'],
    ['--lang='],
    ['--lang', '--format', 'json'],
  ]) {
    const result = runCli(args);
    assert.equal(result.status, 2, args.join(' '));
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /--lang/, args.join(' '));
  }
});

test('JSON and exit status are identical in either language', () => {
  const args = ['--format', 'json', '--explain', '--fail-on', 'low'];
  const implicit = runCli(args);
  assert.equal(implicit.status, 1);
  for (const lang of ['en', 'zh-CN']) {
    const explicit = runCli([...args, '--lang', lang]);
    assert.equal(explicit.status, implicit.status);
    assert.equal(explicit.stdout, implicit.stdout);
  }
});

test('every analyzer rule has a Chinese title and localization preserves machine IDs', async () => {
  const { zhTitles } = await import('../src/zh.ts');
  const brief = analyze(parseUnifiedDiff(diffText), {}, { explain: true });
  assert.ok(brief.explain?.length);
  const ids = brief.explain.map(({ id }) => id);
  assert.deepEqual(Object.keys(zhTitles).sort(), [...ids].sort());
  for (const id of ids) {
    assert.match(zhTitles[id]!, han, id);
  }
  const markdown = renderMarkdown(brief, { lang: 'zh-CN' });
  for (const { id } of brief.findings) {
    assert.ok(markdown.includes(zhTitles[id]!), id);
  }
  for (const id of ids) {
    assert.ok(markdown.includes(id), id);
  }
});

test('Chinese sticky comments round-trip the same risk and findings as English', () => {
  for (const brief of [
    analyze(parseUnifiedDiff(diffText), {}, { explain: true }),
    analyze({ files: [], additions: 0, deletions: 0 }),
  ]) {
    const expected = {
      risk: brief.risk,
      findings: brief.findings.map(({ id, weight }) => ({ id, weight })),
    };
    for (const lang of ['en', 'zh-CN'] as const) {
      const md = renderMarkdown(brief, { marker: true, lang });
      assert.ok(md.startsWith(COMMENT_MARKER));
      assert.deepEqual(parseComment(md), expected);
      assert.deepEqual(parseComment(md.replace(/\n/g, '\r\n')), expected);
      assert.ok(!renderMarkdown(brief, { lang }).includes(COMMENT_MARKER));
      if (lang === 'zh-CN') assert.match(md, han);
    }
  }
});
