import { createElement as h, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { resolveState } from '@/features/assistant/AssistantProvider';
import { animationMode, blinkLength, gazeOffset, nextBlinkDelays } from '@/features/assistant/animation/controller';
import { ASSISTANT_STATES, EXPRESSIONS, STATE_LABEL, TRANSIENT } from '@/features/assistant/character/expressions';
import { detailFor, expressionVars, MoriCharacter } from '@/features/assistant/character/MoriCharacter';
import { SKIN_PALETTES, SKINS, skinPalette, STATE_COLORS } from '@/features/assistant/character/skins';
import { shouldNotify, type AssistantInsight } from '@/services/assistant/insights';
import { DEFAULT_ASSISTANT, parseAssistantPrefs } from '@/features/assistant/preferences';

const ids = (svg: string) => [...svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!);
const refs = (svg: string) => [...svg.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]!);

describe('MORI character', () => {
  it('has an expression and words for each of the 17 states of the brief', () => {
    expect(ASSISTANT_STATES).toHaveLength(17);
    for (const s of ASSISTANT_STATES) {
      const x = EXPRESSIONS[s];
      expect(STATE_LABEL[s].length).toBeGreaterThan(2);
      for (const v of [...x.lid, ...x.lower, x.beak, x.core]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
      expect(Math.abs(x.tilt)).toBeLessThanOrEqual(15);
    }
    // Questioning tilts 10-15 degrees with uneven lids; critical and warning carry their own lights and an indicator.
    expect(Math.abs(EXPRESSIONS.questioning.tilt)).toBeGreaterThanOrEqual(10);
    expect(EXPRESSIONS.questioning.lid[0]).not.toBe(EXPRESSIONS.questioning.lid[1]);
    expect(expressionVars('critical', '#000000', '#000000', 1)['--mori-light']).toBe(STATE_COLORS.critical);
    expect(expressionVars('verified', '#000000', '#000000', 1)['--mori-core-color']).toBe(STATE_COLORS.verified);
    expect(EXPRESSIONS.critical.indicator).toBe('critical');
    expect(TRANSIENT.celebrating).toBeGreaterThanOrEqual(1000);
    expect(TRANSIENT.celebrating).toBeLessThanOrEqual(2000);
  });

  it('gives every instance its own gradient, clip and filter ids, also across separate renders', () => {
    const one = renderToStaticMarkup(h(Fragment, null, h(MoriCharacter, { size: 128 }), h(MoriCharacter, { size: 128, variant: 'face' })));
    const two = renderToStaticMarkup(h(MoriCharacter, { size: 128 }));
    const all = [...ids(one), ...ids(two)];
    expect(new Set(all).size).toBe(all.length);
    // Every url(#…) points at an id of the same markup.
    for (const html of [one, two]) for (const r of refs(html)) expect(ids(html)).toContain(r);
  });

  it('leaves out detail at small sizes and keeps the anatomy as separate parts', () => {
    expect([24, 40, 64, 96, 128, 192, 256].map(detailFor)).toEqual(['low', 'low', 'medium', 'high', 'high', 'high', 'high']);
    const small = renderToStaticMarkup(h(MoriCharacter, { size: 24 }));
    const big = renderToStaticMarkup(h(MoriCharacter, { size: 192 }));
    expect(small).not.toContain('mori-orbit');
    expect(small).not.toContain('<filter');
    expect(big).toContain('<filter');
    for (const part of ['mori-head', 'mori-wing-l', 'mori-wing-r', 'mori-lid-l', 'mori-lid-r', 'mori-lower-l', 'mori-pupil', 'mori-beak', 'mori-core', 'mori-feet', 'mori-shadow', 'mori-brow-l']) expect(big).toContain(part);
    const face = renderToStaticMarkup(h(MoriCharacter, { size: 40, variant: 'face' }));
    expect(face).not.toContain('class="mori-wing');
    expect(face).toContain('viewBox="0 0 92 70"');
  });

  it('names its state for screen readers and can be decorative next to text', () => {
    expect(renderToStaticMarkup(h(MoriCharacter, { state: 'warning' }))).toContain('aria-label="MORI, warning"');
    const d = renderToStaticMarkup(h(MoriCharacter, { decorative: true }));
    expect(d).toContain('aria-hidden="true"');
    expect(d).not.toContain('<title>');
  });

  it('has complete skins, and a custom accent only replaces the resting lights', () => {
    for (const k of SKINS) {
      const p = SKIN_PALETTES[k];
      for (const c of [...p.shell, ...p.plate, ...p.metal, ...p.glass, p.seam]) expect(c).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
    const c = skinPalette('obsidian', '#123456');
    expect([c.iris, c.core]).toEqual(['#123456', '#123456']);
    expect(c.shell).toEqual(SKIN_PALETTES.obsidian.shell);
    expect(skinPalette('kaizen', 'not a colour').iris).toBe(SKIN_PALETTES.kaizen.iris);
  });
});

describe('MORI animation', () => {
  const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]!; };
  it('blinks irregularly within natural ranges, sometimes twice', () => {
    const a = nextBlinkDelays(seq(0.1, 0.5, 0.9));
    const b = nextBlinkDelays(seq(0.7, 0.9, 0.5));
    expect(a[0]).not.toBe(b[0]);
    for (const d of [a[0]!, b[0]!]) { expect(d).toBeGreaterThanOrEqual(2500); expect(d).toBeLessThanOrEqual(9500); }
    expect(nextBlinkDelays(seq(0.5, 0.9, 0.05, 0.5))).toHaveLength(2);
    expect(blinkLength(() => 0)).toBe(150);
    expect(blinkLength(() => 1)).toBe(230);
  });
  it('lets static mode and the system reduced-motion setting win', () => {
    expect(animationMode({ enabled: true, staticMode: true, systemReduced: false })).toBe('off');
    expect(animationMode({ enabled: false, staticMode: false, systemReduced: false })).toBe('off');
    expect(animationMode({ enabled: true, staticMode: false, systemReduced: true })).toBe('reduced');
    expect(animationMode({ enabled: true, staticMode: false, systemReduced: false })).toBe('on');
  });
  it('looks toward the pointer without leaving the eye', () => {
    const g = gazeOffset({ x: 0, y: 0 }, { x: 1000, y: 0 }, 100);
    expect(g.x).toBeCloseTo(2.2, 12);
    expect(g.y).toBe(0);
    const near = gazeOffset({ x: 0, y: 0 }, { x: 30, y: 40 }, 100);
    expect(Math.hypot(near.x, near.y)).toBeCloseTo(1.1, 12);
    expect(gazeOffset({ x: 5, y: 5 }, { x: 5, y: 5 }, 100)).toEqual({ x: 0, y: 0 });
  });
  it('shows the strongest active signal, idle without any, and sleeps only when nothing is going on', () => {
    expect(resolveState([], false)).toBe('idle');
    expect(resolveState([], true)).toBe('sleeping');
    expect(resolveState(['observing', 'warning', 'analyzing'], true)).toBe('warning');
    expect(resolveState(['verified', 'critical'], false)).toBe('critical');
  });
});

