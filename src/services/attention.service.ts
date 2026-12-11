/**
 * Needs Attention: the short list of things someone should act on today, each pointing at its record.
 * Every rule reuses an existing one (overdue actions, target evaluation, recurrence, day status);
 * nothing here defines a new industrial formula.
 */
import { money } from '@/utils/format';
import type { DbAdapter } from '@/database/adapter';
import { orderLossesByProgram, sumsByProgram } from '@/repositories/workloss.repo';
import { analyzeRecurrence, isActionOverdue, measures } from '@/services/calc/engine';
import { loadPerformance } from '@/services/performance.service';
import { evaluateRate, resolveTarget, type TargetRecord } from '@/services/targets.service';
import type { WorklossFilter } from '@/types/filters';
import { shiftISO } from '@/utils/dates';
import type { CalcConfig } from '@/validators/calc-config.schema';

export const ATTENTION_KINDS = [
  'overdue_action',
  'high_workloss_day',
  'recurring_program',
  'pending_validation',
  'due_soon',
  'investigation_without_actions',
  'incomplete_day',
  'low_closed',
] as const;
export type AttentionKind = (typeof ATTENTION_KINDS)[number];

export const ATTENTION_LABEL: Record<AttentionKind, string> = {
  overdue_action: 'Overdue actions',
  high_workloss_day: 'High Workloss days',
  recurring_program: 'Recurring program issues',
  pending_validation: 'Pending validations',
  due_soon: 'Upcoming due dates',
  investigation_without_actions: 'Investigations without actions',
  incomplete_day: 'Incomplete data',
  low_closed: 'Low Closed %',
};

export type AttentionLink =
  | { type: 'action' | 'investigation' | 'project'; id: number }
  | { type: 'day'; date: string }
  | { type: 'program'; id: number };

export interface AttentionItem {
  key: string;
  kind: AttentionKind;
  severity: 'high' | 'medium' | 'low';
  code: string | null;
  title: string;
  meta: string;
  link: AttentionLink;
}

export interface AttentionData {
  items: AttentionItem[];
  counts: Record<AttentionKind, number>;
  /** Categories that can not be evaluated yet, with the reason. */
  notEvaluated: { kind: AttentionKind; reason: string }[];
}

export interface AttentionOptions {
  /** Upcoming = due within this many days from today. */
  dueSoonDays: number;
  /** A production day is "high" when it is above its target by at least this many percentage points. */
  highGapPp: number;
}

export const DEFAULT_ATTENTION_OPTIONS: AttentionOptions = { dueSoonDays: 7, highGapPp: 1 };

const pctText = (r: number | null) => (r === null ? '—' : `${(r * 100).toFixed(2)} %`);
const money0 = (n: number) => money(Math.round(n));

