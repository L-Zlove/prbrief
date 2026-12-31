import { execFileSync } from 'node:child_process';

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

export class GitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GitError';
  }
}

function run(args: string[], cwd: string): string {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const err = error as { stderr?: string | Buffer; message?: string };
    const detail = typeof err.stderr === 'string' ? err.stderr.trim() : err.stderr?.toString().trim();
    throw new GitError(detail || err.message || 'git failed');
  }
}

/** File and stdin input also work outside a Git checkout. */
export function gitRoot(cwd: string): string | undefined {
  try {
    return run(['rev-parse', '--show-toplevel'], cwd).trimEnd();
  } catch {
    return undefined;
  }
}

export function assertGitRepo(cwd: string): void {
  try {
    run(['rev-parse', '--is-inside-work-tree'], cwd);
  } catch {
    throw new GitError(`Not a git repository: ${cwd}`);
  }
}

/** Returns a unified diff produced by git, ready for `parseUnifiedDiff`. */
export function gitDiff(options: LocalDiffOptions = {}): string {
  const cwd = options.cwd ?? process.cwd();
  assertGitRepo(cwd);

  const common = ['--no-color', '--no-ext-diff', '--unified=3', '--find-renames'];

  if (options.staged) {
    return run(['diff', '--cached', ...common], cwd);
  }
  if (options.base) {
    const head = options.head ?? 'HEAD';
    return run(['diff', ...common, `${options.base}...${head}`], cwd);
  }
  if (options.head) {
    return run(['diff', ...common, `${options.head}~1`, options.head], cwd);
  }
  return run(['diff', ...common, 'HEAD'], cwd);
}

/** Current branch name, or undefined when detached. */
export function currentBranch(cwd: string): string | undefined {
  try {
    const name = run(['rev-parse', '--abbrev-ref', 'HEAD'], cwd).trim();
    return name === 'HEAD' ? undefined : name;
  } catch {
    return undefined;
  }
}
