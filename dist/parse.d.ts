import type { Diff } from './types.ts';
/**
 * Parses a unified diff (git-flavoured or plain) into structured file changes.
 *
 * Deliberately tolerant: it accepts output from `git diff`, `gh pr diff`,
 * GitHub's `.diff` endpoint, and hand-written fixtures. It counts only lines
 * inside hunks, so `---`/`+++` headers and `+++`-prefixed content never skew
 * the totals.
 */
export declare function parseUnifiedDiff(text: string): Diff;
/** Extracts added lines (without the leading `+`) from a file patch. */
export declare function addedLines(patch: string | undefined): string[];
/** Extracts removed lines (without the leading `-`) from a file patch. */
export declare function removedLines(patch: string | undefined): string[];
