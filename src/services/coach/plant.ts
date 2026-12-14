import type { DbAdapter } from '@/database/adapter';
import { defectPareto, programWeekSums, sumsByDimension } from '@/repositories/analytics.repo';
import { previousPeriod } from '@/repositories/program-compare.repo';
import { eventsDaily } from '@/repositories/productivity-downtime.repo';
import { flameOeeSums } from '@/repositories/productivity-kpi.repo';
import { dailySums, periodSums } from '@/repositories/workloss.repo';
import { measures } from '@/services/calc/engine';
import { FLAME_MACHINES } from '@/services/productivity/contracts';
import { flameOeeFrom } from '@/services/productivity/kpi';
import { sixBigLosses } from '@/services/productivity/six-big-losses';
import { resolveTarget, type TargetRecord } from '@/services/targets.service';
import type { WorklossFilter } from '@/types/filters';
import { shiftISO } from '@/utils/dates';
import { hours, money, pct, pp } from '@/utils/format';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { rateContributions, robustSpread, sortInsights, type Insight } from './model';

export interface PlantCoachInput {
  db: DbAdapter;
  cfg: CalcConfig;
  filter: WorklossFilter;
  targets: readonly TargetRecord[];
}

/** Why the Workloss % moved against the previous period of the same length, split exactly by machine and program. */
export async function kpiChange({ db, cfg, filter }: PlantCoachInput): Promise<Insight | null> {
  const prior = previousPeriod(filter);
  const [now, before] = await Promise.all([periodSums(db, filter, cfg), periodSums(db, prior, cfg)]);
  const a = measures(now, cfg), b = measures(before, cfg);
  if (a.rate === null || b.rate === null) return null;
  const delta = a.rate - b.rate;
  const [mNow, mBefore, pNow, pBefore] = await Promise.all([
    sumsByDimension(db, filter, cfg, 'machine'), sumsByDimension(db, prior, cfg, 'machine'),
    sumsByDimension(db, filter, cfg, 'program'), sumsByDimension(db, prior, cfg, 'program'),
  ]);
  const seg = (rows: typeof mNow) => rows.map((r) => ({ key: String(r.id ?? r.code), label: r.code, net: r.sums.netWorkloss }));
  const byMachine = rateContributions(seg(mNow), seg(mBefore), a.base, b.base);
  const byProgram = rateContributions(seg(pNow), seg(pBefore), a.base, b.base);
  const same = Math.abs(delta) < 0.0005;
  const direction = same ? 'held steady' : delta > 0 ? 'rose' : 'fell';
  const lead = byProgram[0];
  return {
    id: 'kpi-change', topic: 'kpi-change', basis: 'calculated',
    severity: delta > 0.002 ? 'act' : delta > 0 ? 'watch' : 'info',
    title: `Workloss % ${direction}: ${pct(b.rate)} → ${pct(a.rate)} (${pp(delta)})`,
    summary: same
      ? 'No material change against the previous period of the same length.'
      : `Compared with ${prior.from} – ${prior.to}. ${lead ? `${lead.label} moved the rate most (${pp(lead.contribution)}).` : ''} The contributions below add up to the total change.`,
    facts: [
      { label: 'Net Workloss now / before', value: `${money(a.netWorkloss)} / ${money(b.netWorkloss)}`, basis: 'calculated' },
      { label: 'Rate base now / before', value: `${money(a.base, { compact: true })} / ${money(b.base, { compact: true })}`, basis: 'calculated' },
      ...byMachine.slice(0, 3).map((m) => ({ label: `Machine ${m.label}`, value: pp(m.contribution), basis: 'calculated' as const })),
      ...byProgram.slice(0, 4).map((m) => ({ label: `Program ${m.label}`, value: `${pp(m.contribution)} (${money(m.netBefore)} → ${money(m.netNow)})`, basis: 'calculated' as const })),
    ],
    link: lead ? { to: '/programs', label: 'Open Program Explorer' } : undefined,
    starts: lead && delta > 0 && lead.contribution > 0 && pNow.some((r) => String(r.id) === lead.key)
      ? [{ label: lead.label, title: `Workloss rise on ${lead.label}`, context: `Coach: ${lead.label} moved Workloss % most between ${prior.from} – ${prior.to} and ${filter.from} – ${filter.to} (${pp(lead.contribution)}).`, programId: Number(lead.key), financialImpact: Math.max(0, lead.netNow), sourceType: 'program', period: { from: filter.from, to: filter.to } }]
      : undefined,
  };
}

