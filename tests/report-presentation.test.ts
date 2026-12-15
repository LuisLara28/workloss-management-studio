import { beforeAll, describe, expect, it } from 'vitest';
import { loadDemoData } from '@/repositories/demo.repo';
import { sumsByProgramClass, sumsByMachine, periodSums, programClassLabel } from '@/repositories/workloss.repo';
import { listTargets } from '@/repositories/performance-targets.repo';
import { generateDemoDataset } from '@/services/demo/generator';
import { buildReport, defaultDailyRollingEnd, type ReportContext } from '@/services/reports/builders';
import { splitProgramLabel } from '@/services/reports/program-label';
import type { Report, ReportSection } from '@/services/reports/model';
import { PRINT_STYLES, printIdentity } from '@/services/reports/presentation/identity';
import { pageToSvg } from '@/services/reports/presentation/svg';
import { contrast, parseSvgPath, type SceneNode } from '@/services/reports/presentation/scene';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import { printReport } from './helpers/print';

const ANCHOR = '2026-11-30';
let ctx: ReportContext;
let daily: Report;
const header = { title: '', plant: 'Leon plant', author: 'Process Engineering', notes: '' };

beforeAll(async () => {
  const db = await freshDb();
  await loadDemoData(db, generateDemoDataset(ANCHOR));
  ctx = { db, filter: { from: ANCHOR, to: ANCHOR, machineIds: [], programIds: [], classIds: [] }, cfg, targets: await listTargets(db, '2026-12-01'), latestProductionDate: ANCHOR, today: '2026-12-01', fiscalYearStartMonth: 1 };
  daily = await buildReport(ctx, { kind: 'daily', date: ANCHOR, header });
});

const details = (r: Report) => r.sections.filter((s): s is Extract<ReportSection, { kind: 'program-detail' }> => s.kind === 'program-detail');
/** Same report with n priority programs (cards and ranking), built from the real first program. */
function withPrograms(r: Report, n: number, rename?: (i: number) => string): Report {
  const base = details(r)[0]!;
  const progs = Array.from({ length: n }, (_, i) => ({ ...base, id: `program-detail-x${i}`, detail: { ...base.detail, program: rename ? rename(i) : `${base.detail.program}-${i + 1}` } }));
  return {
    ...r,
    sections: [
      ...r.sections.filter((s) => s.kind !== 'program-detail').map((s) => (s.id === 'daily-program-chart' && s.kind === 'bars' ? { ...s, items: progs.map((p, i) => ({ label: p.detail.program, value: p.detail.net - i, marker: p.detail.periodShare ?? null })) } : s)),
      ...progs,
    ],
  };
}
function walk(nodes: readonly SceneNode[], fn: (n: SceneNode) => void) { for (const n of nodes) { fn(n); if (n.t === 'group') walk(n.children, fn); } }

