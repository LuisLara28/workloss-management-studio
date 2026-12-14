import { useEffect, useRef, useState } from 'react';
import { subscribe, onPauseChange } from './clock';
import { onThemeChange, readPalette, tunePalette } from './palette';
import { INDUSTRIAL_FRAGMENT } from './industrial-scene';

/** Full-screen quad; the fragment shader draws the scene. */
const QUAD_VERTEX = 'attribute vec2 aPosition; void main(){gl_Position=vec4(aPosition,0.,1.);}';

/** Scene parameters the GPU scenes read (Background Studio). */
export interface GpuScene {
  cameraSpeed: number;
  cameraHeight: number;
  sceneScale: number;
  lightAngle: number;
  ambient: number;
  reflection: number;
  atmosphere: number;
  accentInfluence: number;
}
export const DEFAULT_GPU_SCENE: GpuScene = { cameraSpeed: 1, cameraHeight: 0, sceneScale: 1, lightAngle: 135, ambient: 0.5, reflection: 0.5, atmosphere: 0.35, accentInfluence: 0.5 };

interface Props {
  scene: 'industrial-landscape';
  running: boolean;
  speed: number;
  intensity: number;
  params: GpuScene;
  preview: boolean;
  onUnavailable: (reason: string) => void;
  onReady: () => void;
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Unable to allocate shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(message ?? 'Shader compilation failed');
  }
  return shader;
}

/**
 * Still thumbnails (gallery tiles) are drawn once, kept as an image and the WebGL context is released at once, so the
 * gallery never holds GPU contexts. Cached per scene, theme colours and parameters.
 */
const thumbnails = new Map<string, string>();

