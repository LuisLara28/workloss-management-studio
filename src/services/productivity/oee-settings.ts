/**
 * OEE calculation settings (migration 016): resolution by level and date. Pure functions; the repository reads rows.
 *
 * Inheritance: each field is taken from the most specific level that sets it on the date, in this order:
 * machine + program → program + class → stock item → program → machine → process (CC Group) → global → built-in
 * default. A blank field inherits; there is no "unset" value. Targets and the display policy never change any
 * calculated value: OEE is always Availability × Performance × Quality from summed components.
 */
import type { Ratio } from './kpi';

export type OeeScope = 'machine_program' | 'program_class' | 'stock_item' | 'program' | 'machine' | 'process' | 'global';
export const OEE_LEVELS: OeeScope[] = ['machine_program', 'program_class', 'stock_item', 'program', 'machine', 'process', 'global'];
export const OEE_LEVEL_LABEL: Record<OeeScope, string> = {
  machine_program: 'Machine + program',
  program_class: 'Program + class',
  stock_item: 'Stock item',
  program: 'Program',
  machine: 'Machine',
  process: 'Process (CC Group)',
  global: 'Global',
};
export type PerformancePolicy = 'show_flagged' | 'not_available';

export interface OeeSettingRow {
  id: number;
  scope: OeeScope;
  key: string;
  from: string;
  to: string | null;
  oeeTarget: number | null;
  availabilityTarget: number | null;
  performanceTarget: number | null;
  qualityTarget: number | null;
  performanceOver100: PerformancePolicy | null;
  decimals: number | null;
  note: string;
  createdAt: string;
  supersededAt: string | null;
}

export interface OeeContext {
  machine?: string | null;
  process?: string | null;
  program?: string | null;
  cls?: string | null;
  stockItem?: string | null;
}

export type OeeField = 'oeeTarget' | 'availabilityTarget' | 'performanceTarget' | 'qualityTarget' | 'performanceOver100' | 'decimals';
export const OEE_FIELDS: OeeField[] = ['oeeTarget', 'availabilityTarget', 'performanceTarget', 'qualityTarget', 'performanceOver100', 'decimals'];

export interface ResolvedOee {
  oeeTarget: number | null;
  availabilityTarget: number | null;
  performanceTarget: number | null;
  qualityTarget: number | null;
  performanceOver100: PerformancePolicy;
  decimals: number;
  /** Where each field came from (null: built-in default or no target). */
  source: Record<OeeField, { scope: OeeScope; key: string; id: number } | null>;
}

const norm = (v: string | null | undefined) => (v ?? '').trim().toUpperCase();

/** Scope key of a level for a context; null when the context does not name that level. */
export function scopeKey(scope: OeeScope, c: OeeContext): string | null {
  const m = norm(c.machine), p = norm(c.program), cl = norm(c.cls), it = norm(c.stockItem), pr = norm(c.process);
  switch (scope) {
    case 'global': return '';
    case 'process': return pr || null;
    case 'machine': return m || null;
    case 'program': return p || null;
    case 'stock_item': return it || null;
    case 'program_class': return p && cl ? `${p}|${cl}` : null;
    case 'machine_program': return m && p ? `${m}|${p}` : null;
  }
}

export function resolveOee(rows: readonly OeeSettingRow[], c: OeeContext, date: string): ResolvedOee {
  const active = rows.filter((r) => r.supersededAt === null && r.from <= date && (r.to === null || r.to >= date));
  const out: ResolvedOee = {
    oeeTarget: null, availabilityTarget: null, performanceTarget: null, qualityTarget: null, performanceOver100: 'show_flagged', decimals: 1,
    source: { oeeTarget: null, availabilityTarget: null, performanceTarget: null, qualityTarget: null, performanceOver100: null, decimals: null },
  };
  for (const field of OEE_FIELDS) {
    for (const level of OEE_LEVELS) {
      const key = scopeKey(level, c);
      if (key === null) continue;
      const row = active.find((r) => r.scope === level && r.key === key && r[field] !== null);
      if (!row) continue;
      (out as unknown as Record<string, unknown>)[field] = row[field];
      out.source[field] = { scope: level, key, id: row.id };
      break;
    }
  }
  return out;
}

/** Display policy for performance above 100 %: never capped; either shown and flagged, or Not available. */
export function applyPerformancePolicy(r: Ratio, policy: PerformancePolicy): Ratio {
  if (policy === 'not_available' && r.value !== null && r.value > 1) return { value: null, reason: 'Not available: performance above 100 %. The production standard may be wrong (OEE settings).' };
  return r;
}

/** OEE of components after the policy: Not available when any component is. */
export function oeeAfterPolicy(a: Ratio, p: Ratio, q: Ratio): Ratio {
  return a.value !== null && p.value !== null && q.value !== null ? { value: a.value * p.value * q.value } : { value: null, reason: p.reason ?? a.reason ?? q.reason ?? 'Not available' };
}

export const pctWith = (v: number | null | undefined, decimals: number) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(decimals)}%`);

/** Actual against a target (higher is better for every OEE ratio). */
export function versusTarget(actual: number | null, target: number | null): { met: boolean; gap: number } | null {
  if (actual === null || target === null) return null;
  return { met: actual >= target - 1e-12, gap: actual - target };
}
