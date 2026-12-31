import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, diffBriefs } from '../src/analyze.ts';
import { upsertComment } from '../src/github.ts';
import { COMMENT_MARKER, parseComment, renderJson, renderMarkdown } from '../src/render.ts';
import type { AnalyzeOptions, Brief } from '../src/types.ts';

const empty = { files: [], additions: 0, deletions: 0 };
const clean = analyze(empty);
const thin = analyze(empty, { title: 'Fix typo', body: '' });
const source = (additions: number, options?: AnalyzeOptions) => analyze({
  files: [{ path: 'src/a.ts', status: 'modified', additions, deletions: 0, binary: false }],
  additions, deletions: 0,
}, {}, options);
const sticky = (brief: Brief) => renderMarkdown(brief, { marker: true });

test('an updated comment and JSON compare the same findings and risk levels', () => {
  const previous = parseComment(sticky(thin).replace(/\n/g, '\r\n'));
  assert.ok(previous);
  const current = source(85);
  current.delta = diffBriefs(previous, current);
  assert.deepEqual(JSON.parse(renderJson(current)).delta, {
    previousScore: 6,
    previousLevel: 'low',
    newFindings: [{ id: 'missing-tests', weight: 26 }, { id: 'large-diff', weight: 4 }],
    resolvedFindings: [{ id: 'thin-description', weight: 6 }],
  });
  const markdown = sticky(current);
  assert.ok(markdown.includes('**Risk: moderate (30/100)** ↑ +24 since last review (was low)'));
  assert.ok(markdown.includes('new: missing-tests (+26), large-diff (+4)'));
  assert.ok(markdown.includes('gone: thin-description (-6)'));
  assert.equal(renderMarkdown(current).includes('<!--'), false);

  // A third push should compare against the second, ignoring its own delta.
  const second = parseComment(markdown);
  assert.ok(second);
  const next = { ...clean, delta: diffBriefs(second, clean) };
  assert.ok(renderMarkdown(next).includes('↓ -30 since last review (was moderate)'));
  assert.ok(renderMarkdown(next).includes('gone: missing-tests (-26), large-diff (-4)'));
  assert.deepEqual(next.delta.newFindings, []);
  assert.deepEqual(parseComment(sticky(next)), { risk: clean.risk, findings: [] });
});

test('a changed weight is not a new finding, and unchanged scores show zero', () => {
  const old = source(1);
  const updated = source(20);
  const delta = diffBriefs(old, updated);
  assert.deepEqual(delta.newFindings, []);
  assert.deepEqual(delta.resolvedFindings, []);
  assert.ok(renderMarkdown({ ...updated, delta }).includes('↑ +8 since last review'));
  const same = renderMarkdown({ ...old, delta: diffBriefs(old, old) });
  assert.ok(same.includes('→ 0 since last review'));
  assert.doesNotMatch(same, /- (new|gone):/);
});

test('older comments without rule tags can still be compared by title', () => {
  const legacy = (brief: Brief) => `${COMMENT_MARKER}\n\n${renderMarkdown(brief)}`;
  assert.deepEqual(parseComment(legacy(thin))?.findings, [{ id: 'thin-description', weight: 6 }]);
  const previous = parseComment(legacy(source(1)));
  assert.ok(previous);
  const resolved = renderMarkdown({ ...clean, delta: diffBriefs(previous, clean) });
  assert.match(resolved, /gone: missing-tests\n/);
  const explained = legacy(source(85, { explain: true, maxFindings: 1 }));
  assert.deepEqual(parseComment(explained)?.findings, [{ id: 'missing-tests', weight: 26 }]);
  assert.deepEqual(parseComment(legacy(clean)), { risk: clean.risk, findings: [] });
});

test('missing or malformed sticky comments yield no comparison', () => {
  const valid = sticky(thin);
  for (const body of [
    undefined, '', COMMENT_MARKER, renderMarkdown(thin),
    valid.replace('low', 'invalid'), valid.replace('6/100', '101/100'),
    valid.replace('### Findings', '### Unknown'), valid.replace('thin-description 6', 'bad!'),
  ]) {
    assert.equal(parseComment(body), undefined);
  }
});

test('upsert passes the matched body to the renderer in the existing lookup', async (t) => {
  const ref = { owner: 'acme', repo: 'demo', number: 7 };
  const calls: string[] = [];
  let comments = [{ id: 1, body: 'unrelated' }];
  let posted = '';
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push(options.method ?? 'GET');
    if (!options.body) return Response.json(comments);
    if (options.method === 'PATCH') assert.match(url, /\/comments\/2$/);
    posted = JSON.parse(String(options.body)).body;
    return Response.json({});
  });
  const render = (body?: string) => {
    const previous = parseComment(body);
    return sticky(previous ? { ...thin, delta: diffBriefs(previous, thin) } : thin);
  };
  assert.equal(await upsertComment(ref, '', render, COMMENT_MARKER), 'created');
  assert.equal(posted, sticky(thin));
  comments.push({ id: 2, body: sticky(clean) });
  assert.equal(await upsertComment(ref, '', render, COMMENT_MARKER), 'updated');
  assert.ok(posted.includes('↑ +6 since last review'));
  comments = [{ id: 2, body: COMMENT_MARKER }];
  assert.equal(await upsertComment(ref, '', render, COMMENT_MARKER), 'updated');
  assert.equal(posted, sticky(thin));
  assert.equal(await upsertComment(ref, '', 'plain', COMMENT_MARKER), 'updated');
  assert.equal(posted, 'plain');
  assert.deepEqual(calls, ['GET', 'POST', 'GET', 'PATCH', 'GET', 'PATCH', 'GET', 'PATCH']);
});
