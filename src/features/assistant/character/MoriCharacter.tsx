import { forwardRef, useId, useState, type CSSProperties } from 'react';
import { ANALYZE_LIGHT, EXPRESSIONS, STATE_LABEL, type AssistantState, type Indicator } from './expressions';
import { skinPalette, STATE_COLORS, type SkinId } from './skins';

/**
 * MORI, the original robotic owl of the app (brief sections 4 to 8), drawn as one modular SVG.
 *
 * Every part is its own group with its own pivot (head at the neck, wings at the shoulders, lids at the top or the
 * bottom of the eye, the lower beak at its hinge), so states only change CSS variables and the same artwork serves the
 * full body, the face avatar and the small icon. Gradient, clip and filter ids are unique per instance (useId).
 * Coordinates are in a 120 × 126 box; the face crop is 92 × 70 of it.
 */
export type MoriVariant = 'full' | 'face';
export type MoriDetail = 'low' | 'medium' | 'high';
export type MoriAnimation = 'on' | 'reduced' | 'off';

/** Fewer parts as the character gets smaller: seams and highlights would only add noise below ~48 px. */
export function detailFor(size: number): MoriDetail {
  return size < 48 ? 'low' : size < 96 ? 'medium' : 'high';
}

export interface MoriProps {
  size?: number;
  variant?: MoriVariant;
  state?: AssistantState;
  skin?: SkinId;
  /** Custom accent for the resting lights (#rrggbb). */
  accent?: string | null;
  animation?: MoriAnimation;
  /** Amplitude of the continuous motion, 0..1. */
  intensity?: number;
  /** Accessible name; defaults to "MORI, <state>". */
  label?: string;
  /** Purely decorative next to text that already names it. */
  decorative?: boolean;
  className?: string;
  style?: CSSProperties;
}

// Both boxes start at 0 0 (the face shifts its content instead), so CSS transform origins stay in local units.
let instances = 0;
const VIEW: Record<MoriVariant, string> = { full: '0 0 120 126', face: '0 0 92 70' };

/** CSS variables of an expression; the controller adds eye tracking and blinks on top without re-rendering. */
export function expressionVars(state: AssistantState, skinIris: string, skinCore: string, intensity: number): Record<string, string> {
  const x = EXPRESSIONS[state];
  const light = x.light === 'skin' ? skinIris : x.light === 'analyze' ? ANALYZE_LIGHT : STATE_COLORS[x.light];
  const core = x.light === 'skin' || x.light === 'analyze' ? skinCore : STATE_COLORS[x.light];
  return {
    '--mori-lid-l': String(x.lid[0]), '--mori-lid-r': String(x.lid[1]),
    '--mori-low-l': String(x.lower[0]), '--mori-low-r': String(x.lower[1]),
    '--mori-px': `${x.look.x * 3}px`, '--mori-py': `${x.look.y * 3}px`, '--mori-ps': String(x.look.scale),
    '--mori-tilt': `${x.tilt}deg`, '--mori-head-y': `${x.headY}px`,
    '--mori-brow-l': `${x.brow[0]}deg`, '--mori-brow-r': `${-x.brow[1]}deg`,
    '--mori-wing-l': `${x.wing[0]}deg`, '--mori-wing-r': `${x.wing[1]}deg`,
    '--mori-beak': `${x.beak * 1.6}px`,
    '--mori-light': light, '--mori-core-color': core, '--mori-core': String(x.core),
    '--mori-amp': String(Math.max(0, Math.min(1, intensity))),
  };
}

const INDICATOR_TONE: Partial<Record<Indicator, keyof typeof STATE_COLORS>> = { question: 'questioning', warning: 'warning', critical: 'critical', check: 'verified', offline: 'offline' };

