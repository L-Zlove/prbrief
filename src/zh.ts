import type { Finding } from './types.ts';

// Presentation only: keep the rule IDs, points, file paths and the original
// English analysis (including JSON output) independent of the display language.
export const zhTitles: Record<string, string> = {
  'missing-tests': '源代码已变更，但测试未更新',
  'tests-deleted': '测试文件被删除',
  'tests-shrunk': '测试代码大幅减少',
  'large-diff': '差异规模较大',
  'wide-scope': '变更范围过广',
  'single-file-heavy': '变更集中在单个文件',
  'lockfile-without-manifest': '锁文件变更，但依赖清单未变更',
  'manifest-without-lockfile': '依赖清单变更，但锁文件未更新',
  'dependency-added': '新增依赖',
  'possible-secret': '可能提交了敏感凭据',
  'debug-leftovers': '遗留调试语句',
  'todo-added': '新增 TODO 或 FIXME',
  'binary-changed': '二进制文件发生变更',
  'generated-committed': '变更包含生成产物',
  'ci-changed': 'CI 或工作流变更',
  'sensitive-path': '涉及安全或资金相关路径',
  'thin-description': 'PR 描述为空或过短',
  'formatting-only': '仅格式变更',
  'commented-code': '新增被注释掉的代码',
};

type Translation = readonly [RegExp, string];

function lookup(text: string, translations: Record<string, string>): string {
  return Object.hasOwn(translations, text) ? translations[text]! : text;
}

function translate(text: string, patterns: readonly Translation[]): string {
  for (const [pattern, replacement] of patterns) {
    if (pattern.test(text)) return text.replace(pattern, replacement);
  }
  return text;
}

const detailText: Record<string, string> = {
  'A lockfile moved on its own. That usually means a dependency bump or a resolution shift — ask why.':
    '锁文件单独发生变更。这通常意味着依赖升级或版本解析结果变化，请确认原因。',
  'If this repository commits a lockfile, it should normally move together with the manifest.':
    '如果此仓库提交锁文件，通常应与依赖清单一起更新。',
  'Workflow files run with repository credentials. Read permission and secret-handling changes closely.':
    '工作流文件使用仓库凭据运行。请仔细审查权限及敏感凭据处理方式的变更。',
  'Files under auth, payments, migrations, or secret material deserve a second reviewer.':
    '认证、支付、迁移或敏感凭据相关文件值得安排第二位审查者。',
  'Without a stated intent, the reviewer has to reverse-engineer the goal from the diff.':
    '如果没有说明意图，审查者只能从差异中反推变更目标。',
  'Dead code left behind as comments. Version control already remembers it.':
    '遗留的无用代码被保留为注释。版本控制已经记录了这些内容。',
};

const detailPatterns: readonly Translation[] = [
  [/^(\d+) source files? changed \((\d+) lines\) and no test file was added or updated\. Ask for tests, or confirm why none are needed\.$/,
    '$1 个源文件发生变更（$2 行），但没有新增或更新测试文件。请补充测试，或确认无需测试的原因。'],
  [/^(\d+) test files? removed\. Deletions in tests are the easiest place to hide a regression\.$/,
    '移除了 $1 个测试文件。删除测试尤其容易掩盖回归问题。'],
  [/^(\d+) test files? lost far more lines than they gained\. Check whether assertions were removed to make the change pass\.$/,
    '$1 个测试文件删除的行数远多于新增行数。请检查是否为使变更通过而移除了断言。'],
  [/^(\d+) changed lines \(\+(\d+)\/-(\d+)\) across (\d+) files?\. Larger diffs get less careful review per line\.$/,
    '共变更 $1 行（+$2/-$3），涉及 $4 个文件。差异越大，逐行审查往往越不充分。'],
  [/^(\d+) files changed\. Broad PRs are harder to reason about and more likely to conflict with other work\.$/,
    '$1 个文件发生变更。范围过广的 PR 更难理清，也更容易与其他工作发生冲突。'],
  [/^([\s\S]+) changed by (\d+) lines\. Ask whether it should be split or generated\.$/,
    '$1 变更了 $2 行。请确认是否应拆分该文件，或改用自动生成。'],
  [/^(\d+) dependenc(?:y|ies) added: ([\s\S]+)\. Each one is new supply-chain surface\.$/,
    '新增 $1 项依赖：$2。每项依赖都扩大了供应链风险面。'],
  [/^Added debug output in (\d+) source files?\. Fine for a draft, not for main\.$/,
    '在 $1 个源文件中新增了调试输出。这在草稿中可以接受，但不应合入主分支。'],
  [/^(\d+) markers? added without a linked issue\. Fine if tracked, easy to forget if not\.$/,
    '新增 $1 个标记，但未关联 Issue。若已有跟踪则可以接受，否则容易被遗忘。'],
  [/^(\d+) binary files? changed and cannot be reviewed as text\.$/,
    '$1 个二进制文件发生变更，无法按文本方式审查。'],
  [/^(\d+) generated files? changed\. Confirm they were rebuilt from source, not hand-edited\.$/,
    '$1 个生成文件发生变更。请确认它们由源代码重新生成，而非手动编辑。'],
  [/^(\d+) files? changed only whitespace or formatting\. Review with "hide whitespace" on\.$/,
    '$1 个文件仅修改了空白或格式。请启用“隐藏空白变更”后审查。'],
];

