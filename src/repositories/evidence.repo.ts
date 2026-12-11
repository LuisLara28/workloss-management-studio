import type { DbAdapter } from '@/database/adapter';
import { canonical, ContextSchema, PayloadSchema, sha256Hex, type Evidence, type EvidenceContext, type EvidenceDraft, type EvidencePayload, type EvidenceSeries, type EvidenceSource } from '@/services/evidence/model';
import { flameOeeFrom } from '@/services/productivity/kpi';
import { DIMENSION_LABEL, type BreakdownDimension, type BreakdownLevel } from '@/services/tbp/model';
import type { WorklossFilter } from '@/types/filters';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { auditStatement } from './entity.repo';
import { listTargets } from './performance-targets.repo';
import { eventsDaily } from './productivity-downtime.repo';
import type { OeeSumsRow } from './productivity-kpi.repo';
import { breakdown, scopeFigures } from './tbp-breakdown.repo';

/**
 * Historical Evidence Studio (specification section 19). Builders turn a scope and a period into a self-contained
 * snapshot (payload + context); the stored snapshot never changes. Each snapshot also records its recipe, so the same
 * view can be rebuilt from today's data to show whether the source changed (live monitoring stays separate).
 */

export interface CaptureScope {
  filter: WorklossFilter;
  levels?: BreakdownLevel[];
  /** Human-readable scope, e.g. "BR44-HEADLINER · SLF02 › Class D". */
  label: string;
  programCode?: string | null;
  machineCode?: string | null;
}

export type Recipe =
  | { builder: 'trend' }
  | { builder: 'breakdown'; dimension: BreakdownDimension; metric: 'net_workloss' | 'defect_cost' }
  | { builder: 'downtime' }
  | { builder: 'oee' };

/** Where a recipe's data comes from, as the specification names the sources. */
export function recipeSource(r: Recipe): EvidenceSource {
  if (r.builder !== 'breakdown') return r.builder === 'trend' ? 'workloss' : r.builder;
  if (r.dimension === 'defect' || r.metric === 'defect_cost') return 'defects';
  if (r.dimension === 'machine') return 'machine';
  if (r.dimension === 'program' || r.dimension === 'class' || r.dimension === 'stock_item') return 'program';
  if (r.dimension === 'shift' || r.dimension === 'supervisor' || r.dimension === 'leader') return 'personnel';
  if (r.dimension === 'order' || r.dimension === 'flame_setup') return 'production';
  return 'workloss';
}

/** Context common to every snapshot: rules, versions and the data's freshness at capture time. */
export async function captureContext(db: DbAdapter, cfg: CalcConfig, scope: CaptureScope, appVersion: string, recipe?: Recipe): Promise<EvidenceContext> {
  const meta = (await db.select<{ schema: number; imported: string | null; prod: string | null; defects: string | null; downtime: string | null }>(
    `SELECT (SELECT MAX(version) FROM schema_migrations) AS schema,
            (SELECT MAX(imported_at) FROM import_batches WHERE status = 'completed') AS imported,
            (SELECT MAX(at) FROM prod_import_log) AS prod,
            (SELECT MAX(updated_at) FROM defect_classification) AS defects,
            (SELECT MAX(COALESCE(superseded_at, created_at)) FROM downtime_reason_mappings) AS downtime`,
  ))[0];
  const targets = (await listTargets(db, scope.filter.to))
    .filter((t) => t.status === 'active' && (t.scopeType === 'plant' || t.scopeName === scope.programCode || t.scopeName === scope.machineCode))
    .map((t) => ({ name: t.name, scope: t.scopeType, of: t.scopeName, rate: t.targetRate, from: t.effectiveFrom }));
  return ContextSchema.parse({
    scope: scope.label,
    filters: { ...scope.filter, levels: (scope.levels ?? []).map((l) => ({ dimension: l.dimension, key: l.key, label: l.label })) },
    program: scope.programCode ?? null,
    machine: scope.machineCode ?? null,
    calcRules: cfg as unknown as Record<string, unknown>,
    targets: { list: targets },
    classification: { defectCategoriesUpdated: meta?.defects ?? null, downtimeMappingsUpdated: meta?.downtime ?? null },
    appVersion,
    schemaVersion: Number(meta?.schema ?? 0),
    newestImport: [meta?.imported, meta?.prod].filter(Boolean).sort().pop() ?? null,
    ...(recipe ? { recipe } : {}),
  });
}

const target = (ctx: EvidenceContext): number | undefined => {
  const list = ((ctx.targets as { list?: { scope: string; rate: number }[] } | undefined)?.list ?? []);
  return (list.find((t) => t.scope === 'program') ?? list.find((t) => t.scope === 'machine') ?? list.find((t) => t.scope === 'plant'))?.rate;
};

