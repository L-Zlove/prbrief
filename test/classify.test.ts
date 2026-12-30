import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, isLockfile, isManifest, isTestFile, isCiFile, isGenerated, extension, basename } from '../src/classify.ts';

const cases: [string, string][] = [
  ['src/auth/session.ts', 'source'],
  ['lib/util.py', 'source'],
  ['cmd/main.go', 'source'],
  ['tests/session.test.ts', 'test'],
  ['src/__tests__/App.test.tsx', 'test'],
  ['test_parser.py', 'test'],
  ['pkg/handler_test.go', 'test'],
  ['README.md', 'docs'],
  ['docs/guide/getting-started.mdx', 'docs'],
  ['CHANGELOG.md', 'docs'],
  ['package.json', 'config'],
  ['tsconfig.json', 'config'],
  ['Dockerfile', 'config'],
  ['requirements.txt', 'config'],
  ['package-lock.json', 'lockfile'],
  ['pnpm-lock.yaml', 'lockfile'],
  ['Cargo.lock', 'lockfile'],
  ['go.sum', 'lockfile'],
  ['.github/workflows/ci.yml', 'ci'],
  ['.gitlab-ci.yml', 'ci'],
  ['dist/index.js', 'generated'],
  ['src/bundle.min.js', 'generated'],
  ['assets/logo.png', 'assets'],
  ['LICENSE', 'docs'],
  ['scripts/release.sh', 'source'],
];

test('classifies common paths', () => {
  for (const [path, expected] of cases) {
    assert.equal(classify(path), expected, path);
  }
});

test('predicates are consistent with classify', () => {
  assert.equal(isLockfile('package-lock.json'), true);
  assert.equal(isLockfile('src/lock.ts'), false);
  assert.equal(isManifest('package.json'), true);
  assert.equal(isManifest('src/package.json.ts'), false);
  assert.equal(isTestFile('src/a.spec.ts'), true);
  assert.equal(isTestFile('src/a.ts'), false);
  assert.equal(isCiFile('.github/workflows/release.yml'), true);
  assert.equal(isGenerated('coverage/lcov.info'), true);
  assert.equal(isGenerated('src/coverage.ts'), false);
});

test('path helpers', () => {
  assert.equal(basename('a/b/c.ts'), 'c.ts');
  assert.equal(basename('c.ts'), 'c.ts');
  assert.equal(extension('a/b/c.test.ts'), 'ts');
  assert.equal(extension('Makefile'), '');
});
