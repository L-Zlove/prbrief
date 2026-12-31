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

test('config applies before sorting, scoring, truncation, explanations and the checklist', () => {
  const diff = diffOf([file({ path: 'src/app.ts', additions: 420 }), file({ path: 'dist/app.js', additions: 1 })]);
  const config = { disable: ['generated-committed'], weights: { 'missing-tests': 0, 'large-diff': 20 } };
  const brief = analyze(diff, {}, { config, explain: true, maxFindings: 1 });
  assert.deepEqual(brief.risk, { score: 20, level: 'moderate' });
  assert.equal(brief.findings[0]?.id, 'large-diff');
  assert.equal(brief.findings[0]?.severity, 'high');
  assert.equal(brief.findings[0]?.weight, 20);
  assert.equal(brief.explain?.find((row) => row.id === 'missing-tests')?.points, 0);
  assert.match(brief.explain?.find((row) => row.id === 'generated-committed')?.reason ?? '', /Disabled/);
  assert.ok(brief.checklist.some((item) => item.includes('Ask for tests')));
  assert.ok(!brief.checklist.some((item) => item.includes('generated files')));
});

test('invalid weights are rejected even if no rule fires', () => {
  for (const weight of [-1, 1.5, 101, Infinity, NaN]) {
    const config = { weights: { 'large-diff': weight } };
    assert.throws(() => analyze(diffOf([]), {}, { config }), /config\.weights.*large-diff/);
  }
});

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

test('new dependencies are extracted from Gemfile', () => {
  const diff = parseUnifiedDiff(
    [
      'diff --git a/Gemfile b/Gemfile',
      '--- a/Gemfile',
      '+++ b/Gemfile',
      '@@ -1,5 +1,12 @@',
      ' source "https://rubygems.org"',
      ' gem "sinatra", "~> 3.0"',
      '-gem "thin"',
      '+gem "rails", "~> 7.1"',
      "+gem 'sidekiq'",
      '+gem("puma", ">= 5.0")',
      '+# gem "commented-out"',
      '+ruby "3.3.0"',
      '+gemspec',
      '+gem_group :development',
    ].join('\n'),
  );
  assert.deepEqual(addedDependencies(diff.files).map((d) => d.name), ['rails', 'sidekiq', 'puma']);

  const brief = analyze(diff);
  const finding = brief.findings.find((f) => f.id === 'dependency-added');
  assert.ok(finding);
  assert.match(finding.detail, /rails, sidekiq, puma/);
});

test('removed Gemfile lines produce no dependency-added finding', () => {
  const diff = parseUnifiedDiff(
    [
      'diff --git a/Gemfile b/Gemfile',
      '--- a/Gemfile',
      '+++ b/Gemfile',
      '@@ -1,2 +1,1 @@',
      ' source "https://rubygems.org"',
      '-gem "thin"',
    ].join('\n'),
  );
  assert.deepEqual(addedDependencies(diff.files), []);
  const brief = analyze(diff);
  assert.ok(!brief.findings.some((f) => f.id === 'dependency-added'));
});

test('new dependencies are extracted from pom.xml', () => {
  const diff = parseUnifiedDiff(
    [
      'diff --git a/pom.xml b/pom.xml',
      '--- a/pom.xml',
      '+++ b/pom.xml',
      '@@ -2,4 +2,5 @@',
      '   <groupId>com.example</groupId>',
      '+  <artifactId>my-app</artifactId>',
      '   <version>1.0.0</version>',
      '@@ -10,12 +11,34 @@',
      '   <dependencies>',
      '     <dependency>',
      '       <groupId>org.slf4j</groupId>',
      '       <artifactId>slf4j-api</artifactId>',
      '-      <version>2.0.9</version>',
      '+      <version>2.0.12</version>',
      '     </dependency>',
      '-    <dependency>',
      '-      <groupId>junit</groupId>',
      '-      <artifactId>junit</artifactId>',
      '-    </dependency>',
      '+    <dependency>',
      '+      <groupId>com.google.guava</groupId>',
      '+      <artifactId>guava</artifactId>',
      '+      <version>33.0.0-jre</version>',
      '+      <exclusions>',
      '+        <exclusion>',
      '+          <groupId>com.google.code.findbugs</groupId>',
      '+          <artifactId>jsr305</artifactId>',
      '+        </exclusion>',
      '+      </exclusions>',
      '+    </dependency>',
      '+    <dependency><groupId>org.apache.commons</groupId><artifactId>commons-lang3</artifactId></dependency>',
      '+    <!--',
      '+    <dependency>',
      '+      <groupId>com.example</groupId>',
      '+      <artifactId>commented-lib</artifactId>',
      '+    </dependency>',
      '+    -->',
      '   </dependencies>',
      '@@ -40,3 +62,13 @@',
      '   <build><plugins>',
      '     <plugin>',
      '+      <groupId>org.apache.maven.plugins</groupId>',
      '+      <artifactId>maven-compiler-plugin</artifactId>',
      '+      <dependencies>',
      '+        <dependency>',
      '+          <groupId>com.example</groupId>',
      '+          <artifactId>plugin-only-dep</artifactId>',
      '+        </dependency>',
      '+      </dependencies>',
      '     </plugin>',
      '   </plugins></build>',
      '@@ -55,2 +87,9 @@',
      '   <dependencyManagement><dependencies>',
      '+    <dependency>',
      '+      <groupId>org.springframework.boot</groupId>',
      '+      <artifactId>spring-boot-dependencies</artifactId>',
      '+      <type>pom</type>',
      '+    </dependency>',
      '   </dependencies></dependencyManagement>',
    ].join('\n'),
  );
  assert.deepEqual(
    addedDependencies(diff.files).map((d) => d.name),
    ['guava', 'commons-lang3'],
  );

  const brief = analyze(diff);
  const finding = brief.findings.find((f) => f.id === 'dependency-added');
  assert.ok(finding);
  assert.match(finding.detail, /guava, commons-lang3/);
});