/** Days whose Workloss % is far above the usual level of the last 90 days (median + 3 robust σ). */
export async function unusualDays({ db, cfg, filter }: PlantCoachInput): Promise<Insight | null> {
  const history = await dailySums(db, { ...filter, from: shiftISO(filter.to, -89) }, cfg);
  const days = history.map((d) => ({ day: d.key, m: measures(d.sums, cfg) })).filter((d) => d.m.rate !== null && d.m.base > 0);
  const spread = robustSpread(days.map((d) => d.m.rate!));
  if (!spread || spread.sigma <= 0) return null;
  const limit = spread.median + 3 * spread.sigma;
  const hits = days.filter((d) => d.day >= filter.from && d.day <= filter.to && d.m.rate! > limit && d.m.netWorkloss > 0).sort((x, y) => y.m.rate! - x.m.rate!);
  if (!hits.length) return null;
  return {
    id: 'unusual-days', topic: 'unusual-day', basis: 'statistical', severity: hits.length > 2 ? 'act' : 'watch',
    title: `${hits.length} unusual day${hits.length === 1 ? '' : 's'} in the period`,
    summary: `Workloss % above ${pct(limit)}, the usual level of the last 90 days (median ${pct(spread.median)}) plus three robust standard deviations. Unusual is not the same as caused by one thing: open the day and its orders.`,
    facts: hits.slice(0, 6).map((d) => ({ label: d.day, value: `${pct(d.m.rate)} · ${money(d.m.netWorkloss)}`, basis: 'calculated' as const })),
    questions: ['What was different on these days (program mix, setups, material lots, crew, maintenance)?', 'Are these days already explained in an investigation?'],
    link: { to: '/analytics', label: 'Open Workloss Analytics' },
  };
}

/** Defects among the ten largest in at least three of the last four complete weeks. */
export async function recurringDefects({ db, cfg, filter }: PlantCoachInput): Promise<Insight | null> {
  const end = filter.to;
  const weeks = [0, 1, 2, 3].map((i) => ({ from: shiftISO(end, -7 * i - 6), to: shiftISO(end, -7 * i) }));
  const tops = await Promise.all(weeks.map((w) => defectPareto(db, { ...filter, ...w }, cfg)));
  const seen = new Map<string, { weeks: number; cost: number; id: number | null }>();
  for (const list of tops) {
    for (const d of list.filter((x) => x.id !== null && x.cost > 0).slice(0, 10)) {
      const s = seen.get(d.code) ?? { weeks: 0, cost: 0, id: d.id === null ? null : Number(d.id) };
      s.weeks += 1;
      s.cost += d.cost;
      seen.set(d.code, s);
    }
  }
  const recurring = [...seen].filter(([, s]) => s.weeks >= 3).sort((a, b) => b[1].cost - a[1].cost);
  if (!recurring.length) return null;
  return {
    id: 'recurring-defects', topic: 'recurring-defect', basis: 'calculated', severity: 'watch',
    title: `${recurring.length} defect${recurring.length === 1 ? '' : 's'} keep coming back`,
    summary: 'Among the ten costliest defects in at least three of the last four weeks (7-day windows ending on the period end). Defect categories counted as in Settings; excluded non-inherent defects stay out.',
    facts: recurring.slice(0, 6).map(([code, s]) => ({ label: code, value: `${s.weeks} of 4 weeks · ${money(s.cost)}`, basis: 'calculated' as const })),
    questions: ['Is there an open investigation or countermeasure for each of these defects?', 'Do they share a machine, program or setup?'],
    link: { to: '/analytics', label: 'Open defect analysis' },
    starts: recurring.slice(0, 3).filter(([, x]) => x.id !== null).map(([code, x]) => ({
      label: code, title: `Recurring defect ${code}`, context: `Coach: ${code} was among the ten costliest defects in ${x.weeks} of the last 4 weeks (${money(x.cost)}).`,
      defectId: x.id, financialImpact: x.cost, recurrence: 'recurrent' as const, sourceType: 'defect' as const, period: { from: shiftISO(end, -27), to: end },
    })),
  };
}