/** Builds the payload of a recipe from today's data for a scope (used to capture and to rebuild). */
export async function buildPayload(db: DbAdapter, cfg: CalcConfig, scope: CaptureScope, recipe: Recipe, ctx?: EvidenceContext): Promise<{ title: string; payload: EvidencePayload; orders?: string[] }> {
  const levels = scope.levels ?? [];
  switch (recipe.builder) {
    case 'trend': {
      const weeks = await breakdown(db, scope.filter, cfg, levels, 'week', 'net_workloss');
      const fig = await scopeFigures(db, scope.filter, cfg, levels);
      const top = await breakdown(db, scope.filter, cfg, levels, 'order', 'net_workloss', 10);
      const t = ctx ? target(ctx) : undefined;
      return {
        title: `Weekly Workloss, ${scope.label}`,
        orders: top.bars.filter((b) => b.value > 0).map((b) => b.label),
        payload: PayloadSchema.parse({
          type: 'chart', axis: 'time', categories: weeks.bars.map((b) => b.key),
          series: [
            { name: 'Net Workloss', unit: 'money', kind: 'bar', axis: 'left', values: weeks.bars.map((b) => b.value) },
            { name: 'Workloss %', unit: 'pct', kind: 'line', axis: 'right', values: weeks.bars.map((b) => b.rate) },
          ],
          ...(t !== undefined ? { reference: { label: 'Target', value: t, unit: 'pct' } } : {}),
          summary: [
            { label: 'Net Workloss', value: fig.net, unit: 'money' },
            { label: 'Workloss %', value: fig.rate, unit: 'pct' },
            { label: 'Defect cost', value: fig.defectCost, unit: 'money' },
            { label: 'Orders', value: fig.orders, unit: 'number' },
          ],
        }),
      };
    }
    case 'breakdown': {
      const r = await breakdown(db, scope.filter, cfg, levels, recipe.dimension, recipe.metric, 20);
      const measure = recipe.metric === 'net_workloss' && recipe.dimension !== 'defect' ? 'Net Workloss' : 'Defect cost';
      const series: EvidenceSeries[] = [{ name: measure, unit: 'money', kind: 'bar', axis: 'left', values: r.bars.map((b) => b.value) }];
      if (measure === 'Net Workloss') series.push({ name: 'Workloss %', unit: 'pct', kind: 'line', axis: 'right', values: r.bars.map((b) => b.rate) });
      return {
        title: `${measure} by ${DIMENSION_LABEL[recipe.dimension].toLowerCase()}, ${scope.label}`,
        payload: PayloadSchema.parse({ type: 'chart', axis: 'category', categories: r.bars.map((b) => b.label), series, pareto: true, summary: [{ label: `${measure} (all)`, value: r.total, unit: 'money' }] }),
      };
    }
    case 'downtime': {
      const rows = await eventsDaily(db, { from: scope.filter.from, to: scope.filter.to, machines: scope.machineCode ? [scope.machineCode] : undefined });
      const by = new Map<string, { hours: number; events: number }>();
      let unplanned = 0;
      let total = 0;
      for (const r of rows) {
        if (r.status !== 'DownTime') continue;
        const k = r.std_name ?? r.reason ?? 'No reason';
        const cur = by.get(k) ?? { hours: 0, events: 0 };
        cur.hours += r.hours ?? 0;
        cur.events += r.events;
        by.set(k, cur);
        total += r.hours ?? 0;
        if (!r.std_planned) unplanned += r.hours ?? 0;
      }
      const list = [...by.entries()].sort((a, b) => b[1].hours - a[1].hours).slice(0, 20);
      return {
        title: `Downtime by reason, ${scope.machineCode ?? 'all machines'}`,
        payload: PayloadSchema.parse({
          type: 'chart', axis: 'category', categories: list.map(([k]) => k), pareto: true,
          series: [{ name: 'Hours', unit: 'hours', kind: 'bar', axis: 'left', values: list.map(([, v]) => v.hours) }, { name: 'Events', unit: 'number', kind: 'line', axis: 'right', values: list.map(([, v]) => v.events) }],
          summary: [{ label: 'Downtime', value: total, unit: 'hours' }, { label: 'Not planned', value: unplanned, unit: 'hours' }],
        }),
      };
    }
    case 'oee': {
      const params: string[] = [scope.filter.from, scope.filter.to];
      const machine = scope.machineCode ? 'AND f.machine = ?' : '';
      if (scope.machineCode) params.push(scope.machineCode);
      const week = "date(f.run_date, '-' || ((CAST(strftime('%w', f.run_date) AS INTEGER) + 6) % 7) || ' days')";
      const sums = `COUNT(*) AS rows, SUM(run_hours) AS R, COUNT(run_hours) AS nR, SUM(down_hours) AS D, COUNT(down_hours) AS nD, SUM(break_hours) AS B, COUNT(break_hours) AS nB,
        SUM(qty_run) AS Q, COUNT(qty_run) AS nQ, SUM(std_hours) AS S, COUNT(std_hours) AS nS, SUM(fq_run) AS F, COUNT(fq_run) AS nF,
        0 AS nonpositive_run, 0 AS performance_over, 0 AS quality_over, 0 AS oee_over, NULL AS machine, NULL AS period_key`;
      const where = `f.machine IN ('SLF01','SLF02') AND f.run_date BETWEEN ? AND ? ${machine}`;
      const weekly = await db.select<OeeSumsRow & { wk: string }>(`SELECT ${week} AS wk, ${sums} FROM prod_v_oee f WHERE ${where} GROUP BY wk ORDER BY wk`, params);
      const all = (await db.select<OeeSumsRow>(`SELECT ${sums} FROM prod_v_oee f WHERE ${where}`, params))[0];
      const w = weekly.map((r) => ({ wk: r.wk, o: flameOeeFrom(r) }));
      const tot = all && all.rows ? flameOeeFrom(all) : null;
      return {
        title: `OEE by week, ${scope.machineCode ?? 'Flame'}`,
        payload: PayloadSchema.parse({
          type: 'chart', axis: 'time', categories: w.map((x) => x.wk),
          series: [
            { name: 'OEE', unit: 'pct', kind: 'line', values: w.map((x) => x.o.oee.value) },
            { name: 'Availability', unit: 'pct', kind: 'line', values: w.map((x) => x.o.availability.value) },
            { name: 'Performance', unit: 'pct', kind: 'line', values: w.map((x) => x.o.performance.value) },
            { name: 'Quality', unit: 'pct', kind: 'line', values: w.map((x) => x.o.quality.value) },
          ],
          summary: tot ? [{ label: 'OEE', value: tot.oee.value, unit: 'pct' }, { label: 'Availability', value: tot.availability.value, unit: 'pct' }, { label: 'Performance', value: tot.performance.value, unit: 'pct' }, { label: 'Quality', value: tot.quality.value, unit: 'pct' }] : undefined,
        }),
      };
    }
  }
}

