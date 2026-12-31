import { addedLines } from './parse.js';
import { resolveConfig } from './config.js';
import { basename, classify, extension, isManifest } from './classify.js';
import { TOOL_NAME, VERSION } from './version.js';
const CATEGORY_ORDER = [
    'source',
    'test',
    'docs',
    'config',
    'ci',
    'lockfile',
    'generated',
    'assets',
    'other',
];
const SECRET_PATTERNS = [
    { re: /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}\b/, label: 'payment provider key' },
    { re: /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/, label: 'provider API key' },
    { re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/, label: 'GitHub token' },
    { re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/, label: 'GitHub fine-grained token' },
    { re: /\bAKIA[0-9A-Z]{16}\b/, label: 'AWS access key id' },
    { re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/, label: 'Slack token' },
    { re: /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/, label: 'private key' },
    {
        re: /\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|password|passwd|client[_-]?secret)\s*[:=]\s*["'][^"'\s]{8,}["']/i,
        label: 'hardcoded credential',
    },
];
const PLACEHOLDER = /(?:example|sample|dummy|placeholder|changeme|redacted|your[_-]|xxx|test[_-]?key|fake)/i;
const DEBUG_RE = /^\s*(?:console\.(?:log|debug|dir|trace)\s*\(|debugger\s*;?|alert\s*\(|print_r\s*\(|var_dump\s*\(|dd\s*\(|fmt\.Print(?:ln|f)?\s*\(|System\.out\.println\s*\()/;
const CRITICAL_PATH_RE = /(^|\/)(?:auth|authn|authz|oauth|security|crypto|payments?|billing|migrations?|permissions?|secrets?)\//i;
const CRITICAL_BASENAME_RE = /(?:^|\/)(?:\.env(?:\..+)?|Dockerfile(?:\..+)?|docker-compose\.ya?ml|id_rsa|.*\.(?:pem|key|p12|pfx))$/i;
function severityFor(weight) {
    if (weight >= 20)
        return 'high';
    if (weight >= 10)
        return 'medium';
    if (weight >= 4)
        return 'low';
    return 'info';
}
function makeFinding({ id, weight }, reason, title, detail, files) {
    const finding = { id, severity: severityFor(weight), title, detail, weight };
    if (files && files.length > 0)
        finding.files = files;
    return { id, weight, reason, finding };
}
function listPaths(files, limit = 5) {
    return files.slice(0, limit).map((f) => f.path);
}
function plural(n, one, many = `${one}s`) {
    return `${n} ${n === 1 ? one : many}`;
}
/* ------------------------------------------------------------------ rules */
function ruleMissingTests(ctx) {
    // A deleted test file does not count as coverage.
    const liveTests = ctx.testFiles.filter((f) => f.status !== 'deleted');
    const sourceChurn = ctx.sourceFiles.reduce((s, f) => s + f.additions + f.deletions, 0);
    const rule = { id: 'missing-tests', weight: sourceChurn >= 80 ? 26 : sourceChurn >= 20 ? 18 : 10 };
    if (ctx.sourceFiles.length === 0)
        return [{ ...rule, reason: 'No source files changed.' }];
    if (liveTests.length > 0)
        return [{ ...rule, reason: 'Tests were added or updated.' }];
    return [
        makeFinding(rule, `${plural(ctx.sourceFiles.length, 'source file')} changed (${sourceChurn} lines), no tests added or updated.`, 'Source changed without test changes', `${plural(ctx.sourceFiles.length, 'source file')} changed (${sourceChurn} lines) and no test file was added or updated. Ask for tests, or confirm why none are needed.`, listPaths(ctx.sourceFiles)),
    ];
}
function ruleTestsDeleted(ctx) {
    const deletion = { id: 'tests-deleted', weight: 28 };
    const shrinkage = { id: 'tests-shrunk', weight: 16 };
    const deleted = ctx.testFiles.filter((f) => f.status === 'deleted');
    if (deleted.length > 0) {
        return [
            makeFinding(deletion, `${plural(deleted.length, 'test file')} deleted.`, 'Test files deleted', `${plural(deleted.length, 'test file')} removed. Deletions in tests are the easiest place to hide a regression.`, deleted.map((f) => f.path)),
            { ...shrinkage, reason: 'Test deletions take precedence over shrinking tests.' },
        ];
    }
    const noDeletion = { ...deletion, reason: 'No test files were deleted.' };
    const shrunk = ctx.testFiles.filter((f) => f.deletions >= 10 && f.deletions > f.additions * 2);
    if (shrunk.length > 0) {
        return [
            noDeletion,
            makeFinding(shrinkage, `${plural(shrunk.length, 'test file')} lost over twice as many lines as added.`, 'Tests shrank substantially', `${plural(shrunk.length, 'test file')} lost far more lines than they gained. Check whether assertions were removed to make the change pass.`, shrunk.map((f) => f.path)),
        ];
    }
    return [
        noDeletion,
        { ...shrinkage, reason: 'No test file lost at least 10 lines and more than twice its additions.' },
    ];
}
function ruleSize(ctx) {
    const churn = ctx.churn;
    const rule = { id: 'large-diff', weight: churn <= 200 ? 4 : churn <= 500 ? 9 : churn <= 1200 ? 15 : 21 };
    if (churn <= 60)
        return [{ ...rule, reason: `${plural(churn, 'changed line')} (60 or fewer).` }];
    return [
        makeFinding(rule, `${churn} changed lines.`, 'Large diff', `${churn} changed lines (+${ctx.diff.additions}/-${ctx.diff.deletions}) across ${plural(ctx.diff.files.length, 'file')}. Larger diffs get less careful review per line.`),
    ];
}
function ruleWideScope(ctx) {
    const n = ctx.files.length;
    const rule = { id: 'wide-scope', weight: n > 60 ? 16 : 10 };
    if (n <= 25)
        return [{ ...rule, reason: `${plural(n, 'file')} changed (25 or fewer).` }];
    return [
        makeFinding(rule, `${n} files changed.`, 'Very broad change', `${n} files changed. Broad PRs are harder to reason about and more likely to conflict with other work.`),
    ];
}
function ruleSingleFileHeavy(ctx) {
    const heavy = ctx.files.filter((f) => f.additions + f.deletions > 700);
    const worst = heavy.reduce((a, b) => (a && a.additions + a.deletions >= b.additions + b.deletions ? a : b), undefined);
    const lines = worst ? worst.additions + worst.deletions : 0;
    const rule = { id: 'single-file-heavy', weight: lines > 1500 ? 18 : 12 };
    if (!worst)
        return [{ ...rule, reason: 'No file changed by more than 700 lines.' }];
    return [
        makeFinding(rule, `${lines} changed lines in one file.`, 'One file carries most of the change', `${worst.path} changed by ${lines} lines. Ask whether it should be split or generated.`, heavy.map((f) => f.path)),
    ];
}
function ruleLockfile(ctx) {
    const lock = ctx.files.filter((f) => ctx.category.get(f.path) === 'lockfile');
    const manifests = ctx.files.filter((f) => isManifest(f.path));
    const lockOnly = { id: 'lockfile-without-manifest', weight: 7 };
    const manifestOnly = { id: 'manifest-without-lockfile', weight: 5 };
    const findings = [];
    if (lock.length > 0 && manifests.length === 0) {
        findings.push(makeFinding(lockOnly, `${plural(lock.length, 'lockfile')} changed without a manifest.`, 'Lockfile changed without a manifest change', 'A lockfile moved on its own. That usually means a dependency bump or a resolution shift — ask why.', lock.map((f) => f.path)));
    }
    else {
        findings.push({ ...lockOnly, reason: lock.length ? 'A manifest also changed.' : 'No lockfile changed.' });
    }
    if (manifests.length > 0 && lock.length === 0) {
        findings.push(makeFinding(manifestOnly, `${plural(manifests.length, 'manifest')} changed without a lockfile.`, 'Manifest changed without a lockfile update', 'If this repository commits a lockfile, it should normally move together with the manifest.', manifests.map((f) => f.path)));
    }
    else {
        findings.push({ ...manifestOnly, reason: manifests.length ? 'A lockfile also changed.' : 'No manifest changed.' });
    }
    return findings;
}
/** Best-effort extraction of newly added dependencies from manifest patches. */
export function addedDependencies(files) {
    const out = [];
    for (const file of files) {
        if (!isManifest(file.path) || !file.patch)
            continue;
        const base = basename(file.path).toLowerCase();
        const lines = file.patch.split(/\r?\n/);
        if (base === 'package.json') {
            let inDeps = false;
            for (const raw of lines) {
                const sign = raw[0] ?? ' ';
                const body = raw.slice(1);
                if (/^\s*"(?:dependencies|devDependencies|peerDependencies|optionalDependencies)"\s*:\s*\{\s*$/.test(body)) {
                    inDeps = true;
                    continue;
                }
                if (inDeps) {
                    if (/^\s*\}/.test(body)) {
                        inDeps = false;
                        continue;
                    }
                    if (sign === '+') {
                        const m = /^\s*"([^"]+)"\s*:\s*"[^"]*"/.exec(body);
                        if (m?.[1])
                            out.push({ file: file.path, name: m[1] });
                    }
                }
            }
            continue;
        }
        if (base === 'requirements.txt' || base === 'requirements-dev.txt') {
            for (const raw of lines) {
                if (!raw.startsWith('+') || raw.startsWith('+++'))
                    continue;
                const m = /^\+\s*([A-Za-z0-9][A-Za-z0-9_.\-]*)/.exec(raw);
                if (m?.[1])
                    out.push({ file: file.path, name: m[1] });
            }
            continue;
        }
        if (base === 'go.mod') {
            for (const raw of lines) {
                if (!raw.startsWith('+') || raw.startsWith('+++'))
                    continue;
                const m = /^\+\s*([\w.\-/]+)\s+v\d/.exec(raw);
                if (m?.[1])
                    out.push({ file: file.path, name: m[1] });
            }
            continue;
        }
        if (base === 'cargo.toml' || base === 'pyproject.toml') {
            let inDeps = false;
            for (const raw of lines) {
                const sign = raw[0] ?? ' ';
                const body = raw.slice(1);
                if (/^\s*\[.*(?:dependencies|dev-dependencies).*\]\s*$/.test(body)) {
                    inDeps = true;
                    continue;
                }
                if (/^\s*\[/.test(body)) {
                    inDeps = false;
                    continue;
                }
                if (inDeps && sign === '+') {
                    const m = /^\s*([A-Za-z0-9_.\-]+)\s*=/.exec(body);
                    if (m?.[1])
                        out.push({ file: file.path, name: m[1] });
                }
            }
            continue;
        }
        if (base === 'gemfile') {
            const scanGemView = (includeSign) => {
                const names = [];
                let inBlockComment = false;
                let awaitingName = false;
                for (const raw of lines) {
                    if (raw.startsWith('@@')) {
                        inBlockComment = false;
                        awaitingName = false;
                        continue;
                    }
                    if (raw.startsWith('+++') || raw.startsWith('---'))
                        continue;
                    const sign = raw[0] ?? ' ';
                    if (sign !== ' ' && sign !== includeSign)
                        continue;
                    const body = raw.slice(1);
                    if (inBlockComment) {
                        if (/^=end(?:\s|$)/.test(body))
                            inBlockComment = false;
                        continue;
                    }
                    if (/^=begin(?:\s|$)/.test(body)) {
                        inBlockComment = true;
                        awaitingName = false;
                        continue;
                    }
                    if (awaitingName) {
                        const trimmed = body.trim();
                        if (!trimmed || trimmed.startsWith('#'))
                            continue;
                        const m = /^(['"])([A-Za-z0-9][A-Za-z0-9_.\-]*)\1/.exec(trimmed);
                        if (m?.[2] && sign === includeSign)
                            names.push(m[2]);
                        awaitingName = false;
                        continue;
                    }
                    if (/^\s*gem\s*\(\s*$/.test(body)) {
                        awaitingName = true;
                        continue;
                    }
                    if (sign === includeSign) {
                        const m = /^\s*gem(?:\s*\(\s*|\s+)(['"])([A-Za-z0-9][A-Za-z0-9_.\-]*)\1/.exec(body);
                        if (m?.[2])
                            names.push(m[2]);
                    }
                }
                return names;
            };
            // Suppress same-name replacements (e.g. version bumps) removed and re-added in the patch.
            const removedGems = new Set(scanGemView('-'));
            for (const name of scanGemView('+')) {
                if (!removedGems.has(name))
                    out.push({ file: file.path, name });
            }
            continue;
        }
        if (base === 'pom.xml') {
            // Diff-only parser: enclosing <plugin>, <dependencyManagement>, or <!-- openers
            // that fall outside a hunk cannot be inferred from the patch alone.
            const XML_TOKEN_RE = /<artifactId>\s*([^<\s]+)\s*<\/artifactId>|<(\/)?(dependencyManagement|plugin|dependency|exclusion)(?:\s[^>]*?)?(\/)?>/g;
            let dependencyDepth = 0;
            let depMgmtDepth = 0;
            let pluginDepth = 0;
            let exclusionDepth = 0;
            let inComment = false;
            for (const raw of lines) {
                if (raw.startsWith('@@')) {
                    dependencyDepth = 0;
                    depMgmtDepth = 0;
                    pluginDepth = 0;
                    exclusionDepth = 0;
                    inComment = false;
                    continue;
                }
                if (raw.startsWith('+++') || raw.startsWith('---'))
                    continue;
                const sign = raw[0] ?? ' ';
                if (sign === '-')
                    continue;
                const body = raw.slice(1);
                // Strip XML comments so commented-out blocks never report dependencies.
                let cleaned = '';
                let pos = 0;
                while (pos < body.length) {
                    if (inComment) {
                        const end = body.indexOf('-->', pos);
                        if (end === -1) {
                            pos = body.length;
                        }
                        else {
                            inComment = false;
                            pos = end + 3;
                        }
                    }
                    else {
                        const start = body.indexOf('<!--', pos);
                        if (start === -1) {
                            cleaned += body.slice(pos);
                            pos = body.length;
                        }
                        else {
                            cleaned += body.slice(pos, start);
                            inComment = true;
                            pos = start + 4;
                        }
                    }
                }
                // Process tags and <artifactId> elements in document order.
                XML_TOKEN_RE.lastIndex = 0;
                let tok;
                while ((tok = XML_TOKEN_RE.exec(cleaned)) !== null) {
                    const artifact = tok[1];
                    if (artifact) {
                        if (sign === '+' &&
                            dependencyDepth > 0 &&
                            depMgmtDepth === 0 &&
                            pluginDepth === 0 &&
                            exclusionDepth === 0) {
                            out.push({ file: file.path, name: artifact });
                        }
                        continue;
                    }
                    const isClose = tok[2] === '/';
                    const tag = tok[3];
                    const isSelfClose = tok[4] === '/';
                    if (isSelfClose)
                        continue;
                    if (tag === 'dependencyManagement') {
                        depMgmtDepth = isClose ? Math.max(0, depMgmtDepth - 1) : depMgmtDepth + 1;
                    }
                    else if (tag === 'plugin') {
                        pluginDepth = isClose ? Math.max(0, pluginDepth - 1) : pluginDepth + 1;
                    }
                    else if (tag === 'dependency') {
                        dependencyDepth = isClose ? Math.max(0, dependencyDepth - 1) : dependencyDepth + 1;
                    }
                    else if (tag === 'exclusion') {
                        exclusionDepth = isClose ? Math.max(0, exclusionDepth - 1) : exclusionDepth + 1;
                    }
                }
            }
        }
    }
    return out;
}
function ruleDependencies(ctx) {
    const deps = addedDependencies(ctx.files);
    const unique = [...new Set(deps.map((d) => d.name))];
    const rule = { id: 'dependency-added', weight: Math.min(16, 10 + Math.max(0, unique.length - 2) * 2) };
    if (deps.length === 0)
        return [{ ...rule, reason: 'No new dependencies found in supported manifests.' }];
    return [
        makeFinding(rule, `${plural(unique.length, 'dependency', 'dependencies')} added.`, 'New dependencies added', `${plural(unique.length, 'dependency', 'dependencies')} added: ${unique.slice(0, 8).join(', ')}${unique.length > 8 ? ', …' : ''}. Each one is new supply-chain surface.`, [...new Set(deps.map((d) => d.file))]),
    ];
}
function ruleSecrets(ctx) {
    const hits = [];
    for (const file of ctx.files) {
        if (!file.patch)
            continue;
        for (const line of addedLines(file.patch)) {
            if (PLACEHOLDER.test(line))
                continue;
            for (const { re, label } of SECRET_PATTERNS) {
                if (re.test(line)) {
                    hits.push({ file: file.path, label });
                    break;
                }
            }
        }
    }
    const rule = { id: 'possible-secret', weight: 30 };
    if (hits.length === 0)
        return [{ ...rule, reason: 'No added line matched a non-placeholder secret pattern.' }];
    const files = [...new Set(hits.map((h) => h.file))];
    const labels = [...new Set(hits.map((h) => h.label))];
    return [
        makeFinding(rule, files.slice(0, 3).join(', ') + (files.length > 3 ? ` and ${files.length - 3} more` : ''), 'Possible secret committed', `Added lines look like a ${labels.join(' / ')}. Block the merge until it is removed — and rotate the value if it was ever real.`, files),
    ];
}
function ruleDebugLeftovers(ctx) {
    const hits = [];
    for (const file of ctx.sourceFiles) {
        if (!file.patch)
            continue;
        const ext = extension(file.path);
        for (const line of addedLines(file.patch)) {
            if (DEBUG_RE.test(line)) {
                hits.push(file);
                break;
            }
            if (ext === 'py' && /^\s*print\s*\(/.test(line)) {
                hits.push(file);
                break;
            }
        }
    }
    const rule = { id: 'debug-leftovers', weight: hits.length >= 4 ? 12 : 7 };
    if (hits.length === 0)
        return [{ ...rule, reason: 'No debug output found in added source lines.' }];
    return [
        makeFinding(rule, `Debug output added in ${plural(hits.length, 'source file')}.`, 'Debug statements left in', `Added debug output in ${plural(hits.length, 'source file')}. Fine for a draft, not for main.`, hits.map((f) => f.path)),
    ];
}
function ruleTodos(ctx) {
    let count = 0;
    const files = [];
    for (const file of ctx.files) {
        if (!file.patch || ctx.category.get(file.path) === 'docs')
            continue;
        for (const line of addedLines(file.patch)) {
            if (/\b(?:TODO|FIXME|HACK|XXX)\b/.test(line)) {
                count += 1;
                if (!files.includes(file.path))
                    files.push(file.path);
            }
        }
    }
    const rule = { id: 'todo-added', weight: count >= 3 ? 5 : 0 };
    if (count === 0)
        return [{ ...rule, reason: 'No new TODO markers outside documentation.' }];
    return [
        makeFinding(rule, `${plural(count, 'marker')} added outside documentation.`, 'New TODOs or FIXMEs', `${plural(count, 'marker')} added without a linked issue. Fine if tracked, easy to forget if not.`, files),
    ];
}
function ruleBinary(ctx) {
    const bins = ctx.files.filter((f) => f.binary);
    const rule = { id: 'binary-changed', weight: 6 };
    if (bins.length === 0)
        return [{ ...rule, reason: 'No binary files changed.' }];
    return [
        makeFinding(rule, `${plural(bins.length, 'binary file')} changed.`, 'Binary files changed', `${plural(bins.length, 'binary file')} changed and cannot be reviewed as text.`, bins.map((f) => f.path)),
    ];
}
function ruleGenerated(ctx) {
    const gen = ctx.files.filter((f) => ctx.category.get(f.path) === 'generated');
    const rule = { id: 'generated-committed', weight: 5 };
    if (gen.length === 0)
        return [{ ...rule, reason: 'No generated files changed.' }];
    return [
        makeFinding(rule, `${plural(gen.length, 'generated file')} changed.`, 'Generated artifacts in the diff', `${plural(gen.length, 'generated file')} changed. Confirm they were rebuilt from source, not hand-edited.`, gen.map((f) => f.path)),
    ];
}
function ruleCi(ctx) {
    const ci = ctx.files.filter((f) => ctx.category.get(f.path) === 'ci');
    const deleted = ci.filter((f) => f.status === 'deleted');
    const rule = { id: 'ci-changed', weight: deleted.length > 0 ? 14 : 8 };
    if (ci.length === 0)
        return [{ ...rule, reason: 'No CI or workflow files changed.' }];
    return [
        makeFinding(rule, deleted.length ? `${plural(deleted.length, 'CI file')} deleted.` : `${plural(ci.length, 'CI file')} changed.`, deleted.length > 0 ? 'CI configuration deleted' : 'CI or workflow changes', 'Workflow files run with repository credentials. Read permission and secret-handling changes closely.', ci.map((f) => f.path)),
    ];
}
function ruleCriticalPaths(ctx) {
    const hits = ctx.files.filter((f) => CRITICAL_PATH_RE.test(f.path) || CRITICAL_BASENAME_RE.test(f.path));
    const rule = { id: 'sensitive-path', weight: 12 };
    if (hits.length === 0)
        return [{ ...rule, reason: 'No changed path matched a critical pattern.' }];
    return [
        makeFinding(rule, `${plural(hits.length, 'changed path')} matched a critical pattern.`, 'Touches security- or money-adjacent paths', 'Files under auth, payments, migrations, or secret material deserve a second reviewer.', hits.map((f) => f.path)),
    ];
}
function ruleDescription(ctx) {
    const rule = { id: 'thin-description', weight: 6 };
    if (ctx.meta.title === undefined)
        return [{ ...rule, reason: 'No PR metadata available.' }];
    const body = (ctx.meta.body ?? '').trim();
    if (body.length >= 40)
        return [{ ...rule, reason: 'PR description has at least 40 characters.' }];
    return [
        makeFinding(rule, `PR description has ${plural(body.length, 'character')} (under 40).`, 'PR description is empty or too short', 'Without a stated intent, the reviewer has to reverse-engineer the goal from the diff.'),
    ];
}
function ruleFormattingOnly(ctx) {
    const formatting = [];
    for (const file of ctx.files) {
        if (!file.patch || file.binary)
            continue;
        if (file.additions === 0 || file.deletions === 0)
            continue;
        const added = addedLines(file.patch)
            .map((l) => l.trim())
            .filter(Boolean)
            .sort();
        const removed = file.patch
            .split(/\r?\n/)
            .filter((l) => l.startsWith('-') && !l.startsWith('---'))
            .map((l) => l.slice(1).trim())
            .filter(Boolean)
            .sort();
        if (added.length === 0 || added.length !== removed.length)
            continue;
        if (added.every((line, i) => line === removed[i]))
            formatting.push(file.path);
    }
    const rule = { id: 'formatting-only', weight: 0 };
    if (formatting.length === 0)
        return [{ ...rule, reason: 'No changes limited to formatting were found.' }];
    return [
        makeFinding(rule, `${plural(formatting.length, 'file')} changed only in formatting.`, 'Formatting-only changes', `${plural(formatting.length, 'file')} changed only whitespace or formatting. Review with "hide whitespace" on.`, formatting),
    ];
}
function ruleCommentedCode(ctx) {
    const hits = [];
    for (const file of ctx.sourceFiles) {
        if (!file.patch)
            continue;
        let count = 0;
        for (const line of addedLines(file.patch)) {
            const trimmed = line.trim();
            const isComment = /^(?:\/\/|#|\/\*|\*)/.test(trimmed);
            if (!isComment)
                continue;
            const looksLikeCode = /[;{}()]|=>|\b(?:return|const|let|var|function|import|if|for|while|class)\b/.test(trimmed);
            if (looksLikeCode)
                count += 1;
        }
        if (count >= 4)
            hits.push(file.path);
    }
    const rule = { id: 'commented-code', weight: 4 };
    if (hits.length === 0)
        return [{ ...rule, reason: 'No source file added four or more code-like comment lines.' }];
    return [
        makeFinding(rule, `${plural(hits.length, 'source file')} added at least four code-like comment lines.`, 'Commented-out code added', 'Dead code left behind as comments. Version control already remembers it.', hits),
    ];
}
const RULES = [
    ruleMissingTests,
    ruleTestsDeleted,
    ruleSize,
    ruleWideScope,
    ruleSingleFileHeavy,
    ruleLockfile,
    ruleDependencies,
    ruleSecrets,
    ruleDebugLeftovers,
    ruleTodos,
    ruleBinary,
    ruleGenerated,
    ruleCi,
    ruleCriticalPaths,
    ruleDescription,
    ruleFormattingOnly,
    ruleCommentedCode,
];
/* ------------------------------------------------------------- checklist */
function buildChecklist(ctx, findings) {
    const ids = new Set(findings.map((f) => f.id));
    const items = [];
    if (ids.has('missing-tests'))
        items.push('Ask for tests that fail before the change and pass after it.');
    if (ids.has('tests-deleted'))
        items.push('Confirm the deleted test files are intentional and the coverage gap is acceptable.');
    if (ids.has('tests-shrunk'))
        items.push('Check which assertions were removed from the test suite and why.');
    if (ids.has('dependency-added'))
        items.push('Verify each new dependency is necessary, maintained, and license-compatible.');
    if (ids.has('lockfile-without-manifest'))
        items.push('Ask what moved the lockfile if no manifest changed.');
    if (ids.has('possible-secret'))
        items.push('Block the merge until the credential-looking value is removed and rotated.');
    if (ids.has('debug-leftovers'))
        items.push('Ask for debug output to be removed before merge.');
    if (ids.has('ci-changed'))
        items.push('Review workflow changes for permission scope and secret exposure.');
    if (ids.has('sensitive-path'))
        items.push('Request a second reviewer from the code owner of the sensitive path.');
    if (ids.has('binary-changed'))
        items.push('Confirm binary assets are intentional and not build output.');
    if (ids.has('generated-committed'))
        items.push('Check that generated files were rebuilt from source rather than hand-edited.');
    if (ids.has('large-diff') || ids.has('wide-scope') || ids.has('single-file-heavy')) {
        items.push('Consider asking for a smaller PR, or review commit by commit.');
    }
    if (ids.has('formatting-only'))
        items.push('Turn on "hide whitespace" before reading the diff.');
    if (ids.has('todo-added'))
        items.push('Ask for added TODOs to be linked to an issue.');
    if (ids.has('commented-code'))
        items.push('Ask for commented-out code to be deleted.');
    if (ids.has('thin-description'))
        items.push('Ask for a short "what and why" in the PR description.');
    if (ids.has('sensitive-path') && !ids.has('missing-tests')) {
        items.push('Run the full test suite locally, not just the changed tests.');
    }
    if (items.length === 0) {
        items.push('Diff is small and scoped — a normal read-through should be enough.');
    }
    items.push('Confirm the PR description matches what the diff actually does.');
    return [...new Set(items)];
}
/* ----------------------------------------------------------------- entry */
function onlyIn(first, second) {
    const ids = new Set(second.findings.map((f) => f.id));
    return first.findings
        .filter((f) => !ids.has(f.id))
        .map(({ id, weight }) => weight === undefined ? { id } : { id, weight });
}
/** Compare the displayed findings by stable rule ID, even if their weights changed. */
export function diffBriefs(previous, current) {
    return {
        previousScore: previous.risk.score,
        previousLevel: previous.risk.level,
        newFindings: onlyIn(current, previous),
        resolvedFindings: onlyIn(previous, current),
    };
}
function riskLevel(score) {
    if (score < 20)
        return 'low';
    if (score < 45)
        return 'moderate';
    if (score < 70)
        return 'elevated';
    return 'high';
}
function buildBreakdown(ctx) {
    const map = new Map();
    for (const file of ctx.files) {
        const category = ctx.category.get(file.path) ?? 'other';
        const stat = map.get(category) ?? { category, files: 0, additions: 0, deletions: 0 };
        stat.files += 1;
        stat.additions += file.additions;
        stat.deletions += file.deletions;
        map.set(category, stat);
    }
    return CATEGORY_ORDER.filter((c) => map.has(c)).map((c) => map.get(c));
}
export function analyze(diff, meta = {}, options = {}) {
    const files = diff.files;
    const category = new Map();
    for (const file of files)
        category.set(file.path, classify(file.path));
    const churn = diff.additions + diff.deletions;
    const ctx = {
        diff,
        files,
        meta,
        category,
        sourceFiles: files.filter((f) => category.get(f.path) === 'source'),
        testFiles: files.filter((f) => category.get(f.path) === 'test'),
        churn,
    };
    const all = [];
    const explain = options.explain ? [] : undefined;
    const results = RULES.flatMap((rule) => rule(ctx));
    const config = options.config === undefined ? undefined : resolveConfig(options.config, results);
    for (const result of results) {
        const { id, reason, finding } = result;
        const weight = config?.weights[id] ?? result.weight;
        if (config?.disable.includes(id)) {
            explain?.push({ id, triggered: false, weight, points: 0, reason: 'Disabled by configuration.' });
            continue;
        }
        if (finding) {
            all.push(weight === finding.weight ? finding : { ...finding, weight, severity: severityFor(weight) });
        }
        explain?.push({ id, triggered: !!finding, weight, points: finding ? weight : 0, reason });
    }
    all.sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));
    explain?.sort((a, b) => Number(b.triggered) - Number(a.triggered) || b.points - a.points || a.id.localeCompare(b.id));
    const score = Math.max(0, Math.min(100, all.reduce((sum, f) => sum + f.weight, 0)));
    const maxFindings = options.maxFindings ?? 12;
    const findings = all.slice(0, maxFindings);
    return {
        schemaVersion: 1,
        generatedBy: `${TOOL_NAME} v${options.version ?? VERSION}`,
        meta,
        stats: {
            files: files.length,
            additions: diff.additions,
            deletions: diff.deletions,
            churn,
        },
        breakdown: buildBreakdown(ctx),
        risk: { score, level: riskLevel(score) },
        findings,
        ...(config && { config }),
        ...(explain && { explain }),
        checklist: buildChecklist(ctx, all),
    };
}
//# sourceMappingURL=analyze.js.map