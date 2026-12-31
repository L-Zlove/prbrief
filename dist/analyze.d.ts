import type { AnalyzeOptions, Brief, Diff, FileChange, PrMeta, RiskDelta, RiskSnapshot } from './types.ts';
/** Best-effort extraction of newly added dependencies from manifest patches. */
export declare function addedDependencies(files: FileChange[]): {
    file: string;
    name: string;
}[];
/** Compare the displayed findings by stable rule ID, even if their weights changed. */
export declare function diffBriefs(previous: RiskSnapshot, current: Brief): RiskDelta;
export declare function analyze(diff: Diff, meta?: PrMeta, options?: AnalyzeOptions): Brief;
