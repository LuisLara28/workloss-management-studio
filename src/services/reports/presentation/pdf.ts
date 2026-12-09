import { GState, jsPDF, ShadingPattern } from 'jspdf';
import { pdfFontName, registerFonts, type FontBinaries } from './fonts';
import { hexToRgb, type Cmd, type Paint, type SceneDocument, type SceneNode } from './scene';

/**
 * Vector PDF backend. Draws the scene with jsPDF's advanced API: real axial/radial shadings, clipping paths,
 * constant opacity and embedded TrueType fonts (subset, Unicode, selectable text). No page is rasterised.
 */
export function sceneToPdf(scene: SceneDocument, fonts: FontBinaries, meta: { subject?: string; author?: string } = {}): Uint8Array {
  const first = scene.pages[0];
  const w = first?.width ?? 842, h = first?.height ?? 595;
  const pdf = new jsPDF({ unit: 'pt', format: [w, h], orientation: w > h ? 'landscape' : 'portrait', compress: true, putOnlyUsedFonts: true });
  registerFonts(pdf, fonts);
  pdf.setProperties({ title: scene.title, subject: meta.subject ?? scene.title, author: meta.author ?? '', creator: 'Workloss Management Studio' });
  let shading = 0;

  const build = (d: readonly Cmd[]) => {
    for (const c of d) {
      if (c[0] === 'M') pdf.moveTo(c[1], c[2]);
      else if (c[0] === 'L') pdf.lineTo(c[1], c[2]);
      else if (c[0] === 'C') pdf.curveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
      else pdf.close();
    }
  };
  const gradient = (p: Exclude<Paint, string>) => {
    const key = `wmsr-sh-${++shading}`;
    const stops = p.stops.map((s) => ({ offset: Math.max(0, Math.min(1, s.offset)), color: hexToRgb(s.color) }));
    const pattern = p.kind === 'linear'
      ? new ShadingPattern('axial', [p.x1, p.y1, p.x2, p.y2], stops)
      : new ShadingPattern('radial', [p.cx, p.cy, 0, p.cx, p.cy, p.r], stops);
    pdf.addShadingPattern(key, pattern);
    return { key, matrix: pdf.unitMatrix };
  };

  const draw = (n: SceneNode) => {
    if (n.t === 'group') {
      pdf.saveGraphicsState();
      if (n.clip?.length) { build(n.clip); pdf.clip(); pdf.discardPath(); }
      n.children.forEach(draw);
      pdf.restoreGraphicsState();
      return;
    }
    const alpha = n.opacity !== undefined && n.opacity < 1;
    if (alpha) {
      pdf.saveGraphicsState();
      pdf.setGState(new GState({ opacity: n.opacity, 'stroke-opacity': n.opacity }));
    }
    if (n.t === 'text') {
      pdf.setFont(pdfFontName(n.font), 'normal');
      pdf.setFontSize(n.size);
      pdf.setTextColor(n.color);
      pdf.text(n.text, n.x, n.y, n.spacing ? { charSpace: n.spacing, baseline: 'alphabetic' } : { baseline: 'alphabetic' });
    } else {
      const { fill, stroke } = n;
      if (fill && typeof fill !== 'string') {
        build(n.d);
        if (n.evenOdd) pdf.fillEvenOdd(gradient(fill)); else pdf.fill(gradient(fill));
      }
      if (stroke) {
        pdf.setDrawColor(stroke.color);
        pdf.setLineWidth(stroke.width);
        pdf.setLineCap(stroke.cap ?? 'butt');
        pdf.setLineJoin(stroke.join ?? 'miter');
        pdf.setLineDashPattern(stroke.dash ?? [], 0);
      }
      if (typeof fill === 'string') pdf.setFillColor(fill);
      if (typeof fill === 'string' || stroke) {
        build(n.d);
        if (typeof fill === 'string' && stroke) { if (n.evenOdd) pdf.fillStrokeEvenOdd(); else pdf.fillStroke(); }
        else if (typeof fill === 'string') { if (n.evenOdd) pdf.fillEvenOdd(); else pdf.fill(); }
        else pdf.stroke();
      }
      if (stroke?.dash?.length) pdf.setLineDashPattern([], 0);
    }
    if (alpha) pdf.restoreGraphicsState();
  };

  // Pages are added in compat mode; each page is then drawn in the advanced API (top-left user space).
  scene.pages.forEach((page, i) => {
    if (i > 0) pdf.addPage([page.width, page.height], page.width > page.height ? 'landscape' : 'portrait');
    pdf.advancedAPI(() => {
      if (page.background && page.background.toLowerCase() !== '#ffffff') {
        pdf.setFillColor(page.background);
        pdf.rect(0, 0, page.width, page.height, null);
        pdf.fill();
      }
      page.nodes.forEach(draw);
    });
  });
  return new Uint8Array(pdf.output('arraybuffer'));
}
