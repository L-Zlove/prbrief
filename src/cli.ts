#!/usr/bin/env node
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { analyze, diffBriefs } from './analyze.ts';
import { parseUnifiedDiff } from './parse.ts';
import { parseComment, renderJson, renderMarkdown, COMMENT_MARKER } from './render.ts';
import { GitError, gitDiff } from './git.ts';
import { GitHubError, fetchPullRequest, parsePrRef, upsertComment } from './github.ts';
import { TOOL_NAME, VERSION } from './version.ts';
import type { Brief, Diff, PrMeta, RiskLevel } from './types.ts';

type Format = 'markdown' | 'json';

interface Args {
  pr?: string;
  diff?: string;
  base?: string;
  head?: string;
  staged: boolean;
  format: Format;
  explain: boolean;
  output?: string;
  failOn: RiskLevel | 'never';
  comment: boolean;
  githubOutput: boolean;
  help: boolean;
  version: boolean;
}

const RISK_ORDER: Record<RiskLevel, number> = { low: 0, moderate: 1, elevated: 2, high: 3 };

const USAGE = `${TOOL_NAME} v${VERSION} — deterministic review briefs for pull requests

Usage
  ${TOOL_NAME} [options]

Input (pick one; defaults to the working tree diff of the current git repo)
  --pr <ref>          Pull request: owner/repo#123 or a github.com pull URL
  --diff <path>       Unified diff file, or "-" to read from stdin
  --base <ref>        Local git base ref (diffs base...head)
  --head <ref>        Local git head ref (default: HEAD)
  --staged            Diff the staged index

Output
  --format <fmt>      markdown (default) or json
  --explain           Show each rule's weight, points and reason
  --output <file>     Write the brief to a file as well as stdout
  --fail-on <level>   Exit 1 when risk is at least: low | moderate | elevated | high
  --comment           Post/update the brief as a sticky comment on the PR
                      (requires --pr and GITHUB_TOKEN or GH_TOKEN)
  --github-output     Append risk-level, risk-score and findings-count to
                      $GITHUB_OUTPUT (for use inside GitHub Actions)

Other
  -h, --help          Show this help
  -v, --version       Print the version

Examples
  ${TOOL_NAME} --staged
  ${TOOL_NAME} --base origin/main
  ${TOOL_NAME} --pr owner/repo#42 --format json --output brief.json
  ${TOOL_NAME} --pr https://github.com/owner/repo/pull/42 --comment

Environment
  GITHUB_TOKEN / GH_TOKEN   Token used for --pr and --comment. Never required for local diffs.
`;

function parseArgs(argv: string[]): Args {
  const args: Args = {
    staged: false,
    format: 'markdown',
    explain: false,
    failOn: 'never',
    comment: false,
    githubOutput: false,
    help: false,
    version: false,
  };

  const takeValue = (flag: string, inline: string | undefined, next: () => string | undefined): string => {
    if (inline !== undefined) return inline;
    const value = next();
    if (value === undefined) throw new Error(`Missing value for ${flag}`);
    return value;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i] as string;
    if (!raw.startsWith('-')) throw new Error(`Unexpected argument: ${raw}`);
    const eq = raw.indexOf('=');
    const flag = eq === -1 ? raw : raw.slice(0, eq);
    const inline = eq === -1 ? undefined : raw.slice(eq + 1);
    const next = (): string | undefined => argv[i + 1];

    switch (flag) {
      case '--pr':
        args.pr = takeValue(flag, inline, next);
        if (inline === undefined) i += 1;
        break;
      case '--diff':
        args.diff = takeValue(flag, inline, next);
        if (inline === undefined) i += 1;
        break;
      case '--base':
        args.base = takeValue(flag, inline, next);
        if (inline === undefined) i += 1;
        break;
      case '--head':
        args.head = takeValue(flag, inline, next);
        if (inline === undefined) i += 1;
        break;
      case '--format': {
        const value = takeValue(flag, inline, next);
        if (inline === undefined) i += 1;
        if (value !== 'markdown' && value !== 'json') {
          throw new Error(`Unknown format "${value}" (expected markdown or json)`);
        }
        args.format = value;
        break;
      }
      case '--output':
        args.output = takeValue(flag, inline, next);
        if (inline === undefined) i += 1;
        break;
      case '--fail-on': {
        const value = takeValue(flag, inline, next);
        if (inline === undefined) i += 1;
        if (!['never', 'low', 'moderate', 'elevated', 'high'].includes(value)) {
          throw new Error(`Unknown --fail-on level "${value}"`);
        }
        args.failOn = value as Args['failOn'];
        break;
      }
      case '--staged':
        args.staged = true;
        break;
      case '--explain':
        args.explain = true;
        break;
      case '--comment':
        args.comment = true;
        break;
      case '--github-output':
        args.githubOutput = true;
        break;
      case '-h':
      case '--help':
        args.help = true;
        break;
      case '-v':
      case '--version':
        args.version = true;
        break;
      default:
        throw new Error(`Unknown option: ${flag}`);
    }
  }
  return args;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