export function ObsidianGpu({ scene, running, speed, intensity, params, preview, onUnavailable, onReady }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ speed, intensity, params, onUnavailable, onReady });
  live.current = { speed, intensity, params, onUnavailable, onReady };
  const repaint = useRef<() => void>(() => {});
  const time = useRef(41);
  const camera = useRef(41);
  const [still, setStill] = useState<{ key: string; url: string } | null>(null);
  const thumbKey = preview ? `${scene}|${readPalette().key}|${JSON.stringify(params)}|${intensity}` : '';
  const cached = preview ? thumbnails.get(thumbKey) : undefined;

  useEffect(() => {
    if (cached) { live.current.onReady(); return; }
    const el = canvas.current;
    if (!el) return;
    let creationError = '';
    const onCreationError = (e: Event) => { creationError = (e as WebGLContextEvent).statusMessage || 'Context creation failed'; };
    el.addEventListener('webglcontextcreationerror', onCreationError);
    let candidate: WebGLRenderingContext | null = null;
    try {
      // Allow the driver to choose its default GPU. Do not force a low-power adapter on dual-GPU systems.
      candidate = el.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: preview, failIfMajorPerformanceCaveat: true });
    } catch (e) {
      creationError = String(e);
    } finally {
      el.removeEventListener('webglcontextcreationerror', onCreationError);
    }
    if (!candidate) { live.current.onUnavailable('WebGL context unavailable: ' + (creationError || 'driver or hardware acceleration unavailable')); return; }
    const gl = candidate;
    let vert: WebGLShader | null = null, frag: WebGLShader | null = null, program: WebGLProgram | null = null, buffer: WebGLBuffer | null = null;
    let off = () => {}, offTheme = () => {}, offPause = () => {};
    let observer: ResizeObserver | null = null, disposed = false;
    const lost = (event: Event) => { event.preventDefault(); if (!disposed) live.current.onUnavailable('WebGL context lost while drawing'); };
    const cleanup = () => {
      disposed = true;
      off(); offTheme(); offPause(); observer?.disconnect();
      el.removeEventListener('webglcontextlost', lost);
      repaint.current = () => {};
      if (!gl.isContextLost()) {
        if (buffer) gl.deleteBuffer(buffer);
        if (program) gl.deleteProgram(program);
        if (vert) gl.deleteShader(vert);
        if (frag) gl.deleteShader(frag);
        // Release the context now instead of waiting for garbage collection (browsers cap live contexts).
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    };
    try {
      vert = compile(gl, gl.VERTEX_SHADER, QUAD_VERTEX);
      frag = compile(gl, gl.FRAGMENT_SHADER, INDUSTRIAL_FRAGMENT);
      program = gl.createProgram();
      buffer = gl.createBuffer();
      if (!program || !buffer) throw new Error('Unable to allocate renderer');
      gl.attachShader(program, vert);
      gl.attachShader(program, frag);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Link failed');
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, 'aPosition');
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      const u = (name: string) => gl.getUniformLocation(program!, name);
      const U = {
        res: u('uResolution'), time: u('uTime'), cam: u('uCamTime'), strength: u('uIntensity'), dark: u('uDark'), base: u('uBase'), accent: u('uAccent'),
        light: u('uLight'), height: u('uCamHeight'), scale: u('uScale'), ambient: u('uAmbient'), reflect: u('uReflect'), fog: u('uFog'),
      };
      let raw = readPalette(), last: number | null = null, firstFrame = true;
      const draw = () => {
        if (disposed || gl.isContextLost()) return;
        const rect = el.parentElement?.getBoundingClientRect();
        if (!rect || !rect.width || !rect.height) return;
        // Pixel cap limits ray-marching cost on high resolution monitors. Small picker tiles remain sharp.
        const factor = preview ? 1 : Math.min(0.75, Math.sqrt(520000 / (rect.width * rect.height)));
        const w = Math.max(16, Math.round(rect.width * factor)), h = Math.max(16, Math.round(rect.height * factor));
        if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
        const p = live.current.params;
        const palette = tunePalette(raw, p.accentInfluence);
        const a = ((p.lightAngle - 90) * Math.PI) / 180;
        gl.viewport(0, 0, w, h);
        gl.useProgram(program);
        gl.uniform2f(U.res, w, h);
        gl.uniform1f(U.time, time.current);
        gl.uniform1f(U.cam, camera.current);
        gl.uniform1f(U.strength, live.current.intensity);
        gl.uniform1f(U.dark, palette.dark ? 1 : 0);
        gl.uniform3f(U.base, palette.base[0] / 255, palette.base[1] / 255, palette.base[2] / 255);
        gl.uniform3f(U.accent, palette.accent[0] / 255, palette.accent[1] / 255, palette.accent[2] / 255);
        // Light comes from the side opposite the shadow direction used by Material Studio (same angle convention).
        gl.uniform2f(U.light, -Math.cos(a), Math.sin(a));
        gl.uniform1f(U.height, p.cameraHeight);
        gl.uniform1f(U.scale, p.sceneScale);
        gl.uniform1f(U.ambient, p.ambient);
        gl.uniform1f(U.reflect, p.reflection);
        gl.uniform1f(U.fog, p.atmosphere);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (firstFrame) {
          firstFrame = false;
          const error = gl.getError();
          if (error !== gl.NO_ERROR) { live.current.onUnavailable('WebGL draw error ' + error); return; }
          live.current.onReady();
          if (preview) {
            // Keep the picture, release the GPU.
            try {
              const url = el.toDataURL('image/png');
              thumbnails.set(thumbKey, url);
              if (thumbnails.size > 24) thumbnails.delete(thumbnails.keys().next().value!);
              setStill({ key: thumbKey, url });
            } catch { /* keep the canvas */ }
          }
        }
      };
      repaint.current = draw;
      el.addEventListener('webglcontextlost', lost);
      draw();
      if (preview) { cleanup(); return undefined; }
      observer = new ResizeObserver(draw);
      if (el.parentElement) observer.observe(el.parentElement);
      offTheme = onThemeChange(() => { raw = readPalette(); draw(); });
      if (running) {
        offPause = onPauseChange(() => { last = null; });
        off = subscribe(15, (seconds) => {
          if (last !== null) {
            const dt = Math.min(0.2, Math.max(0, seconds - last)) * live.current.speed;
            time.current += dt;
            camera.current += dt * live.current.params.cameraSpeed;
          }
          last = seconds;
          draw();
        });
      }
      return cleanup;
    } catch (e) {
      console.warn('Obsidian GPU unavailable; using Canvas 2D', e);
      cleanup();
      live.current.onUnavailable(e instanceof Error ? e.message : String(e));
      return undefined;
    }
    // thumbKey covers the parameters of a still; a live scene reads them from `live` on every frame.
  }, [scene, running, preview, thumbKey, cached]);

  // Parameter changes repaint a paused or still frame at once.
  useEffect(() => { repaint.current(); }, [intensity, params]);

  const image = cached ?? (still?.key === thumbKey ? still.url : undefined);
  if (preview && image) return <img className="wms-motion-canvas" src={image} alt="" data-renderer="webgl-still" draggable={false} />;
  // A new canvas per configuration: a released context cannot be reused on the same element.
  return <canvas key={`${scene}|${running}|${preview}|${thumbKey}`} ref={canvas} className="wms-motion-canvas" data-renderer="webgl" />;
}
