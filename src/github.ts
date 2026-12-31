import type { Diff, FileChange, FileStatus, PrMeta } from './types.ts';
import { VERSION } from './version.ts';

export interface PrRef {
  owner: string;
  repo: string;
  number: number;
}

export class GitHubError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
  }
}

/** Accepts `owner/repo#123`, a full pull request URL, or `owner/repo/pull/123`. */
export function parsePrRef(input: string): PrRef {
  const url = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/i.exec(input.trim());
  if (url?.[1] && url[2] && url[3]) {
    return { owner: url[1], repo: url[2], number: Number(url[3]) };
  }
  const short = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:#|\/pull\/)(\d+)$/.exec(input.trim());
  if (short?.[1] && short[2] && short[3]) {
    return { owner: short[1], repo: short[2], number: Number(short[3]) };
  }
  throw new Error(`Unrecognised pull request reference: "${input}". Use owner/repo#123 or a GitHub PR URL.`);
}

interface ApiFile {
  filename: string;
  previous_filename?: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch?: string;
}

interface ApiPull {
  number: number;
  title: string;
  body: string | null;
  user: { login: string } | null;
  html_url: string;
  additions: number;
  deletions: number;
  changed_files: number;
  commits: number;
  head: { ref: string };
  base: { ref: string };
}

const API = 'https://api.github.com';

function headers(token: string | undefined): Record<string, string> {
  const h: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': `prbrief/${VERSION}`,
  };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function api<T>(path: string, token: string | undefined, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { ...headers(token), ...(init.headers as Record<string, string> | undefined) },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const hint =
      res.status === 404
        ? ' (repository or pull request not found — private repositories need a token with `repo` scope)'
        : res.status === 403 || res.status === 429
          ? ' (rate limited or forbidden — set GITHUB_TOKEN)'
          : '';
    throw new GitHubError(`GitHub API ${res.status} for ${path}${hint}: ${text.slice(0, 200)}`, res.status);
  }
  return (await res.json()) as T;
}

function mapStatus(status: string): FileStatus {
  switch (status) {
    case 'added':
      return 'added';
    case 'removed':
      return 'deleted';
    case 'renamed':
      return 'renamed';
    case 'copied':
      return 'copied';
    default:
      return 'modified';
  }
}

function toFileChange(file: ApiFile): FileChange {
  const change: FileChange = {
    path: file.filename,
    status: mapStatus(file.status),
    additions: file.additions,
    deletions: file.deletions,
    binary: file.patch === undefined && file.additions === 0 && file.deletions === 0,
  };
  if (file.previous_filename) change.oldPath = file.previous_filename;
  if (file.patch) change.patch = file.patch;
  return change;
}

export interface FetchedPullRequest {
  meta: PrMeta;
  diff: Diff;
}

export async function fetchPullRequest(ref: PrRef, token?: string): Promise<FetchedPullRequest> {
  const base = `/repos/${ref.owner}/${ref.repo}`;
  const pull = await api<ApiPull>(`${base}/pulls/${ref.number}`, token);

  const files: ApiFile[] = [];
  const perPage = 100;
  for (let page = 1; page <= 10; page += 1) {
    const batch = await api<ApiFile[]>(`${base}/pulls/${ref.number}/files?per_page=${perPage}&page=${page}`, token);
    files.push(...batch);
    if (batch.length < perPage) break;
  }

  const changes = files.map(toFileChange);
  const meta: PrMeta = {
    title: pull.title,
    body: pull.body ?? '',
    author: pull.user?.login,
    url: pull.html_url,
    number: pull.number,
    repository: `${ref.owner}/${ref.repo}`,
    baseRef: pull.base.ref,
    headRef: pull.head.ref,
    commits: pull.commits,
  };

  return {
    meta,
    diff: {
      files: changes,
      additions: changes.reduce((s, f) => s + f.additions, 0),
      deletions: changes.reduce((s, f) => s + f.deletions, 0),
    },
  };
}

/** Creates or updates the single prbrief comment on a pull request. */
export async function upsertComment(
  ref: PrRef,
  token: string,
  body: string | ((previousBody?: string) => string),
  marker: string,
): Promise<'created' | 'updated'> {
  const base = `/repos/${ref.owner}/${ref.repo}`;
  const comments = await api<{ id: number; body: string }[]>(
    `${base}/issues/${ref.number}/comments?per_page=100`,
    token,
  );
  const existing = comments.find((c) => c.body.includes(marker));
  // Let the caller render against the very comment we are about to replace.
  if (typeof body === 'function') body = body(existing?.body);
  if (existing) {
    await api(`${base}/issues/comments/${existing.id}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ body }),
    });
    return 'updated';
  }
  await api(`${base}/issues/${ref.number}/comments`, token, {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
  return 'created';
}
