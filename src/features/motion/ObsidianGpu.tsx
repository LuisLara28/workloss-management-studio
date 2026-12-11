import {useEffect,useRef} from 'react';
import {subscribe,onPauseChange} from './clock';
import {onThemeChange,readPalette} from './palette';
import {OBSIDIAN_VERTEX,OBSIDIAN_FRAGMENT} from './obsidian-shader';
import {INDUSTRIAL_FRAGMENT} from './industrial-scene';

interface Props { scene:'obsidian-flow'|'industrial-landscape'; running:boolean; speed:number; intensity:number; preview:boolean; onUnavailable:(reason:string)=>void; onReady:()=>void }
function compile(gl:WebGLRenderingContext,type:number,source:string):WebGLShader{
  const shader=gl.createShader(type);
  if(!shader)throw new Error('Unable to allocate shader');
  gl.shaderSource(shader,source);gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){
    const message=gl.getShaderInfoLog(shader);gl.deleteShader(shader);throw new Error(message??'Shader compilation failed');
  }
  return shader;
}
export function ObsidianGpu({scene,running,speed,intensity,preview,onUnavailable,onReady}:Props){
  const canvas=useRef<HTMLCanvasElement>(null);
  const live=useRef({speed,intensity,onUnavailable,onReady});live.current={speed,intensity,onUnavailable,onReady};
  const repaint=useRef<()=>void>(()=>{});
  const time=useRef(41);
  useEffect(()=>{
    const el=canvas.current;
    if(!el)return;
    let creationError='';
    const onCreationError=(e:Event)=>{creationError=(e as WebGLContextEvent).statusMessage||'Context creation failed';};
    el.addEventListener('webglcontextcreationerror',onCreationError);
    let candidate:WebGLRenderingContext|null=null;
    try {
      // Allow the driver to choose its default GPU. Do not force a low-power adapter on dual-GPU systems.
      candidate=el.getContext('webgl',{alpha:false,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:true,failIfMajorPerformanceCaveat:true});
    }catch(e){creationError=String(e);}
    finally{el.removeEventListener('webglcontextcreationerror',onCreationError);}
    if(!candidate){live.current.onUnavailable('WebGL context unavailable: '+(creationError||'driver or hardware acceleration unavailable'));return;}
    const gl=candidate, context=gl;
    let vert:WebGLShader|null=null,frag:WebGLShader|null=null,program:WebGLProgram|null=null,buffer:WebGLBuffer|null=null;
    let off=()=>{},offTheme=()=>{},offPause=()=>{};
    let observer:ResizeObserver|null=null,disposed=false;
    const lost=(event:Event)=>{event.preventDefault();live.current.onUnavailable('WebGL context lost while drawing');};
    const cleanup=()=>{
      disposed=true;off();offTheme();offPause();observer?.disconnect();el.removeEventListener('webglcontextlost',lost);repaint.current=()=>{};
      if(buffer)gl.deleteBuffer(buffer);if(program)gl.deleteProgram(program);if(vert)gl.deleteShader(vert);if(frag)gl.deleteShader(frag);
    };
    try{
      vert=compile(gl,gl.VERTEX_SHADER,OBSIDIAN_VERTEX);frag=compile(gl,gl.FRAGMENT_SHADER,scene==='industrial-landscape'?INDUSTRIAL_FRAGMENT:OBSIDIAN_FRAGMENT);
      program=gl.createProgram();buffer=gl.createBuffer();
      if(!program||!buffer)throw new Error('Unable to allocate renderer');
      gl.attachShader(program,vert);gl.attachShader(program,frag);gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)??'Link failed');
      gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
      const position=gl.getAttribLocation(program,'aPosition');gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0);
      const u=(name:string)=>gl.getUniformLocation(program!,name);
      const res=u('uResolution'),tm=u('uTime'),strength=u('uIntensity'),dark=u('uDark'),base=u('uBase'),accent=u('uAccent');
      let palette=readPalette(),last:number|null=null,firstFrame=true;
      const draw=()=>{
        if(disposed||gl.isContextLost())return;
        const rect=el.parentElement?.getBoundingClientRect();if(!rect||!rect.width||!rect.height)return;
        // Pixel cap limits ray-marching cost on high resolution monitors. Small picker tiles remain sharp.
        const factor=preview?1:Math.min(.75,Math.sqrt(520000/(rect.width*rect.height)));
        const w=Math.max(16,Math.round(rect.width*factor)),h=Math.max(16,Math.round(rect.height*factor));
        if(el.width!==w||el.height!==h){el.width=w;el.height=h;}
        gl.viewport(0,0,w,h);gl.useProgram(program);
        gl.uniform2f(res,w,h);gl.uniform1f(tm,time.current);gl.uniform1f(strength,live.current.intensity);gl.uniform1f(dark,palette.dark?1:0);
        gl.uniform3f(base,palette.base[0]/255,palette.base[1]/255,palette.base[2]/255);
        gl.uniform3f(accent,palette.accent[0]/255,palette.accent[1]/255,palette.accent[2]/255);
        context.drawArrays(context.TRIANGLES,0,3);
        if(firstFrame){firstFrame=false;const error=context.getError();if(error!==context.NO_ERROR){live.current.onUnavailable('WebGL draw error '+error);return;}live.current.onReady();}
      };
      repaint.current=draw;el.addEventListener('webglcontextlost',lost);
      draw();observer=new ResizeObserver(draw);if(el.parentElement)observer.observe(el.parentElement);
      offTheme=onThemeChange(()=>{palette=readPalette();draw();});
      if(running&&!preview){
        offPause=onPauseChange(()=>{last=null;});
        off=subscribe(15,seconds=>{if(last!==null)time.current+=Math.min(.2,Math.max(0,seconds-last))*live.current.speed;last=seconds;draw();});
      }
      return cleanup;
    }catch(e){console.warn('Obsidian GPU unavailable; using Canvas 2D',e);cleanup();live.current.onUnavailable(e instanceof Error?e.message:String(e));return undefined;}
  },[scene,running,preview]);
  useEffect(()=>{repaint.current();},[intensity]);
  return <canvas ref={canvas} className="wms-motion-canvas" data-renderer="webgl"/>;
}
