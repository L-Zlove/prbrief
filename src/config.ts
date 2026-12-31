import type { Config, Finding, RiskLevel } from './types.ts';

export const RISK_ORDER: Record<RiskLevel, number> = { low: 0, moderate: 1, elevated: 2, high: 3 };

export function isFailOn(value: unknown): value is RiskLevel | 'never' {
  return value === 'never' || (typeof value === 'string' && Object.hasOwn(RISK_ORDER, value));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Every rule returns a result even when skipped, so this also covers inactive IDs. */
export function resolveConfig(input: unknown, rules: Pick<Finding, 'id' | 'weight'>[]): Required<Config> {
  if (!isObject(input)) throw new Error('Expected a JSON object for config');
  for (const key of Object.keys(input)) {
    if (!['disable', 'weights', 'failOn'].includes(key)) throw new Error(`Unknown config field "${key}"`);
  }

  const { disable = [], weights = {}, failOn = 'never' } = input;
  if (!Array.isArray(disable) || !disable.every((id) => typeof id === 'string')) {
    throw new Error('Expected config.disable to be an array of rule IDs');
  }
  if (!isObject(weights)) throw new Error('Expected config.weights to be an object');
  if (!isFailOn(failOn)) throw new Error('Expected config.failOn to be never, low, moderate, elevated or high');

  const defaults = new Map(rules.map(({ id, weight }) => [id, weight]));
  function defaultWeight(id: string): number {
    const weight = defaults.get(id);
    if (weight === undefined) throw new Error(`Unknown rule ID "${id}" in config`);
    return weight;
  }

  const disabled = new Set<string>(disable);
  for (const id of disabled) defaultWeight(id);
  const overrides: Record<string, number> = {};
  for (const [id, weight] of Object.entries(weights)) {
    const base = defaultWeight(id);
    if (typeof weight !== 'number' || !Number.isInteger(weight) || weight < 0 || weight > 100) {
      throw new Error(`Expected config.weights["${id}"] to be an integer from 0 to 100`);
    }
    if (disabled.has(id)) continue;
    overrides[id] = id === 'possible-secret' ? Math.max(weight, base) : weight;
  }
  return { disable: [...disabled], weights: overrides, failOn };
}