function IndicatorGlyph({ kind }: { kind: Indicator }) {
  const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (kind) {
    case 'question': return <><path d="M-2.4-2.1Q-2.4-4.5 0-4.5Q2.5-4.5 2.5-2.2Q2.5-0.8 0.7-0.1Q0 0.3 0 1.5" {...s} /><circle cy="3.5" r="0.95" fill="currentColor" /></>;
    case 'document': return <><path d="M-3-4.2H1.2L3.2-2.2V4.2H-3Z" {...s} strokeWidth={1.2} /><path d="M-1.5-0.6H1.7M-1.5 1.6H1.7" {...s} strokeWidth={1.1} /></>;
    case 'tasks': return <><path d="M-3.6-2.4l1 1 1.8-2M-3.6 2l1 1 1.8-2" {...s} strokeWidth={1.2} /><path d="M1-2.6H3.6M1 1.8H3.6" {...s} strokeWidth={1.2} /></>;
    case 'warning': return <><path d="M0-3.2V1" {...s} strokeWidth={1.8} /><circle cy="3.4" r="1" fill="currentColor" /></>;
    case 'critical': return <><path d="M0-3.4V0.8" {...s} strokeWidth={2} /><circle cy="3.3" r="1.1" fill="currentColor" /></>;
    case 'check': return <path d="M-3.2 0.2L-1 2.5L3.3-2.6" {...s} strokeWidth={1.8} />;
    case 'sleep': return <path d="M-2.6-2.6H2.6L-2.6 2.6H2.6" {...s} strokeWidth={1.4} />;
    case 'offline': return <><circle r="3.4" {...s} strokeWidth={1.2} /><path d="M-2.4 2.4L2.4-2.4" {...s} strokeWidth={1.2} /></>;
    case 'suggest': return <><path d="M-2.2 1.2Q-3.6-0.2-3.2-2Q-2.6-4.4 0-4.4Q2.6-4.4 3.2-2Q3.6-0.2 2.2 1.2V2.6H-2.2Z" {...s} strokeWidth={1.2} /><path d="M-1.4 4.4H1.4" {...s} strokeWidth={1.2} /></>;
  }
}

/** One optical sensor: bezel, smoked glass, light ring, pupil, highlights, and lids clipped to the glass. */
function Eye({ id, cx, side, detail, ids, p }: { id: string; cx: number; side: 'l' | 'r'; detail: MoriDetail; ids: Record<string, string>; p: { lidEdge: string } }) {
  const cy = 38;
  return (
    <g transform={`translate(${cx} ${cy})`}>
      <circle r="11.4" fill={`url(#${ids.metal})`} />
      {detail !== 'low' ? <circle r="11.4" fill="none" stroke={`url(#${ids.rim})`} strokeWidth="0.7" /> : null}
      <circle r="9.2" fill={`url(#${ids.glass})`} />
      <g clipPath={`url(#${id})`}>
        <circle r="5.9" className="mori-iris-glow" fill="var(--mori-light)" opacity="0.14" />
        <circle r="5.6" fill="none" stroke="var(--mori-light)" strokeWidth={detail === 'low' ? 2.4 : 1.7} className="mori-iris" filter={detail === 'high' ? `url(#${ids.glow})` : undefined} />
        {detail !== 'low' ? <circle r="7.5" fill="none" stroke="var(--mori-light)" strokeWidth="0.5" strokeDasharray="1.4 2.8" opacity="0.5" className="mori-orbit" /> : null}
        <g className="mori-pupil">
          <circle r="2.7" fill="#04070a" />
          <circle r="1.3" fill="var(--mori-light)" opacity="0.3" />
        </g>
        <ellipse cx="-3.2" cy="-3.9" rx="2" ry="1.25" fill="#ffffff" opacity={detail === 'low' ? 0.45 : 0.6} transform="rotate(-28 -3.2 -3.9)" />
        {detail === 'high' ? <circle cx="3.4" cy="3.2" r="0.6" fill="#ffffff" opacity="0.4" /> : null}
        <g className={`mori-lid mori-lid-${side}`}>
          <rect x="-10" y="0" width="20" height="20" fill={`url(#${ids.lid})`} />
          <path d="M-10 19.5H10" stroke={p.lidEdge} strokeWidth="1.1" />
        </g>
        <g className={`mori-lower mori-lower-${side}`}>
          <rect x="-10" y="-20" width="20" height="20" fill={`url(#${ids.lid})`} />
          <path d="M-10 -19.5H10" stroke={p.lidEdge} strokeWidth="0.9" />
        </g>
      </g>
    </g>
  );
}

