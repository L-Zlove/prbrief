export { analyze, addedDependencies, diffBriefs } from './analyze.ts';
export { parseUnifiedDiff, addedLines, removedLines } from './parse.ts';
export { classify, isTestFile, isLockfile, isManifest, isCiFile, isGenerated } from './classify.ts';
export { renderMarkdown, renderJson, parseComment, COMMENT_MARKER } from './render.ts';
export { parsePrRef, fetchPullRequest, upsertComment, GitHubError } from './github.ts';
export { gitDiff, GitError } from './git.ts';
export { VERSION, TOOL_NAME } from './version.ts';
export type {
  AnalyzeOptions,
  Brief,
  Category,
  CategoryStat,
  Config,
  Diff,
  FileChange,
  FileStatus,
  Finding,
  FindingSummary,
  PrMeta,
  RiskDelta,
  RiskLevel,
  RiskSnapshot,
  RuleContribution,
  Severity,
} from './types.ts';