describe('report presentation engine', () => {
  it('separates class subtitles without changing qualified report keys', () => {
    expect(splitProgramLabel('TE-E80-SEAT-DEV · Class P')).toEqual({name:'TE-E80-SEAT-DEV',classLabel:'Class P'});
    expect(splitProgramLabel('TE-E80-SEAT-DEV | Class N')).toEqual({name:'TE-E80-SEAT-DEV',classLabel:'Class N'});
    expect(splitProgramLabel('TE-E80-SEAT-DEV · Unclassified')).toEqual({name:'TE-E80-SEAT-DEV',classLabel:'Unclassified'});
    expect(splitProgramLabel('TE-E80-SEAT-DEV','P')).toEqual({name:'TE-E80-SEAT-DEV',classLabel:'Class P'});
  });
  it('keeps financial totals and detail quantities scoped to program/class across workloss report kinds', async () => {
    for (const kind of ['daily','weekly','monthly','rolling_28'] as const) {
      const report=await buildReport(ctx,{kind,date:ANCHOR,header,priority:{minNet:0,minPositiveShare:0,minDefect:0}});
      const scope={...ctx.filter,...report.header.period!};
      const groups=await sumsByProgramClass(ctx.db,scope,cfg);
      expect(groups.reduce((n,p)=>n+p.sums.netWorkloss,0)).toBeCloseTo((await periodSums(ctx.db,scope,cfg)).netWorkloss,5);
      const cards=details(report);
      expect(new Set(cards.map(p=>p.id)).size).toBe(cards.length);
      for(const card of cards){
        const p=groups.find(g=>card.id===`program-detail-${g.programId}-${g.classId??'none'}`)!;
        expect(p).toBeDefined();
        expect(card.detail.classes).toBe(p.classCode);
        expect(card.detail.net).toBeCloseTo(p.sums.netWorkloss,6);
        expect(card.detail.finished).toBeCloseTo(p.sums.finishedGoodsCost,6);
      }
    }
  });

  it('ranks the three highest positive program/class losses independently for each daily machine', async () => {
    const scope = { ...ctx.filter, from: ANCHOR, to: ANCHOR };
    const machines = (await sumsByMachine(ctx.db, scope, cfg)).filter(m => /^SLF0?[12]$|^SLO0?1$/i.test(m.code));
    expect(machines.length).toBeGreaterThan(0);
    for (const m of machines) {
      const expected = (await sumsByProgramClass(ctx.db, { ...scope, machineIds: [m.machineId] }, cfg))
        .filter(p => p.sums.netWorkloss > 0)
        .sort((a, b) => b.sums.netWorkloss - a.sums.netWorkloss || a.programId - b.programId || (a.classId ?? -1) - (b.classId ?? -1))
        .slice(0, 3).map(p => ({ label: programClassLabel(p.code, p.classCode), value: p.sums.netWorkloss }));
      const section = daily.sections.find(s => s.id === `machine-programs-${m.code}`);
      if (section?.kind !== 'bars') throw new Error('Missing daily machine program section');
      expect(section.items).toEqual(expected);
    }
    const only = machines[0]!;
    const filtered = await buildReport({ ...ctx, filter: { ...ctx.filter, machineIds: [only.machineId] } }, { kind: 'daily', date: ANCHOR, header });
    expect(filtered.sections.filter(s => s.id.startsWith('machine-programs-')).map(s => s.id)).toEqual([`machine-programs-${only.code}`]);
    const out = printReport(daily);
    expect(out.pageTexts[1]).toContain('Top 3 programs · Net WL');
    expect(out.pageTexts[1]).toContain('All included defects');
    const hidden = { ...daily, sections: daily.sections.filter(s => !s.id.startsWith('machine-programs-')) };
    const without = printReport(hidden, { lookup: daily.sections });
    expect(without.pageTexts[1]).not.toContain('Top 3 programs · Net WL');
    expect(without.pages).toBe(out.pages);
    expect(out.pdfPages).toBe(out.pages);
  });

  it('defaults the latest daily report to the Cognos extraction cutoff, not the last costed day', () => {
    expect(defaultDailyRollingEnd('2026-12-08','2026-12-08','2026-12-10','2026-12-10')).toBe('2026-12-09');
    expect(defaultDailyRollingEnd('2026-12-07','2026-12-08','2026-12-10','2026-12-10')).toBe('2026-12-07');
    expect(defaultDailyRollingEnd('2026-12-08','2026-12-08',null,'2026-12-10')).toBe('2026-12-08');
    expect(defaultDailyRollingEnd('2026-12-08','2026-12-08','2026-12-08','2026-12-10')).toBe('2026-12-08');
  });

  it('uses an independent rolling cutoff without changing the daily metrics', async () => {
    const header = { title: '', plant: '', author: '', notes: '' };
    const end = '2026-12-01';
    const report = await buildReport(ctx, { kind: 'daily', date: ANCHOR, rollingEndDate: end, header });
    expect(report.header.period).toEqual({from:ANCHOR,to:ANCHOR});
    expect(report.header.rollingPeriod).toEqual({from:'2026-11-04',to:end});
    expect(report.sections.find(s=>s.id==='kpis')).toEqual(daily.sections.find(s=>s.id==='kpis'));
    const reference = await buildReport(ctx,{kind:'rolling_28',date:end,header});
    const rolling = report.sections.find(s=>s.id==='rolling-28-kpis');
    const expected = reference.sections.find(s=>s.id==='kpis');
    if (rolling?.kind !== 'kpis' || expected?.kind !== 'kpis') throw new Error('Missing rolling KPIs');
    expect(rolling.items).toEqual(expected.items.slice(0,7));
    expect(printReport(report).pageTexts[0]).toContain('Nov 4 – Dec 1, 2026');
  });

  it('prints the Daily report as two summary pages plus the program review, with no empty page', () => {
    const before = JSON.stringify(daily);
    const out = printReport(daily);
    expect(out.pages).toBe(out.pdfPages);
    expect(out.pageTexts[0]).toContain('Rolling 28 days');
    expect(out.pageTexts[0]).toContain('Production value, 8 weeks');
    expect(out.pageTexts[0]).toContain('Priority programs');
    expect(out.pageTexts[1]).toContain('Where the losses are');
    expect(out.pageTexts[1]).toContain('All included defects');
    const programs = details(daily).length;
    expect(out.pages).toBe(2 + (programs === 0 ? 0 : programs <= 3 ? 1 : 2));
    for (const t of out.pageTexts) expect(t.replace(/Page \d+ of \d+|Workloss Management Studio|Daily Workloss|Generated[^\n]*/g, '').trim().length).toBeGreaterThan(40);
    expect(JSON.stringify(daily)).toBe(before);
  });

  it.each([[0, 2], [1, 3], [2, 3], [3, 3], [4, 4], [5, 4]])('paginates %i priority programs into %i pages', (n, pages) => {
    const out = printReport(withPrograms(daily, n));
    expect(out.pages).toBe(pages);
    if (n === 0) expect(out.pageTexts[0]).toContain('No program meets the focus rules');
    if (n === 5) { expect(out.pageTexts[2]).toContain('Priority programs 1–3 of 5'); expect(out.pageTexts[3]).toContain('Priority programs 4–5 of 5'); }
  });

  it('keeps long program names inside their cards and pages', () => {
    const long = (i: number) => `VERY LONG PROGRAM NAME ${i + 1} FOR THE DOOR PANEL UPPER INSERT WITH EXTRA DESCRIPTION AND REVISION CODES`;
    const out = printReport(withPrograms(daily, 3, long));
    for (const p of out.scene.pages) walk(p.nodes, (n) => {
      if (n.t !== 'text') return;
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x).toBeLessThanOrEqual(p.width);
      expect(n.y).toBeLessThanOrEqual(p.height);
    });
    expect(out.text).toMatch(/VERY LONG PROGRAM NAME 1 FOR THE DOOR PANEL/);
    expect(out.text).toContain('…');
  });

  it('keeps negative amounts and adjustments as reported', () => {
    const r = withPrograms(daily, 1);
    const d = details(r)[0]!;
    const neg: Report = { ...r, sections: r.sections.map((s) => (s === d ? { ...d, detail: { ...d.detail, net: -1234.5, unexplained: -87 } } : s.id === 'kpis' && s.kind === 'kpis' ? { ...s, items: s.items.map((i) => (i.label === 'Net Workloss' ? { ...i, value: -512 } : i)) } : s)) };
    const out = printReport(neg);
    expect(out.text).toContain('($512)');
    expect(out.text).toContain('($1,235)');
    expect(out.text).toContain('($87)');
  });

  it('skips days without production in the trend, never drawing them as zeros', () => {
    const trend = daily.sections.find((s) => s.id === 'rolling-28-trend');
    if (!trend || trend.kind !== 'combo') throw new Error('missing trend');
    const kept = trend.points.filter((_, i) => i % 3 !== 0);
    const gappy: Report = { ...daily, sections: daily.sections.map((s) => (s === trend ? { ...trend, points: kept } : s)) };
    const out = printReport(gappy, { prefs: { pdfCharts: 'custom', pdfTrend: 'bars', pdfBarStyle: 'solid' } });
    expect(out.pageTexts[0]).toContain(`${kept.length} days with cost data`);
  });

  it('draws every theme with its own palette, fonts and readable header, as vector PDF with embedded fonts', () => {
    const sizes: number[] = [];
    for (const style of PRINT_STYLES) {
      const id = printIdentity(style);
      expect(id.colors.cat).toHaveLength(8);
      expect(new Set(id.colors.cat).size).toBeGreaterThan(5);
      if (id.header.kind === 'band' || id.header.kind === 'tiles') expect(contrast(id.header.stops[0]!.color, '#ffffff')).toBeGreaterThanOrEqual(4.5);
      const out = printReport(daily, { style });
      const raw = new TextDecoder('latin1').decode(out.bytes);
      expect(raw).toContain('/FontFile2');
      expect(raw).not.toContain('/Subtype /Image');
      expect(raw).toContain('/ShadingType');
      sizes.push(out.bytes.length);
    }
    expect(Math.max(...sizes)).toBeLessThan(600_000);
  });

  it('supports dark and independent vector report materials without changing the figures', () => {
    const light = printReport(daily, { style: 'immersive-industrial' });
    for (const material of ['glass', 'neumorphism', 'flat'] as const) {
      const dark = printReport(daily, { style: 'immersive-industrial', prefs: { pdfMode: 'dark', pdfMaterial: material } });
      expect(dark.pages).toBe(light.pages);
      expect(dark.pageTexts).toEqual(light.pageTexts);
      expect(dark.scene.pages.every((page) => page.background !== '#ffffff')).toBe(true);
      expect(new TextDecoder('latin1').decode(dark.bytes)).not.toContain('/Subtype /Image');
    }
  });

  it('prints the same figures with any theme or chart option', () => {
    const numbers = (t: string) => (t.match(/\(?\$[\d,]+(?:\.\d+)?\)?|\d+\.\d+%/g) ?? []).sort();
    const a = numbers(printReport(daily, { style: 'glass' }).pageTexts[0]!);
    const b = numbers(printReport(daily, { style: 'blueprint', prefs: { pdfCharts: 'custom', pdfBarStyle: 'lollipop', pdfLabels: 'smart' } }).pageTexts[0]!);
    expect(b).toEqual(a);
  });

  it('shows in the preview exactly the pages and text written to the PDF', () => {
    const out = printReport(daily, { style: 'verdant' });
    const svgs = out.scene.pages.map((p, i) => pageToSvg(p, `t${i}`));
    expect(svgs).toHaveLength(out.pdfPages);
    out.scene.pages.forEach((p, i) => walk(p.nodes, (n) => {
      if (n.t === 'text') expect(svgs[i]).toContain(n.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
    }));
  });

  it('adds the appendix in the Detailed profile and full notes when they do not fit the header', () => {
    const exec = printReport(daily).pages;
    const detailed = printReport(daily, { profile: 'detailed' });
    expect(detailed.pages).toBeGreaterThan(exec);
    expect(detailed.text).toContain('Production value vs prior period');
    const note = 'Line 3 was down for maintenance between 06:00 and 10:30. '.repeat(6);
    const withNote = printReport({ ...daily, header: { ...daily.header, notes: note } });
    expect(withNote.pages).toBe(exec + 1);
    expect(withNote.text).toContain('Report notes');
  });

  it('never exports an empty file and skips summary pages whose sections are off', () => {
    expect(printReport({ ...daily, sections: [] }).pages).toBe(1);
    const onlyPrograms = printReport({ ...daily, sections: details(daily) });
    expect(onlyPrograms.pageTexts[0]).not.toContain('Rolling 28 days');
    expect(onlyPrograms.pages).toBe(details(daily).length <= 3 ? 1 : 2);
  });

  it('reuses the engine for every other report', async () => {
    for (const kind of ['weekly', 'monthly', 'rolling_28', 'executive', 'oee', 'downtime', 'productivity'] as const) {
      const r = await buildReport(ctx, { kind, date: ANCHOR, header });
      const out = printReport(r, { style: 'ember-slate' });
      expect(out.pages, kind).toBeGreaterThan(0);
      expect(out.pdfPages, kind).toBe(out.pages);
    }
  });

  it('parses icon and motif path data, including arcs', () => {
    const d = parseSvgPath('M3 19a2 2 0 0 0 2 2h14a.5.5 0 0 1-.769-.422z');
    expect(d[0]).toEqual(['M', 3, 19]);
    expect(d.some((c) => c[0] === 'C')).toBe(true);
    expect(d.at(-1)).toEqual(['Z']);
  });
});

