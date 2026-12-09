import { REPORT_FONTS } from './fonts';
import { pathToSvg, type Paint, type ScenePage, type SceneNode } from './scene';

/**
 * SVG backend of the scene, used by the Report Center preview and the theme gallery. Text is already positioned
 * with the PDF font metrics; kerning and ligatures are turned off so the browser advances glyphs like the PDF.
 */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n2 = (v: number) => (Math.round(v * 100) / 100).toString();

export function pageToSvg(page: ScenePage, idPrefix = 'p', o: { width?: number | string; height?: number | string; className?: string } = {}): string {
  const defs: string[] = [];
  let seq = 0;
  const paint = (p: Paint): string => {
    if (typeof p === 'string') return p;
    const id = `${idPrefix}-g${++seq}`;
    const stops = p.stops.map((s) => `<stop offset="${n2(s.offset)}" stop-color="${s.color}"/>`).join('');
    defs.push(p.kind === 'linear'
      ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n2(p.x1)}" y1="${n2(p.y1)}" x2="${n2(p.x2)}" y2="${n2(p.y2)}">${stops}</linearGradient>`
      : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${n2(p.cx)}" cy="${n2(p.cy)}" r="${n2(p.r)}">${stops}</radialGradient>`);
    return `url(#${id})`;
  };
  const node = (n: SceneNode): string => {
    if (n.t === 'group') {
      if (!n.clip?.length) return n.children.map(node).join('');
      const id = `${idPrefix}-c${++seq}`;
      defs.push(`<clipPath id="${id}"><path d="${pathToSvg(n.clip)}"/></clipPath>`);
      return `<g clip-path="url(#${id})">${n.children.map(node).join('')}</g>`;
    }
    const op = n.opacity !== undefined && n.opacity < 1 ? ` opacity="${n2(n.opacity)}"` : '';
    if (n.t === 'text') {
      const f = REPORT_FONTS[n.font];
      const sp = n.spacing ? ` letter-spacing="${n2(n.spacing)}"` : '';
      return `<text x="${n2(n.x)}" y="${n2(n.y)}" font-family="'${f.family}'" font-weight="${f.weight}" font-size="${n2(n.size)}" fill="${n.color}"${sp}${op}>${esc(n.text)}</text>`;
    }
    const fill = n.fill ? paint(n.fill) : 'none';
    const s = n.stroke;
    const stroke = s ? ` stroke="${s.color}" stroke-width="${n2(s.width)}"${s.cap && s.cap !== 'butt' ? ` stroke-linecap="${s.cap}"` : ''}${s.join && s.join !== 'miter' ? ` stroke-linejoin="${s.join}"` : ''}${s.dash?.length ? ` stroke-dasharray="${s.dash.map(n2).join(' ')}"` : ''}` : '';
    return `<path d="${pathToSvg(n.d)}" fill="${fill}"${n.evenOdd ? ' fill-rule="evenodd"' : ''}${stroke}${op}/>`;
  };
  const body = page.nodes.map(node).join('');
  const size = `${o.width !== undefined ? ` width="${o.width}"` : ''}${o.height !== undefined ? ` height="${o.height}"` : ''}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n2(page.width)} ${n2(page.height)}"${size}${o.className ? ` class="${o.className}"` : ''} style="font-kerning:none;font-variant-ligatures:none;font-feature-settings:'kern' 0,'liga' 0;white-space:pre" role="img" aria-label="${esc(page.label)}"><rect width="${n2(page.width)}" height="${n2(page.height)}" fill="${page.background ?? '#ffffff'}"/>${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${body}</svg>`;
}