const secretLabels: Record<string, string> = {
  'payment provider key': '支付服务商密钥',
  'provider API key': '服务商 API 密钥',
  'GitHub token': 'GitHub 令牌',
  'GitHub fine-grained token': 'GitHub 细粒度令牌',
  'AWS access key id': 'AWS 访问密钥 ID',
  'Slack token': 'Slack 令牌',
  'private key': '私钥',
  'hardcoded credential': '硬编码凭据',
};

function zhDetail(detail: string): string {
  const secret = /^Added lines look like a (.+)\. Block the merge until it is removed — and rotate the value if it was ever real\.$/.exec(detail);
  if (secret) {
    const labels = secret[1]!.split(' / ').map((label) => lookup(label, secretLabels)).join(' / ');
    return `新增代码行疑似包含${labels}。请阻止合并，直至移除该内容；如果它曾是真实凭据，还应轮换凭据。`;
  }
  return translate(lookup(detail, detailText), detailPatterns);
}

export function zhFinding(finding: Finding): Finding {
  if (!Object.hasOwn(zhTitles, finding.id)) return finding;
  const title = finding.id === 'ci-changed' && finding.title === 'CI configuration deleted'
    ? 'CI 配置被删除'
    : zhTitles[finding.id]!;
  return { ...finding, title, detail: zhDetail(finding.detail) };
}

const checklistText: Record<string, string> = {
  'Ask for tests that fail before the change and pass after it.': '请补充在变更前失败、变更后通过的测试。',
  'Confirm the deleted test files are intentional and the coverage gap is acceptable.': '确认删除测试文件是有意为之，并且覆盖率缺口可以接受。',
  'Check which assertions were removed from the test suite and why.': '检查测试套件移除了哪些断言，以及移除的原因。',
  'Verify each new dependency is necessary, maintained, and license-compatible.': '确认每项新依赖确有必要、仍在维护，且许可证兼容。',
  'Ask what moved the lockfile if no manifest changed.': '若依赖清单未变更，请确认锁文件变更的原因。',
  'Block the merge until the credential-looking value is removed and rotated.': '在疑似凭据被移除且完成轮换之前，阻止合并。',
  'Ask for debug output to be removed before merge.': '请在合并前移除调试输出。',
  'Review workflow changes for permission scope and secret exposure.': '审查工作流变更的权限范围及敏感凭据暴露情况。',
  'Request a second reviewer from the code owner of the sensitive path.': '请由敏感路径的代码所有者安排第二位审查者。',
  'Confirm binary assets are intentional and not build output.': '确认二进制资源是有意提交的，而非构建输出。',
  'Check that generated files were rebuilt from source rather than hand-edited.': '确认生成文件由源代码重新生成，而非手动编辑。',
  'Consider asking for a smaller PR, or review commit by commit.': '考虑请作者拆分 PR，或逐个提交进行审查。',
  'Turn on "hide whitespace" before reading the diff.': '阅读差异前启用“隐藏空白变更”。',
  'Ask for added TODOs to be linked to an issue.': '请将新增的 TODO 关联到 Issue。',
  'Ask for commented-out code to be deleted.': '请删除被注释掉的代码。',
  'Ask for a short "what and why" in the PR description.': '请在 PR 描述中简要说明改了什么以及为什么。',
  'Run the full test suite locally, not just the changed tests.': '在本地运行完整测试套件，而不只是变更的测试。',
  'Diff is small and scoped — a normal read-through should be enough.': '差异较小且范围集中，正常通读审查应该足够。',
  'Confirm the PR description matches what the diff actually does.': '确认 PR 描述与差异中的实际变更一致。',
};

export function zhChecklist(item: string): string {
  return lookup(item, checklistText);
}