describe('theme gallery artwork', () => {
  it('draws a distinct cover and workspace preview for every theme, in light and dark', async () => {
    const { coverScene, showcaseScene } = await import('@/services/reports/presentation/gallery');
    const { nodeReportFonts } = await import('./helpers/report-fonts');
    const { STYLES } = await import('@/features/appearance/appearance');
    const m = nodeReportFonts().measurer;
    for (const mode of ['light', 'dark'] as const) {
      const covers = STYLES.map((s) => pageToSvg(coverScene(s, mode, m), 'c'));
      expect(new Set(covers).size).toBe(STYLES.length);
      for (const s of STYLES) expect(showcaseScene(s, mode, m).nodes.length).toBeGreaterThan(50);
    }
  });
  it('keeps the start-up script in step with the 15 styles', async () => {
    const { readFileSync } = await import('node:fs');
    const { STYLES } = await import('@/features/appearance/appearance');
    const init = readFileSync(new URL('../public/theme-init.js', import.meta.url), 'utf8');
    for (const s of STYLES) expect(init).toContain(`'${s}'`);
  });
});

describe('long program names', () => {
  it('never draw outside their card, even without spaces', async () => {
    const { nodeReportFonts } = await import('./helpers/report-fonts');
    const m = nodeReportFonts().measurer;
    const name = (i: number) => `HM23-PACKAGE-TRAY-REAR-LEFT-ACOUSTIC-PANEL-ASSEMBLY-REV${i + 1}-PANORAMIC-SUNROOF_EXTENDED/2027`;
    for (const n of [1, 2, 3, 5]) {
      const out = printReport(withPrograms(daily, n, name), { style: 'dune' });
      const programPages = out.scene.pages.filter((p) => p.label.startsWith('Priority programs'));
      const cardInner = n === 3 || n === 5 ? (790 - 2 * 12) / 3 - 28 : 790;
      for (const p of programPages) walk(p.nodes, (node) => {
        if (node.t !== 'text') return;
        const right = node.x + m.width(node.text, node.font, node.size, node.spacing ?? 0);
        expect(right).toBeLessThanOrEqual(p.width - 26 + 0.5);
        if (node.text.startsWith('HM23') || node.text.includes('ASSEMBLY')) expect(m.width(node.text, node.font, node.size)).toBeLessThanOrEqual(cardInner);
      });
      const page1 = out.scene.pages[0]!;
      walk(page1.nodes, (node) => { if (node.t === 'text') expect(node.x + m.width(node.text, node.font, node.size, node.spacing ?? 0)).toBeLessThanOrEqual(page1.width - 26 + 0.5); });
    }
  });
});