/** A complete draft for a recipe: payload, context with the recipe, and the period. */
export async function draftFor(db: DbAdapter, cfg: CalcConfig, scope: CaptureScope, recipe: Recipe, appVersion: string, title?: string): Promise<EvidenceDraft> {
  const ctx = await captureContext(db, cfg, scope, appVersion, recipe);
  const b = await buildPayload(db, cfg, scope, recipe, ctx);
  return { title: title ?? b.title, source: recipeSource(recipe), periodFrom: scope.filter.from, periodTo: scope.filter.to, context: b.orders ? { ...ctx, orders: b.orders } : ctx, payload: b.payload };
}

/** What the hash covers: the captured data and everything that explains it (not the editable title or notes). */
export const hashInput = (d: Pick<EvidenceDraft, 'source' | 'periodFrom' | 'periodTo' | 'context' | 'payload'>) =>
  canonical({ source: d.source, periodFrom: d.periodFrom, periodTo: d.periodTo, context: d.context, payload: d.payload });

export async function createEvidence(db: DbAdapter, investigationId: number | null, drafts: EvidenceDraft[], tbpStep: number | null = null, annotation: string | null = null): Promise<number[]> {
  const stmts = [];
  for (const d of drafts) {
    const payload = PayloadSchema.parse(d.payload);
    const context = ContextSchema.parse(d.context);
    const sha = await sha256Hex(hashInput({ ...d, payload, context }));
    stmts.push({
      sql: `INSERT INTO evidence (investigation_id, title, source, kind, tbp_step, period_from, period_to, context, payload, payload_sha256, annotation, is_demo)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT is_demo FROM investigations WHERE id = ?), 0))`,
      params: [investigationId, d.title.trim() || 'Evidence', d.source, payload.type, tbpStep, d.periodFrom, d.periodTo, JSON.stringify(context), JSON.stringify(payload), sha, annotation?.trim() || null, investigationId],
    });
  }
  if (investigationId) stmts.push(auditStatement('investigation', investigationId, 'update', `Evidence captured: ${drafts.map((d) => d.title).join('; ').slice(0, 180)}`, null));
  const res = await db.transaction(stmts);
  return drafts.map((_, i) => res[i]!.lastInsertId);
}

