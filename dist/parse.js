const DEV_NULL = '/dev/null';
function unquote(raw) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
        return trimmed
            .slice(1, -1)
            .replace(/\\"/g, '"')
            .replace(/\\\\/g, '\\');
    }
    return trimmed;
}
/** Strips the `a/` or `b/` prefix that git adds to diff paths. */
function cleanPath(raw) {
    const path = unquote(raw);
    if (path === DEV_NULL)
        return path;
    return path.replace(/^[ab]\//, '');
}
function parseDiffHeader(line) {
    const rest = line.slice('diff --git '.length);
    // Prefer an explicit "a/<x> b/<x>" split; fall back to the last " b/" separator.
    const same = /^a\/(.+) b\/(.+)$/.exec(rest);
    if (same?.[1] && same[2] && same[1] === same[2]) {
        return { a: cleanPath(`a/${same[1]}`), b: cleanPath(`b/${same[2]}`) };
    }
    const idx = rest.lastIndexOf(' b/');
    if (idx > 0) {
        return { a: cleanPath(rest.slice(0, idx)), b: cleanPath(rest.slice(idx + 1)) };
    }
    return {};
}
function emptyPending() {
    return {
        status: 'modified',
        additions: 0,
        deletions: 0,
        binary: false,
        patchLines: [],
    };
}
function finalize(p) {
    const path = p.path ?? p.oldPath;
    if (!path)
        return null;
    const change = {
        path,
        status: p.status,
        additions: p.additions,
        deletions: p.deletions,
        binary: p.binary,
    };
    if (p.oldPath && p.oldPath !== path)
        change.oldPath = p.oldPath;
    if (p.patchLines.length > 0)
        change.patch = p.patchLines.join('\n');
    return change;
}
/**
 * Parses a unified diff (git-flavoured or plain) into structured file changes.
 *
 * Deliberately tolerant: it accepts output from `git diff`, `gh pr diff`,
 * GitHub's `.diff` endpoint, and hand-written fixtures. It counts only lines
 * inside hunks, so `---`/`+++` headers and `+++`-prefixed content never skew
 * the totals.
 */
export function parseUnifiedDiff(text) {
    const files = [];
    const lines = text.split(/\r?\n/);
    let cur = null;
    let inHunk = false;
    let minusPath;
    let plusPath;
    const flush = () => {
        if (!cur)
            return;
        if (!cur.path) {
            cur.path = plusPath ?? minusPath ?? cur.oldPath;
        }
        const change = finalize(cur);
        if (change)
            files.push(change);
        cur = null;
        minusPath = undefined;
        plusPath = undefined;
        inHunk = false;
    };
    for (const line of lines) {
        if (line.startsWith('diff --git ')) {
            flush();
            cur = emptyPending();
            const header = parseDiffHeader(line);
            if (header.a)
                cur.oldPath = header.a;
            if (header.b)
                cur.path = header.b;
            continue;
        }
        // A plain unified diff may arrive without `diff --git` headers.
        if (!cur) {
            if (line.startsWith('--- ') || line.startsWith('@@')) {
                cur = emptyPending();
            }
            else {
                continue;
            }
        }
        if (line.startsWith('@@')) {
            inHunk = true;
            cur.patchLines.push(line);
            continue;
        }
        if (inHunk) {
            if (line.startsWith('+')) {
                cur.additions += 1;
                cur.patchLines.push(line);
                continue;
            }
            if (line.startsWith('-')) {
                cur.deletions += 1;
                cur.patchLines.push(line);
                continue;
            }
            if (line.startsWith(' ')) {
                cur.patchLines.push(line);
                continue;
            }
            if (line.startsWith('\\')) {
                continue;
            }
            // Anything else terminates the hunk (e.g. the next `diff --git` handled above).
            inHunk = false;
        }
        if (line.startsWith('new file mode')) {
            cur.status = 'added';
            continue;
        }
        if (line.startsWith('deleted file mode')) {
            cur.status = 'deleted';
            continue;
        }
        if (line.startsWith('rename from ')) {
            cur.oldPath = cleanPath(line.slice('rename from '.length));
            cur.status = 'renamed';
            continue;
        }
        if (line.startsWith('rename to ')) {
            cur.path = cleanPath(line.slice('rename to '.length));
            cur.status = 'renamed';
            continue;
        }
        if (line.startsWith('copy from ')) {
            cur.oldPath = cleanPath(line.slice('copy from '.length));
            cur.status = 'copied';
            continue;
        }
        if (line.startsWith('copy to ')) {
            cur.path = cleanPath(line.slice('copy to '.length));
            cur.status = 'copied';
            continue;
        }
        if (line.startsWith('Binary files ') ||
            line.startsWith('GIT binary patch') ||
            line.startsWith('literal ') ||
            line.startsWith('delta ')) {
            cur.binary = true;
            continue;
        }
        if (line.startsWith('--- ')) {
            const raw = line.slice(4).split('\t')[0] ?? '';
            const path = cleanPath(raw);
            if (path !== DEV_NULL)
                minusPath = path;
            else
                cur.status = 'added';
            continue;
        }
        if (line.startsWith('+++ ')) {
            const raw = line.slice(4).split('\t')[0] ?? '';
            const path = cleanPath(raw);
            if (path !== DEV_NULL)
                plusPath = path;
            else
                cur.status = 'deleted';
            continue;
        }
    }
    flush();
    const additions = files.reduce((sum, f) => sum + f.additions, 0);
    const deletions = files.reduce((sum, f) => sum + f.deletions, 0);
    return { files, additions, deletions };
}
/** Extracts added lines (without the leading `+`) from a file patch. */
export function addedLines(patch) {
    if (!patch)
        return [];
    return patch
        .split(/\r?\n/)
        .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
        .map((line) => line.slice(1));
}
/** Extracts removed lines (without the leading `-`) from a file patch. */
export function removedLines(patch) {
    if (!patch)
        return [];
    return patch
        .split(/\r?\n/)
        .filter((line) => line.startsWith('-') && !line.startsWith('---'))
        .map((line) => line.slice(1));
}
//# sourceMappingURL=parse.js.map