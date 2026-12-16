import { memo, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { cn } from '@/utils/cn';
import { onPauseChange, subscribe } from './clock';
import { loadMedia } from './media-store';
import { onThemeChange, readPalette, tunePalette, type MotionPalette } from './palette';
import type { BackgroundStyle, MediaRef, MotionPrefs } from './prefs';
import { isCanvasBackground, RENDERERS, type CanvasBackground, type SceneOptions } from './renderers';
import { ObsidianGpu, type GpuScene } from './ObsidianGpu';
import { isPaperBackground, type PaperBackground as PaperKind } from './paper-model';
const PaperBackground=lazy(()=>import('./PaperBackground'));

export interface AnimatedBackgroundProps {
  prefs: MotionPrefs;
  /** Animations allowed (Appearance switch and system reduced-motion). */
  motionAllowed: boolean;
  lowPower: boolean;
  /** Draws another style than prefs.background (live previews). */
  styleOverride?: BackgroundStyle;
  /** Small preview: lower frame rate, blur scaled down, no adaptive quality. */
  preview?: boolean;
  className?: string;
  onMediaStatus?: (message:string)=>void;
  onRendererStatus?: (message:string)=>void;
}

/**
 * Background layer of the motion system. It never re-renders with data: drawing happens on a canvas (or CSS layers,
 * or a video) driven by the shared clock, which stops when the window is hidden or out of focus. With animations off
 * or reduced motion requested it shows a still frame of the same background.
 */
export const AnimatedBackground = memo(function AnimatedBackground({ prefs, motionAllowed, lowPower, styleOverride, preview, className, onMediaStatus, onRendererStatus }: AnimatedBackgroundProps) {
  const style = styleOverride ?? prefs.background;
  const running = motionAllowed && prefs.animate;
  // Stable objects per value, so renderers only repaint when a parameter actually changes.
  const gpu = useMemo<GpuScene>(() => ({ cameraSpeed: prefs.cameraSpeed, cameraHeight: prefs.cameraHeight, sceneScale: prefs.sceneScale, lightAngle: prefs.lightAngle, ambient: prefs.ambient, reflection: prefs.reflection, atmosphere: prefs.atmosphere, accentInfluence: prefs.accentInfluence }),
    [prefs.cameraSpeed, prefs.cameraHeight, prefs.sceneScale, prefs.lightAngle, prefs.ambient, prefs.reflection, prefs.atmosphere, prefs.accentInfluence]);
  const scene = useMemo<SceneOptions>(() => ({ sceneScale: prefs.sceneScale, lightAngle: prefs.lightAngle, reflection: prefs.reflection, atmosphere: prefs.atmosphere, particleDensity: prefs.particleDensity, depthOfField: prefs.depthOfField }),
    [prefs.sceneScale, prefs.lightAngle, prefs.reflection, prefs.atmosphere, prefs.particleDensity, prefs.depthOfField]);
  if (style === 'static') return null;
  const layerStyle: CSSProperties = {
    opacity: prefs.opacity,
    filter: !lowPower && prefs.blur > 0 ? `blur(${preview ? Math.max(1, prefs.blur * 0.25) : prefs.blur}px)` : undefined,
    ['--motion-speed' as string]: String(prefs.speed),
    ['--motion-intensity' as string]: String(prefs.intensity),
    ['--motion-light' as string]: `${prefs.lightAngle}deg`,
    ['--motion-reflection' as string]: String(prefs.reflection),
  };
  return (
    <div className={cn('wms-motion-layer', className)} aria-hidden data-motion-bg={style} data-accent-mix={prefs.accentInfluence < 0.45 ? 'low' : prefs.accentInfluence > 0.55 ? 'high' : undefined}
      style={{ ...(style === 'custom' ? { ['--custom-veil' as string]: prefs.mediaVeil } : {}), ['--motion-vignette' as string]: String(prefs.vignette) }}>
      <div className="wms-motion-paint" style={layerStyle}>
        {isPaperBackground(style) ? (
          <PaperLayer key={style} kind={style} prefs={prefs} running={running} low={lowPower} preview={Boolean(preview)} onStatus={onRendererStatus}/>
        ) : style==='obsidian-flow'||style==='industrial-landscape' ? (
          <ObsidianLayer key={style+(lowPower?'low':'gpu')} scene={style} running={running} speed={prefs.speed} intensity={prefs.intensity} params={gpu} options={scene} low={lowPower} preview={Boolean(preview)} onStatus={onRendererStatus}/>
        ) : isCanvasBackground(style) ? (
          <CanvasLayer key={style} name={style} running={running} speed={prefs.speed} intensity={prefs.intensity} scene={scene} accent={prefs.accentInfluence} low={lowPower} preview={Boolean(preview)} />
        ) : style === 'liquid-glass' ? (
          <LiquidGlass running={running} />
        ) : style === 'custom' ? (
          <CustomMedia media={prefs.customMedia} running={running&&!preview} prefs={prefs} onStatus={onMediaStatus} />
        ) : null}
      </div>
      {prefs.vignette > 0 ? <div className="wms-motion-vignette" /> : null}
    </div>
  );
});

function PaperLayer({kind,prefs,running,low,preview,onStatus}:{kind:PaperKind;prefs:MotionPrefs;running:boolean;low:boolean;preview:boolean;onStatus?:(message:string)=>void}){
  const [failed,setFailed]=useState(false);
  const fail=useCallback(()=>setFailed(true),[]);
  useEffect(()=>{onStatus?.(failed?'Paper Shaders unavailable — theme surface fallback':low?'Paper Shaders · low-power still frame':'Paper Shaders · WebGL2 (visual verification required)');},[failed,low,onStatus]);
  // Do not create four additional GPU contexts for gallery thumbnails.
  if(preview||failed)return <div className="wms-paper-thumbnail" data-paper-kind={kind}/>;
  return <Suspense fallback={<div className="wms-paper-thumbnail" data-paper-kind={kind}/>}><PaperBackground kind={kind} prefs={prefs} running={running} low={low} onFailure={fail}/></Suspense>;
}

function ObsidianLayer({scene,running,speed,intensity,params,options,low,preview,onStatus}:{scene:'obsidian-flow'|'industrial-landscape';running:boolean;speed:number;intensity:number;params:GpuScene;options:SceneOptions;low:boolean;preview:boolean;onStatus?:(message:string)=>void}){
  const [failure,setFailure]=useState<string|null>(null);
  const [ready,setReady]=useState(false);
  const [paused,setPaused]=useState(false);
  useEffect(()=>onPauseChange(setPaused),[]);
  const playback=preview?'Still thumbnail':!running?'Animation disabled':paused?'Paused: window not in focus':'Animation active';
  const message=low?'Canvas 2D — low-performance mode':failure?'Canvas 2D — '+failure:ready?'WebGL — shader rendered successfully · '+playback:'WebGL — initializing';
  useEffect(()=>{onStatus?.(message);},[message,onStatus]);
  if(low||failure)return <CanvasLayer name={scene} running={running} speed={speed} intensity={intensity} scene={options} accent={params.accentInfluence} low={true} preview={preview}/>;
  return <ObsidianGpu scene={scene} running={running} speed={speed} intensity={intensity} params={params} preview={preview} onUnavailable={setFailure} onReady={()=>setReady(true)}/>;
}

function CanvasLayer({ name, running, speed, intensity, scene, accent, low, preview }: { name: CanvasBackground; running: boolean; speed: number; intensity: number; scene: SceneOptions; accent: number; low: boolean; preview: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useMemo(() => RENDERERS[name](), [name]);
  const live = useRef({ speed, intensity, low, scene, accent });
  live.current = { speed, intensity, low, scene, accent };

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d', { alpha: false });
    if (!el || !ctx) return;
    let palette: MotionPalette = readPalette();
    // A seed so a still frame is never the trivial starting position.
    let t = 41;
    let last: number | null = null;
    let quality = preview ? 1 : renderer.scale(live.current.low);
    let cost = 0;
    let frames = 0;

    const size = () => {
      const r = el.parentElement?.getBoundingClientRect();
      if (!r || !r.width || !r.height) return false;
      const w = Math.max(16, Math.round(r.width * quality));
      const h = Math.max(16, Math.round(r.height * quality));
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      return true;
    };
    const paint = () => {
      if (!size()) return;
      const start = performance.now();
      renderer.draw(ctx, el.width, el.height, t, tunePalette(palette, live.current.accent), { intensity: live.current.intensity, low: live.current.low, scene: live.current.scene });
      if (preview || !running) return;
      // Adaptive quality: a background that costs too much per frame lowers its own resolution.
      cost += performance.now() - start;
      if (++frames === 30) {
        if (cost / frames > 7 && quality > 0.14) {
          quality = Math.max(0.12, quality * 0.7);
          size();
        }
        cost = 0;
        frames = 0;
      }
    };

    paint();
    const ro = new ResizeObserver(() => paint());
    if (el.parentElement) ro.observe(el.parentElement);
    const offTheme = onThemeChange(() => {
      palette = readPalette();
      paint();
    });
    let unsubscribe = () => {};
    if (running && !preview) {
      const fps = Math.max(6, renderer.fps(live.current.low) * (preview ? 0.6 : 1));
      unsubscribe = subscribe(fps, (seconds) => {
        if (last !== null) t += Math.min(0.25, seconds - last) * live.current.speed;
        last = seconds;
        paint();
      });
    }
    return () => {
      unsubscribe();
      offTheme();
      ro.disconnect();
    };
  }, [renderer, running, preview, low]);

  // Still frames follow intensity and low-power changes at once.
  useEffect(() => {
    if (running && !preview) return;
    const el = canvas.current;
    const ctx = el?.getContext('2d', { alpha: false });
    if (el && ctx && el.width > 0) renderer.draw(ctx, el.width, el.height, 41, tunePalette(readPalette(), accent), { intensity, low, scene });
  }, [intensity, low, running, renderer, preview, scene, accent]);

  return <canvas ref={canvas} className="wms-motion-canvas" data-renderer="canvas2d" />;
}

