export const COMMENT_MARKER = '<!-- prbrief:comment -->';
const NO_FINDINGS = 'No findings — the diff is small, scoped, and covered.';
// Pre-delta comments only showed titles. Keep their identifiers and fixed weights
// here so that upgrading can compare against the last published brief.
const LEGACY_FINDINGS = new Map([
    ['Source changed without test changes', { id: 'missing-tests' }],
    ['Test files deleted', { id: 'tests-deleted', weight: 28 }],
    ['Tests shrank substantially', { id: 'tests-shrunk', weight: 16 }],
    ['Large diff', { id: 'large-diff' }],
    ['Very broad change', { id: 'wide-scope' }],
    ['One file carries most of the change', { id: 'single-file-heavy' }],
    ['Lockfile changed without a manifest change', { id: 'lockfile-without-manifest', weight: 7 }],
    ['Manifest changed without a lockfile update', { id: 'manifest-without-lockfile', weight: 5 }],
    ['New dependencies added', { id: 'dependency-added' }],
    ['Possible secret committed', { id: 'possible-secret', weight: 30 }],
    ['Debug statements left in', { id: 'debug-leftovers' }],
    ['New TODOs or FIXMEs', { id: 'todo-added' }],
    ['Binary files changed', { id: 'binary-changed', weight: 6 }],
    ['Generated artifacts in the diff', { id: 'generated-committed', weight: 5 }],
    ['CI configuration deleted', { id: 'ci-changed', weight: 14 }],
    ['CI or workflow changes', { id: 'ci-changed', weight: 8 }],
    ['Touches security- or money-adjacent paths', { id: 'sensitive-path', weight: 12 }],
    ['PR description is empty or too short', { id: 'thin-description', weight: 6 }],
    ['Formatting-only changes', { id: 'formatting-only', weight: 0 }],
    ['Commented-out code added', { id: 'commented-code', weight: 4 }],
]);
/** Read only the risk line and displayed findings, never a previous delta. */
export function parseComment(body) {
    const text = body?.replace(/\r\n/g, '\n');
    if (!text?.startsWith(`${COMMENT_MARKER}\n\n## PR review brief\n\n`))
        return;
    const match = /^\*\*Risk: (low|moderate|elevated|high) \((\d{1,3})\/100\)\*\*/m.exec(text);
    if (!match || Number(match[2]) > 100)
        return;
    const risk = { level: match[1], score: Number(match[2]) };
    const section = /\n### Findings\n\n([\s\S]+?)\n\n/.exec(text)?.[1];
    if (!section)
        return;
    const findings = [];
    if (section === NO_FINDINGS)
        return { risk, findings };
    // An older --explain table also records variable weights. Only use rows
    // matching visible findings, as the table ignores the findings limit.
    const weights = new Map();
    for (const row of text.matchAll(/^\| `([a-z0-9-]+)` \| Triggered \| (\d+) \|/gm)) {
        weights.set(row[1], Number(row[2]));
    }
    for (const line of section.split('\n')) {
        if (line.startsWith('  '))
            continue;
        const title = /^- (?:\*\*\[high\]\*\*|\*\*medium\*\*|low|info) — (.+)$/.exec(line)?.[1];
        if (!title)
            return;
        const tag = / <!-- prbrief:rule ([a-z0-9]+(?:-[a-z0-9]+)*) (\d{1,3}) -->$/.exec(title);
        const finding = tag ? { id: tag[1], weight: Number(tag[2]) } : LEGACY_FINDINGS.get(title);
        if (!finding || findings.some((f) => f.id === finding.id))
            return;
        const weight = finding.weight ?? weights.get(finding.id);
        findings.push(weight === undefined ? { id: finding.id } : { id: finding.id, weight });
    }
    if (findings.length)
        return { risk, findings };
}
function formatChanges(findings, sign) {
    return findings.map(({ id, weight }) => weight === undefined ? id : `${id} (${sign}${weight})`).join(', ');
}
function code(path) {
    const safe = path.replace(/\|/g, '\\|');
    return safe.includes('`') ? `\`\` ${safe} \`\`` : `\`${safe}\``;
}
function cell(text) {
    return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}
