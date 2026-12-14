import { z } from 'zod';
import { SKINS } from './character/skins';

/**
 * Assistant Studio preferences (brief section 27, Character and Animation). Kept like the other appearance settings:
 * a local copy for the first paint and the database for the profile (setting 'assistant.preferences').
 */
export const PRESENTATIONS = ['compact', 'companion', 'hidden'] as const;
export type Presentation = (typeof PRESENTATIONS)[number];
export const PRESENTATION_INFO: Record<Presentation, { label: string; text: string }> = {
  compact: { label: 'Compact', text: 'Face avatar in a corner.' },
  companion: { label: 'Full body', text: 'The whole character in a corner.' },
  hidden: { label: 'Hidden', text: 'Not shown; Ctrl Shift M still opens the panel.' },
};
export const SIZES = { small: { compact: 40, companion: 72 }, medium: { compact: 48, companion: 96 }, large: { compact: 60, companion: 128 } } as const;
export const CORNERS = ['bottom-right', 'bottom-left'] as const;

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
});
export type AssistantPrefs = z.infer<typeof AssistantPrefsSchema>;
export const DEFAULT_ASSISTANT: AssistantPrefs = AssistantPrefsSchema.parse({});
export const ASSISTANT_SETTING_KEY = 'assistant.preferences';
export const ASSISTANT_LOCAL_KEY = 'wms.assistant';

export function parseAssistantPrefs(raw: unknown): AssistantPrefs {
  const r = AssistantPrefsSchema.safeParse(raw ?? {});
  return r.success ? r.data : DEFAULT_ASSISTANT;
}