test('removed pom.xml dependency blocks produce no dependency-added finding', () => {
  const diff = parseUnifiedDiff(
    [
      'diff --git a/pom.xml b/pom.xml',
      '--- a/pom.xml',
      '+++ b/pom.xml',
      '@@ -10,6 +10,1 @@',
      '   <dependencies>',
      '-    <dependency>',
      '-      <groupId>junit</groupId>',
      '-      <artifactId>junit</artifactId>',
      '-    </dependency>',
      '   </dependencies>',
    ].join('\n'),
  );
  assert.deepEqual(addedDependencies(diff.files), []);
  const brief = analyze(diff);
  assert.ok(!brief.findings.some((f) => f.id === 'dependency-added'));
});

test('Gemfile handles version replacements, =begin comments, and multiline declarations', () => {
  const diff = parseUnifiedDiff(
    [
      'diff --git a/Gemfile b/Gemfile',
      '--- a/Gemfile',
      '+++ b/Gemfile',
      '@@ -1,6 +1,19 @@',
      '-gem "rails", "~> 7.0"',
      '+gem "rails", "~> 7.1"',
      '+=begin',
      '+gem "block-commented"',
      '+=end',
      ' =begin',
      '+gem "context-block-commented"',
      ' =end',
      '+gem(',
      '+  "sidekiq",',
      '+  "~> 7.2"',
      '+)',
      '-gem(',
      '-  "nokogiri",',
      '-  "~> 1.15"',
      '-)',
      '+gem(',
      '+  "nokogiri",',
      '+  "~> 1.16"',
      '+)',
    ].join('\n'),
  );
  assert.deepEqual(addedDependencies(diff.files).map((d) => d.name), ['sidekiq']);
});

test('pom.xml handles compact single-line XML and inline exclusions in document order', () => {
  const diff = parseUnifiedDiff(
    [
      'diff --git a/pom.xml b/pom.xml',
      '--- a/pom.xml',
      '+++ b/pom.xml',
      '@@ -1,2 +1,5 @@',
      '+<dependency><artifactId>first-lib</artifactId></dependency><dependency><artifactId>second-lib</artifactId></dependency>',
      '+<artifactId>my-project</artifactId><dependencies><dependency><artifactId>third-lib</artifactId></dependency></dependencies>',
      '+<dependency><artifactId>outer-lib</artifactId><exclusions><exclusion><artifactId>excluded-lib</artifactId></exclusion></exclusions></dependency>',
      '+<plugin/><dependency><artifactId>after-self-close</artifactId></dependency>',
    ].join('\n'),
  );
  assert.deepEqual(
    addedDependencies(diff.files).map((d) => d.name),
    ['first-lib', 'second-lib', 'third-lib', 'outer-lib', 'after-self-close'],
  );
});

test('pom.xml documents hunk-boundary limitation when enclosing tags are outside the diff', () => {
  // Without the opening <plugin> or <!-- tag in the hunk, a diff-only parser cannot infer it.
  const diff = parseUnifiedDiff(
    [
      'diff --git a/pom.xml b/pom.xml',
      '--- a/pom.xml',
      '+++ b/pom.xml',
      '@@ -50,2 +50,5 @@',
      '   <dependencies>',
      '+    <dependency>',
      '+      <artifactId>no-enclosing-context</artifactId>',
      '+    </dependency>',
      '   </dependencies>',
    ].join('\n'),
  );
  assert.deepEqual(addedDependencies(diff.files).map((d) => d.name), ['no-enclosing-context']);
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