const toEvidence = (r: Record<string, unknown>): Evidence => ({
  id: Number(r.id), investigationId: r.investigation_id == null ? null : Number(r.investigation_id), title: String(r.title), source: r.source as EvidenceSource,
  kind: r.kind as Evidence['kind'], tbpStep: r.tbp_step == null ? null : Number(r.tbp_step), capturedAt: String(r.captured_at),
  periodFrom: r.period_from == null ? null : String(r.period_from), periodTo: r.period_to == null ? null : String(r.period_to),
  context: JSON.parse(String(r.context)) as EvidenceContext, payload: JSON.parse(String(r.payload)) as EvidencePayload, sha256: String(r.payload_sha256),
  annotation: r.annotation == null ? null : String(r.annotation),
});

export async function listEvidence(db: DbAdapter, investigationId: number): Promise<Evidence[]> {
  return (await db.select<Record<string, unknown>>('SELECT * FROM evidence WHERE investigation_id = ? ORDER BY captured_at DESC, id DESC', [investigationId])).map(toEvidence);
}

export async function getEvidence(db: DbAdapter, id: number): Promise<Evidence | null> {
  const r = await db.select<Record<string, unknown>>('SELECT * FROM evidence WHERE id = ?', [id]);
  return r[0] ? toEvidence(r[0]) : null;
}

/** True when the stored data still matches its hash (nothing altered it outside the app). */
export async function verifyEvidence(e: Evidence): Promise<boolean> {
  return (await sha256Hex(hashInput(e))) === e.sha256;
}

/** Title, annotation, TBP step and investigation are the only editable parts. */
export async function updateEvidenceMeta(db: DbAdapter, id: number, p: { title?: string; annotation?: string | null; tbpStep?: number | null; investigationId?: number | null }): Promise<void> {
  const cur = await getEvidence(db, id);
  if (!cur) throw new Error('Evidence not found');
  const title = p.title === undefined ? cur.title : p.title.trim();
  if (!title) throw new Error('Give the evidence a title.');
  const step = p.tbpStep === undefined ? cur.tbpStep : p.tbpStep;
  if (step !== null && (step < 1 || step > 8)) throw new Error('Step must be 1 to 8');
  await db.execute(
    "UPDATE evidence SET title = ?, annotation = ?, tbp_step = ?, investigation_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
    [title, p.annotation === undefined ? cur.annotation : p.annotation?.trim() || null, step, p.investigationId === undefined ? cur.investigationId : p.investigationId, id],
  );
}

export async function deleteEvidence(db: DbAdapter, id: number): Promise<void> {
  const cur = await getEvidence(db, id);
  if (!cur) return;
  await db.transaction([
    { sql: 'DELETE FROM evidence WHERE id = ?', params: [id] },
    ...(cur.investigationId ? [auditStatement('investigation', cur.investigationId, 'update', `Evidence removed: ${cur.title}`, { sha256: cur.sha256 })] : []),
  ]);
}

/** Recipe stored with a snapshot, if it can be rebuilt. */
export function recipeOf(e: Evidence): Recipe | null {
  const r = (e.context as { recipe?: Recipe }).recipe;
  return r && typeof r === 'object' && 'builder' in r ? r : null;
}

/** Scope stored with a snapshot (filters and levels), to rebuild it from current data. */
export function scopeOf(e: Evidence): CaptureScope | null {
  const f = e.context.filters as (WorklossFilter & { levels?: BreakdownLevel[] }) | undefined;
  if (!f || !f.from || !f.to) return null;
  const { levels, ...filter } = f;
  return { filter: filter as WorklossFilter, levels: (levels ?? []).map((l) => ({ ...l, rationale: '' })), label: e.context.scope ?? '', programCode: e.context.program ?? null, machineCode: e.context.machine ?? null };
}

/** Snapshot body as JSON with its hash, for export (traceable outside the app). */
export function evidenceJson(e: Evidence): string {
  return JSON.stringify({ id: e.id, title: e.title, source: e.source, capturedAt: e.capturedAt, period: [e.periodFrom, e.periodTo], annotation: e.annotation, sha256: e.sha256, context: e.context, payload: e.payload }, null, 2);
}

/** Chart or table data as CSV (first column the category, one column per series). */
export function evidenceCsv(e: Evidence): string {
  const q = (v: unknown) => (v == null ? '' : typeof v === 'number' ? String(v) : `"${String(v).replace(/"/g, '""')}"`);
  const p = e.payload;
  if (p.type === 'chart') return [[p.axis === 'time' ? 'Week' : 'Category', ...p.series.map((s) => s.name)].map(q).join(','), ...p.categories.map((c, i) => [c, ...p.series.map((s) => s.values[i] ?? null)].map(q).join(','))].join('\n');
  if (p.type === 'table') return [p.columns.map((c) => q(c.label)).join(','), ...p.rows.map((r) => r.map(q).join(','))].join('\n');
  return ['Item,Value,Unit', ...p.items.map((i) => [i.label, i.value, i.unit].map(q).join(','))].join('\n');
}