/** How few programs carry most of the positive Net Workloss. */
export async function concentration({ db, cfg, filter }: PlantCoachInput): Promise<Insight | null> {
  const rows = (await sumsByDimension(db, filter, cfg, 'program')).filter((r) => r.sums.netWorkloss > 0).sort((a, b) => b.sums.netWorkloss - a.sums.netWorkloss);
  const total = rows.reduce((s, r) => s + r.sums.netWorkloss, 0);
  if (rows.length < 4 || total <= 0) return null;
  let acc = 0;
  let n = 0;
  while (n < rows.length && acc / total < 0.8) acc += rows[n++]!.sums.netWorkloss;
  const share = n / rows.length;
  return {
    id: 'concentration', topic: 'concentration', basis: 'calculated', severity: share <= 0.25 ? 'act' : 'info',
    title: `${n} of ${rows.length} programs carry 80% of the loss`,
    summary: share <= 0.25 ? 'The loss is concentrated: a few programs explain most of it, which makes them good places to start.' : 'The loss is spread over many programs; look for a shared cause (machine, material, method) rather than one program.',
    facts: rows.slice(0, Math.min(n, 6)).map((r) => ({ label: r.code, value: `${money(r.sums.netWorkloss)} · ${pct(r.sums.netWorkloss / total, 1)} of positive loss`, basis: 'calculated' as const })),
    link: { to: '/programs', label: 'Open Program Explorer' },
    starts: share <= 0.25 ? rows.slice(0, Math.min(n, 3)).filter((r) => r.id != null).map((r) => ({
      label: r.code, title: `Workloss on ${r.code}`, context: `Coach: ${r.code} carries ${pct(r.sums.netWorkloss / total, 1)} of the positive Net Workloss in ${filter.from} – ${filter.to}.`,
      programId: Number(r.id), financialImpact: r.sums.netWorkloss, sourceType: 'program' as const, period: { from: filter.from, to: filter.to },
    })) : undefined,
  };
}

/** Monday of the date's week: the same Monday-to-Sunday buckets programWeekSums groups by in SQL. */
function mondayOf(iso: string): string {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return shiftISO(iso, -((day + 6) % 7));
}

/** Programs above target in at least three of the last four calendar weeks with no open investigation. */
export async function opportunities({ db, cfg, filter, targets }: PlantCoachInput): Promise<Insight | null> {
  // Exactly four Monday-to-Sunday weeks: the week of the period end (up to that day) and the three before it.
  const from = shiftISO(mondayOf(filter.to), -21);
  const [cells, open] = await Promise.all([
    programWeekSums(db, { ...filter, from }, cfg),
    db.select<{ program_id: number }>("SELECT DISTINCT program_id FROM investigations WHERE status <> 'closed' AND program_id IS NOT NULL"),
  ]);
  const covered = new Set(open.map((r) => Number(r.program_id)));
  const by = new Map<number, { code: string; above: number; weeks: number; net: number }>();
  for (const c of cells) {
    const m = measures(c.sums, cfg);
    const target = resolveTarget(targets, c.col, { type: 'program', id: c.rowId })?.target.targetRate ?? null;
    const s = by.get(c.rowId) ?? { code: c.row, above: 0, weeks: 0, net: 0 };
    s.weeks += 1;
    s.net += c.sums.netWorkloss;
    if (target !== null && m.rate !== null && m.rate > target) s.above += 1;
    by.set(c.rowId, s);
  }
  const list = [...by].filter(([id, s]) => s.above >= 3 && !covered.has(id) && s.net > 0).sort((a, b) => b[1].net - a[1].net);
  if (!list.length) return null;
  return {
    id: 'opportunities', topic: 'opportunity', basis: 'calculated', severity: 'act',
    title: `${list.length} program${list.length === 1 ? '' : 's'} above target with no open investigation`,
    summary: `Above the Workloss target (program target, or the plant target when the program has none) in at least three of the last four weeks (Monday to Sunday, ${from} to ${filter.to}; a week without production counts as not above), and no open investigation is linked to them.`,
    facts: [
      ...list.slice(0, 8).map(([, s]) => ({ label: s.code, value: `${s.above} of 4 weeks above target · ${money(s.net)}`, basis: 'calculated' as const })),
      ...(list.length > 8 ? [{ label: 'More', value: `${list.length - 8} more program${list.length - 8 === 1 ? '' : 's'} in Workloss Analytics`, basis: 'calculated' as const }] : []),
    ],
    questions: ['Is the loss inherent to the product, or did something change?', 'Would one investigation cover several of these programs (same machine or material)?'],
    link: { to: '/investigations', label: 'Open Investigations' },
    starts: list.slice(0, 3).map(([id, x]) => ({
      label: x.code, title: `${x.code} above Workloss target`, context: `Coach: ${x.code} was above its Workloss target in ${x.above} of the last 4 weeks (${from} – ${filter.to}) with no open investigation.`,
      programId: id, financialImpact: x.net, recurrence: 'recurrent' as const, sourceType: 'program' as const, period: { from, to: filter.to },
    })),
  };
}

