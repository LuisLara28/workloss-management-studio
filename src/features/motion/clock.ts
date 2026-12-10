/**
 * One animation loop for every motion surface (background and previews), throttled per task. It stops completely
 * when the window is hidden or minimized, and pauses while the window is not in focus, so an idle application costs
 * nothing. Nothing here touches React state: drawing happens on canvases outside the render cycle.
 */
type Task = { interval: number; last: number; draw: (seconds: number) => void };

const tasks = new Set<Task>();
const pauseListeners = new Set<(paused: boolean) => void>();
let raf = 0;
let hidden = typeof document !== 'undefined' ? document.hidden : false;
let blurred = typeof document !== 'undefined' ? !document.hasFocus() : false;
let wired = false;

export const isPaused = () => hidden || blurred;

function setState() {
  const paused = isPaused();
  for (const l of pauseListeners) l(paused);
  if (paused) stop();
  else start();
}
function wire() {
  if (wired || typeof window === 'undefined') return;
  wired = true;
  hidden = document.hidden;
  blurred = !document.hasFocus();
  document.addEventListener('visibilitychange', () => {
    hidden = document.hidden;
    setState();
  });
  window.addEventListener('blur', () => {
    blurred = true;
    setState();
  });
  window.addEventListener('focus', () => {
    blurred = false;
    setState();
  });
}
function loop(now: number) {
  raf = requestAnimationFrame(loop);
  for (const t of tasks) {
    if (now - t.last >= t.interval) {
      t.last = now - ((now - t.last) % t.interval);
      t.draw(now / 1000);
    }
  }
}
function start() {
  if (!raf && tasks.size && !isPaused()) raf = requestAnimationFrame(loop);
}
function stop() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

/** Runs `draw` at most `fps` times per second while the application is visible and in focus. */
export function subscribe(fps: number, draw: (seconds: number) => void): () => void {
  wire();
  const task: Task = { interval: 1000 / fps, last: 0, draw };
  tasks.add(task);
  start();
  return () => {
    tasks.delete(task);
    if (!tasks.size) stop();
  };
}

/** Tells media elements (video) when to pause and resume with the loop. */
export function onPauseChange(cb: (paused: boolean) => void): () => void {
  wire();
  pauseListeners.add(cb);
  cb(isPaused());
  return () => pauseListeners.delete(cb);
}
