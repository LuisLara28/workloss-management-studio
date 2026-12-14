import { toISODate } from '@/utils/dates';
import type { DbAdapter, SqlValue, Statement } from '@/database/adapter';
import {
  CATEGORY_SETTING_KEY,
  CategorySchema,
  DEFAULT_CATEGORIES,
  parseTbp,
  TbpDataSchema,
  verificationGap,
  type Cause,
  type CauseCategory,
  type CauseKind,
  type CauseStatus,
  type TbpData,
  type TbpStep,
} from '@/services/tbp/model';
import type { ActionKind, ActionStatus } from '@/validators/improvement.schema';
import { z } from 'zod';
import { auditStatement } from './entity.repo';
import { getRawSetting, setSetting } from './settings.repo';

// Narrative --------------------------------------------------------------------------------------

export async function getTbp(db: DbAdapter, investigationId: number): Promise<TbpData> {
  const r = await db.select<{ data: string }>('SELECT data FROM investigation_tbp WHERE investigation_id = ?', [investigationId]);
  return parseTbp(r[0] ? JSON.parse(r[0].data) : {});
}

/** Saves the whole narrative document (validated) and records that it changed. */
export async function saveTbp(db: DbAdapter, investigationId: number, data: TbpData, summary = 'TBP narrative updated'): Promise<TbpData> {
  const v = TbpDataSchema.parse(data);
  await db.transaction([
    {
      sql: `INSERT INTO investigation_tbp (investigation_id, data, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
            ON CONFLICT(investigation_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      params: [investigationId, JSON.stringify(v)],
    },
    auditStatement('investigation', investigationId, 'update', summary, null),
  ]);
  return v;
}

export interface TbpHeader {
  id: number;
  code: string;
  title: string;
  status: string;
  step: TbpStep;
  blockedReason: string | null;
  programId: number | null;
  programCode: string | null;
  machineId: number | null;
  machineCode: string | null;
  defectId: number | null;
  defectName: string | null;
  ownerName: string | null;
  detectionDate: string;
  dueDate: string | null;
  closureDate: string | null;
  financialImpact: number;
  problemDescription: string | null;
  /** Latest change to the investigation or its TBP narrative (UTC timestamp). */
  updatedAt: string | null;
  /** Text recorded in the earlier investigation form (before TBP); shown where the TBP steps are still empty. */
  legacy: { rootCause: string | null; containment: string | null; corrective: string | null; preventive: string | null; validation: string | null };
  isDemo: boolean;
}

export async function getTbpHeader(db: DbAdapter, id: number): Promise<TbpHeader | null> {
  const r = await db.select<Record<string, unknown>>(
    `SELECT i.id, i.code, i.title, i.status, i.tbp_step, i.blocked_reason, i.program_id, p.code AS program_code, i.machine_id, m.code AS machine_code,
            i.defect_id, d.name AS defect_name, o.name AS owner_name, i.detection_date, i.due_date, i.closure_date, i.financial_impact, i.problem_description, i.is_demo,
            i.root_cause, i.containment_action, i.corrective_action, i.preventive_action, i.validation_results,
            max(i.updated_at, coalesce((SELECT t.updated_at FROM investigation_tbp t WHERE t.investigation_id = i.id), i.updated_at)) AS updated_at
     FROM investigations i LEFT JOIN programs p ON p.id = i.program_id LEFT JOIN machines m ON m.id = i.machine_id
     LEFT JOIN defects d ON d.id = i.defect_id LEFT JOIN owners o ON o.id = i.owner_id WHERE i.id = ?`,
    [id],
  );
  const x = r[0];
  if (!x) return null;
  const s = (k: string) => (x[k] == null ? null : String(x[k]));
  return {
    id: Number(x.id), code: String(x.code), title: String(x.title), status: String(x.status), step: Number(x.tbp_step) as TbpStep,
    blockedReason: s('blocked_reason'), programId: x.program_id == null ? null : Number(x.program_id), programCode: s('program_code'),
    machineId: x.machine_id == null ? null : Number(x.machine_id), machineCode: s('machine_code'), defectId: x.defect_id == null ? null : Number(x.defect_id),
    defectName: s('defect_name'), ownerName: s('owner_name'), detectionDate: String(x.detection_date), dueDate: s('due_date'), closureDate: s('closure_date'),
    financialImpact: Number(x.financial_impact ?? 0), problemDescription: s('problem_description'), updatedAt: localDay(s('updated_at')), isDemo: Number(x.is_demo) === 1,
    legacy: { rootCause: s('root_cause'), containment: s('containment_action'), corrective: s('corrective_action'), preventive: s('preventive_action'), validation: s('validation_results') },
  };
}

/** Local calendar day of a stored UTC timestamp (the header shows the day the plant lived it). */
function localDay(ts: string | null): string | null {
  if (!ts) return null;
  const d = new Date(ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? ts.slice(0, 10) : toISODate(d);
}

/** Moves the team to a step. Any step can be chosen: TBP is iterative and teams go back when the facts change. */
export async function setTbpStep(db: DbAdapter, id: number, step: TbpStep): Promise<void> {
  if (!Number.isInteger(step) || step < 1 || step > 8) throw new Error('Step must be 1 to 8');
  await db.transaction([
    { sql: "UPDATE investigations SET tbp_step = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", params: [step, id] },
    auditStatement('investigation', id, 'update', `Moved to TBP step ${step}`, null),
  ]);
}

/** Marks the investigation blocked with a reason, or clears it (null). The status itself is left as it is. */
export async function setBlocked(db: DbAdapter, id: number, reason: string | null): Promise<void> {
  const r = reason?.trim() || null;
  await db.transaction([
    { sql: "UPDATE investigations SET blocked_reason = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", params: [r, id] },
    auditStatement('investigation', id, 'update', r ? `Blocked: ${r}` : 'No longer blocked', null),
  ]);
}

/** The problem came back: the investigation reopens at root cause analysis, keeping everything recorded so far. */
export async function reopenInvestigation(db: DbAdapter, id: number, reason: string): Promise<void> {
  const r = reason.trim();
  if (!r) throw new Error('Say why it is reopened (what came back).');
  await db.transaction([
    { sql: "UPDATE investigations SET status = 'reopened', closure_date = NULL, tbp_step = 4, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", params: [id] },
    auditStatement('investigation', id, 'reopen', `Reopened: ${r}`, null),
  ]);
}

// Categories -------------------------------------------------------------------------------------

export async function getCauseCategories(db: DbAdapter): Promise<CauseCategory[]> {
  const r = z.array(CategorySchema).min(1).safeParse(await getRawSetting(db, CATEGORY_SETTING_KEY));
  return r.success ? r.data : DEFAULT_CATEGORIES;
}

export async function saveCauseCategories(db: DbAdapter, list: CauseCategory[]): Promise<void> {
  const v = z.array(CategorySchema).min(1).max(12).parse(list);
  if (new Set(v.map((c) => c.key)).size !== v.length) throw new Error('Each category needs its own key.');
  await setSetting(db, CATEGORY_SETTING_KEY, v);
}

// Causes -----------------------------------------------------------------------------------------

const toCause = (r: Record<string, unknown>): Cause => ({
  id: Number(r.id), investigationId: Number(r.investigation_id), parentId: r.parent_id == null ? null : Number(r.parent_id),
  category: r.category == null ? null : String(r.category), kind: r.kind as CauseKind, text: String(r.text), status: r.status as CauseStatus,
  hypothesis: r.hypothesis == null ? null : String(r.hypothesis), testMethod: r.test_method == null ? null : String(r.test_method),
  testResult: r.test_result == null ? null : String(r.test_result), evidence: r.evidence == null ? null : String(r.evidence),
  owner: r.owner == null ? null : String(r.owner), verifiedDate: r.verified_date == null ? null : String(r.verified_date),
  isRoot: Number(r.is_root) === 1, sortOrder: Number(r.sort_order),
});

export async function listCauses(db: DbAdapter, investigationId: number): Promise<Cause[]> {
  return (await db.select<Record<string, unknown>>('SELECT * FROM investigation_causes WHERE investigation_id = ? ORDER BY sort_order, id', [investigationId])).map(toCause);
}

export const CauseInputSchema = z.object({
  parentId: z.number().int().positive().nullable().default(null),
  category: z.string().max(40).nullable().default(null),
  kind: z.enum(['observation', 'cause', 'question', 'measurement', 'experiment']).default('cause'),
  text: z.string().trim().min(1, 'Write the cause').max(2000),
  status: z.enum(['suspected', 'supported', 'verified', 'rejected']).default('suspected'),
  hypothesis: z.string().trim().max(4000).nullable().default(null),
  testMethod: z.string().trim().max(4000).nullable().default(null),
  testResult: z.string().trim().max(4000).nullable().default(null),
  evidence: z.string().trim().max(4000).nullable().default(null),
  owner: z.string().trim().max(120).nullable().default(null),
  verifiedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  isRoot: z.boolean().default(false),
});
export type CauseInput = z.input<typeof CauseInputSchema>;

function checkCause(v: z.infer<typeof CauseInputSchema>) {
  if (v.status === 'verified') {
    const gap = verificationGap(v);
    if (gap) throw new Error(`Not verified: ${gap}`);
  }
  if (v.isRoot && v.status !== 'verified') throw new Error('Only a verified cause can be marked as a root cause.');
}

const nullIfBlank = (s: string | null) => (s && s.trim() ? s.trim() : null);

export async function createCause(db: DbAdapter, investigationId: number, input: CauseInput): Promise<number> {
  const v = CauseInputSchema.parse(input);
  checkCause(v);
  if (v.parentId) {
    const p = await db.select<{ investigation_id: number }>('SELECT investigation_id FROM investigation_causes WHERE id = ?', [v.parentId]);
    if (p[0]?.investigation_id !== investigationId) throw new Error('The parent cause belongs to another investigation.');
  }
  const res = await db.transaction([
    {
      sql: `INSERT INTO investigation_causes (investigation_id, parent_id, category, kind, text, status, hypothesis, test_method, test_result, evidence, owner, verified_date, is_root, sort_order, is_demo)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM investigation_causes WHERE investigation_id = ?),
                    (SELECT is_demo FROM investigations WHERE id = ?))`,
      params: [investigationId, v.parentId, v.category, v.kind, v.text, v.status, nullIfBlank(v.hypothesis), nullIfBlank(v.testMethod), nullIfBlank(v.testResult), nullIfBlank(v.evidence), nullIfBlank(v.owner), v.verifiedDate, v.isRoot ? 1 : 0, investigationId, investigationId],
    },
    auditStatement('investigation', investigationId, 'update', `Cause added: ${v.text.slice(0, 80)}`, null),
  ]);
  return res[0]!.lastInsertId;
}

export async function updateCause(db: DbAdapter, id: number, input: CauseInput): Promise<void> {
  const v = CauseInputSchema.parse(input);
  checkCause(v);
  const cur = await db.select<{ investigation_id: number; status: string }>('SELECT investigation_id, status FROM investigation_causes WHERE id = ?', [id]);
  if (!cur[0]) throw new Error('Cause not found');
  if (v.parentId === id) throw new Error('A cause cannot be its own parent.');
  const s: Statement[] = [
    {
      sql: `UPDATE investigation_causes SET parent_id = ?, category = ?, kind = ?, text = ?, status = ?, hypothesis = ?, test_method = ?, test_result = ?, evidence = ?,
              owner = ?, verified_date = ?, is_root = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      params: [v.parentId, v.category, v.kind, v.text, v.status, nullIfBlank(v.hypothesis), nullIfBlank(v.testMethod), nullIfBlank(v.testResult), nullIfBlank(v.evidence), nullIfBlank(v.owner), v.verifiedDate, v.isRoot ? 1 : 0, id] as SqlValue[],
    },
  ];
  if (cur[0].status !== v.status) s.push(auditStatement('investigation', cur[0].investigation_id, 'update', `Cause ${v.status}: ${v.text.slice(0, 80)}`, { from: cur[0].status, to: v.status }));
  await db.transaction(s);
}

