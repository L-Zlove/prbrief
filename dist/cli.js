#!/usr/bin/env node
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyze, diffBriefs } from './analyze.js';
import { isFailOn, RISK_ORDER } from './config.js';
import { parseUnifiedDiff } from './parse.js';
import { parseComment, renderJson, renderMarkdown, COMMENT_MARKER } from './render.js';
import { GitError, gitDiff, gitRoot } from './git.js';
import { GitHubError, fetchPullRequest, parsePrRef, upsertComment } from './github.js';
import { TOOL_NAME, VERSION } from './version.js';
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
  --lang <lang>       en (default) or zh-CN for Markdown output
  --explain           Show each rule's weight, points and reason
  --output <file>     Write the brief to a file as well as stdout
  --config <path>     Read JSON settings instead of the repository's .prbriefrc.json
  --fail-on <level>   Exit 1 at or above low | moderate | elevated | high (never to disable)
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
function parseArgs(argv) {
    const args = {
        staged: false,
        format: 'markdown',
        lang: 'en',
        explain: false,
        comment: false,
        githubOutput: false,
        help: false,
        version: false,
    };
    const takeValue = (flag, inline, next) => {
        if (inline !== undefined)
            return inline;
        const value = next();
        if (value === undefined)
            throw new Error(`Missing value for ${flag}`);
        return value;
    };
    for (let i = 0; i < argv.length; i += 1) {
        const raw = argv[i];
        if (!raw.startsWith('-'))
            throw new Error(`Unexpected argument: ${raw}`);
        const eq = raw.indexOf('=');
        const flag = eq === -1 ? raw : raw.slice(0, eq);
        const inline = eq === -1 ? undefined : raw.slice(eq + 1);
        const next = () => argv[i + 1];
        switch (flag) {
            case '--pr':
                args.pr = takeValue(flag, inline, next);
                if (inline === undefined)
                    i += 1;
                break;
            case '--diff':
                args.diff = takeValue(flag, inline, next);
                if (inline === undefined)
                    i += 1;
                break;
            case '--base':
                args.base = takeValue(flag, inline, next);
                if (inline === undefined)
                    i += 1;
                break;
            case '--head':
                args.head = takeValue(flag, inline, next);
                if (inline === undefined)
                    i += 1;
                break;
            case '--format': {
                const value = takeValue(flag, inline, next);
                if (inline === undefined)
                    i += 1;
                if (value !== 'markdown' && value !== 'json') {
                    throw new Error(`Unknown format "${value}" (expected markdown or json)`);
                }
                args.format = value;
                break;
            }
            case '--lang': {
                const value = takeValue(flag, inline, next);
                if (inline === undefined)
                    i += 1;
                if (!value || value.startsWith('-'))
                    throw new Error('Missing value for --lang');
                if (value !== 'en' && value !== 'zh-CN') {
                    throw new Error(`Unknown --lang value "${value}" (expected en or zh-CN)`);
                }
                args.lang = value;
                break;
            }
            case '--output':
                args.output = takeValue(flag, inline, next);
                if (inline === undefined)
                    i += 1;
                break;
            case '--config':
                args.config = takeValue(flag, inline, next);
                if (!args.config || (inline === undefined && args.config.startsWith('--'))) {
                    throw new Error('Missing value for --config');
                }
                if (inline === undefined)
                    i += 1;
                break;
            case '--fail-on': {
                const value = takeValue(flag, inline, next);
                if (inline === undefined)
                    i += 1;
                if (!isFailOn(value)) {
                    throw new Error(`Unknown --fail-on level "${value}"`);
                }
                args.failOn = value;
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
function loadConfig(path) {
    const file = path ?? join(gitRoot(process.cwd()) ?? process.cwd(), '.prbriefrc.json');
    try {
        return JSON.parse(readFileSync(file, 'utf8'));
    }
    catch (error) {
        if (path === undefined && error.code === 'ENOENT')
            return undefined;
        if (error instanceof SyntaxError)
            throw new Error(`Invalid JSON in config file "${file}"`);
        throw error;
    }
}
async function readStdin() {
    const chunks = [];
    for await (const chunk of process.stdin)
        chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8');
}
async function loadDiff(args, token) {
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
async function main(argv) {
    const args = parseArgs(argv);
    if (args.help) {
        process.stdout.write(USAGE);
        return 0;
    }
    if (args.version) {
        process.stdout.write(`${VERSION}\n`);
        return 0;
    }
    const config = loadConfig(args.config);
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    if (args.comment && !args.pr) {
        throw new Error('--comment requires --pr');
    }
    if (args.comment && !token) {
        throw new Error('--comment requires GITHUB_TOKEN (or GH_TOKEN) in the environment');
    }
    const { diff, meta } = await loadDiff(args, token);
    const brief = analyze(diff, meta, { explain: args.explain, config });
    const failOn = args.failOn ?? brief.config?.failOn ?? 'never';
    if (brief.config)
        brief.config.failOn = failOn;
    if (args.githubOutput && process.env.GITHUB_OUTPUT) {
        const lines = [
            `risk-level=${brief.risk.level}`,
            `risk-score=${brief.risk.score}`,
            `findings-count=${brief.findings.length}`,
        ];
        appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`, 'utf8');
    }
    function writeBrief() {
        const rendered = args.format === 'json' ? renderJson(brief) : renderMarkdown(brief, { lang: args.lang });
        if (args.output)
            writeFileSync(args.output, rendered, 'utf8');
        process.stdout.write(rendered);
    }
    if (args.comment && args.pr) {
        const ref = parsePrRef(args.pr);
        let rendered = false;
        const body = (previousBody) => {
            const previous = parseComment(previousBody);
            if (previous)
                brief.delta = diffBriefs(previous, brief);
            rendered = true;
            writeBrief();
            return renderMarkdown(brief, { marker: true, lang: args.lang });
        };
        try {
            const action = await upsertComment(ref, token, body, COMMENT_MARKER);
            process.stderr.write(`${TOOL_NAME}: comment ${action} on ${ref.owner}/${ref.repo}#${ref.number}\n`);
        }
        catch (error) {
            // A failed comment lookup should still leave a usable local brief.
            if (!rendered)
                writeBrief();
            // Pull requests from forks get a read-only token: reading the PR works,
            // writing the comment does not. Warn and keep going so the brief is still
            // printed and the job does not fail on every external contribution.
            if (error instanceof GitHubError && (error.status === 403 || error.status === 404)) {
                process.stderr.write(`${TOOL_NAME}: could not comment on ${ref.owner}/${ref.repo}#${ref.number} (${error.status}); ` +
                    'the brief above is still valid. Fork pull requests need a token with `pull-requests: write`.\n');
            }
            else {
                throw error;
            }
        }
    }
    else {
        writeBrief();
    }
    if (failOn !== 'never' && RISK_ORDER[brief.risk.level] >= RISK_ORDER[failOn]) {
        process.stderr.write(`${TOOL_NAME}: risk ${brief.risk.level} (${brief.risk.score}) meets --fail-on ${failOn}\n`);
        return 1;
    }
    return 0;
}
main(process.argv.slice(2))
    .then((code) => {
    process.exitCode = code;
})
    .catch((error) => {
    if (error instanceof GitError) {
        process.stderr.write(`${TOOL_NAME}: git error: ${error.message}\n`);
    }
    else if (error instanceof GitHubError) {
        process.stderr.write(`${TOOL_NAME}: ${error.message}\n`);
    }
    else if (error instanceof Error) {
        process.stderr.write(`${TOOL_NAME}: ${error.message}\n`);
    }
    else {
        process.stderr.write(`${TOOL_NAME}: ${String(error)}\n`);
    }
    process.exitCode = 2;
});
//# sourceMappingURL=cli.js.map