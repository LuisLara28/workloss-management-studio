/**
 * MORI skins (brief section 6). The identity, anatomy and expressions never change between skins; only materials and
 * lights do. Industrial is the reference skin, tuned for Immersive Industrial; the others are first versions.
 * Colours are SVG gradient stops: flat approximations of brushed metal and smoked glass, not physical rendering.
 */
export const SKINS = ['industrial', 'data-intelligence', 'kaizen', 'titanium', 'obsidian', 'adaptive'] as const;
export type SkinId = (typeof SKINS)[number];

export interface SkinPalette {
  /** Dark armour: head and torso shell, from lit to shaded side. */
  shell: [string, string, string];
  /** Facial disc and belly plate (brushed metal). */
  plate: [string, string];
  /** Bezels, ears, beak and feet. */
  metal: [string, string];
  /** Smoked optical glass behind the iris. */
  glass: [string, string];
  /** Resting light of the optical sensors. */
  iris: string;
  /** Chest core light. */
  core: string;
  /** Seams and edges. */
  seam: string;
}

export const SKIN_INFO: Record<SkinId, { label: string; text: string }> = {
  industrial: { label: 'Industrial', text: 'Graphite, titanium and amber light. The reference look, made for Immersive Industrial.' },
  'data-intelligence': { label: 'Data Intelligence', text: 'Steel blue, dark optics and cyan light.' },
  kaizen: { label: 'Kaizen', text: 'Muted silver with sage accents and a soft green light.' },
  titanium: { label: 'Titanium', text: 'Brushed silver, charcoal optics and neutral light.' },
  obsidian: { label: 'Obsidian', text: 'Dark graphite, smoked glass and a restrained copper light.' },
  adaptive: { label: 'Adaptive', text: 'Graphite armour with the accent colour of the active theme.' },
};

/** Official palette (brief section 5). */
export const MORI_COLORS = {
  obsidian: '#111820', graphite: '#26323D', titanium: '#8496A5', silver: '#C5D0D8', amber: '#E9B36C', ice: '#72B6D2',
} as const;

/** State lights (brief section 5), shared by every skin so a state reads the same everywhere. */
export const STATE_COLORS = {
  questioning: '#C3B0E4', warning: '#F0A667', critical: '#EF8585', verified: '#82D7AD', offline: '#748695',
} as const;

const C = MORI_COLORS;
export const SKIN_PALETTES: Record<SkinId, SkinPalette> = {
  industrial: { shell: ['#3a4856', C.graphite, C.obsidian], plate: ['#b2bfca', '#6f8191'], metal: ['#a9b7c3', '#5d6d7b'], glass: ['#1d2b37', '#070b10'], iris: C.ice, core: C.amber, seam: '#0b1016' },
  'data-intelligence': { shell: ['#35506a', '#1f344a', '#0d1826'], plate: ['#b3c9da', '#6f8ca4'], metal: ['#9db8cc', '#4d6a82'], glass: ['#10263a', '#04090f'], iris: '#5fd0ea', core: '#5fd0ea', seam: '#07111c' },
  kaizen: { shell: ['#55605a', '#3a443f', '#1e2622'], plate: ['#d2d8d3', '#98a69c'], metal: ['#b9c4bc', '#6d7b72'], glass: ['#1c2a24', '#080e0b'], iris: '#9ccfae', core: '#9ccfae', seam: '#111814' },
  titanium: { shell: ['#7c8792', '#5b6670', '#353d45'], plate: ['#e3e8ec', '#aeb9c2'], metal: ['#d4dbe1', '#87939d'], glass: ['#20262c', '#0a0d10'], iris: '#d9e2ea', core: '#e6e9ec', seam: '#262c32' },
  obsidian: { shell: ['#2a323b', '#161c22', '#07090c'], plate: ['#77838e', '#454f59'], metal: ['#7d8892', '#3c454e'], glass: ['#141a20', '#030406'], iris: '#d99a6c', core: '#c8875a', seam: '#000000' },
  // Adaptive keeps the Industrial armour and takes its lights from the theme (resolved in CSS at render time).
  adaptive: { shell: ['#3a4856', C.graphite, C.obsidian], plate: ['#b2bfca', '#6f8191'], metal: ['#a9b7c3', '#5d6d7b'], glass: ['#1d2b37', '#070b10'], iris: 'var(--theme-accent, #72B6D2)', core: 'var(--theme-accent, #E9B36C)', seam: '#0b1016' },
};

/** A custom accent replaces the resting lights (iris and core) of any skin. */
export function skinPalette(skin: SkinId, accent?: string | null): SkinPalette {
  const p = SKIN_PALETTES[skin];
  return accent && /^#[0-9a-f]{6}$/i.test(accent) ? { ...p, iris: accent, core: accent } : p;
}