/** Deletes a cause and its sub-causes (5 Whys below it). Countermeasures that addressed it keep existing, unlinked. */
export async function deleteCause(db: DbAdapter, id: number): Promise<void> {
  const cur = await db.select<{ investigation_id: number; text: string }>('SELECT investigation_id, text FROM investigation_causes WHERE id = ?', [id]);
  if (!cur[0]) return;
  await db.transaction([
    { sql: 'DELETE FROM investigation_causes WHERE id = ?', params: [id] },
    auditStatement('investigation', cur[0].investigation_id, 'update', `Cause removed: ${cur[0].text.slice(0, 80)}`, null),
  ]);
}

/** The chain from a cause up to the problem (for 5 Whys): [top-level cause, …, this cause]. */
export function whyChain(causes: readonly Cause[], id: number): Cause[] {
  const byId = new Map(causes.map((c) => [c.id, c]));
  const out: Cause[] = [];
  const seen = new Set<number>();
  let c = byId.get(id);
  while (c && !seen.has(c.id)) {
    seen.add(c.id);
    out.unshift(c);
    c = c.parentId == null ? undefined : byId.get(c.parentId);
  }
  return out;
}

// Work plan (countermeasures and activities live in the action tracker) ------------------------

export interface WorkItem {
  id: number;
  code: string;
  title: string;
  kind: ActionKind;
  status: ActionStatus;
  tbpStep: number | null;
  causeId: number | null;
  ownerName: string | null;
  startDate: string | null;
  dueDate: string | null;
  completionDate: string | null;
  baselineStart: string | null;
  baselineDue: string | null;
  progress: number;
  impact: number | null;
  effort: number | null;
  cost: number | null;
  risk: 'low' | 'medium' | 'high' | null;
  resources: string | null;
  expectedResult: string | null;
  verificationMethod: string | null;
  effectiveness: string;
  standardized: boolean;
  dependsOn: number[];
}

