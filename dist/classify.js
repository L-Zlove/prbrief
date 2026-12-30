const LOCKFILES = new Set([
    'package-lock.json',
    'npm-shrinkwrap.json',
    'pnpm-lock.yaml',
    'yarn.lock',
    'bun.lock',
    'bun.lockb',
    'cargo.lock',
    'poetry.lock',
    'uv.lock',
    'pipfile.lock',
    'gemfile.lock',
    'composer.lock',
    'go.sum',
    'flake.lock',
    'mix.lock',
    'pubspec.lock',
    'gradle.lockfile',
]);
const MANIFESTS = new Set([
    'package.json',
    'cargo.toml',
    'pyproject.toml',
    'setup.py',
    'setup.cfg',
    'requirements.txt',
    'go.mod',
    'gemfile',
    'composer.json',
    'pom.xml',
    'build.gradle',
    'build.gradle.kts',
    'pubspec.yaml',
    'mix.exs',
    'package.swift',
    'vcpkg.json',
]);
const DOC_BASENAMES = new Set([
    'readme',
    'changelog',
    'changes',
    'history',
    'license',
    'licence',
    'contributing',
    'code_of_conduct',
    'security',
    'authors',
    'notice',
    'funding',
    'support',
]);
const SOURCE_EXT = new Set([
    'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs',
    'py', 'pyi', 'go', 'rs', 'java', 'kt', 'kts', 'scala', 'groovy',
    'rb', 'php', 'cs', 'fs', 'vb',
    'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'm', 'mm',
    'swift', 'lua', 'pl', 'r', 'jl', 'dart', 'ex', 'exs', 'erl', 'hs', 'ml', 'clj', 'zig', 'nim', 'v',
    'sh', 'bash', 'zsh', 'fish', 'ps1',
    'sql', 'graphql', 'gql', 'proto', 'vue', 'svelte', 'astro',
]);
const CONFIG_EXT = new Set([
    'json', 'jsonc', 'json5', 'toml', 'yaml', 'yml', 'ini', 'cfg', 'conf', 'properties', 'env', 'xml', 'plist',
]);
const ASSET_EXT = new Set([
    'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'bmp', 'avif', 'tiff',
    'woff', 'woff2', 'ttf', 'otf', 'eot',
    'mp3', 'wav', 'ogg', 'flac', 'mp4', 'webm', 'mov', 'avi', 'pdf',
]);
const GENERATED_SEGMENTS = new Set([
    'dist', 'build', 'out', 'vendor', 'node_modules', 'coverage', '.next', '.nuxt', '.output',
    '__generated__', 'generated', '.turbo', '.cache', 'target',
]);
const TEST_SEGMENTS = new Set(['test', 'tests', '__tests__', 'spec', 'specs', 'e2e', 'cypress', 'testing']);
const CI_PATTERNS = [
    /^\.github\//,
    /^\.gitlab\/?/,
    /^\.circleci\//,
    /^\.buildkite\//,
    /^\.woodpecker/,
    /^\.drone/,
    /^azure-pipelines/,
    /^\.travis\.ya?ml$/,
    /^jenkinsfile$/i,
    /^bitbucket-pipelines\.ya?ml$/,
    /^\.github\/workflows\//,
];
export function basename(path) {
    const idx = path.lastIndexOf('/');
    return idx === -1 ? path : path.slice(idx + 1);
}
export function dirname(path) {
    const idx = path.lastIndexOf('/');
    return idx === -1 ? '' : path.slice(0, idx);
}
export function extension(path) {
    const base = basename(path);
    const dot = base.lastIndexOf('.');
    if (dot <= 0)
        return '';
    return base.slice(dot + 1).toLowerCase();
}
function segments(path) {
    return path.toLowerCase().split('/').filter(Boolean);
}
export function isLockfile(path) {
    const base = basename(path).toLowerCase();
    return LOCKFILES.has(base) || base.endsWith('.lock');
}
export function isManifest(path) {
    return MANIFESTS.has(basename(path).toLowerCase());
}
export function isTestFile(path) {
    const base = basename(path).toLowerCase();
    const ext = extension(path);
    if (['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts'].includes(ext)) {
        if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(base))
            return true;
    }
    if (/_(test|spec)\.(go|py|rb|rs|ts|js|exs?)$/.test(base))
        return true;
    if (/^test_.+\.py$/.test(base))
        return true;
    if (/^(test|spec)\.(ts|js|rb)$/.test(base))
        return true;
    return segments(path).some((seg) => TEST_SEGMENTS.has(seg));
}
export function isCiFile(path) {
    return CI_PATTERNS.some((re) => re.test(path));
}
export function isGenerated(path) {
    const base = basename(path).toLowerCase();
    if (/\.min\.(js|css|mjs)$/.test(base))
        return true;
    if (base.endsWith('.map') || base.endsWith('.snap'))
        return true;
    if (/\.(pb|g\.pb)\.(go|cc|h)$/.test(base))
        return true;
    if (base.startsWith('generated.') || base.startsWith('generated_'))
        return true;
    return segments(path).some((seg) => GENERATED_SEGMENTS.has(seg));
}
function isDocs(path) {
    const base = basename(path).toLowerCase();
    const ext = extension(path);
    if (['md', 'mdx', 'rst', 'txt', 'adoc', 'asciidoc', 'tex'].includes(ext))
        return true;
    const stem = base.replace(/\.[^.]+$/, '');
    if (DOC_BASENAMES.has(stem) || DOC_BASENAMES.has(base))
        return true;
    return segments(path)[0] === 'docs' || segments(path)[0] === 'doc';
}
export function classify(path) {
    if (isLockfile(path))
        return 'lockfile';
    if (isManifest(path))
        return 'config';
    if (isCiFile(path))
        return 'ci';
    if (isTestFile(path))
        return 'test';
    if (isGenerated(path))
        return 'generated';
    if (isDocs(path))
        return 'docs';
    const ext = extension(path);
    if (ASSET_EXT.has(ext))
        return 'assets';
    const base = basename(path).toLowerCase();
    if (CONFIG_EXT.has(ext))
        return 'config';
    if (base === 'dockerfile' || base.startsWith('dockerfile.') || base === 'makefile' || base === 'gnumakefile') {
        return 'config';
    }
    if (base === '.gitignore' || base === '.gitattributes' || base === '.editorconfig' || base === '.nvmrc') {
        return 'config';
    }
    if (base === 'go.mod' || base === 'go.work')
        return 'config';
    if (SOURCE_EXT.has(ext))
        return 'source';
    return 'other';
}
//# sourceMappingURL=classify.js.map