import type { ComponentType } from 'react';

// Optional, local-only upstream modules. Vite resolves them after the installer runs;
// no import of unavailable source prevents the original Paper Lab from starting.
const modules = import.meta.glob('./vendor/react-bits/*/*.tsx', { eager: true, import:'default' }) as Record<string,ComponentType<Record<string,unknown>>>;
export const REACT_BITS_EFFECTS = [
  {id:'silk',name:'Silk',hint:'Reflective flowing fabric',url:'https://reactbits.dev/backgrounds/silk',component:'Silk'},
  {id:'chrome',name:'Liquid Chrome',hint:'Metallic fluid with optical depth',url:'https://reactbits.dev/backgrounds/liquid-chrome',component:'LiquidChrome'},
  {id:'iridescence',name:'Iridescence',hint:'Prismatic liquid surface',url:'https://reactbits.dev/backgrounds/iridescence',component:'Iridescence'},
  {id:'light-rays',name:'Light Rays',hint:'Atmospheric directional light',url:'https://reactbits.dev/backgrounds/light-rays',component:'LightRays'},
  {id:'dot-grid',name:'Dot Grid',hint:'Responsive technical grid',url:'https://reactbits.dev/backgrounds/dot-grid',component:'DotGrid'},
] as const;
export type ReactBitsId=typeof REACT_BITS_EFFECTS[number]['id'];
export function isReactBits(id:string):id is ReactBitsId{return REACT_BITS_EFFECTS.some(e=>e.id===id);}
function componentFor(id:ReactBitsId){
  const item=REACT_BITS_EFFECTS.find(e=>e.id===id)!;
  return modules[`./vendor/react-bits/${item.component}/${item.component}.tsx`];
}
export const reactBitsInstalled=REACT_BITS_EFFECTS.every(e=>Boolean(componentFor(e.id)));

export function ReactBitsEffect({effect,colors,light,speed,intensity,grain,scale,low,interaction,paused}:{effect:ReactBitsId;colors:[string,string,string,string];light:boolean;speed:number;intensity:number;grain:number;scale:number;low:boolean;interaction:boolean;paused:boolean}){
  const C=componentFor(effect);
  if(!C)return <div className="shader-error">React Bits not installed. Run npm --prefix experiments/visual-lab run install:react-bits, then restart the lab.</div>;
  const interactive=interaction&&!paused&&!low;
  const dpr=low?.65:1;
  switch(effect){
    case 'silk':return <C color={colors[1]} sheenColor={colors[3]} speed={speed*5} scale={scale} sheen={.25+intensity*.8} noiseIntensity={grain*2} depth={.65} wave={.5+intensity} glow={.2} mouseInteraction={interactive} clickRipple={interactive} intro={false} lightMode={light} paused={paused} dpr={dpr}/>;
    case 'chrome':return <C color={colors[2]} speed={speed*.8} amplitude={.15+intensity*.5} frequencyX={2.5*scale} frequencyY={3*scale} detail={low?3:5} thickness={1.4} depth={1} roughness={.22} exposure={1} interactive={interactive} intro={false} lightMode={light} maxDevicePixelRatio={dpr}/>;
    case 'iridescence':return <C color={colors[2]} speed={speed} amplitude={.15+intensity*.4} scale={scale} warp={.5+intensity} detail={low?4:8} saturation={.9} brightness={light?1.6:1.05} grain={grain} mouseReact={interactive} clickSwirl={interactive} paused={paused} resolution={dpr}/>;
    case 'light-rays':return <C raysOrigin="top-right" raysColor={colors[2]} raysSpeed={speed} intensity={.25+intensity*.8} lightSpread={.55*scale} rayLength={2.8} glow={.5} haze={.3} noiseAmount={grain} followMouse={interactive} cursorShadow={interactive} clickPulse={interactive} intro={false} lightMode={light} maxDevicePixelRatio={dpr}/>;
    case 'dot-grid':return <C baseColor={colors[1]} activeColor={colors[2]} dotSize={2+intensity*3} gap={Math.round(18*scale)} proximity={130} glow={intensity} opacity={.7} fade={.15} mouseInteraction={interactive} clickShock={interactive} intro={false} paused={paused} dpr={dpr}/>;
  }
}
