import { useId } from 'react';
import { useBarStyle, useChartTuning } from '@/features/appearance/appearance';

/**
 * Presentation only: Recharts supplies the signed rectangle and its fill (the series colour, or the above-target
 * colour). Only the bar treatment chosen in Settings > Appearance is drawn.
 */
export function GlobalBar(raw: { x?: number; y?: number; width?: number; height?: number; fill?: string; fillOpacity?: number; background?: { x?: number; y?: number; width?: number; height?: number } }) {
  const p = raw;
  const style = useBarStyle();
  const tuning = useChartTuning();
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const x0 = Number(p.x), y0 = Number(p.y), w0 = Number(p.width), h0 = Number(p.height);
  if (![x0, y0, w0, h0].every(Number.isFinite) || w0 === 0 || h0 === 0) return <g />;
  // Bar width (Chart Studio) narrows the mark inside its slot around the same centre; the value extent never changes.
  const share = tuning.barWidth === 'slim' ? 0.5 : tuning.barWidth === 'medium' ? 0.72 : 1;
  const ax = Math.min(x0, x0 + w0), aw = Math.abs(w0);
  const x = ax + (aw * (1 - share)) / 2, y = Math.min(y0, y0 + h0), w = aw * share, h = Math.abs(h0);
  const color = p.fill?.startsWith('url(') ? 'var(--series-1)' : p.fill ?? 'var(--series-1)';
  const radius = Math.min(tuning.barRadius, w / 2, h / 2);
  const step = Math.max(3, Math.min(9, w));
  const gradient = (
    <linearGradient id={`${id}-grad`} x1="0" y1="0" x2="0" y2="1">
      <stop stopColor={color} />
      <stop offset="1" stopColor={color} stopOpacity=".82" />
    </linearGradient>
  );
  let body;
  switch (style) {
    case 'solid':
      body = <rect className="wms-bar-solid" x={x} y={y} width={w} height={h} rx={radius} fill={color} />;
      break;
    case 'glass':
      body = (
        <>
          <defs>
            {gradient}
            <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="1" y2="0"><stop stopColor="white" stopOpacity=".13" /><stop offset=".45" stopColor="white" stopOpacity=".03" /><stop offset="1" stopColor="white" stopOpacity=".07" /></linearGradient>
          </defs>
          <rect x={x} y={y} width={w} height={h} rx={radius} fill={`url(#${id}-grad)`} stroke={color} strokeWidth=".7" />
          <rect x={x} y={y} width={w} height={h} rx={radius} fill={`url(#${id}-shine)`} />
        </>
      );
      break;
    case 'striped':
      body = (
        <>
          <defs><pattern id={`${id}-stripe`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="2" height="6" fill="white" opacity=".33" /></pattern></defs>
          <rect x={x} y={y} width={w} height={h} rx={radius} fill={color} />
          <rect x={x} y={y} width={w} height={h} rx={radius} fill={`url(#${id}-stripe)`} />
        </>
      );
      break;
    case 'segmented':
      body = h < 8 ? <rect x={x} y={y} width={w} height={h} rx={radius} fill={color} /> : (
        <>
          <defs><pattern id={`${id}-segment`} width={w} height="8" x={x} y={y} patternUnits="userSpaceOnUse"><rect width={w} height="5.5" rx="2" fill={color} /></pattern></defs>
          <rect x={x} y={y} width={w} height={h} rx={radius} fill={`url(#${id}-segment)`} />
        </>
      );
      break;
    case 'dots':
      body = h < step ? <rect x={x} y={y} width={w} height={h} fill={color} /> : (
        <>
          <defs><pattern id={`${id}-dots`} width={step} height={step} x={x} y={y} patternUnits="userSpaceOnUse"><circle cx={step / 2} cy={step / 2} r={step * 0.32} fill={color} /></pattern></defs>
          <rect x={x} y={y} width={w} height={h} fill={`url(#${id}-dots)`} />
        </>
      );
      break;
    case 'track': {
      // Progress-style: the whole scale as a pale track, the value inside it. Recharts passes the plot extent of
      // the slot as background; without it the bar is drawn alone.
      const bg = p.background;
      const hasTrack = bg && [bg.y, bg.height].every((v) => Number.isFinite(Number(v)));
      const r = Math.min(w / 2, Math.max(radius, w / 2));
      body = (
        <>
          {hasTrack ? <rect className="wms-bar-track" x={x} y={Number(bg.y)} width={w} height={Number(bg.height)} rx={r} fill={color} opacity=".14" /> : null}
          <rect x={x} y={y} width={w} height={h} rx={Math.min(r, h / 2)} fill={color} />
        </>
      );
      break;
    }
    case 'lollipop':
      body = (
        <>
          <line x1={x + w / 2} x2={x + w / 2} y1={y} y2={y + h} stroke={color} strokeWidth={Math.min(3, w)} strokeLinecap="round" />
          <circle cx={x + w / 2} cy={h0 < 0 ? y + h : y} r={Math.min(w / 2, h / 2, 4)} fill={color} />
        </>
      );
      break;
    default:
      body = (
        <>
          <defs>{gradient}</defs>
          <rect x={x} y={y} width={w} height={h} rx={radius} fill={`url(#${id}-grad)`} />
        </>
      );
  }
  return <g className="wms-global-bar" opacity={(p.fillOpacity ?? 1) * tuning.barOpacity}>{body}</g>;
}