async function loadDiff(args: Args, token: string | undefined): Promise<{ diff: Diff; meta: PrMeta }> {
  if (args.pr) {
    const ref = parsePrRef(args.pr);
    const fetched = await fetchPullRequest(ref, token);
    return fetched;
  }
  if (args.diff) {
    const text = args.diff === '-' ? await readStdin() : readFileSync(args.diff, 'utf8');
    return { diff: parseUnifiedDiff(text), meta: {} };
  }
  const text = gitDiff({ base: args.base, head: args.head, staged: args.staged });
  return { diff: parseUnifiedDiff(text), meta: {} };
}

async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv);

  if (args.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (args.version) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }

  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;

  if (args.comment && !args.pr) {
    throw new Error('--comment requires --pr');
  }
  if (args.comment && !token) {
    throw new Error('--comment requires GITHUB_TOKEN (or GH_TOKEN) in the environment');
  }

  const { diff, meta } = await loadDiff(args, token);
  const brief: Brief = analyze(diff, meta, { explain: args.explain });

  if (args.githubOutput && process.env.GITHUB_OUTPUT) {
    const lines = [
      `risk-level=${brief.risk.level}`,
      `risk-score=${brief.risk.score}`,
      `findings-count=${brief.findings.length}`,
    ];
    appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`, 'utf8');
  }

  function writeBrief(): void {
    const rendered = args.format === 'json' ? renderJson(brief) : renderMarkdown(brief);
    if (args.output) writeFileSync(args.output, rendered, 'utf8');
    process.stdout.write(rendered);
  }

  if (args.comment && args.pr) {
    const ref = parsePrRef(args.pr);
    let rendered = false;
    const body = (previousBody?: string): string => {
      const previous = parseComment(previousBody);
      if (previous) brief.delta = diffBriefs(previous, brief);
      rendered = true;
      writeBrief();
      return renderMarkdown(brief, { marker: true });
    };
    try {
      const action = await upsertComment(ref, token as string, body, COMMENT_MARKER);
      process.stderr.write(`${TOOL_NAME}: comment ${action} on ${ref.owner}/${ref.repo}#${ref.number}\n`);
    } catch (error) {
      // A failed comment lookup should still leave a usable local brief.
      if (!rendered) writeBrief();
      // Pull requests from forks get a read-only token: reading the PR works,
      // writing the comment does not. Warn and keep going so the brief is still
      // printed and the job does not fail on every external contribution.
      if (error instanceof GitHubError && (error.status === 403 || error.status === 404)) {
        process.stderr.write(
          `${TOOL_NAME}: could not comment on ${ref.owner}/${ref.repo}#${ref.number} (${error.status}); ` +
            'the brief above is still valid. Fork pull requests need a token with `pull-requests: write`.\n',
        );
      } else {
        throw error;
      }
    }
  } else {
    writeBrief();
  }

  if (args.failOn !== 'never' && RISK_ORDER[brief.risk.level] >= RISK_ORDER[args.failOn]) {
    process.stderr.write(
      `${TOOL_NAME}: risk ${brief.risk.level} (${brief.risk.score}) meets --fail-on ${args.failOn}\n`,
    );
    return 1;
  }
  return 0;
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    if (error instanceof GitError) {
      process.stderr.write(`${TOOL_NAME}: git error: ${error.message}\n`);
    } else if (error instanceof GitHubError) {
      process.stderr.write(`${TOOL_NAME}: ${error.message}\n`);
    } else if (error instanceof Error) {
      process.stderr.write(`${TOOL_NAME}: ${error.message}\n`);
    } else {
      process.stderr.write(`${TOOL_NAME}: ${String(error)}\n`);
    }
    process.exitCode = 2;
  });
