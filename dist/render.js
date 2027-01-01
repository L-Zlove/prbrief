import { zhChecklist, zhFinding, zhReason } from './zh.js';
export const COMMENT_MARKER = '<!-- prbrief:comment -->';
const NO_FINDINGS = 'No findings — the diff is small, scoped, and covered.';
const ZH_NO_FINDINGS = '没有发现问题 — 差异较小、范围集中且有覆盖。';
const ZH_RISK = { low: '低', moderate: '中等', elevated: '较高', high: '高' };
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
    if (!text)
        return;
    const zh = text.startsWith(`${COMMENT_MARKER}\n\n## PR 审查简报\n\n`);
    if (!zh && !text.startsWith(`${COMMENT_MARKER}\n\n## PR review brief\n\n`))
        return;
    const match = (zh
        ? /^\*\*风险：(低|中等|较高|高) \((\d{1,3})\/100\)\*\*/m
        : /^\*\*Risk: (low|moderate|elevated|high) \((\d{1,3})\/100\)\*\*/m).exec(text);
    if (!match || Number(match[2]) > 100)
        return;
    const level = zh
        ? Object.keys(ZH_RISK).find((value) => ZH_RISK[value] === match[1])
        : match[1];
    if (!level)
        return;
    const risk = { level, score: Number(match[2]) };
    const section = (zh ? /\n### 发现\n\n([\s\S]+?)\n\n/ : /\n### Findings\n\n([\s\S]+?)\n\n/).exec(text)?.[1];
    if (!section)
        return;
    const findings = [];
    if (section === (zh ? ZH_NO_FINDINGS : NO_FINDINGS))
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
        const title = (zh
            ? /^- (?:\*\*\[高\]\*\*|\*\*中\*\*|低|信息) — (.+)$/
            : /^- (?:\*\*\[high\]\*\*|\*\*medium\*\*|low|info) — (.+)$/).exec(line)?.[1];
        if (!title)
            return;
        const tag = / <!-- prbrief:rule ([a-z0-9]+(?:-[a-z0-9]+)*) (\d{1,3}) -->$/.exec(title);
        // Chinese comments were introduced together with stable rule markers.
        const finding = tag ? { id: tag[1], weight: Number(tag[2]) } : zh ? undefined : LEGACY_FINDINGS.get(title);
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
function severityBadge(severity, zh) {
    switch (severity) {
        case 'high':
            return zh ? '**[高]**' : '**[high]**';
        case 'medium':
            return zh ? '**中**' : '**medium**';
        case 'low':
            return zh ? '低' : 'low';
        default:
            return zh ? '信息' : 'info';
    }
}
function renderFinding(finding, marker = false, zh = false) {
    const out = [];
    const displayed = zh ? zhFinding(finding) : finding;
    const tag = marker ? ` <!-- prbrief:rule ${finding.id} ${finding.weight} -->` : '';
    out.push(`- ${severityBadge(finding.severity, zh)} — ${displayed.title}${tag}`);
    out.push(`  ${displayed.detail}`);
    if (finding.files && finding.files.length > 0) {
        const shown = finding.files.slice(0, 6).map(code).join(', ');
        const more = finding.files.length > 6
            ? (zh ? ` 等另外 ${finding.files.length - 6} 个` : ` and ${finding.files.length - 6} more`)
            : '';
        out.push(`  ${zh ? '文件：' : 'Files: '}${shown}${more}`);
    }
    return out;
}
export function renderMarkdown(brief, options = {}) {
    const zh = options.lang === 'zh-CN';
    const lines = [];
    if (options.marker)
        lines.push(COMMENT_MARKER, '');
    lines.push(zh ? '## PR 审查简报' : '## PR review brief', '');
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
        who.push(zh
            ? `${brief.meta.commits} 次提交`
            : `${brief.meta.commits} commit${brief.meta.commits === 1 ? '' : 's'}`);
    if (who.length > 0)
        lines.push(who.join(' · '), '');
    const { stats, risk, delta } = brief;
    const riskLabel = zh ? ZH_RISK[risk.level] : risk.level;
    let change = '';
    if (delta) {
        const points = risk.score - delta.previousScore;
        const arrow = points > 0 ? '↑ +' : points < 0 ? '↓ ' : '→ ';
        const level = risk.level !== delta.previousLevel
            ? (zh ? `（原为${ZH_RISK[delta.previousLevel]}）` : ` (was ${delta.previousLevel})`)
            : '';
        change = zh ? ` ${arrow}${points}（较上次审查）${level}` : ` ${arrow}${points} since last review${level}`;
    }
    lines.push(zh
        ? `**风险：${riskLabel} (${risk.score}/100)**${change} · +${stats.additions} −${stats.deletions}，共 ${stats.files} 个文件`
        : `**Risk: ${risk.level} (${risk.score}/100)**${change} · +${stats.additions} −${stats.deletions} across ${stats.files} file${stats.files === 1 ? '' : 's'}`);
    lines.push('');
    if (delta && (delta.newFindings.length || delta.resolvedFindings.length)) {
        if (delta.newFindings.length)
            lines.push(`- ${zh ? '新增' : 'new'}: ${formatChanges(delta.newFindings, '+')}`);
        if (delta.resolvedFindings.length)
            lines.push(`- ${zh ? '已解决' : 'gone'}: ${formatChanges(delta.resolvedFindings, '-')}`);
        lines.push('');
    }
    if (brief.breakdown.length > 0) {
        lines.push(zh ? '| 类别 | 文件 | + | − |' : '| Area | Files | + | − |', '| --- | ---: | ---: | ---: |');
        for (const row of brief.breakdown) {
            lines.push(`| ${row.category} | ${row.files} | ${row.additions} | ${row.deletions} |`);
        }
        lines.push('');
    }
    if (brief.explain) {
        lines.push(zh ? '### 评分明细' : '### Score breakdown', '');
        lines.push(zh ? '| 规则 | 状态 | 权重 | 得分 | 原因 |' : '| Rule | Status | Weight | Points | Reason |', '| --- | --- | ---: | ---: | --- |');
        let total = 0;
        for (const { id, triggered, weight, points, reason } of brief.explain) {
            const status = triggered ? (zh ? '触发' : 'Triggered') : (zh ? '跳过' : 'Skipped');
            // A reason may contain a repository path with Markdown punctuation.
            const why = cell((zh ? zhReason(reason) : reason).replace(/[\\`*_[\]<>]/g, '\\$&'));
            lines.push(`| ${code(id)} | ${status} | ${weight} | ${triggered ? '+' : ''}${points} | ${why} |`);
            total += points;
        }
        const cap = total > risk.score ? (zh ? `（原始合计 ${total} 分，已封顶）` : ` (capped from ${total})`) : '';
        lines.push('', zh ? `**总分 = ${risk.score} ${riskLabel}**${cap}` : `**Total = ${risk.score} ${risk.level}**${cap}`, '');
    }
    const findingsHeading = zh ? '### 发现' : '### Findings';
    if (brief.findings.length > 0) {
        lines.push(findingsHeading, '');
        for (const finding of brief.findings) {
            lines.push(...renderFinding(finding, options.marker, zh));
        }
        lines.push('');
    }
    else {
        lines.push(findingsHeading, '', zh ? ZH_NO_FINDINGS : NO_FINDINGS, '');
    }
    if (brief.checklist.length > 0) {
        lines.push(zh ? '### 审查清单' : '### Review checklist', '');
        for (const item of brief.checklist)
            lines.push(`- [ ] ${cell(zh ? zhChecklist(item) : item)}`);
        lines.push('');
    }
    lines.push(zh
        ? `<sub>由 ${brief.generatedBy} 生成 — 确定性启发式规则，无需大模型或网络。仅供参考：低分不代表批准。</sub>`
        : `<sub>Generated by ${brief.generatedBy} — deterministic heuristics, no LLM, no network. ` +
            'Advisory only: a low score is not an approval.</sub>');
    return `${lines.join('\n')}\n`;
}
export function renderJson(brief) {
    return `${JSON.stringify(brief, null, 2)}\n`;
}
//# sourceMappingURL=render.js.map