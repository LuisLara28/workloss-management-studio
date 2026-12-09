import { describe, expect, it } from 'vitest';
import {
  actionCompletion,
  adjustPreLam,
  analyzeRecurrence,
  evaluateTarget,
  isActionOverdue,
  isCriticalProgram,
  measures,
  savingsTotals,
} from '@/services/calc/engine';
import { DEFAULT_CALC_CONFIG as cfg, parseCalcConfig } from '@/validators/calc-config.schema';

describe('workloss rate', () => {
  it('matches the workbook formula: Net WL / (FGC − adjusted Pre-Lam)', () => {
    // Three component rows of PO 1200043489 in the source workbook (Pre-Lam = 0).
    const rows = [
      { fgc: 259.4907, net: 17.6579, pre: 0 },
      { fgc: 602.4138, net: -25.4924, pre: 0 },
      { fgc: 0, net: 0, pre: 0 },
    ];
    const sums = rows.reduce(
      (s, r) => ({
        finishedGoodsCost: s.finishedGoodsCost + r.fgc,
        netWorkloss: s.netWorkloss + r.net,
        preLam: s.preLam + adjustPreLam(r.pre, r.net, cfg),
        unexplainedCost: 0,
      }),
      { finishedGoodsCost: 0, netWorkloss: 0, preLam: 0, unexplainedCost: 0 },
    );
    const m = measures(sums, cfg);
    expect(m.base).toBeCloseTo(861.9045, 4);
    expect(m.rate).toBeCloseTo(-7.8345 / 861.9045, 8);
  });

  it('subtracts Net WL from a non-zero Pre-Lam allocation (row level)', () => {
    expect(adjustPreLam(1000, 40, cfg)).toBe(960);
    expect(adjustPreLam(0, 40, cfg)).toBe(0);
    expect(adjustPreLam(1000, 40, { ...cfg, preLamAdjustment: 'none' })).toBe(1000);
    const m = measures({ finishedGoodsCost: 1100, netWorkloss: 40, preLam: 960, unexplainedCost: 10 }, cfg);
    expect(m.base).toBe(140);
    expect(m.rate).toBeCloseTo(40 / 140);
    expect(m.unexplainedRate).toBeCloseTo(10 / 140);
  });

  it('returns no rate when the base is below the minimum', () => {
    expect(measures({ finishedGoodsCost: 0.004, netWorkloss: 5, preLam: 0, unexplainedCost: 0 }, cfg).rate).toBeNull();
    expect(measures({ finishedGoodsCost: 100, netWorkloss: 5, preLam: 0, unexplainedCost: 0 }, { ...cfg, rateBase: 'fgc' }).rate).toBe(0.05);
  });

  it('falls back to defaults for invalid stored config', () => {
    expect(parseCalcConfig({ rateBase: 'nope' })).toEqual(cfg);
    expect(parseCalcConfig({ eligibility: { minRuns: 5 } }).eligibility.minRuns).toBe(5);
    expect(parseCalcConfig(null)).toEqual(cfg);
  });
});

describe('recurrence and concentration', () => {
  it('flags recurrent loss', () => {
    const r = analyzeRecurrence([10, 20, 5, -3, 8], cfg);
    expect(r.recurrenceRate).toBeCloseTo(0.8);
    expect(r.concentration).toBeCloseTo(20 / 43);
    expect(r.pattern).toBe('recurrent');
  });

  it('flags isolated high-impact events (largest PO share)', () => {
    const r = analyzeRecurrence([900, -5, 0, 10, -2, 0], cfg);
    expect(r.recurrenceRate).toBeCloseTo(2 / 6);
    expect(r.concentration).toBeCloseTo(900 / 910);
    expect(r.pattern).toBe('isolated_high_impact');
  });

  it('needs enough orders and a positive loss', () => {
    expect(analyzeRecurrence([100, 50], cfg).pattern).toBe('insufficient_data');
    expect(analyzeRecurrence([-1, -2, 0], cfg).pattern).toBe('no_loss');
    expect(analyzeRecurrence(Array(10).fill(1), cfg).eligible).toBe(true);
    expect(analyzeRecurrence(Array(9).fill(1), cfg).eligible).toBe(false);
  });
});

describe('targets and critical programs', () => {
  it('evaluates a target', () => {
    const e = evaluateTarget(0.018, 0.02);
    expect(e.met).toBe(true);
    expect(e.ratio).toBeCloseTo(0.9);
    expect(evaluateTarget(0.025, 0.02).met).toBe(false);
    expect(evaluateTarget(null, 0.02).met).toBeNull();
  });

  it('marks a program critical only above the threshold and the target', () => {
    expect(isCriticalProgram({ netWorkloss: 1500, rate: 0.03 }, 0.02, cfg)).toBe(true);
    expect(isCriticalProgram({ netWorkloss: 900, rate: 0.03 }, 0.02, cfg)).toBe(false);
    expect(isCriticalProgram({ netWorkloss: 1500, rate: 0.01 }, 0.02, cfg)).toBe(false);
    expect(isCriticalProgram({ netWorkloss: 1500, rate: 0.03 }, null, cfg)).toBe(false);
  });
});

describe('savings and actions', () => {
  it('never counts an estimate once the same month is verified', () => {
    const t = savingsTotals([
      { projectId: 1, period: '2026-10', kind: 'estimated', amount: 100 },
      { projectId: 1, period: '2026-10', kind: 'verified', amount: 80 },
      { projectId: 1, period: '2026-11', kind: 'estimated', amount: 100 },
      { projectId: 2, period: '2026-10', kind: 'estimated', amount: 50 },
    ]);
    expect(t).toEqual({ verified: 80, estimatedOpen: 150, estimatedGross: 250, combined: 230 });
  });

  it('derives overdue without changing the status', () => {
    const a = { status: 'in_progress', due_date: '2026-11-10' };
    expect(isActionOverdue(a, '2026-11-11')).toBe(true);
    expect(isActionOverdue(a, '2026-11-10')).toBe(false);
    expect(isActionOverdue({ ...a, status: 'completed' }, '2026-12-01')).toBe(false);
    expect(a.status).toBe('in_progress');
  });

  it('computes completion and on-time rates', () => {
    const c = actionCompletion(
      [
        { status: 'completed', due_date: '2026-11-10', completion_date: '2026-11-09' },
        { status: 'completed', due_date: '2026-11-10', completion_date: '2026-11-12' },
        { status: 'cancelled', due_date: null, completion_date: null },
        { status: 'blocked', due_date: '2026-11-01', completion_date: null },
      ],
      '2026-11-20',
    );
    expect(c.completionRate).toBeCloseTo(2 / 3);
    expect(c.onTimeRate).toBe(0.5);
    expect(c.overdue).toBe(1);
    expect(c.open).toBe(1);
  });
});
