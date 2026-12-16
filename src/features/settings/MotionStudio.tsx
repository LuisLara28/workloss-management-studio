import { ImagePlus, RotateCcw, Trash2, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { useAppearance } from '@/features/appearance/appearance';
import { THEME_IDENTITIES } from '@/features/appearance/theme-identities';
import { AnimatedBackground } from '@/features/motion/AnimatedBackground';
import { contrastLevel, estimateContrast, improveContrast, needsFix } from '@/features/motion/contrast';
import { isPaperBackground } from '@/features/motion/paper-model';
import { deleteMedia, MAX_MEDIA_BYTES, MEDIA_ACCEPT, saveMedia, listMedia, registerLegacyMedia } from '@/features/motion/media-store';
import { onThemeChange, readPalette, type MotionPalette } from '@/features/motion/palette';
import { BACKGROUND_INFO, BACKGROUNDS, DEFAULT_MOTION, SCENE_PARAMS, SCENE_PARAM_INFO, SUGGESTED, useMotion, type BackgroundStyle, type MotionStore, type MediaRef } from '@/features/motion/prefs';
import { BackgroundPresets } from './BackgroundPresets';
import { useToast } from '@/features/notifications/toast';
import { cn } from '@/utils/cn';

/** Live theme colors for the contrast check; follows style, light/dark and accent changes. */
function useLivePalette(): MotionPalette {
  const [palette, setPalette] = useState(readPalette);
  useEffect(() => onThemeChange(() => setPalette(readPalette())), []);
  return palette;
}

function referencedMedia(store:MotionStore):MediaRef[]{
  return [...new Map([store.all,...Object.values(store.themes)].flatMap(p=>p?.customMedia?[[p.customMedia.id,p.customMedia] as const]:[])).values()];
}
function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-45', checked ? 'bg-accent' : 'bg-line-strong')}
    >
      <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-surface shadow transition-[left]', checked ? 'left-[18px]' : 'left-0.5')} />
    </button>
  );
}

