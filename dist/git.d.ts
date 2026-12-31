export interface LocalDiffOptions {
    /** Base ref; when set, diffs `base...head` (three-dot, merge-base semantics). */
    base?: string;
    /** Head ref; defaults to HEAD when `base` is set. */
    head?: string;
    /** Diff the staged index instead of a ref range. */
    staged?: boolean;
    /** Repository directory; defaults to the current working directory. */
    cwd?: string;
}
export declare class GitError extends Error {
    constructor(message: string);
}
/** File and stdin input also work outside a Git checkout. */
export declare function gitRoot(cwd: string): string | undefined;
export declare function assertGitRepo(cwd: string): void;
/** Returns a unified diff produced by git, ready for `parseUnifiedDiff`. */
export declare function gitDiff(options?: LocalDiffOptions): string;
/** Current branch name, or undefined when detached. */
export declare function currentBranch(cwd: string): string | undefined;
