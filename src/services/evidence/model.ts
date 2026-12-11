import { z } from 'zod';

/**
 * Evidence snapshot payloads: a self-contained description of a chart, table or KPI set, enough to draw it again
 * exactly as captured without the source data (EvidenceChart in features/evidence).
 */
export const EVIDENCE_SOURCES = ['workloss', 'defects', 'program', 'oee', 'downtime', 'production', 'machine', 'personnel', 'report', 'measurement'] as const;
export type EvidenceSource = (typeof EVIDENCE_SOURCES)[number];
export const SOURCE_LABEL: Record<EvidenceSource, string> = {
  workloss: 'Workloss', defects: 'Defects', program: 'Program intelligence', oee: 'OEE', downtime: 'Downtime', production: 'Production',
  machine: 'Machine performance', personnel: 'Personnel', report: 'Report Center', measurement: 'Measurement',
};

export const UNITS = ['money', 'pct', 'number', 'hours'] as const;
export type Unit = (typeof UNITS)[number];

const SeriesSchema = z.object({
  name: z.string().max(80),
  unit: z.enum(UNITS),
  kind: z.enum(['bar', 'line']).default('bar'),
  axis: z.enum(['left', 'right']).default('left'),
  values: z.array(z.number().finite().nullable()).max(400),
});
export type EvidenceSeries = z.infer<typeof SeriesSchema>;

export const PayloadSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('chart'),
    /** "time" categories are ISO dates (week starts); "category" are labels. */
    axis: z.enum(['time', 'category']),
    categories: z.array(z.string().max(120)).max(400),
    series: z.array(SeriesSchema).min(1).max(6),
    /** Optional reference line (a target) on the series axis it belongs to. */
    reference: z.object({ label: z.string().max(60), value: z.number().finite(), unit: z.enum(UNITS) }).optional(),
    /** Pareto: categories sorted by the first series with a cumulative share line. */
    pareto: z.boolean().default(false),
    /** Period figures computed properly (a period Workloss % is not the average of weekly percentages). */
    summary: z.array(z.object({ label: z.string().max(80), value: z.number().finite().nullable(), unit: z.enum(UNITS) })).max(8).optional(),
  }),
  z.object({
    type: z.literal('table'),
    columns: z.array(z.object({ label: z.string().max(60), unit: z.enum([...UNITS, 'text']) })).min(1).max(12),
    rows: z.array(z.array(z.union([z.string().max(200), z.number().finite(), z.null()]))).max(500),
  }),
  z.object({
    type: z.literal('kpi'),
    items: z.array(z.object({ label: z.string().max(80), value: z.number().finite().nullable(), unit: z.enum(UNITS), note: z.string().max(200).optional() })).min(1).max(12),
  }),
]);
export type EvidencePayload = z.infer<typeof PayloadSchema>;

/** Everything needed to understand where the numbers came from. */
export const ContextSchema = z
  .object({
    scope: z.string().max(300).optional(),
    filters: z.record(z.string(), z.unknown()).optional(),
    program: z.string().max(80).nullable().optional(),
    class: z.string().max(80).nullable().optional(),
    machine: z.string().max(80).nullable().optional(),
    stockItem: z.string().max(120).nullable().optional(),
    orders: z.array(z.string().max(40)).max(50).optional(),
    calcRules: z.record(z.string(), z.unknown()).optional(),
    targets: z.record(z.string(), z.unknown()).optional(),
    classification: z.record(z.string(), z.unknown()).optional(),
    appVersion: z.string().max(20).optional(),
    schemaVersion: z.number().int().optional(),
    newestImport: z.string().max(40).nullable().optional(),
    note: z.string().max(500).optional(),
  })
  .passthrough();
export type EvidenceContext = z.infer<typeof ContextSchema>;

export interface EvidenceDraft {
  title: string;
  source: EvidenceSource;
  periodFrom: string | null;
  periodTo: string | null;
  context: EvidenceContext;
  payload: EvidencePayload;
}

export interface Evidence extends EvidenceDraft {
  id: number;
  investigationId: number | null;
  kind: 'chart' | 'table' | 'kpi';
  tbpStep: number | null;
  capturedAt: string;
  sha256: string;
  annotation: string | null;
}

/** Canonical JSON (sorted keys) so the same data always hashes the same. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  return `{${Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Totals of each series (used to compare two snapshots); averages for percentages. */
export function seriesSummary(p: EvidencePayload): { name: string; unit: Unit; value: number | null }[] {
  if (p.type === 'kpi') return p.items.map((i) => ({ name: i.label, unit: i.unit, value: i.value }));
  if (p.type === 'table') return [];
  if (p.summary?.length) return p.summary.map((i) => ({ name: i.label, unit: i.unit, value: i.value }));
  return p.series.map((s) => {
    const vals = s.values.filter((x): x is number => x !== null);
    if (!vals.length) return { name: s.name, unit: s.unit, value: null };
    const sum = vals.reduce((a, b) => a + b, 0);
    return { name: s.name, unit: s.unit, value: s.unit === 'pct' ? sum / vals.length : sum };
  });
}
