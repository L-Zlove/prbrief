import type { Config, Finding, RiskLevel } from './types.ts';
export declare const RISK_ORDER: Record<RiskLevel, number>;
export declare function isFailOn(value: unknown): value is RiskLevel | 'never';
/** Every rule returns a result even when skipped, so this also covers inactive IDs. */
export declare function resolveConfig(input: unknown, rules: Pick<Finding, 'id' | 'weight'>[]): Required<Config>;
