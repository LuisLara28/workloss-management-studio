import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyClassification,
  deleteReason,
  listReasons,
  listSourceDescriptions,
  mappingHistory,
  previewApply,
  reasonOfEvent,
  saveReason,
  type ReasonInput,
} from '@/repositories/downtime-classification.repo';
import { eventList, eventsByProgram, eventsDaily } from '@/repositories/productivity-downtime.repo';
import { byProgram, classify, pareto, plannedStops, totals } from '@/services/productivity/downtime';
import { freshDb } from './helpers/setup';
import type { NodeAdapter } from './helpers/node-adapter';

let db: NodeAdapter;
let raw = 1;
const ev = (date: string, machine: string, status: string, reason: string | null, hours: number | null) =>
  db.execute(
    `INSERT INTO prod_fact_events (snapshot_id, raw_row_id, row_number, plant, start_date, start_hms, machine, elapsed_hours, status, downtime_reason)
     VALUES (1, ${raw}, ${raw++}, '12', ?, '080000', ?, ?, ?, ?)`,
    [date, machine, hours, status, reason],
  );

beforeEach(async () => {
  db = await freshDb();
  raw = 1;
  await db.executeBatch(`INSERT INTO prod_snapshots (id, source, folder, status, parser_version, contract_version, period_key) VALUES (1, 'events', 'events/2026-12', 'active', 't', 1, '2026-12');`);
  for (let i = 1; i <= 20; i++) await db.execute(`INSERT INTO prod_raw_rows (id, snapshot_id, row_number, fields, is_detail) VALUES (${i}, 1, ${i}, '[]', 1)`);
  await ev('2026-12-01', 'SLF01', 'Running', null, 10);
  await ev('2026-12-01', 'SLF01', 'DownTime', 'End Of Shift', 1);
  await ev('2026-12-01', 'SLF01', 'DownTime', 'Break', 0.5);
  await ev('2026-12-01', 'SLF01', 'DownTime', 'Order Change', 2);
  await ev('2026-12-05', 'SLF01', 'DownTime', 'Order Change', 1);
  await ev('2026-12-05', 'SLF02', 'DownTime', 'order change ', 0.5); // same description, other spelling
  await ev('2026-12-05', 'SLF02', 'DownTime', 'Mechanical', 3);
  await ev('2026-12-06', 'SLF02', 'DownTime', null, 0.25);
});
afterEach(() => db.close());

const ids = async () => Object.fromEntries((await listReasons(db)).map((r) => [r.code, r.id])) as Record<string, number>;

describe('seeded classification', () => {
  it('reproduces the plant decision: End Of Shift and Break planned and excluded, everything else unplanned and unclassified', async () => {
    const t = totals(await eventsDaily(db, {}));
    expect(t).toMatchObject({ running: 10, planned: 1.5, unplanned: 6.75, excluded: 1.5, availabilityLoss: 6.75, unclassified: 6.75, unclassifiedEvents: 5 });
    expect(t.availability.value).toBeCloseTo(10 / 16.75, 12);
    const legacy = totals((await eventsDaily(db, {})).map(({ date, machine, status, reason, events, hours }) => ({ date, machine, status, reason, events, hours })));
    expect(legacy.availability.value).toBe(t.availability.value);
    expect(legacy.unplanned).toBe(t.unplanned);
  });

  it('ships the editable examples of the specification', async () => {
    const r = await listReasons(db);
    expect(r.map((x) => x.name)).toEqual(expect.arrayContaining(['Equipment breakdown', 'Changeover', 'No production scheduled', 'Waiting for quality approval', 'Other']));
    const changeover = r.find((x) => x.code === 'CHANGEOVER')!;
    expect(changeover).toMatchObject({ planned: true, treatment: 'availability_loss', lossCategory: 'setup_adjustment' }); // planned, yet a loss
    expect(r.find((x) => x.code === 'NO_PRODUCTION')).toMatchObject({ planned: true, treatment: 'excluded', descriptions: 1 });
  });
});

