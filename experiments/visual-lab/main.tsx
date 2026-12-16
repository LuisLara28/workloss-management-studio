import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { MeshGradient, Warp, GrainGradient, GodRays } from '@paper-design/shaders-react';
import { aurora } from '../../src/features/motion/renderers';
import { onPauseChange, subscribe } from '../../src/features/motion/clock';
import type { MotionPalette, RGB } from '../../src/features/motion/palette';
import { REACT_BITS_EFFECTS, ReactBitsEffect, isReactBits, reactBitsInstalled } from './react-bits';
import './style.css';

const EFFECTS = [
  {id:'mesh',name:'Mesh Gradient',hint:'Fluid, continuous gradients',url:'https://shaders.paper.design/mesh-gradient'},
  {id:'warp',name:'Warp',hint:'Organic folded ribbons',url:'https://shaders.paper.design/warp'},
  {id:'grain',name:'Grain Gradient',hint:'Textured luminous waves',url:'https://shaders.paper.design/grain-gradient'},
  {id:'rays',name:'God Rays',hint:'Atmospheric light beams',url:'https://shaders.paper.design/god-rays'},
  ...REACT_BITS_EFFECTS,
  {id:'legacy',name:'Current Aurora',hint:'Omikora Canvas baseline',url:null},
] as const;
type EffectId=typeof EFFECTS[number]['id'];
type Colors=[string,string,string,string];
const PALETTES: {name:string; colors:Colors; light:boolean}[]=[
  {name:'Frosted',colors:['#0e1720','#146d91','#35c2c4','#7294d7'],light:false},
  {name:'Obsidian',colors:['#0c1015','#333e49','#7e9ba9','#bfc8d1'],light:false},
  {name:'Aurora',colors:['#0b1e25','#0d6f71','#35c4a3','#8055b9'],light:false},
  {name:'Ultraviolet',colors:['#120e22','#343068','#7869d4','#2a94b7'],light:false},
  {name:'Porcelain',colors:['#e9edf0','#a5bacb','#b6d8d5','#c9bde1'],light:true},
];
const rgb=(hex:string):RGB=>[parseInt(hex.slice(1,3),16),parseInt(hex.slice(3,5),16),parseInt(hex.slice(5,7),16)];
function legacyPalette(colors:Colors,light:boolean):MotionPalette{
  const base=rgb(colors[0]),a=rgb(colors[1]),b=rgb(colors[2]),c=rgb(colors[3]);
  return {base,surface:light?[250,250,252]:[24,37,48],ink:light?[21,35,43]:[238,245,247],muted:light?[72,91,103]:[166,184,194],accent:a,series:[a,b,c,b,a],line:b,dark:!light,key:colors.join('|')};
}
function Legacy({colors,light,speed,intensity}:{colors:Colors;light:boolean;speed:number;intensity:number}){
  const canvas=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const el=canvas.current,ctx=el?.getContext('2d');if(!el||!ctx)return;
    const renderer=aurora(),palette=legacyPalette(colors,light);let t=41,last:number|null=null;
    const draw=()=>{const r=el.getBoundingClientRect();if(!r.width||!r.height)return;const w=Math.max(16,Math.round(r.width*.52)),h=Math.max(16,Math.round(r.height*.52));if(el.width!==w||el.height!==h){el.width=w;el.height=h;}renderer.draw(ctx,w,h,t,palette,{intensity,low:false});};
    draw();const ro=new ResizeObserver(draw);ro.observe(el);
    const off=speed>0?subscribe(20,seconds=>{if(last!==null)t+=Math.min(.2,Math.max(0,seconds-last))*speed;last=seconds;draw();}):()=>{};
    return()=>{off();ro.disconnect();};
  },[colors,light,speed,intensity]);
  return <canvas ref={canvas} className="shader"/>;
}
class ShaderBoundary extends Component<{children:ReactNode},{failed:boolean}>{
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed?<div className="shader-error" role="alert">Shader failed. Select a different effect or the Canvas baseline.</div>:this.props.children;}
}
function webgl2Available(){
  try{const gl=document.createElement('canvas').getContext('webgl2',{failIfMajorPerformanceCaveat:true});if(!gl)return false;gl.getExtension('WEBGL_lose_context')?.loseContext();return true;}catch{return false;}
}
function Effect({effect,colors,light,speed,intensity,grain,scale,low,interaction,paused}:{effect:EffectId;colors:Colors;light:boolean;speed:number;intensity:number;grain:number;scale:number;low:boolean;interaction:boolean;paused:boolean}){
  if(isReactBits(effect))return <ReactBitsEffect effect={effect} colors={colors} light={light} speed={speed} intensity={intensity} grain={grain} scale={scale} low={low} interaction={interaction} paused={paused}/>;
  const common={width:'100%',height:'100%',speed,frame:41000,scale,minPixelRatio:1,maxPixelCount:low?240000:900000};
  if(effect==='legacy')return <Legacy colors={colors} light={light} speed={speed} intensity={intensity}/>;
  if(effect==='mesh')return <MeshGradient {...common} colors={[colors[0],...colors.slice(1),colors[0]]} distortion={intensity} swirl={.38*intensity} grainMixer={grain*.25} grainOverlay={grain}/>;
  if(effect==='warp')return <Warp {...common} colors={colors} shape="stripes" softness={.9} proportion={.44} swirl={.8+intensity*.65} swirlIterations={6} distortion={intensity*.65} shapeScale={.16}/>;
  if(effect==='grain')return <GrainGradient {...common} colorBack={colors[0]} colors={colors.slice(1)} shape="wave" softness={.88} intensity={intensity} noise={grain}/>;
  return <GodRays {...common} colors={colors.slice(1)} colorBack={colors[0]} colorBloom={colors[2]} intensity={intensity} density={.32} spotty={.45} midSize={.23} midIntensity={.25} bloom={.32} offsetY={-.4}/>;
}
function Range({label,value,min,max,step,onChange,display}:{label:string;value:number;min:number;max:number;step:number;onChange:(v:number)=>void;display:string}){
  return <label className="range"><span>{label}<output>{display}</output></span><input type="range" min={min} max={max} step={step} value={value} onChange={e=>onChange(Number(e.target.value))}/></label>;
}
function DemoDashboard(){
  return <div className="demo"><div className="demo-head"><div><small>OPERATIONAL INTELLIGENCE · SAMPLE</small><h2>Executive Overview</h2><p>Rolling 28 days · Illustrative data only</p></div><span className="chip">28D</span></div>
    <div className="demo-grid"><article className="glass hero"><small>MANUFACTURING PERFORMANCE</small><div className="hero-inner"><div className="ring"><strong>82.4%</strong><small>Flame OEE</small></div><div className="pillars"><span>Availability <b>88.2%</b></span><span>Performance <b>96.3%</b></span><span>Quality <b>97.0%</b></span><small>Target · 85.0%</small></div></div></article>
    <article className="glass"><small>QUALITY & COST</small><h3>2.64%</h3><p>Workloss rate · target 2.70%</p><svg viewBox="0 0 250 60" width="100%" height="54" aria-hidden="true"><path d="M0 28H250" stroke="currentColor" opacity=".3" strokeDasharray="4 4"/><path d="M0 39L20 33L40 43L60 18L80 30L100 37L120 20L140 24L160 42L180 25L200 32L220 18L250 29" stroke="currentColor" fill="none" strokeWidth="2"/></svg></article>
    <article className="glass"><small>EQUIPMENT</small><h3>124.8 h</h3><p>Unplanned downtime</p><div className="bar"><i style={{width:'63%'}}/></div></article><article className="glass"><small>IMPROVEMENT</small><h3>6 / 8</h3><p>Investigations open / total</p><div className="bar"><i style={{width:'75%'}}/></div></article></div>
  </div>;
}
function App(){
  const [effect,setEffect]=useState<EffectId>('mesh'),[palette,setPalette]=useState(0);
  const [colors,setColors]=useState<Colors>([...PALETTES[0]!.colors]);
  const [speed,setSpeed]=useState(.25),[intensity,setIntensity]=useState(.65),[grain,setGrain]=useState(.12),[scale,setScale]=useState(1),[veil,setVeil]=useState(.28),[surface,setSurface]=useState(.82);
  const [showDemo,setShowDemo]=useState(true),[running,setRunning]=useState(true),[low,setLow]=useState(false),[paused,setPaused]=useState(true);
  const [interaction,setInteraction]=useState(false);
  const [supported]=useState(webgl2Available);
  const [reduced,setReduced]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(()=>onPauseChange(setPaused),[]);
  useEffect(()=>{const mq=matchMedia('(prefers-reduced-motion: reduce)');const change=()=>setReduced(mq.matches);mq.addEventListener('change',change);return()=>mq.removeEventListener('change',change);},[]);
  const light=PALETTES[palette]!.light,active=EFFECTS.find(e=>e.id===effect)!;
  const motionPaused=!running||paused||reduced||low;
  const actualSpeed=motionPaused?0:speed;
  const bits=isReactBits(effect);
  const reset=()=>{setColors([...PALETTES[palette]!.colors]);setSpeed(.25);setIntensity(.65);setGrain(.12);setScale(1);setVeil(.28);setSurface(.82);};
  return <main><header className="top"><div className="brand"><span className="enso"/><div><strong>OMIKORA</strong><small>Visual Lab · experimental</small></div></div><nav className="lab-links"><a href="?view=charts">Chart Lab</a><a href="?view=components">Component Studio</a></nav><span className="status">{effect==='legacy'?'Canvas 2D baseline':supported?'WebGL2 context available':'WebGL2 unavailable'}</span></header>
    <section className="intro"><div><small>DESIGN R&D / 01</small><h1>Test the real effects.</h1><p>Paper Shaders, React Bits and the existing renderer. No plant data, no changes to your workspace.</p></div><label className="check"><input type="checkbox" checked={showDemo} onChange={e=>setShowDemo(e.target.checked)}/> Dashboard overlay</label></section>
    <div className="layout"><section className="preview-shell"><div className="preview-header"><strong>{active.name}</strong><span>{bits?'React Bits · original component':active.url?'Paper Shaders 0.0.84':'Internal renderer'}</span></div>
      <div className={'stage '+(light?'light':'')} style={{'--base':colors[0],'--tint':colors[2],'--veil':showDemo?veil:0,'--surface-opacity':surface} as CSSProperties}>
        <div className="shader-wrap" aria-hidden>{effect==='legacy'||supported?<ShaderBoundary key={effect}><Effect effect={effect} colors={colors} light={light} speed={actualSpeed} intensity={intensity} grain={grain} scale={scale} low={low} interaction={interaction} paused={motionPaused}/></ShaderBoundary>:<div className="shader-error">WebGL2 unavailable. Choose Current Aurora for comparison.</div>}</div>
        <div className="veil"/>{showDemo&&<DemoDashboard/>}
      </div><div className="preview-footer"><span>{effect==='dot-grid'&&!motionPaused&&interaction?'Pointer interaction enabled':actualSpeed>0&&effect!=='dot-grid'?'Animation enabled':'Still frame · paused or idle'}</span><span>{active.url?<a href={active.url} target="_blank" rel="noreferrer">Official effect documentation</a>:'Original Omikora Canvas renderer'}</span></div>
    </section><aside className="controls"><h2>Effect</h2>{!reactBitsInstalled&&<p className="install-note">React Bits is optional and not installed. Run the local installer documented in README.</p>}<div className="effect-list">{EFFECTS.map(e=><button key={e.id} className={effect===e.id?'selected':''} aria-pressed={effect===e.id} onClick={()=>setEffect(e.id)}><strong>{e.name}</strong><small>{e.hint}</small></button>)}</div>
      <h2>Palette</h2><div className="palettes">{PALETTES.map((p,i)=><button key={p.name} aria-pressed={palette===i} className={palette===i?'selected':''} onClick={()=>{setPalette(i);setColors([...p.colors]);}}>{p.name}<span>{p.colors.map(c=><i key={c} style={{background:c}}/>)}</span></button>)}</div>
      <div className="colors">{colors.map((c,i)=><label key={i}><span>{i===0?'Base':`Color ${i}`}</span><input aria-label={`Palette color ${i+1}`} type="color" value={c} onChange={e=>setColors(old=>old.map((v,j)=>i===j?e.target.value:v) as Colors)}/></label>)}</div>
      <h2>Motion & optics</h2>{effect!=='dot-grid'&&<Range label="Speed" value={speed} min={0} max={1} step={.05} onChange={setSpeed} display={speed.toFixed(2)+'×'}/>}
      <Range label={effect==='mesh'?'Distortion':'Intensity'} value={intensity} min={0} max={1} step={.05} onChange={setIntensity} display={Math.round(intensity*100)+'%'}/>
      {(effect==='mesh'||effect==='grain'||effect==='silk'||effect==='iridescence'||effect==='light-rays')&&<Range label="Grain" value={grain} min={0} max={.6} step={.02} onChange={setGrain} display={Math.round(grain*100)+'%'}/>}
      {effect!=='legacy'&&<Range label="Zoom" value={scale} min={.5} max={2} step={.05} onChange={setScale} display={scale.toFixed(2)+'×'}/>}
      {showDemo&&<><Range label="Reading veil" value={veil} min={0} max={.9} step={.05} onChange={setVeil} display={Math.round(veil*100)+'%'}/><Range label="Card opacity" value={surface} min={.55} max={1} step={.05} onChange={setSurface} display={Math.round(surface*100)+'%'}/></>}
      {bits&&<label className="check"><input type="checkbox" checked={interaction} onChange={e=>setInteraction(e.target.checked)}/> Pointer interaction (demo only)</label>}
      <label className="check"><input type="checkbox" checked={running} onChange={e=>setRunning(e.target.checked)}/> Animate</label><label className="check"><input type="checkbox" checked={low} onChange={e=>setLow(e.target.checked)}/> Low-power still frame</label>
      <button className="reset" onClick={reset}>Reset controls</button>
    </aside></div><footer>Isolated browser experiment. No production configuration or data is read or saved. External effects: Paper Shaders (Apache-2.0) and optional local React Bits (MIT + Commons Clause). Actual GPU performance and native WebView compatibility are not yet certified.</footer>
  </main>;
}
const ChartsLab=lazy(()=>import('./charts-lab'));
const ComponentLab=lazy(()=>import('./component-lab'));
const view=new URLSearchParams(location.search).get('view');
createRoot(document.getElementById('root')!).render(view==='components'?<Suspense fallback={<main>Loading Component Studio…</main>}><ComponentLab/></Suspense>:view==='charts'?<Suspense fallback={<main>Loading Chart Lab…</main>}><ChartsLab/></Suspense>:<App/>);
