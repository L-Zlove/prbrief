import type { Diff, PrMeta } from './types.ts';
export interface PrRef {
    owner: string;
    repo: string;
    number: number;
}
export declare class GitHubError extends Error {
    status: number;
    constructor(message: string, status: number);
}
/** Accepts `owner/repo#123`, a full pull request URL, or `owner/repo/pull/123`. */
export declare function parsePrRef(input: string): PrRef;
export interface FetchedPullRequest {
    meta: PrMeta;
    diff: Diff;
}
export declare function fetchPullRequest(ref: PrRef, token?: string): Promise<FetchedPullRequest>;
/** Creates or updates the single prbrief comment on a pull request. */
export declare function upsertComment(ref: PrRef, token: string, body: string | ((previousBody?: string) => string), marker: string): Promise<'created' | 'updated'>;