describe('source descriptions and the unclassified queue', () => {
  it('lists every imported description with records, hours and status, matching spellings case-insensitively', async () => {
    const list = await listSourceDescriptions(db);
    const by = Object.fromEntries(list.map((d) => [d.key, d]));
    expect(by['ORDER CHANGE']).toMatchObject({ events: 3, hours: 3.5, machines: 2, status: 'unclassified', current: null });
    expect(by['END OF SHIFT']).toMatchObject({ status: 'classified', unclassifiedEvents: 0 });
    expect(by['']).toMatchObject({ text: '', events: 1, status: 'unclassified' });
    expect(list[0]!.key).toBe('ORDER CHANGE'); // largest unclassified hours first
  });
});

describe('applying a classification', () => {
  it('previews the impact, applies retroactively in one step and keeps an audit trail', async () => {
    const { CHANGEOVER } = await ids();
    const preview = await previewApply(db, { descriptions: ['Order Change'], reasonId: CHANGEOVER!, from: null });
    expect(preview).toMatchObject({ events: 3, hours: 3.5, changedEvents: 3, changedHours: 3.5 });
    expect(preview.changes[0]).toMatchObject({ fromName: 'Unclassified', toName: 'Changeover', toPlanned: true, toTreatment: 'availability_loss' });
    await applyClassification(db, { descriptions: ['Order Change'], reasonId: CHANGEOVER!, from: null, note: 'Order change is a changeover' });
    const t = totals(await eventsDaily(db, {}));
    // Planned now, but still an availability loss: Availability does not change.
    expect(t).toMatchObject({ planned: 5, unplanned: 3.25, availabilityLoss: 6.75, unclassified: 3.25 });
    expect(t.availability.value).toBeCloseTo(10 / 16.75, 12);
    const log = await db.select<{ summary: string }>("SELECT summary FROM audit_logs WHERE entity_type = 'downtime_mapping'");
    expect(log[0]!.summary).toMatch(/1 downtime description classified for every date/);
  });

  it('applies prospectively from a date: earlier events keep their classification', async () => {
    const { BREAKDOWN, CHANGEOVER } = await ids();
    await applyClassification(db, { descriptions: ['Order Change'], reasonId: CHANGEOVER!, from: null });
    const preview = await previewApply(db, { descriptions: ['Order Change'], reasonId: BREAKDOWN!, from: '2026-12-05' });
    expect(preview).toMatchObject({ changedEvents: 2, changedHours: 1.5 });
    await applyClassification(db, { descriptions: ['Order Change'], reasonId: BREAKDOWN!, from: '2026-12-05' });
    expect(await reasonOfEvent(db, 1, 4)).toBe(CHANGEOVER); // 2026-12-01
    expect(await reasonOfEvent(db, 1, 5)).toBe(BREAKDOWN); // 2026-12-05
    const history = await mappingHistory(db, 'Order Change');
    expect(history.map((h) => [h.reason, h.from, h.to, h.supersededAt === null])).toEqual([
      ['Equipment breakdown', '2026-12-05', null, true],
      ['Changeover', null, '2026-12-04', true],
    ]);
  });

  it('a retroactive change keeps the replaced rows as history; unclassifying stops counting them as classified', async () => {
    const { BREAKDOWN, CHANGEOVER } = await ids();
    await applyClassification(db, { descriptions: ['Order Change'], reasonId: CHANGEOVER!, from: null });
    await applyClassification(db, { descriptions: ['Order Change'], reasonId: BREAKDOWN!, from: null });
    expect((await mappingHistory(db, 'Order Change')).filter((h) => h.supersededAt !== null)).toHaveLength(1);
    await applyClassification(db, { descriptions: ['ORDER CHANGE'], reasonId: null, from: null });
    expect(await reasonOfEvent(db, 1, 4)).toBeNull();
    expect((await listSourceDescriptions(db)).find((d) => d.key === 'ORDER CHANGE')?.status).toBe('unclassified');
  });

  it('bulk-classifies several descriptions, and a machine mapping wins over the every-machine one', async () => {
    const { BREAKDOWN, CORRECTIVE } = await ids();
    await applyClassification(db, { descriptions: ['Mechanical', ''], reasonId: BREAKDOWN!, from: null });
    await applyClassification(db, { descriptions: ['Mechanical'], reasonId: CORRECTIVE!, from: null, machine: 'SLF02' });
    expect(await reasonOfEvent(db, 1, 7)).toBe(CORRECTIVE); // SLF02 Mechanical
    expect(await reasonOfEvent(db, 1, 8)).toBe(BREAKDOWN); // no reason given
    // A later every-machine change leaves the SLF02 mapping alone.
    const p = await previewApply(db, { descriptions: ['Mechanical'], reasonId: null, from: null });
    expect(p.changedEvents).toBe(0);
  });

  it('a reason counted as excluded leaves Planned Production Time; one counted as performance loss stays in operating time', async () => {
    const { BREAKDOWN } = await ids();
    const id = await saveReason(db, null, {
      code: 'minor stop', name: 'Minor stop', description: null, category: 'Speed', subcategory: null, planned: false, treatment: 'performance_loss',
      lossCategory: 'minor_stops', departmentId: null, ownerId: null, machines: [], processes: [], effectiveFrom: null, effectiveTo: null, color: '#336699', icon: null, active: true,
    } satisfies ReasonInput);
    await applyClassification(db, { descriptions: ['Order Change'], reasonId: id, from: null });
    await applyClassification(db, { descriptions: ['Mechanical'], reasonId: BREAKDOWN!, from: null });
    const t = totals(await eventsDaily(db, {}));
    expect(t).toMatchObject({ performanceLoss: 3.5, availabilityLoss: 3.25, excluded: 1.5 });
    expect(t.availability.value).toBeCloseTo(13.5 / 16.75, 12);
    expect((await listReasons(db)).find((r) => r.id === id)?.code).toBe('MINOR_STOP');
  });
});

