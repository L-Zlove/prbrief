export { analyze, addedDependencies } from './analyze.ts';
export { parseUnifiedDiff, addedLines, removedLines } from './parse.ts';
export { classify, isTestFile, isLockfile, isManifest, isCiFile, isGenerated } from './classify.ts';
export { renderMarkdown, renderJson, COMMENT_MARKER } from './render.ts';
export { parsePrRef, fetchPullRequest, upsertComment, GitHubError } from './github.ts';
export { gitDiff, GitError } from './git.ts';
export { VERSION, TOOL_NAME } from './version.ts';
export type {
  AnalyzeOptions,
  Brief,
  Category,
  CategoryStat,
  Diff,
  FileChange,
  FileStatus,
  Finding,
  PrMeta,
  RiskLevel,
  RuleContribution,
  Severity,
} from './types.ts';
