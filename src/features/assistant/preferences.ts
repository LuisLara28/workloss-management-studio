import { z } from 'zod';
import { SKINS } from './character/skins';

/**
 * Assistant Studio preferences (brief section 27, Character and Animation). Kept like the other appearance settings:
 * a local copy for the first paint and the database for the profile (setting 'assistant.preferences').
 */
export const PRESENTATIONS = ['compact', 'companion', 'hidden'] as const;
export type Presentation = (typeof PRESENTATIONS)[number];
export const PRESENTATION_INFO: Record<Presentation, { label: string; text: string }> = {
  compact: { label: 'Compact', text: 'Face avatar on the status bar.' },
  companion: { label: 'Full body', text: 'The whole character on the status bar.' },
  hidden: { label: 'Hidden', text: 'Not shown; Ctrl Shift M still opens the panel.' },
};
export const SIZES = { small: { compact: 40, companion: 72 }, medium: { compact: 48, companion: 96 }, large: { compact: 60, companion: 128 } } as const;
export const CORNERS = ['bottom-right', 'bottom-left'] as const;

/**
 * How much MORI speaks up (brief section 21). Silent: only when asked. Observer: a count on the avatar, no bubbles.
 * Coach: status-bar notes for findings worth acting on. Proactive: notes for anything worth watching too.
 */
export const MODES = ['silent', 'observer', 'coach', 'proactive'] as const;
export type AssistantMode = (typeof MODES)[number];
export const MODE_INFO: Record<AssistantMode, { label: string; text: string }> = {
  silent: { label: 'Silent', text: 'Speaks only when you open its panel.' },
  observer: { label: 'Observer', text: 'Shows a count on the avatar; never interrupts.' },
  coach: { label: 'Coach', text: 'A short note for findings worth acting on.' },
  proactive: { label: 'Proactive', text: 'A short note also for things worth keeping an eye on.' },
};
/** Modules that can have their own mode (route ids of app/routes.ts), and their defaults: more help where the work is. */
export const MODULE_MODE_DEFAULTS: Record<string, AssistantMode | 'hidden'> = { investigations: 'proactive', actions: 'proactive', reports: 'observer', settings: 'silent' };

export const AssistantPrefsSchema = z.object({
  character: z.literal('mori').default('mori'),
  name: z.string().trim().min(1).max(24).catch('MORI').default('MORI'),
  skin: z.enum(SKINS).catch('industrial').default('industrial'),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().catch(null).default(null),
  presentation: z.enum(PRESENTATIONS).catch('compact').default('compact'),
  size: z.enum(['small', 'medium', 'large']).catch('medium').default('medium'),
  corner: z.enum(CORNERS).catch('bottom-right').default('bottom-right'),
  animations: z.boolean().catch(true).default(true),
  staticMode: z.boolean().catch(false).default(false),
  intensity: z.number().min(0).max(1).catch(0.6).default(0.6),
  eyeTracking: z.boolean().catch(true).default(true),
  headMovement: z.boolean().catch(true).default(true),
  wingGestures: z.boolean().catch(true).default(true),
  celebration: z.boolean().catch(true).default(true),
  pauseUnfocused: z.boolean().catch(true).default(true),
  // Behaviour (Phase B)
  mode: z.enum(MODES).catch('coach').default('coach'),
  /** Per-module mode, or 'hidden' to leave the character out of that module; missing = the defaults above. */
  moduleModes: z.record(z.string().max(40), z.enum([...MODES, 'hidden', 'default'])).catch({}).default({}),
  /** Lowest severity that may produce a note (the mode can only raise it). */
  minSeverity: z.enum(['watch', 'act', 'critical']).catch('watch').default('watch'),
  disabledRules: z.array(z.string().max(60)).max(60).catch([]).default([]),
  /** Hours before an unchanged finding may produce a note again. */
  cooldownHours: z.number().int().min(1).max(24 * 14).catch(24).default(24),
  deadlineDays: z.number().int().min(1).max(30).catch(3).default(3),
  dnd: z.boolean().catch(false).default(false),
  snoozeUntil: z.string().max(40).nullable().catch(null).default(null),
});
export type AssistantPrefs = z.infer<typeof AssistantPrefsSchema>;
export const DEFAULT_ASSISTANT: AssistantPrefs = AssistantPrefsSchema.parse({});
export const ASSISTANT_SETTING_KEY = 'assistant.preferences';
export const ASSISTANT_LOCAL_KEY = 'wms.assistant';

/** Mode in effect on a module (route id). */
export function modeFor(p: Pick<AssistantPrefs, 'mode' | 'moduleModes'>, routeId: string): AssistantMode | 'hidden' {
  const own = p.moduleModes[routeId];
  if (own && own !== 'default') return own;
  // The module defaults refine the default Coach mode; a mode the user chose applies everywhere.
  return p.mode === 'coach' ? (MODULE_MODE_DEFAULTS[routeId] ?? 'coach') : p.mode;
}

/** Severity a note needs on a module: Coach notes start at act, Proactive at watch; minSeverity can only raise it. */
export function noteThreshold(mode: AssistantMode | 'hidden', minSeverity: AssistantPrefs['minSeverity']): 'watch' | 'act' | 'critical' | null {
  if (mode !== 'coach' && mode !== 'proactive') return null;
  const order = ['watch', 'act', 'critical'] as const;
  const base = mode === 'coach' ? 'act' : 'watch';
  return order[Math.max(order.indexOf(base), order.indexOf(minSeverity))]!;
}

export function parseAssistantPrefs(raw: unknown): AssistantPrefs {
  const r = AssistantPrefsSchema.safeParse(raw ?? {});
  return r.success ? r.data : DEFAULT_ASSISTANT;
}
