/** Paper Shaders are optional visual effects, independent of calculation and reporting. */
export const PAPER_BACKGROUNDS=['paper-mesh','paper-warp','paper-grain','paper-rays'] as const;
export type PaperBackground=typeof PAPER_BACKGROUNDS[number];
export function isPaperBackground(value:string):value is PaperBackground {
  return (PAPER_BACKGROUNDS as readonly string[]).includes(value);
}
export function paperPlayback(speed:number, running:boolean, paused:boolean, low:boolean):number {
  return running&&!paused&&!low?speed*.25:0;
}