/** Liquid Glass: blurred color bodies and one slow reflection, moved only with GPU transforms (CSS). */
function LiquidGlass({ running }: { running: boolean }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => onPauseChange(setPaused), []);
  return (
    <div className="wms-liquid" data-running={running && !paused ? 'on' : 'off'}>
      <span className="wms-liquid-body wms-liquid-a" />
      <span className="wms-liquid-body wms-liquid-b" />
      <span className="wms-liquid-body wms-liquid-c" />
      <span className="wms-liquid-pane wms-liquid-pane-a" />
      <span className="wms-liquid-pane wms-liquid-pane-b" />
      <span className="wms-liquid-caustic" />
      <span className="wms-liquid-sheen" />
    </div>
  );
}

function CustomMedia({media,running,prefs,onStatus}:{media:MediaRef|null;running:boolean;prefs:MotionPrefs;onStatus?: (message:string)=>void}){
  const [url,setUrl]=useState<{id:string;value:string}|null>(null);
  const video=useRef<HTMLVideoElement>(null);
  const id=media?.id;
  const status=useRef(onStatus);status.current=onStatus;
  useEffect(()=>{
    if(!id)return;
    let alive=true,objectUrl:string|null=null;
    status.current?.('Loading local media…');
    void loadMedia(id).then(blob=>{
      if(!alive)return;
      if(!blob){status.current?.('Media missing from local storage. Import it again.');return;}
      objectUrl=URL.createObjectURL(blob);setUrl({id,value:objectUrl});
    }).catch(e=>{if(alive)status.current?.('Could not load local media: '+String(e));});
    return()=>{alive=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[id]);
  const src=url?.id===id?url?.value:undefined;
  useEffect(()=>{
    const v=video.current;if(!v||!src)return;
    const start=()=>Math.min(prefs.mediaStart,Math.max(0,v.duration-.1));
    const end=()=>prefs.mediaEnd!==null&&prefs.mediaEnd>start()?Math.min(prefs.mediaEnd,v.duration):v.duration;
    const seek=()=>{if(Number.isFinite(v.duration)){try{v.currentTime=start();}catch{/* metadata not seekable yet */}}};
    const onTime=()=>{if(Number.isFinite(v.duration)&&v.currentTime>=end()-.04&&running){seek();}};
    const onEnded=()=>{seek();if(running&&!document.hidden&&document.hasFocus())void v.play().catch(e=>status.current?.('Playback blocked: '+String(e)));};
    const sync=(paused:boolean)=>{
      v.playbackRate=prefs.speed;
      if(running&&!paused)void v.play().then(()=>status.current?.('Video playing')).catch(e=>{if(e.name!=='AbortError')status.current?.('Playback blocked: '+String(e));});
      else{v.pause();status.current?.('Video paused (motion settings or window focus)');}
    };
    const ready=()=>{seek();sync(document.hidden||!document.hasFocus());};
    v.addEventListener('loadedmetadata',ready);v.addEventListener('timeupdate',onTime);v.addEventListener('ended',onEnded);
    if(v.readyState>=1)seek();
    const off=onPauseChange(sync);
    return()=>{off();v.removeEventListener('loadedmetadata',ready);v.removeEventListener('timeupdate',onTime);v.removeEventListener('ended',onEnded);v.pause();};
  },[src,running,prefs.speed,prefs.mediaStart,prefs.mediaEnd]);
  if(!media||!src)return null;
  const style:CSSProperties={objectFit:prefs.mediaFit,objectPosition:`${prefs.mediaX}% ${prefs.mediaY}%`,filter:`brightness(${prefs.mediaBrightness}) contrast(${prefs.mediaContrast}) saturate(${prefs.mediaSaturation})`};
  const error=()=>status.current?.('Media failed to decode. Import a compatible MP4 H.264, WebM or image.');
  return media.kind==='video'?<video ref={video} className="wms-motion-media" src={src} style={style} muted playsInline preload="auto" disablePictureInPicture onError={error}/>:<img className="wms-motion-media" src={src} style={style} alt="" draggable={false} onLoad={()=>status.current?.('Image loaded')} onError={error}/>;
}