/** The weakest OEE factor per Flame machine and the largest of the Six Big Losses. */
export async function oeeLosses({ db, filter }: PlantCoachInput): Promise<Insight | null> {
  const pf = { from: filter.from, to: filter.to };
  const [all, machines, events, span] = await Promise.all([
    flameOeeSums(db, pf, 'all'), flameOeeSums(db, pf, 'machine'), eventsDaily(db, pf),
    db.select<{ first: string | null; last: string | null }>(`SELECT MIN(run_date) AS first, MAX(run_date) AS last FROM prod_v_oee WHERE machine IN (${FLAME_MACHINES.map(() => '?').join(', ')}) AND run_date >= ? AND run_date <= ?`, [...FLAME_MACHINES, filter.from, filter.to]),
  ]);
  // The OEE export often ends before the Workloss data: say which days the figures cover.
  const first = span[0]?.first ?? null;
  const last = span[0]?.last ?? null;
  const partial = last !== null && last < filter.to;
  const tot = all[0] && all[0].rows ? flameOeeFrom(all[0]) : null;
  if (!tot || tot.oee.value === null) return null;
  const per = machines.filter((m) => m.rows).map(flameOeeFrom);
  const factors = (o: typeof tot) => ([['Availability', o.availability.value], ['Performance', o.performance.value], ['Quality', o.quality.value]] as const).filter(([, v]) => v !== null) as [string, number][];
  const big = sixBigLosses(events, tot.components).rows.filter((r) => r.hours > 0).sort((a, b) => b.hours - a.hours);
  const weakest = factors(tot).sort((a, b) => a[1] - b[1])[0];
  return {
    id: 'oee-losses', topic: 'oee-loss', basis: 'calculated', severity: tot.oee.value < 0.65 ? 'act' : 'watch',
    title: `Flame OEE ${pct(tot.oee.value, 1)}${weakest ? `; ${weakest[0].toLowerCase()} is the weakest factor (${pct(weakest[1], 1)})` : ''}${partial ? ` (data through ${last})` : ''}`,
    summary: `OEE = Availability × Performance × Quality from the OEE export${first && last ? `, run dates ${first} to ${last}` : ''}.${partial ? ` The export has no days after ${last}, so it covers less of the period than the Workloss figures.` : ''} The Six Big Losses come from the event log where reasons are classified (measured) and from the OEE components otherwise (calculated); "other stops" are stops whose reason is not classified.`,
    facts: [
      ...per.map((o) => {
        const w = factors(o).sort((a, b) => a[1] - b[1])[0];
        return { label: o.machine ?? 'Machine', value: `OEE ${pct(o.oee.value, 1)}${w ? ` · weakest ${w[0].toLowerCase()} ${pct(w[1], 1)}` : ''}`, basis: 'calculated' as const };
      }),
      ...big.slice(0, 3).map((r) => ({ label: r.loss.replace(/_/g, ' '), value: `${hours(r.hours)} h${r.events ? ` · ${r.events} events` : ''}`, basis: r.kind === 'measured' ? ('observed' as const) : ('calculated' as const) })),
    ],
    questions: ['Is the largest loss planned (changeovers, breaks) or unplanned (breakdowns, minor stops)?', 'Is downtime classified enough to trust the split? (Settings › Downtime classification)'],
    link: { to: '/flame', label: 'Open Flame Productivity' },
  };
}

/** All plant findings for a period; each check that has nothing to say is left out. Failures never block the others. */
export async function plantInsights(input: PlantCoachInput): Promise<Insight[]> {
  const checks = [kpiChange, unusualDays, recurringDefects, concentration, opportunities, oeeLosses];
  const results = await Promise.all(checks.map((c) => c(input).catch((e) => { console.warn(`Coach check ${c.name} failed`, e); return null; })));
  return sortInsights(results.filter((x): x is Insight => x !== null));
}