export const MoriCharacter = forwardRef<SVGSVGElement, MoriProps>(function MoriCharacter(
  { size = 96, variant = 'full', state = 'idle', skin = 'industrial', accent, animation = 'on', intensity = 0.7, label, decorative, className, style },
  ref,
) {
  // useId is unique within one React root; the counter keeps ids apart across roots (portals, previews, tests).
  const rid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [seq] = useState(() => (instances += 1));
  const uid = `${seq}${rid}`;
  const ids = Object.fromEntries(['shell', 'side', 'plate', 'metal', 'rim', 'glass', 'core', 'halo', 'lid', 'eyeL', 'eyeR', 'glow', 'shadow', 'ear'].map((k) => [k, `mori-${uid}-${k}`]));
  const detail = detailFor(size);
  const p = skinPalette(skin, accent);
  const vars = expressionVars(state, p.iris, p.core, intensity);
  const expr = EXPRESSIONS[state];
  const name = label ?? `MORI, ${STATE_LABEL[state].toLowerCase()}`;
  const tone = expr.indicator ? INDICATOR_TONE[expr.indicator] : undefined;
  const ratio = variant === 'full' ? 126 / 120 : 70 / 92;
  const full = variant === 'full';
  return (
    <svg
      ref={ref}
      viewBox={VIEW[variant]}
      width={size}
      height={Math.round(size * ratio)}
      className={['mori', className].filter(Boolean).join(' ')}
      data-state={state}
      data-detail={detail}
      data-anim={animation}
      data-loops={expr.loops.join(' ')}
      style={{ ...vars, ...style } as CSSProperties}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : name}
      focusable="false"
    >
      {decorative ? null : <title>{name}</title>}
      <defs>
        <linearGradient id={ids.shell} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor={p.shell[0]} /><stop offset="0.55" stopColor={p.shell[1]} /><stop offset="1" stopColor={p.shell[2]} />
        </linearGradient>
        <linearGradient id={ids.side} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={p.shell[2]} /><stop offset="0.35" stopColor={p.shell[1]} /><stop offset="0.62" stopColor={p.shell[0]} /><stop offset="1" stopColor={p.shell[2]} />
        </linearGradient>
        <linearGradient id={ids.plate} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor={p.plate[0]} /><stop offset="0.48" stopColor={p.plate[1]} /><stop offset="0.52" stopColor={p.plate[0]} stopOpacity="0.92" /><stop offset="1" stopColor={p.plate[1]} />
        </linearGradient>
        <linearGradient id={ids.metal} x1="0" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor={p.metal[0]} /><stop offset="0.6" stopColor={p.metal[1]} /><stop offset="1" stopColor={p.shell[2]} />
        </linearGradient>
        <linearGradient id={ids.rim} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.55" /><stop offset="1" stopColor="#ffffff" stopOpacity="0.05" />
        </linearGradient>
        <linearGradient id={ids.lid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={p.metal[1]} /><stop offset="0.7" stopColor={p.metal[0]} /><stop offset="1" stopColor={p.plate[1]} />
        </linearGradient>
        <linearGradient id={ids.ear} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={p.metal[0]} /><stop offset="1" stopColor={p.shell[1]} />
        </linearGradient>
        <radialGradient id={ids.glass} cx="0.4" cy="0.35" r="0.75">
          <stop offset="0" stopColor={p.glass[0]} /><stop offset="1" stopColor={p.glass[1]} />
        </radialGradient>
        <radialGradient id={ids.core} cx="0.45" cy="0.4" r="0.6">
          <stop offset="0" stopColor="#fff7e8" /><stop offset="0.35" stopColor="var(--mori-core-color)" /><stop offset="1" stopColor="var(--mori-core-color)" stopOpacity="0.25" />
        </radialGradient>
        <radialGradient id={ids.halo} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="var(--mori-core-color)" stopOpacity="0.55" /><stop offset="1" stopColor="var(--mori-core-color)" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={ids.shadow} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#000" stopOpacity="0.38" /><stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <clipPath id={ids.eyeL}><circle r="9.2" /></clipPath>
        <clipPath id={ids.eyeR}><circle r="9.2" /></clipPath>
        {detail === 'high' ? (
          <filter id={ids.glow} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="0.9" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        ) : null}
      </defs>

      <g transform={full ? undefined : 'translate(-14 -3)'}>
      {full ? <ellipse className="mori-shadow" cx="60" cy="120.5" rx="29" ry="3.4" fill={`url(#${ids.shadow})`} /> : null}

      {full ? (
        <g className="mori-feet">
          {[48, 72].map((fx) => (
            <g key={fx} transform={`translate(${fx} 0)`}>
              <path d="M-5 106.5H5L5.8 112H-5.8Z" fill={`url(#${ids.metal})`} />
              <path d="M-7.6 118.2Q-7.4 113.4-4.2 112.6Q-2.2 111.2 0 112.3Q2.2 111.2 4.2 112.6Q7.4 113.4 7.6 118.2Q0 119.6-7.6 118.2Z" fill={`url(#${ids.side})`} />
              {detail !== 'low' ? <path d="M-2.3 113.2V118.4M2.3 113.2V118.4" stroke={p.seam} strokeWidth="0.5" opacity="0.7" /> : null}
            </g>
          ))}
        </g>
      ) : null}

      <g className="mori-upper">
        {full ? (
          <g className="mori-torso">
            <path d="M36 66C29 76 28.5 96 37 106.5C43 112.5 77 112.5 83 106.5C91.5 96 91 76 84 66Z" fill={`url(#${ids.side})`} />
            <path d="M46.5 74C43.8 85 45.5 99 51.6 104.8C56 108.3 64 108.3 68.4 104.8C74.5 99 76.2 85 73.5 74C66 70.6 54 70.6 46.5 74Z" fill={`url(#${ids.plate})`} opacity="0.92" />
            {detail !== 'low' ? (
              <g fill="none" stroke={p.seam} strokeOpacity="0.45" strokeWidth="0.55">
                <path d="M48.5 80Q60 76.5 71.5 80" /><path d="M48 98Q60 102 72 98" />
                {detail === 'high' ? <path d="M38.5 92Q37.4 99 41 105M81.5 92Q82.6 99 79 105" strokeOpacity="0.6" /> : null}
              </g>
            ) : null}
            <circle className="mori-core-halo" cx="60" cy="89" r="9.5" fill={`url(#${ids.halo})`} />
            <circle cx="60" cy="89" r="5.4" fill={`url(#${ids.metal})`} />
            <circle className="mori-core" cx="60" cy="89" r="3.7" fill={`url(#${ids.core})`} />
          </g>
        ) : null}

        {full ? (
          <>
            <g transform="translate(37 71)"><g className="mori-wing mori-wing-l"><g transform="translate(-37 -71)">
              <path d="M37.5 68.5C29 72 24.2 84.5 25.6 98.5C26.1 103.6 30.2 106.6 33.8 103.2C36.3 94 38.6 83.5 41.2 75.5Z" fill={`url(#${ids.shell})`} />
              {detail !== 'low' ? <path d="M33.6 74.6Q29.6 85 30.4 97M37.6 76.4Q34.4 87 34.6 100" fill="none" stroke={p.metal[1]} strokeOpacity="0.6" strokeWidth="0.6" /> : null}
            </g></g></g>
            <g transform="translate(83 71)"><g className="mori-wing mori-wing-r"><g transform="translate(-83 -71)">
              <path d="M82.5 68.5C91 72 95.8 84.5 94.4 98.5C93.9 103.6 89.8 106.6 86.2 103.2C83.7 94 81.4 83.5 78.8 75.5Z" fill={`url(#${ids.shell})`} />
              {detail !== 'low' ? <path d="M86.4 74.6Q90.4 85 89.6 97M82.4 76.4Q85.6 87 85.4 100" fill="none" stroke={p.metal[1]} strokeOpacity="0.6" strokeWidth="0.6" /> : null}
            </g></g></g>
          </>
        ) : null}

        <g transform="translate(60 66)"><g className="mori-head"><g transform="translate(-60 -66)">
          <path d="M29.5 21.5L22.5 6.5L42 15.8Z" fill={`url(#${ids.ear})`} />
          <path d="M90.5 21.5L97.5 6.5L78 15.8Z" fill={`url(#${ids.ear})`} />
          {detail === 'high' ? <><circle cx="24.6" cy="9.6" r="0.9" fill="var(--mori-light)" opacity="0.8" /><circle cx="95.4" cy="9.6" r="0.9" fill="var(--mori-light)" opacity="0.8" /></> : null}
          <path d="M60 11.5C84 11.5 101 21 102.4 38.5C103.6 53.5 95.5 65 81 69.2C70 71.8 50 71.8 39 69.2C24.5 65 16.4 53.5 17.6 38.5C19 21 36 11.5 60 11.5Z" fill={`url(#${ids.shell})`} />
          {detail !== 'low' ? <path d="M60 11.5C84 11.5 101 21 102.4 38.5" fill="none" stroke={`url(#${ids.rim})`} strokeWidth="0.8" /> : null}
          <path d="M60 26.5C56 21 49 19.4 43 19.4C31.6 19.4 24.4 28 24.4 38.4C24.4 49.4 32.4 57 43 57C50 57 55.5 59.4 60 63.8C64.5 59.4 70 57 77 57C87.6 57 95.6 49.4 95.6 38.4C95.6 28 88.4 19.4 77 19.4C71 19.4 64 21 60 26.5Z" fill={`url(#${ids.plate})`} />
          {detail !== 'low' ? (
            <g fill="none" stroke={p.seam} strokeWidth="0.6" strokeOpacity="0.5">
              <path d="M60 26.5V44" />
              {detail === 'high' ? <path d="M20.5 50Q26 60 37 64M99.5 50Q94 60 83 64M47 14.2Q60 12.6 73 14.2" strokeOpacity="0.55" /> : null}
            </g>
          ) : null}
          <g transform="translate(28.5 27)"><g className="mori-brow mori-brow-l"><g transform="translate(-28.5 -27)">
            <path d="M27.5 27.6Q42.5 20.2 57.6 27.4L57.4 29.6Q42.5 23.4 28.6 29.6Z" fill={p.shell[2]} />
          </g></g></g>
          <g transform="translate(91.5 27)"><g className="mori-brow mori-brow-r"><g transform="translate(-91.5 -27)">
            <path d="M92.5 27.6Q77.5 20.2 62.4 27.4L62.6 29.6Q77.5 23.4 91.4 29.6Z" fill={p.shell[2]} />
          </g></g></g>
          <Eye id={ids.eyeL!} cx={43.5} side="l" detail={detail} ids={ids} p={{ lidEdge: p.seam }} />
          <Eye id={ids.eyeR!} cx={76.5} side="r" detail={detail} ids={ids} p={{ lidEdge: p.seam }} />
          <path d="M55.6 49.4H64.4L60 59.6Z" fill={`url(#${ids.metal})`} />
          <g transform="translate(60 56.8)"><g className="mori-beak"><g transform="translate(-60 -56.8)">
            <path d="M57.4 56.8H62.6L60 62.2Z" fill={p.metal[1]} />
          </g></g></g>
          {detail !== 'low' ? <path d="M57.2 50.6L60 57" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="0.6" /> : null}
        </g></g></g>
      </g>

      </g>

      {expr.indicator ? (
        <g className="mori-indicator" transform={full ? 'translate(101 20)' : 'translate(82 12)'} style={{ color: tone ? STATE_COLORS[tone] : 'var(--mori-light)' }}>
          <circle r={detail === 'low' ? 9 : 8} fill={p.glass[1]} stroke="currentColor" strokeWidth={detail === 'low' ? 1.6 : 1.1} />
          {detail === 'low' ? <circle r="3" fill="currentColor" /> : <IndicatorGlyph kind={expr.indicator} />}
        </g>
      ) : null}
    </svg>
  );
});

/** The face alone: notification avatar, compact companion and small icons (24 px and up). */
export function MoriAvatar(props: Omit<MoriProps, 'variant'>) {
  return <MoriCharacter {...props} variant="face" />;
}
