import type { AnalyzeOptions, Brief, Diff, FileChange, PrMeta } from './types.ts';
/** Best-effort extraction of newly added dependencies from manifest patches. */
export declare function addedDependencies(files: FileChange[]): {
    file: string;
    name: string;
}[];
export declare function analyze(diff: Diff, meta?: PrMeta, options?: AnalyzeOptions): Brief;