export async function listWork(db: DbAdapter, investigationId: number): Promise<WorkItem[]> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT a.*, o.name AS owner_name, (SELECT group_concat(depends_on_action_id) FROM action_dependencies d WHERE d.action_id = a.id) AS deps
     FROM actions a LEFT JOIN owners o ON o.id = a.owner_id WHERE a.investigation_id = ?
     ORDER BY CASE a.kind WHEN 'containment' THEN 0 WHEN 'countermeasure' THEN 1 WHEN 'action' THEN 2 WHEN 'activity' THEN 3 ELSE 4 END, COALESCE(a.start_date, a.due_date, a.created_date), a.id`,
    [investigationId],
  );
  return rows.map((r) => {
    const s = (k: string) => (r[k] == null ? null : String(r[k]));
    const n = (k: string) => (r[k] == null ? null : Number(r[k]));
    return {
      id: Number(r.id), code: String(r.code), title: String(r.title), kind: r.kind as ActionKind, status: r.status as ActionStatus, tbpStep: n('tbp_step'), causeId: n('cause_id'),
      ownerName: s('owner_name'), startDate: s('start_date'), dueDate: s('due_date'), completionDate: s('completion_date'), baselineStart: s('baseline_start'), baselineDue: s('baseline_due'),
      progress: Number(r.progress ?? 0), impact: n('impact'), effort: n('effort'), cost: n('cost'), risk: s('risk') as WorkItem['risk'], resources: s('resources'),
      expectedResult: s('expected_result'), verificationMethod: s('verification_method'), effectiveness: String(r.effectiveness), standardized: Number(r.standardized) === 1,
      dependsOn: r.deps ? String(r.deps).split(',').map(Number) : [],
    };
  });
}

export function workCounts(items: readonly WorkItem[]) {
  const isOpen = (w: WorkItem) => w.status !== 'completed' && w.status !== 'cancelled';
  return {
    countermeasures: items.filter((w) => w.kind === 'countermeasure').length,
    containment: items.filter((w) => w.kind === 'containment').length,
    activities: items.filter((w) => w.kind === 'activity' || w.kind === 'milestone' || w.kind === 'action').length,
    open: items.filter(isOpen).length,
    standardized: items.filter((w) => w.standardized).length,
  };
}

export const PlanPatchSchema = z
  .object({
    kind: z.enum(['action', 'containment', 'countermeasure', 'activity', 'milestone']),
    tbpStep: z.number().int().min(1).max(8).nullable(),
    causeId: z.number().int().positive().nullable(),
    impact: z.number().int().min(1).max(5).nullable(),
    effort: z.number().int().min(1).max(5).nullable(),
    cost: z.number().finite().min(0).nullable(),
    risk: z.enum(['low', 'medium', 'high']).nullable(),
    resources: z.string().trim().max(2000).nullable(),
    baselineStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    baselineDue: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    standardized: z.boolean(),
  })
  .partial();
export type PlanPatch = z.infer<typeof PlanPatchSchema>;
const PLAN_COLUMNS: Record<keyof PlanPatch, string> = {
  kind: 'kind', tbpStep: 'tbp_step', causeId: 'cause_id', impact: 'impact', effort: 'effort', cost: 'cost', risk: 'risk', resources: 'resources',
  baselineStart: 'baseline_start', baselineDue: 'baseline_due', standardized: 'standardized',
};

/** Updates the planning fields of an action (the rest is edited in the action sheet as before). */
export async function updatePlan(db: DbAdapter, actionId: number, patch: PlanPatch): Promise<void> {
  const v = PlanPatchSchema.parse(patch);
  const keys = Object.keys(v) as (keyof PlanPatch)[];
  if (!keys.length) return;
  if (v.causeId) {
    const ok = await db.select<{ n: number }>(
      'SELECT COUNT(*) AS n FROM investigation_causes c JOIN actions a ON a.investigation_id = c.investigation_id WHERE c.id = ? AND a.id = ?',
      [v.causeId, actionId],
    );
    if (!ok[0]?.n) throw new Error('That cause belongs to another investigation.');
  }
  const params: SqlValue[] = keys.map((k) => (k === 'standardized' ? (v[k] ? 1 : 0) : (v[k] as SqlValue)));
  await db.transaction([
    { sql: `UPDATE actions SET ${keys.map((k) => `${PLAN_COLUMNS[k]} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, params: [...params, actionId] },
    auditStatement('action', actionId, 'update', `Plan updated: ${keys.join(', ')}`, v),
  ]);
}