function severityBadge(severity) {
    switch (severity) {
        case 'high':
            return '**[high]**';
        case 'medium':
            return '**medium**';
        case 'low':
            return 'low';
        default:
            return 'info';
    }
}
function renderFinding(finding, marker = false) {
    const out = [];
    const tag = marker ? ` <!-- prbrief:rule ${finding.id} ${finding.weight} -->` : '';
    out.push(`- ${severityBadge(finding.severity)} — ${finding.title}${tag}`);
    out.push(`  ${finding.detail}`);
    if (finding.files && finding.files.length > 0) {
        const shown = finding.files.slice(0, 6).map(code).join(', ');
        const more = finding.files.length > 6 ? ` and ${finding.files.length - 6} more` : '';
        out.push(`  Files: ${shown}${more}`);
    }
    return out;
}
export function renderMarkdown(brief, options = {}) {
    const lines = [];
    if (options.marker)
        lines.push(COMMENT_MARKER, '');
    lines.push('## PR review brief', '');
    const title = brief.meta.title?.trim();
    const ref = brief.meta.repository && brief.meta.number
        ? `${brief.meta.repository}#${brief.meta.number}`
        : undefined;
    if (title) {
        const suffix = ref ? ` — ${ref}` : '';
        lines.push(`**${title.replace(/\r?\n/g, ' ')}**${suffix}`);
        lines.push('');
    }
    else if (ref) {
        lines.push(`**${ref}**`, '');
    }
    const who = [];
    if (brief.meta.author)
        who.push(`@${brief.meta.author.replace(/^@/, '')}`);
    if (brief.meta.baseRef && brief.meta.headRef)
        who.push(`${brief.meta.baseRef} ← ${brief.meta.headRef}`);
    if (brief.meta.commits !== undefined)
        who.push(`${brief.meta.commits} commit${brief.meta.commits === 1 ? '' : 's'}`);
    if (who.length > 0)
        lines.push(who.join(' · '), '');
    const { stats, risk, delta } = brief;
    let change = '';
    if (delta) {
        const points = risk.score - delta.previousScore;
        const arrow = points > 0 ? '↑ +' : points < 0 ? '↓ ' : '→ ';
        const level = risk.level !== delta.previousLevel ? ` (was ${delta.previousLevel})` : '';
        change = ` ${arrow}${points} since last review${level}`;
    }
    lines.push(`**Risk: ${risk.level} (${risk.score}/100)**${change} · +${stats.additions} −${stats.deletions} across ${stats.files} file${stats.files === 1 ? '' : 's'}`);
    lines.push('');
    if (delta && (delta.newFindings.length || delta.resolvedFindings.length)) {
        if (delta.newFindings.length)
            lines.push(`- new: ${formatChanges(delta.newFindings, '+')}`);
        if (delta.resolvedFindings.length)
            lines.push(`- gone: ${formatChanges(delta.resolvedFindings, '-')}`);
        lines.push('');
    }
    if (brief.breakdown.length > 0) {
        lines.push('| Area | Files | + | − |', '| --- | ---: | ---: | ---: |');
        for (const row of brief.breakdown) {
            lines.push(`| ${row.category} | ${row.files} | ${row.additions} | ${row.deletions} |`);
        }
        lines.push('');
    }
    if (brief.explain) {
        lines.push('### Score breakdown', '');
        lines.push('| Rule | Status | Weight | Points | Reason |', '| --- | --- | ---: | ---: | --- |');
        let total = 0;
        for (const { id, triggered, weight, points, reason } of brief.explain) {
            const status = triggered ? 'Triggered' : 'Skipped';
            // A reason may contain a repository path with Markdown punctuation.
            const why = cell(reason.replace(/[\\`*_[\]<>]/g, '\\$&'));
            lines.push(`| ${code(id)} | ${status} | ${weight} | ${triggered ? '+' : ''}${points} | ${why} |`);
            total += points;
        }
        const cap = total > risk.score ? ` (capped from ${total})` : '';
        lines.push('', `**Total = ${risk.score} ${risk.level}**${cap}`, '');
    }
    if (brief.findings.length > 0) {
        lines.push('### Findings', '');
        for (const finding of brief.findings) {
            lines.push(...renderFinding(finding, options.marker));
        }
        lines.push('');
    }
    else {
        lines.push('### Findings', '', NO_FINDINGS, '');
    }
    if (brief.checklist.length > 0) {
        lines.push('### Review checklist', '');
        for (const item of brief.checklist)
            lines.push(`- [ ] ${cell(item)}`);
        lines.push('');
    }
    lines.push(`<sub>Generated by ${brief.generatedBy} — deterministic heuristics, no LLM, no network. ` +
        'Advisory only: a low score is not an approval.</sub>');
    return `${lines.join('\n')}\n`;
}
export function renderJson(brief) {
    return `${JSON.stringify(brief, null, 2)}\n`;
}
//# sourceMappingURL=render.js.map