export async function loadAttention(
  db: DbAdapter,
  f: WorklossFilter,
  cfg: CalcConfig,
  targets: readonly TargetRecord[],
  latestProductionDate: string | null,
  today: string,
  opts: AttentionOptions = DEFAULT_ATTENTION_OPTIONS,
): Promise<AttentionData> {
  const soon = shiftISO(today, opts.dueSoonDays);
  const [actions, investigations, milestones, perf, programs, losses] = await Promise.all([
    db.select<{ id: number; code: string; title: string; status: string; due_date: string | null; owner: string | null }>(
      `SELECT a.id, a.code, a.title, a.status, a.due_date, o.name AS owner
       FROM actions a LEFT JOIN owners o ON o.id = a.owner_id
       WHERE a.status NOT IN ('completed','cancelled')`,
    ),
    db.select<{ id: number; code: string; title: string; status: string; due_date: string | null; open_actions: number; all_actions: number }>(
      `SELECT i.id, i.code, i.title, i.status, i.due_date,
              (SELECT COUNT(*) FROM actions a WHERE a.investigation_id = i.id AND a.status NOT IN ('completed','cancelled')) AS open_actions,
              (SELECT COUNT(*) FROM actions a WHERE a.investigation_id = i.id AND a.status <> 'cancelled') AS all_actions
       FROM investigations i WHERE i.status <> 'closed'`,
    ),
    db.select<{ id: number; title: string; due_date: string; project_id: number; code: string }>(
      `SELECT m.id, m.title, m.due_date, p.id AS project_id, p.code
       FROM milestones m JOIN projects p ON p.id = m.project_id
       WHERE m.status IN ('pending','in_progress') AND p.status IN ('idea','planned','in_progress')
         AND m.due_date IS NOT NULL AND m.due_date BETWEEN ? AND ?`,
      [today, soon],
    ),
    loadPerformance(db, f, cfg, targets, latestProductionDate),
    sumsByProgram(db, f, cfg),
    orderLossesByProgram(db, f, cfg),
  ]);

  const items: AttentionItem[] = [];

  for (const a of actions) {
    if (isActionOverdue(a, today)) {
      items.push({
        key: `oa-${a.id}`, kind: 'overdue_action', severity: 'high', code: a.code, title: a.title,
        meta: `Due ${a.due_date}${a.owner ? `, ${a.owner}` : ', no owner'}`, link: { type: 'action', id: Number(a.id) },
      });
    } else if (a.due_date && a.due_date >= today && a.due_date <= soon) {
      items.push({ key: `da-${a.id}`, kind: 'due_soon', severity: 'low', code: a.code, title: a.title, meta: `Action due ${a.due_date}`, link: { type: 'action', id: Number(a.id) } });
    }
    if (a.status === 'in_validation') {
      items.push({
        key: `pv-${a.id}`, kind: 'pending_validation', severity: 'medium', code: a.code, title: a.title,
        meta: 'Waiting for the effectiveness verdict', link: { type: 'action', id: Number(a.id) },
      });
    }
  }
  for (const i of investigations) {
    if (i.due_date && i.due_date >= today && i.due_date <= soon) {
      items.push({ key: `di-${i.id}`, kind: 'due_soon', severity: 'low', code: i.code, title: i.title, meta: `Investigation due ${i.due_date}`, link: { type: 'investigation', id: Number(i.id) } });
    }
    if (i.status === 'in_validation') {
      items.push({ key: `pvi-${i.id}`, kind: 'pending_validation', severity: 'medium', code: i.code, title: i.title, meta: 'Investigation in validation', link: { type: 'investigation', id: Number(i.id) } });
    }
    if (Number(i.all_actions) === 0) {
      items.push({
        key: `ia-${i.id}`, kind: 'investigation_without_actions', severity: 'medium', code: i.code, title: i.title,
        meta: 'Open investigation with no actions assigned', link: { type: 'investigation', id: Number(i.id) },
      });
    }
  }
  for (const m of milestones) {
    items.push({ key: `dm-${m.id}`, kind: 'due_soon', severity: 'low', code: m.code, title: m.title, meta: `Milestone due ${m.due_date}`, link: { type: 'project', id: Number(m.project_id) } });
  }

  const high = perf.rows
    .filter((r) => r.evaluation.status === 'above_target' && (r.evaluation.gapPp ?? 0) >= opts.highGapPp)
    .sort((a, b) => (b.evaluation.gapPp ?? 0) - (a.evaluation.gapPp ?? 0));
  for (const r of high) {
    items.push({
      key: `hd-${r.date}`, kind: 'high_workloss_day', severity: 'high', code: null, title: `${r.date}: ${pctText(r.rate)} Workloss`,
      meta: `+${(r.evaluation.gapPp ?? 0).toFixed(2)} pp over the ${pctText(r.target)} target, ${money0(r.net)} Net Workloss`,
      link: { type: 'day', date: r.date },
    });
  }
  for (const r of perf.rows.filter((x) => x.status === 'incomplete')) {
    items.push({ key: `id-${r.date}`, kind: 'incomplete_day', severity: 'medium', code: null, title: `${r.date}: incomplete data`, meta: r.issues.join('; '), link: { type: 'day', date: r.date } });
  }

  for (const p of programs) {
    const m = measures(p.sums, cfg);
    const rec = analyzeRecurrence(losses.get(p.programId) ?? [], cfg);
    const target = resolveTarget(targets, f.to, { type: 'program', id: p.programId })?.target.targetRate ?? null;
    const ev = evaluateRate(m.rate, target);
    if (rec.pattern === 'recurrent' && ev.status === 'above_target') {
      items.push({
        key: `rp-${p.programId}`, kind: 'recurring_program', severity: 'medium', code: p.code, title: `${p.code}: loss in ${Math.round((rec.recurrenceRate ?? 0) * 100)} % of orders`,
        meta: `${pctText(m.rate)} vs ${pctText(target)} target, ${money0(m.netWorkloss)} over ${p.orders} orders`,
        link: { type: 'program', id: p.programId },
      });
    }
  }

  const order: Record<AttentionItem['severity'], number> = { high: 0, medium: 1, low: 2 };
  items.sort((a, b) => order[a.severity] - order[b.severity] || ATTENTION_KINDS.indexOf(a.kind) - ATTENTION_KINDS.indexOf(b.kind));
  const counts = Object.fromEntries(ATTENTION_KINDS.map((k) => [k, items.filter((i) => i.kind === k).length])) as Record<AttentionKind, number>;
  return {
    items,
    counts,
    notEvaluated: [{ kind: 'low_closed', reason: 'Closed % is pending validation, so low Closed % days are not flagged yet.' }],
  };
}
