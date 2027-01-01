import type { Brief, RiskSnapshot } from './types.ts';
export declare const COMMENT_MARKER = "<!-- prbrief:comment -->";
/** Read only the risk line and displayed findings, never a previous delta. */
export declare function parseComment(body?: string): RiskSnapshot | undefined;
export declare function renderMarkdown(brief: Brief, options?: {
    marker?: boolean;
    lang?: 'en' | 'zh-CN';
}): string;
export declare function renderJson(brief: Brief): string;