function Control({ label, hint, value, children }: { label: string; hint?: string; value?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs font-medium">{label}</span>
        {value !== undefined ? <span className="text-2xs tabular text-ink-2">{value}</span> : null}
      </div>
      <div className="mt-1.5 flex items-center gap-3">{children}</div>
      {hint ? <p className="mt-1 text-2xs text-ink-3">{hint}</p> : null}
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange, disabled }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; disabled?: boolean }) {
  return (
    <input
      type="range"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full accent-[var(--ink)] disabled:opacity-40"
    />
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

function ContrastRow({ label, ratio }: { label: string; ratio: number }) {
  const level = contrastLevel(ratio);
  return (
    <li className="flex items-center justify-between gap-3">
      <span className="text-ink-2">{label}</span>
      <span className="flex items-center gap-1.5 tabular">
        <span className={cn('h-1.5 w-1.5 rounded-full', level === 'good' ? 'bg-good' : level === 'fair' ? 'bg-warn' : 'bg-bad')} aria-hidden />
        {ratio.toFixed(1)}:1 <span className="text-ink-3">{level === 'good' ? 'Meets AA' : level === 'fair' ? 'Large text only' : 'Too low'}</span>
      </span>
    </li>
  );
}

/** Sample bars for the preview (illustrative values, no plant data). */
const SAMPLE_BARS = [38, 52, 44, 70, 58, 82, 49, 64];

/**
 * Appearance Studio: background style with live previews, motion and glass settings, custom media, contrast check.
 * Everything here is presentation: no calculation, filter or report reads these settings.
 */
export function MotionStudio() {
  const m = useMotion();
  const { appearance } = useAppearance();
  const toast = useToast();
  const palette = useLivePalette();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [library,setLibrary]=useState<MediaRef[]>([]);
  const [libraryError,setLibraryError]=useState('');
  const [mediaStatus,setMediaStatus]=useState('');
  const [rendererStatus,setRendererStatus]=useState('');
  const [rendererAttempt,setRendererAttempt]=useState(0);
  const current=useRef(m);current.current=m;
  const refreshLibrary=async()=>{try{setLibrary(await listMedia());setLibraryError('');}catch(e){setLibraryError(String(e));}};
  useEffect(()=>{let alive=true;void (async()=>{try{for(const ref of referencedMedia(current.current.store))await registerLegacyMedia(ref);const items=await listMedia();if(alive){setLibrary(items);setLibraryError('');}}catch(e){if(alive)setLibraryError(String(e));}})();return()=>{alive=false;};},[m.store.all.customMedia?.id,m.style,m.prefs.customMedia?.id]);
  const chooseMedia=(ref:MediaRef)=>{setMediaStatus('Loading local media…');current.current.update({customMedia:ref,background:'custom',mediaStart:0,mediaEnd:null});};
  const p = m.prefs;
  const theme = THEME_IDENTITIES[m.style].title;
  const suggested = SUGGESTED[m.style];
  const estimate = useMemo(() => estimateContrast(palette, p), [palette, p]);
  const glassOn = p.glass && p.background !== 'static';
  const paused = !appearance.animations
    ? 'Paused: Animations are off below. The background shows a still frame.'
    : !m.motionAllowed
      ? 'Paused: Windows asks apps to reduce motion. The background shows a still frame.'
      : !p.animate
        ? 'Still frame: background animation is off.'
        : null;

  const pick = (b: BackgroundStyle) => {
    if (b === 'custom' && !p.customMedia) return file.current?.click();
    m.update({ background: b });
  };

  const importFile = async (f: File | undefined) => {
    if (!f || busy) return;
    const scope=m.store.shared?'all':m.style;
    setBusy(true);
    try {
      const ref = await saveMedia(f);
      const active=current.current;
      if((active.store.shared?'all':active.style)===scope)chooseMedia(ref);
      await refreshLibrary();
      toast.success('Media verified and saved', `${ref.name} is in your local library.`);
    } catch (e) {
      toast.error('Background not imported', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };

  const removeFile=()=>{m.update({customMedia:null,background:p.background==='custom'?'static':p.background});setMediaStatus('');};
  const resetCurrent=()=>{m.resetCurrent();setMediaStatus('');};
  const resetAll=()=>{m.resetAll();setMediaStatus('');toast.success('Motion settings reset','Media library retained.');};
  const removeLibrary=async(ref:MediaRef)=>{
    if(referencedMedia(current.current.store).some(r=>r.id===ref.id)){toast.error('Media in use','Detach it from every theme before deleting.');return;}
    try{await deleteMedia(ref.id);await refreshLibrary();}catch(e){toast.error('Could not delete media',String(e));}
  };

  return (
    <div className="w-full max-w-4xl space-y-4 rounded-[20px] border border-line bg-surface-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Settings apply to"
          value={m.store.shared ? 'all' : 'theme'}
          onChange={(v) => m.setShared(v === 'all')}
          options={[
            { value: 'theme', label: `This theme: ${theme}` },
            { value: 'all', label: 'All themes' },
          ]}
        />
        <div className="flex items-center gap-2">
          <span className="text-2xs text-ink-3">Show on</span>
          <Segmented
            label="Show the background on"
            value={m.store.pages}
            onChange={m.setPages}
            options={[
              { value: 'all', label: 'All pages' },
              { value: 'overview', label: 'Overview only' },
            ]}
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-2xs text-ink-3">Low-performance mode</span>
          <Segmented
            label="Low-performance mode"
            value={m.store.lowPower}
            onChange={m.setLowPower}
            options={[
              { value: 'auto', label: m.store.lowPower === 'auto' ? `Auto (${m.lowPower ? 'on' : 'off'})` : 'Auto' },
              { value: 'on', label: 'On' },
              { value: 'off', label: 'Off' },
            ]}
          />
        </div>
      </div>

      {/* Large preview: the selected background behind sample cards, with the glass and glow settings applied. */}
      <div className="relative h-60 overflow-hidden rounded-xl border border-line bg-canvas" role="img" aria-label={`Preview of the ${BACKGROUND_INFO[p.background].label} background with sample cards`}>
        <AnimatedBackground key={rendererAttempt} prefs={p} motionAllowed={m.motionAllowed} lowPower={m.lowPower} onMediaStatus={setMediaStatus} onRendererStatus={setRendererStatus}/>
        <div className="wms-motion-scope relative flex h-full flex-col gap-3 p-4" data-motion-glass={glassOn ? 'on' : 'off'}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-semibold tracking-tight text-ink">Overview</span>
            <span className="text-2xs text-ink-2">Sample values</span>
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] grid-rows-1 gap-3">
            <section className="wms-card wms-metric-tile wms-kpi-selected flex min-h-0 flex-col justify-between rounded-xl border border-line bg-surface p-3" style={{ ['--metric-accent' as string]: 'var(--viz-workloss)' }}>
              <span className="text-2xs text-ink-3">Net Workloss</span>
              <span className="text-2xl font-semibold tracking-tight tabular text-ink">$48.2k</span>
              <span className="text-2xs text-ink-3">28 days, sample</span>
            </section>
            <section className="wms-card flex min-h-0 min-w-0 flex-col rounded-xl border border-line bg-surface p-3">
              <span className="text-2xs text-ink-3">Daily rate, sample</span>
              <svg viewBox="0 0 160 60" preserveAspectRatio="none" className="mt-2 h-full min-h-0 w-full flex-1" aria-hidden>
                <line x1="0" x2="160" y1="22" y2="22" stroke="var(--target)" strokeDasharray="4 3" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                {SAMPLE_BARS.map((v, i) => (
                  <rect key={i} x={i * 20 + 4} width={12} y={60 - v * 0.7} height={v * 0.7} rx={2} fill={v > 55 ? 'var(--chart-over)' : 'var(--series-1)'} />
                ))}
              </svg>
            </section>
          </div>
        </div>
      </div>

      <div role="radiogroup" aria-label="Background style" className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-5">
        {BACKGROUNDS.map((b) => {
          const selected = p.background === b;
          const empty = b === 'custom' && !p.customMedia;
          return (
            <button
              key={b}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => pick(b)}
              title={BACKGROUND_INFO[b].text}
              aria-label={b === suggested ? `${BACKGROUND_INFO[b].label}, suggested for this theme` : BACKGROUND_INFO[b].label}
              className={cn('group rounded-lg border p-1.5 text-left transition-colors', selected ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-line-strong')}
            >
              <span className="relative block aspect-[16/10] overflow-hidden rounded-md border border-line bg-canvas">
                {b==='custom'?(!empty&&<span className="absolute inset-0 grid place-items-center text-2xs text-ink-2">{p.customMedia?.kind==='video'?'Saved video':'Saved image'}</span>):<AnimatedBackground prefs={{...p,blur:0,opacity:1}} styleOverride={b} preview motionAllowed={false} lowPower={m.lowPower} />}
                {b === 'static' ? <span className="absolute inset-0 flex items-center justify-center text-2xs text-ink-3">Theme</span> : null}
                {empty ? (
                  <span className="absolute inset-1 flex flex-col items-center justify-center gap-1 rounded border border-dashed border-line-strong text-2xs text-ink-3">
                    <ImagePlus size={14} aria-hidden /> Import
                  </span>
                ) : null}
              </span>
              <span className="mt-1.5 block truncate text-2xs font-medium">{BACKGROUND_INFO[b].label}</span>
              <span className="block h-3.5 text-[10px] text-ink-3">{b === suggested ? 'Suggested for this theme' : ''}</span>
            </button>
          );
        })}
      </div>
      <p className="-mt-1 text-2xs text-ink-3">{BACKGROUND_INFO[p.background].text}.{(p.background==='obsidian-flow'||p.background==='industrial-landscape')&&m.lowPower?' Low-performance mode is active; showing the Canvas fallback. Turn it off to try the GPU renderer.':''}{paused ? ` ${paused}` : ''}</p>

      {(isPaperBackground(p.background)||p.background==='obsidian-flow'||p.background==='industrial-landscape')&&<div className="rounded-lg border border-line bg-surface p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">Graphics renderer · live preview</span>
          <Button size="sm" onClick={()=>{setRendererStatus('WebGL — initializing');setRendererAttempt(v=>v+1);}}>Retry renderer</Button>
        </div>
        <p role="status" className="mt-2 break-words whitespace-pre-wrap text-ink-2">{rendererStatus||'Initializing renderer…'}</p>
        <p className="mt-1 text-2xs text-ink-3">WebGL effects require compatible graphics hardware. Paper gallery tiles are static color swatches, not shader captures. Select a background for its actual preview. Low-performance mode pauses Paper effects. If the renderer is unavailable, choose another background or retry the preview.</p>
      </div>}
      <div className="grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2">
        <Control label="Animate background" hint="Stops while the window is minimized or not in focus.">
          <Switch label="Animate background" checked={p.animate} onChange={(v) => m.update({ animate: v })} />
          <span className="text-xs text-ink-2">{p.animate ? 'On' : 'Still frame'}</span>
        </Control>
        <Control label="Speed" value={`${p.speed.toFixed(2)}×`}>
          <Slider label="Speed" value={p.speed} min={0.25} max={2} step={0.05} onChange={(v) => m.update({ speed: v })} disabled={!p.animate} />
        </Control>
        <Control label="Intensity" value={pct(p.intensity)}>
          <Slider label="Intensity" value={p.intensity} min={0} max={1} step={0.05} onChange={(v) => m.update({ intensity: v })} />
        </Control>
        <Control label="Background opacity" value={pct(p.opacity)}>
          <Slider label="Background opacity" value={p.opacity} min={0} max={1} step={0.05} onChange={(v) => m.update({ opacity: v })} />
        </Control>
        <Control label="Background blur" value={m.lowPower ? 'Off in low-performance mode' : `${p.blur} px`}>
          <Slider label="Background blur" value={p.blur} min={0} max={40} step={1} onChange={(v) => m.update({ blur: v })} disabled={m.lowPower} />
        </Control>
        <Control label="Glass cards" hint={p.background === 'static' ? 'Needs a background other than Static.' : 'Cards let the background show through, with a soft blur.'}>
          <Switch label="Glass cards" checked={p.glass} onChange={(v) => m.update({ glass: v })} />
          <span className="text-xs text-ink-2">{p.glass ? 'On' : 'Off'}</span>
        </Control>
        <Control label="Card opacity" value={pct(p.cardOpacity)} hint={p.glass ? undefined : 'Used when glass cards are on.'}>
          <Slider label="Card opacity" value={p.cardOpacity} min={0.55} max={1} step={0.01} onChange={(v) => m.update({ cardOpacity: v })} disabled={!p.glass} />
        </Control>
        <Control label="Border glow" value={pct(p.glow)} hint="Edge light on hover and on the selected KPI card.">
          <Slider label="Border glow" value={p.glow} min={0} max={1} step={0.05} onChange={(v) => m.update({ glow: v })} />
        </Control>
      </div>

      {SCENE_PARAMS[p.background].length > 0 && (
        <div className="border-t border-line pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-xs font-medium">Scene · {BACKGROUND_INFO[p.background].label}</h4>
            <Button size="sm" variant="ghost" onClick={() => m.update(Object.fromEntries(SCENE_PARAMS[p.background].map((k) => [k, DEFAULT_MOTION[k]])))}>Reset scene</Button>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2">
            {SCENE_PARAMS[p.background].map((k) => {
              const info = SCENE_PARAM_INFO[k];
              const cameraOff = k === 'cameraSpeed' && !p.animate;
              return (
                <Control key={k} label={info.label} value={info.format(p[k])} hint={cameraOff ? 'Used when the background is animated.' : undefined}>
                  <Slider label={info.label} value={p[k]} min={info.min} max={info.max} step={info.step} onChange={(v) => m.update({ [k]: v })} disabled={cameraOff} />
                </Control>
              );
            })}
          </div>
        </div>
      )}

      <BackgroundPresets />

      <div className="grid grid-cols-1 gap-4 border-t border-line pt-4 md:grid-cols-2">
        <div className="min-w-0">
          <h4 className="text-xs font-medium">Custom background</h4>
          <p className="mt-0.5 text-2xs text-ink-3">MP4 or WebM video, or a PNG, JPEG or WebP image, up to {MAX_MEDIA_BYTES / 1024 / 1024} MB. Kept on this computer; nothing is uploaded. Videos play muted.</p>
          <input ref={file} type="file" className="hidden" accept={MEDIA_ACCEPT} onChange={(e) => void importFile(e.target.files?.[0])} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => file.current?.click()} disabled={busy}>
              <ImagePlus size={12} /> {busy ? 'Importing…' : 'Import file'}
            </Button>
            {p.customMedia ? (
              <>
                <span className="min-w-0 truncate text-2xs text-ink-2" title={p.customMedia.name}>
                  {p.customMedia.name} ({(p.customMedia.size / 1024 / 1024).toFixed(1)} MB)
                </span>
                <Button size="sm" variant="ghost" onClick={() => void removeFile()}>
                  <Trash2 size={12} /> Detach
                </Button>
              </>
            ) : null}
          </div>
          {p.background==='custom'&&p.customMedia&&<p role="status" className="mt-2 text-xs text-ink-2">{mediaStatus}</p>}
          <div className="mt-3 rounded-lg border border-dashed border-line p-3 text-xs text-ink-2" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void importFile(e.dataTransfer.files[0]);}}>Drop a video or image here to import.</div>
          <h4 className="mt-3 text-xs font-medium">Local media library · {library.length}</h4>
          {libraryError&&<p role="alert" className="text-xs text-bad-ink">{libraryError}</p>}
          <div className="mt-2 max-h-56 space-y-1 overflow-auto">{library.map(ref=><div key={ref.id} className="flex items-center gap-2 rounded-lg border border-line p-2"><div className="min-w-0 flex-1"><p className="truncate text-xs" title={ref.name}>{ref.name}</p><p className="text-2xs text-ink-3">{(ref.size/1024/1024).toFixed(1)} MB{ref.width&&ref.height?` · ${ref.width} × ${ref.height}`:''}{ref.duration?` · ${ref.duration.toFixed(1)} s`:''}</p></div><Button size="sm" disabled={busy} onClick={()=>chooseMedia(ref)}>{p.customMedia?.id===ref.id?'Selected':'Use'}</Button><Button size="icon" variant="ghost" aria-label={'Delete '+ref.name} disabled={busy||referencedMedia(m.store).some(r=>r.id===ref.id)} onClick={()=>void removeLibrary(ref)}><Trash2 size={12}/></Button></div>)}</div>
          {p.customMedia&&<div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Control label="Media fit"><Segmented label="Media fit" value={p.mediaFit} onChange={v=>m.update({mediaFit:v})} options={[{value:'cover',label:'Cover'},{value:'contain',label:'Contain'},{value:'fill',label:'Fill'}]}/></Control>
            {([['mediaX','Horizontal position',0,100,1],['mediaY','Vertical position',0,100,1],['mediaVeil','Theme veil',0,.9,.05],['mediaBrightness','Brightness',.5,1.5,.05],['mediaContrast','Contrast',.5,1.5,.05],['mediaSaturation','Saturation',0,2,.05]] as const).map(([key,label,min,max,step])=><Control key={key} label={label} value={p[key].toFixed(2)}><Slider label={label} value={p[key]} min={min} max={max} step={step} onChange={v=>m.update({[key]:v})}/></Control>)}
            {p.customMedia.kind==='video'&&p.customMedia.duration&&<><Control label="Loop start / still frame" value={p.mediaStart.toFixed(1)+' s'}><Slider label="Loop start" value={p.mediaStart} min={0} max={Math.max(0,p.customMedia.duration-.1)} step={.1} onChange={v=>m.update({mediaStart:v,mediaEnd:p.mediaEnd!==null&&p.mediaEnd<=v?null:p.mediaEnd})}/></Control><Control label="Loop end" value={p.mediaEnd===null?'Full duration':p.mediaEnd.toFixed(1)+' s'}><Slider label="Loop end" value={p.mediaEnd??p.customMedia.duration} min={Math.min(p.mediaStart+.1,p.customMedia.duration)} max={p.customMedia.duration} step={.1} onChange={v=>m.update({mediaEnd:v})}/><Button size="sm" variant="ghost" onClick={()=>m.update({mediaEnd:null})}>Full</Button></Control></>}
          </div>}
        </div>
        <div className="min-w-0">
          <h4 className="text-xs font-medium">Text contrast</h4>
          {estimate ? (
            <>
              <ul className="mt-1.5 space-y-1 text-2xs">
                <ContrastRow label="Text on the background" ratio={estimate.page} />
                <ContrastRow label="Text on cards" ratio={estimate.card} />
                <ContrastRow label="Secondary text on cards" ratio={estimate.cardMuted} />
              </ul>
              <p className="mt-1 text-[10px] text-ink-3">Estimated for Motion Studio surfaces only; explicit Material Studio overrides can change contrast. Check the actual preview.</p>
              {needsFix(estimate) ? (
                <Button size="sm" className="mt-2" onClick={() => m.update(improveContrast(palette, p))}>
                  <Wand2 size={12} /> Improve contrast
                </Button>
              ) : null}
            </>
          ) : (
            <p className="mt-1 text-2xs text-ink-3">Not estimated for this background. Adjust background opacity and Material Studio surface opacity for readable text.</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <p className="text-2xs text-ink-3">
          Shown on {m.store.pages === 'all' ? 'every page' : 'the Overview only'}. Printed reports and PDF exports never include backgrounds or effects.
        </p>
        <div className="flex flex-wrap gap-2">
          {p.background !== suggested ? (
            <Button size="sm" variant="ghost" onClick={() => pick(suggested)}>
              Use suggested: {BACKGROUND_INFO[suggested].label}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => void resetCurrent()}>
            <RotateCcw size={12} /> {m.store.shared ? 'Reset shared settings' : 'Reset this theme'}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void resetAll()}>
            Reset all motion settings
          </Button>
        </div>
      </div>
    </div>
  );
}
