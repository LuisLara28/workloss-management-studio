import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useAppearance } from '@/features/appearance/appearance';
import { animationMode, startLife } from '../animation/controller';
import { MoriCharacter, type MoriProps } from '../character/MoriCharacter';
import type { AssistantState } from '../character/expressions';
import { useAssistant } from '../AssistantProvider';
import '../character/mori.css';

function useSystemReduced(): boolean {
  const [r, setR] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setR(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return r;
}

/**
 * The character with the user's Assistant Studio settings and its life (blinks, gaze, pause) attached.
 * `state` overrides the assistant's own state (previews); `still` turns motion off for galleries.
 */
export function LiveMori({ state, still, ...props }: Omit<MoriProps, 'skin' | 'accent' | 'animation' | 'intensity' | 'state'> & { state?: AssistantState; still?: boolean }) {
  const a = useAssistant();
  const p = a.prefs;
  const { appearance } = useAppearance();
  const reduced = useSystemReduced();
  const ref = useRef<SVGSVGElement>(null);
  const mode = still ? 'off' : animationMode({ enabled: p.animations && appearance.animations, staticMode: p.staticMode, systemReduced: reduced });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return startLife(el, { mode, blink: true, track: p.eyeTracking, pauseUnfocused: p.pauseUnfocused });
  }, [mode, p.eyeTracking, p.pauseUnfocused]);
  return (
    <MoriCharacter
      ref={ref}
      {...props}
      state={state ?? a.state}
      skin={p.skin}
      accent={p.accent}
      animation={mode}
      intensity={p.intensity}
      style={{ ...(p.headMovement ? {} : { '--mori-tilt': '0deg', '--mori-head-y': '0px' }), ...(p.wingGestures ? {} : { '--mori-wing-l': '0deg', '--mori-wing-r': '0deg' }), ...props.style } as CSSProperties}
    />
  );
}
