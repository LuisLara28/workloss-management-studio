import { STATE_COLORS } from './skins';

/**
 * Assistant states (brief section 9) and the expression each one shows. An expression is plain data: lid positions,
 * where the pupils look, head tilt, wing pose, lights and an optional indicator. The renderer turns it into CSS
 * variables, so one artwork serves every state; nothing here is drawn twice.
 */
export const ASSISTANT_STATES = [
  'idle', 'blinking', 'observing', 'listening', 'thinking', 'analyzing', 'speaking', 'questioning', 'suggesting',
  'warning', 'critical', 'reviewingEvidence', 'trackingActions', 'verified', 'celebrating', 'sleeping', 'offline',
] as const;
export type AssistantState = (typeof ASSISTANT_STATES)[number];

export type Indicator = 'question' | 'document' | 'tasks' | 'warning' | 'critical' | 'check' | 'sleep' | 'offline' | 'suggest';
export type Loop = 'breathe' | 'scan' | 'orbit' | 'pulse' | 'speak' | 'celebrate' | 'sway';

export interface Expression {
  /** Upper eyelids, 0 open to 1 closed (left and right of the character). */
  lid: [number, number];
  /** Lower eyelids, 0 open to 1 closed; a little of both reads as focus. */
  lower: [number, number];
  /** Pupil offset in eye radii (-1..1) and pupil scale. */
  look: { x: number; y: number; scale: number };
  /** Head tilt in degrees (positive = clockwise) and vertical offset in viewBox units. */
  tilt: number;
  headY: number;
  /** Brow plates, degrees: positive lowers the inner end (focus, concern), negative raises it (question). */
  brow: [number, number];
  /** Wing rotation in degrees (left wing negative = outward). */
  wing: [number, number];
  /** Lower beak opening, 0..1. */
  beak: number;
  /** Optical light: the skin's resting colour, or a state colour. */
  light: 'skin' | 'analyze' | keyof typeof STATE_COLORS;
  /** Chest core brightness, 0..1. */
  core: number;
  indicator?: Indicator;
  loops: Loop[];
}

const base: Expression = { lid: [0.08, 0.08], lower: [0, 0], look: { x: 0, y: 0, scale: 1 }, tilt: 0, headY: 0, brow: [0, 0], wing: [0, 0], beak: 0, light: 'skin', core: 0.55, loops: ['breathe'] };
const e = (p: Partial<Expression>): Expression => ({ ...base, ...p });

export const EXPRESSIONS: Record<AssistantState, Expression> = {
  idle: e({}),
  blinking: e({ lid: [1, 1] }),
  observing: e({ brow: [2, 2],  lid: [0.04, 0.04], look: { x: 0.35, y: 0.1, scale: 0.92 }, core: 0.6 }),
  listening: e({ lid: [0.02, 0.02], tilt: -4, look: { x: 0, y: 0, scale: 1.08 }, core: 0.65 }),
  thinking: e({ brow: [-4, 3],  lid: [0.22, 0.16], tilt: -7, look: { x: -0.25, y: -0.35, scale: 0.9 }, core: 0.4, loops: ['breathe', 'orbit', 'pulse'] }),
  analyzing: e({ brow: [4, 4],  lid: [0.12, 0.12], lower: [0.12, 0.12], light: 'analyze', core: 0.7, loops: ['breathe', 'scan', 'orbit'] }),
  speaking: e({ beak: 1, core: 0.7, loops: ['breathe', 'speak'] }),
  questioning: e({ brow: [5, -9],  lid: [0.32, 0.02], tilt: 12, look: { x: 0.15, y: -0.2, scale: 1 }, light: 'questioning', core: 0.5, indicator: 'question' }),
  suggesting: e({ wing: [0, 14], tilt: 3, look: { x: 0.3, y: 0.15, scale: 1 }, core: 0.7, indicator: 'suggest' }),
  warning: e({ brow: [6, 6],  lid: [0, 0], look: { x: 0, y: 0, scale: 0.85 }, light: 'warning', core: 0.8, indicator: 'warning', loops: ['breathe', 'pulse'] }),
  critical: e({ brow: [9, 9],  lid: [0, 0], lower: [0.1, 0.1], look: { x: 0, y: 0, scale: 0.8 }, light: 'critical', core: 0.85, indicator: 'critical', loops: ['pulse'] }),
  reviewingEvidence: e({ brow: [4, 4],  lid: [0.2, 0.2], lower: [0.14, 0.14], look: { x: 0.1, y: 0.45, scale: 0.9 }, tilt: 4, headY: 1, core: 0.55, indicator: 'document', loops: ['breathe', 'sway'] }),
  trackingActions: e({ lid: [0.08, 0.08], look: { x: 0.45, y: 0.05, scale: 0.95 }, core: 0.6, indicator: 'tasks' }),
  verified: e({ brow: [-3, -3],  lid: [0.18, 0.18], lower: [0.2, 0.2], light: 'verified', core: 0.75, indicator: 'check' }),
  celebrating: e({ brow: [-5, -5],  lid: [0.2, 0.2], lower: [0.24, 0.24], light: 'verified', core: 0.9, wing: [-18, 18], indicator: 'check', loops: ['celebrate'] }),
  sleeping: e({ brow: [-2, -2],  lid: [0.96, 0.96], lower: [0.05, 0.05], tilt: -3, headY: 1.5, core: 0.15, indicator: 'sleep', loops: ['breathe'] }),
  offline: e({ lid: [0.3, 0.3], light: 'offline', core: 0.1, indicator: 'offline', loops: [] }),
};

/** Words for every state: screen readers and tooltips never depend on colour or motion alone. */
export const STATE_LABEL: Record<AssistantState, string> = {
  idle: 'Ready', blinking: 'Ready', observing: 'Observing', listening: 'Listening', thinking: 'Thinking', analyzing: 'Analyzing',
  speaking: 'Speaking', questioning: 'Has a question', suggesting: 'Has a suggestion', warning: 'Warning', critical: 'Critical finding',
  reviewingEvidence: 'Reviewing evidence', trackingActions: 'Tracking actions', verified: 'Verified', celebrating: 'Verified progress',
  sleeping: 'Sleeping', offline: 'Offline: local checks only',
};

/** Contextual subtitles (brief section 3). */
export const SUBTITLES = ['Manufacturing Intelligence Companion', 'Investigation Coach', 'Data Observer', 'Root Cause Reviewer', 'Action Tracker', 'Productivity Analyst', 'Evidence Reviewer', 'Engineering Companion'] as const;

/** States that return by themselves to the state underneath, and after how long (ms). */
export const TRANSIENT: Partial<Record<AssistantState, number>> = { blinking: 200, celebrating: 1600 };

/** Analyzing uses an ice-blue light in every skin (brief: "Blue optical illumination"). */
export const ANALYZE_LIGHT = '#72B6D2';
