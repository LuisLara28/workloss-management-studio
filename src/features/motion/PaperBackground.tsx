import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { MeshGradient, Warp, GrainGradient, GodRays } from '@paper-design/shaders-react';
import { onPauseChange } from './clock';
import { readPalette, onThemeChange, tunePalette, mix, type RGB } from './palette';
import { paperPlayback, type PaperBackground } from './paper-model';
import type { MotionPrefs } from './prefs';

const hex=(rgb:RGB)=>'#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
function supportsWebGL(){
  try{
    const gl=document.createElement('canvas').getContext('webgl2',{failIfMajorPerformanceCaveat:true});
    if(!gl)return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  }catch{return false;}
}
class Boundary extends Component<{children:ReactNode;onFailure:()=>void},{failed:boolean}>{
  override state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  override componentDidCatch(){this.props.onFailure();}
  override render(){return this.state.failed?null:this.props.children;}
}
export default function PaperBackground({kind,prefs,running,low,onFailure}:{kind:PaperBackground;prefs:MotionPrefs;running:boolean;low:boolean;onFailure:()=>void}){
  const [palette,setPalette]=useState(()=>readPalette());
  const [paused,setPaused]=useState(true);
  const [supported]=useState(supportsWebGL);
  const host=useRef<HTMLDivElement>(null);
  useEffect(()=>onPauseChange(setPaused),[]);
  useEffect(()=>onThemeChange(()=>setPalette(readPalette())),[]);
  useEffect(()=>{if(!supported)onFailure();},[supported,onFailure]);
  useEffect(()=>{
    const el=host.current;if(!el)return;
    const lost=()=>onFailure();
    el.addEventListener('webglcontextlost',lost,true);
    return()=>el.removeEventListener('webglcontextlost',lost,true);
  },[onFailure]);
  if(!supported)return null;
  const p=tunePalette(palette,prefs.accentInfluence);
  // Mix bright chart colors into the canvas to keep background and analytical colors independent.
  const color=(i:number)=>hex(mix(p.base,p.series[i]??p.accent,p.dark?.72:.48));
  const colors=[hex(p.base),color(0),color(1),color(2)];
  const common={width:'100%',height:'100%',speed:paperPlayback(prefs.speed,running,paused,low),frame:41000,scale:prefs.sceneScale,minPixelRatio:1,maxPixelCount:low?180000:520000};
  const a=prefs.intensity,grain=prefs.atmosphere*.35;
  let shader:ReactNode;
  switch(kind){
    case 'paper-mesh': shader=<MeshGradient {...common} colors={[...colors,colors[0]!]} distortion={a} swirl={.38*a} grainMixer={grain*.25} grainOverlay={grain}/>;break;
    case 'paper-warp': shader=<Warp {...common} colors={colors} shape="stripes" softness={.9} proportion={.44} swirl={.8+a*.65} swirlIterations={6} distortion={a*.65} shapeScale={.16}/>;break;
    case 'paper-grain': shader=<GrainGradient {...common} colorBack={colors[0]!} colors={colors.slice(1)} shape="wave" softness={.88} intensity={a} noise={grain}/>;break;
    case 'paper-rays': shader=<GodRays {...common} colors={colors.slice(1)} colorBack={colors[0]!} colorBloom={colors[2]!} intensity={a} density={.32} spotty={.45} midSize={.23} midIntensity={.25} bloom={.15+prefs.atmosphere*.4} offsetY={-.4}/>;break;
  }
  return <div ref={host} className="wms-paper-host" data-renderer="paper-shaders"><Boundary onFailure={onFailure}>{shader}</Boundary></div>;
}