const reasonText: Record<string, string> = {
  'No source files changed.': '没有源文件发生变更。',
  'Tests were added or updated.': '已新增或更新测试。',
  'Test deletions take precedence over shrinking tests.': '测试文件删除规则优先于测试缩减规则。',
  'No test files were deleted.': '没有删除测试文件。',
  'No test file lost at least 10 lines and more than twice its additions.': '没有测试文件同时满足删除至少 10 行且删除行数超过新增行数两倍。',
  'No file changed by more than 700 lines.': '没有文件的变更超过 700 行。',
  'A manifest also changed.': '依赖清单也发生了变更。',
  'No lockfile changed.': '没有锁文件发生变更。',
  'A lockfile also changed.': '锁文件也发生了变更。',
  'No manifest changed.': '没有依赖清单发生变更。',
  'No new dependencies found in supported manifests.': '受支持的依赖清单中未发现新增依赖。',
  'No added line matched a non-placeholder secret pattern.': '新增代码行没有匹配到非占位符的敏感凭据模式。',
  'No debug output found in added source lines.': '新增源代码行中未发现调试输出。',
  'No new TODO markers outside documentation.': '文档之外没有新增 TODO 标记。',
  'No binary files changed.': '没有二进制文件发生变更。',
  'No generated files changed.': '没有生成文件发生变更。',
  'No CI or workflow files changed.': '没有 CI 或工作流文件发生变更。',
  'No changed path matched a critical pattern.': '变更路径没有匹配到关键路径模式。',
  'No PR metadata available.': '没有可用的 PR 元数据。',
  'PR description has at least 40 characters.': 'PR 描述至少有 40 个字符。',
  'No changes limited to formatting were found.': '未发现仅涉及格式的变更。',
  'No source file added four or more code-like comment lines.': '没有源文件新增四行或更多类似代码的注释。',
  'Disabled by configuration.': '已由配置禁用。',
};

const reasonPatterns: readonly Translation[] = [
  [/^(\d+) source files? changed \((\d+) lines\), no tests added or updated\.$/,
    '$1 个源文件发生变更（$2 行），但没有新增或更新测试。'],
  [/^(\d+) test files? deleted\.$/, '已删除 $1 个测试文件。'],
  [/^(\d+) test files? lost over twice as many lines as added\.$/, '$1 个测试文件的删除行数超过新增行数的两倍。'],
  [/^(\d+) changed lines? \(60 or fewer\)\.$/, '共变更 $1 行（不超过 60 行）。'],
  [/^(\d+) changed lines\.$/, '共变更 $1 行。'],
  [/^(\d+) files? changed \(25 or fewer\)\.$/, '$1 个文件发生变更（不超过 25 个）。'],
  [/^(\d+) files changed\.$/, '$1 个文件发生变更。'],
  [/^(\d+) changed lines in one file\.$/, '单个文件变更了 $1 行。'],
  [/^(\d+) lockfiles? changed without a manifest\.$/, '$1 个锁文件发生变更，但依赖清单未变更。'],
  [/^(\d+) manifests? changed without a lockfile\.$/, '$1 个依赖清单发生变更，但锁文件未更新。'],
  [/^(\d+) dependenc(?:y|ies) added\.$/, '新增 $1 项依赖。'],
  [/^Debug output added in (\d+) source files?\.$/, '在 $1 个源文件中新增了调试输出。'],
  [/^(\d+) markers? added outside documentation\.$/, '在文档之外新增了 $1 个标记。'],
  [/^(\d+) binary files? changed\.$/, '$1 个二进制文件发生变更。'],
  [/^(\d+) generated files? changed\.$/, '$1 个生成文件发生变更。'],
  [/^(\d+) CI files? deleted\.$/, '已删除 $1 个 CI 文件。'],
  [/^(\d+) CI files? changed\.$/, '$1 个 CI 文件发生变更。'],
  [/^(\d+) changed paths? matched a critical pattern\.$/, '$1 个变更路径匹配到了关键路径模式。'],
  [/^PR description has (\d+) characters? \(under 40\)\.$/, 'PR 描述有 $1 个字符（少于 40 个）。'],
  [/^(\d+) files? changed only in formatting\.$/, '$1 个文件仅涉及格式变更。'],
  [/^(\d+) source files? added at least four code-like comment lines\.$/, '$1 个源文件新增了至少四行类似代码的注释。'],
];

export function zhReason(reason: string): string {
  // Some reasons consist only of repository paths. Do not translate or split them.
  return translate(lookup(reason, reasonText), reasonPatterns);
}