describe('downtime figures follow the classification', () => {
  it('Pareto by standardized reason, planned list, programs and event lists agree', async () => {
    const { CHANGEOVER, BREAKDOWN } = await ids();
    await applyClassification(db, { descriptions: ['Mechanical'], reasonId: BREAKDOWN!, from: null });
    await applyClassification(db, { descriptions: ['Order Change'], reasonId: CHANGEOVER!, from: '2026-12-05' });
    const rows = await eventsDaily(db, {});
    expect(pareto(rows, 'standard').map((p) => [p.reason, p.hours])).toEqual([['Equipment breakdown', 3], ['Unclassified', 2.25]]);
    expect(pareto(rows).map((p) => p.reason)).toEqual(['Mechanical', 'Order Change', 'No reason given']);
    expect(plannedStops(rows).find((s) => s.standard === 'Changeover')).toMatchObject({ hours: 1.5, treatment: 'availability_loss' });
    const programs = byProgram(await eventsByProgram(db, {}));
    expect(programs.reduce((a, p) => a + p.unplanned, 0)).toBeCloseTo(totals(rows).unplanned, 12);
    const unclassified = await eventList(db, {}, { kind: 'standard', standardId: null });
    expect(unclassified.total).toBe(2);
    expect(unclassified.hours).toBeCloseTo(2.25, 12);
    const changeovers = await eventList(db, {}, { kind: 'standard', standardId: CHANGEOVER! });
    expect(changeovers.rows.every((r) => r.std_name === 'Changeover')).toBe(true);
  });

  it('classify() never guesses for other statuses and reports unclassified DownTime', () => {
    expect(classify({ status: 'Idle', reason: null, std_id: null })).toMatchObject({ kind: 'other', treatment: null });
    expect(classify({ status: 'DownTime', reason: 'X', std_id: null })).toMatchObject({ kind: 'unplanned', unclassified: true, standard: 'Unclassified' });
  });

  it('a reason in use cannot be deleted, only deactivated', async () => {
    const { NO_PRODUCTION, MEETING } = await ids();
    await expect(deleteReason(db, NO_PRODUCTION!)).rejects.toThrow(/Deactivate it instead/);
    await deleteReason(db, MEETING!);
    expect((await listReasons(db)).some((r) => r.code === 'MEETING')).toBe(false);
  });
});