describe('Assistant Studio preferences', () => {
  it('falls back per field instead of dropping everything', () => {
    const p = parseAssistantPrefs({ skin: 'neon', intensity: 3, name: '', presentation: 'companion', accent: 'red' });
    expect(p.skin).toBe('industrial');
    expect(p.intensity).toBe(0.6);
    expect(p.name).toBe('MORI');
    expect(p.presentation).toBe('companion');
    expect(p.accent).toBeNull();
    expect(parseAssistantPrefs(null)).toEqual(DEFAULT_ASSISTANT);
  });
});

describe('insight notifications (Phase B integration point)', () => {
  const insight = (over: Partial<AssistantInsight> = {}): AssistantInsight => ({
    id: 'i1', ruleId: 'overdue-action', type: 'action', severity: 'act', origin: 'rule', module: 'actions',
    entity: { kind: 'action', id: 7, label: 'A-0007' }, range: null, scope: 'open actions', trigger: 'due date passed', evidence: [],
    explanation: '', nextStep: '', createdAt: '2026-12-14T10:00:00Z', fingerprint: 'f1', read: false, dismissed: false, title: '3 actions overdue', ...over,
  });
  const H = 3600_000;
  it('does not repeat an unchanged issue inside the cooldown or after it was dismissed', () => {
    const shown = { ruleId: 'overdue-action', entityKey: 'action:7', fingerprint: 'f1', shownAt: 0, dismissed: false };
    expect(shouldNotify(insight(), [], 0, 24 * H)).toBe(true);
    expect(shouldNotify(insight(), [shown], 2 * H, 24 * H)).toBe(false);
    expect(shouldNotify(insight(), [shown], 25 * H, 24 * H)).toBe(true);
    expect(shouldNotify(insight(), [{ ...shown, dismissed: true }], 99 * H, 24 * H)).toBe(false);
  });
  it('speaks up again at once when the issue changed and got more severe', () => {
    const shown = { ruleId: 'overdue-action', entityKey: 'action:7', fingerprint: 'f1', shownAt: 0, dismissed: true };
    expect(shouldNotify(insight({ fingerprint: 'f2', severity: 'critical' }), [shown], H, 24 * H, undefined, 'act')).toBe(true);
    expect(shouldNotify(insight({ fingerprint: 'f2', severity: 'act' }), [shown], H, 24 * H, undefined, 'act')).toBe(false);
  });
});
