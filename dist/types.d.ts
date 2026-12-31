export type FileStatus = 'added' | 'modified' | 'deleted' | 'renamed' | 'copied';
export interface FileChange {
    /** Repository-relative path after the change. */
    path: string;
    status: FileStatus;
    /** Previous path when `status` is `renamed` or `copied`. */
    oldPath?: string;
    additions: number;
    deletions: number;
    binary: boolean;
    /** Unified diff hunks for this file, when the source provided them. */
    patch?: string;
}
export interface Diff {
    files: FileChange[];
    additions: number;
    deletions: number;
}
export type Severity = 'info' | 'low' | 'medium' | 'high';
export interface Finding {
    /** Stable identifier, safe to filter on in CI or JSON consumers. */
    id: string;
    severity: Severity;
    title: string;
    detail: string;
    /** Files that triggered the finding, when the rule is file-scoped. */
    files?: string[];
    /** Risk points this finding contributes (0 for informational findings). */
    weight: number;
}
export interface PrMeta {
    title?: string;
    body?: string;
    author?: string;
    url?: string;
    number?: number;
    repository?: string;
    baseRef?: string;
    headRef?: string;
    commits?: number;
}
export type Category = 'source' | 'test' | 'docs' | 'ci' | 'config' | 'lockfile' | 'generated' | 'assets' | 'other';
export interface CategoryStat {
    category: Category;
    files: number;
    additions: number;
    deletions: number;
}
export type RiskLevel = 'low' | 'moderate' | 'elevated' | 'high';
/** Older sticky comments did not record individual weights. */
export interface FindingSummary {
    id: string;
    weight?: number;
}
export interface RiskSnapshot {
    risk: Brief['risk'];
    findings: FindingSummary[];
}
export interface RiskDelta {
    previousScore: number;
    previousLevel: RiskLevel;
    newFindings: FindingSummary[];
    resolvedFindings: FindingSummary[];
}
export interface Config {
    disable?: string[];
    /** Fixed point overrides for individual rules. */
    weights?: Record<string, number>;
    failOn?: RiskLevel | 'never';
}
export interface RuleContribution {
    id: string;
    triggered: boolean;
    weight: number;
    /** Points before the overall risk score is capped at 100. */
    points: number;
    reason: string;
}
export interface Brief {
    schemaVersion: 1;
    generatedBy: string;
    meta: PrMeta;
    stats: {
        files: number;
        additions: number;
        deletions: number;
        churn: number;
    };
    breakdown: CategoryStat[];
    risk: {
        score: number;
        level: RiskLevel;
    };
    findings: Finding[];
    /** Present only when updating a readable sticky brief. */
    delta?: RiskDelta;
    /** Effective overrides and exit threshold, only when configured. */
    config?: Required<Config>;
    /** All rule outcomes, independent of the findings limit. */
    explain?: RuleContribution[];
    checklist: string[];
}
export interface AnalyzeOptions {
    /** Repository settings. The library never reads a config file itself. */
    config?: Config;
    /** Include a per-rule score breakdown in the brief. */
    explain?: boolean;
    /** Cap on findings kept in the brief, highest weight first. Default: 12. */
    maxFindings?: number;
    /** Tool version string stamped into the brief. */
    version?: string;
}
