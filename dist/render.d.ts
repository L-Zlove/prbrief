import type { Brief } from './types.ts';
export declare const COMMENT_MARKER = "<!-- prbrief:comment -->";
export declare function renderMarkdown(brief: Brief, options?: {
    marker?: boolean;
}): string;
export declare function renderJson(brief: Brief): string;
