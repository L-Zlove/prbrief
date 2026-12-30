import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const fixture = (name: string): string => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

function runCli(args: string[]): { stdout: string; status: number } {
  try {
    const stdout = execFileSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
    return { stdout, status: 0 };
  } catch (error) {
    const err = error as { status?: number; stdout?: string };
    return { stdout: err.stdout ?? '', status: err.status ?? 1 };
  }
}

test('cli renders a markdown brief from a diff file', () => {
  const { stdout, status } = runCli(['--diff', fixture('clean.diff')]);
  assert.equal(status, 0);
  assert.match(stdout, /## PR review brief/);
  assert.match(stdout, /Risk: low/);
});

test('cli emits valid json', () => {
  const { stdout, status } = runCli(['--diff', fixture('messy.diff'), '--format', 'json']);
  assert.equal(status, 0);
  const brief = JSON.parse(stdout) as { risk: { level: string }; findings: unknown[] };
  assert.equal(brief.risk.level, 'high');
  assert.ok(brief.findings.length > 0);
});

test('cli exits 1 when --fail-on is met and 0 when it is not', () => {
  const fail = runCli(['--diff', fixture('messy.diff'), '--fail-on', 'high']);
  assert.equal(fail.status, 1);
  const pass = runCli(['--diff', fixture('clean.diff'), '--fail-on', 'high']);
  assert.equal(pass.status, 0);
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

  const version = runCli(['--version']);
  assert.equal(version.status, 0);
  assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test('cli rejects unknown options with exit code 2', () => {
  const result = runCli(['--nope']);
  assert.equal(result.status, 2);
});
