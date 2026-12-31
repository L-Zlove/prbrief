import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const fixture = (name: string): string => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

function runCli(args: string[], cwd = root) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
}

test('cli renders a markdown brief from a diff file', () => {
  const { stdout, status } = runCli(['--diff', fixture('clean.diff')]);
  assert.equal(status, 0);
  assert.match(stdout, /## PR review brief/);
  assert.match(stdout, /Risk: low/);
  assert.doesNotMatch(stdout, /### Score breakdown/);
  assert.doesNotMatch(stdout, /since last review|prbrief:rule/);
});

test('cli emits valid json', () => {
  const { stdout, status } = runCli(['--diff', fixture('messy.diff'), '--format', 'json']);
  assert.equal(status, 0);
  const brief = JSON.parse(stdout) as { risk: { level: string }; findings: unknown[] };
  assert.equal(brief.risk.level, 'high');
  assert.ok(brief.findings.length > 0);
  assert.ok(!('explain' in brief));
  assert.ok(!('config' in brief));
  assert.ok(!('delta' in brief));
});

test('cli --explain adds a Markdown section or JSON field without changing the score', () => {
  const args = ['--diff', fixture('messy.diff'), '--explain', '--format'];
  const markdown = runCli([...args, 'markdown']);
  assert.equal(markdown.status, 0);
  assert.match(markdown.stdout, /### Score breakdown/);
  assert.match(markdown.stdout, /possible-secret` \| Triggered \| 30 \| \+30 \| src\//);
  assert.match(markdown.stdout, /large-diff` \| Skipped \| 4 \| 0 \|/);

  const json = runCli([...args, 'json']);
  assert.equal(json.status, 0);
  const { explain, ...brief } = JSON.parse(json.stdout);
  assert.deepEqual(brief, JSON.parse(runCli(['--diff', fixture('messy.diff'), '--format', 'json']).stdout));
  assert.equal(explain[0].id, 'possible-secret');
  assert.equal(explain[0].points, 30);
});

test('cli exits 1 when --fail-on is met and 0 when it is not', () => {
  const fail = runCli(['--diff', fixture('messy.diff'), '--fail-on', 'high']);
  assert.equal(fail.status, 1);
  const pass = runCli(['--diff', fixture('clean.diff'), '--fail-on', 'high']);
  assert.equal(pass.status, 0);
});

test('cli discovers config at the Git root and records the effective exit threshold', (t) => {
  const repo = mkdtempSync(join(tmpdir(), 'prbrief-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q'], { cwd: repo });
  const cwd = join(repo, 'nested');
  mkdirSync(cwd);
  const patch = join(cwd, 'app.diff');
  writeFileSync(patch, 'diff --git a/src/app.ts b/src/app.ts\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -0,0 +1 @@\n+export const n = 1;\n');
  const args = ['--diff', patch, '--format', 'json'];
  const plain = runCli(args, cwd);
  assert.equal(plain.status, 0);
  assert.equal(plain.stdout, runCli(args).stdout);

  const file = join(repo, '.prbriefrc.json');
  const weights = { 'missing-tests': 45 };
  writeFileSync(file, JSON.stringify({ weights, failOn: 'elevated' }));
  const fail = runCli(args, cwd);
  assert.equal(fail.status, 1);
  const brief = JSON.parse(fail.stdout);
  assert.deepEqual(brief.risk, { score: 45, level: 'elevated' });
  assert.deepEqual(brief.config, { disable: [], weights, failOn: 'elevated' });
  const pass = runCli([...args, '--fail-on', 'never'], cwd);
  assert.equal(pass.status, 0);
  assert.equal(JSON.parse(pass.stdout).config.failOn, 'never');

  writeFileSync(file, '{');
  const config = { disable: ['missing-tests'], weights: { 'large-diff': 4 }, failOn: 'elevated' };
  writeFileSync(join(cwd, 'custom.json'), JSON.stringify(config));
  const explicit = runCli([...args, '--config', 'custom.json'], cwd);
  assert.equal(explicit.status, 0);
  assert.equal(JSON.parse(explicit.stdout).risk.score, 0);
  assert.deepEqual(JSON.parse(explicit.stdout).config, config);
});

test('cli reports invalid config and missing explicit paths as usage errors', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'prbrief-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const args = ['--diff', fixture('clean.diff'), '--config=config.json'];
  for (const [text, message] of [
    [undefined, /config\.json/],
    ['{', /Invalid JSON.*config\.json/],
    ['null', /JSON object/],
    ['{"disabled":[]}', /Unknown config field "disabled"/],
    ['{"disable":[1]}', /config\.disable/],
    ['{"weights":[]}', /config\.weights/],
    ['{"weights":{"large-diff":"4"}}', /config\.weights.*large-diff/],
    ['{"weights":{"large-dif":4}}', /Unknown rule ID "large-dif"/],
    ['{"disable":["missing-test"]}', /Unknown rule ID "missing-test"/],
    ['{"failOn":"critical"}', /config\.failOn/],
  ] as const) {
    if (text !== undefined) writeFileSync(join(cwd, 'config.json'), text);
    const result = runCli(args, cwd);
    assert.equal(result.status, 2);
    assert.match(result.stderr, message);
    assert.equal(result.stdout, '');
  }
  assert.match(runCli(['--config'], cwd).stderr, /Missing value for --config/);
});

test('cli reads a diff from stdin', () => {
  const text = readFileSync(fixture('clean.diff'), 'utf8');
  const stdout = execFileSync(process.execPath, [cli, '--diff', '-', '--format', 'json'], {
    cwd: root,
    input: text,
    encoding: 'utf8',
  });
  const brief = JSON.parse(stdout) as { stats: { files: number } };
  assert.equal(brief.stats.files, 3);
});

test('cli prints help and version', () => {
  const help = runCli(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage/);
  assert.match(help.stdout, /--fail-on/);
  assert.match(help.stdout, /--config/);
  assert.match(help.stdout, /--explain/);

  const version = runCli(['--version']);
  assert.equal(version.status, 0);
  assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test('cli rejects unknown options with exit code 2', () => {
  const result = runCli(['--nope']);
  assert.equal(result.status, 2);
});
