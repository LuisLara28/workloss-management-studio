import { jsPDF } from 'jspdf';
import type { FontKey } from './scene';

/**
 * Report typefaces, bundled with the application (src/assets/fonts/report, SIL Open Font License) so reports render
 * the same offline, in the preview and in the PDF. Geist is the body face of every theme, matching the interface;
 * each theme picks a display face for titles and headline figures (see identity.ts).
 */
export const REPORT_FONTS: Record<FontKey, { file: string; family: string; weight: number }> = {
  body: { file: 'Geist-Regular.ttf', family: 'WMSR Geist', weight: 400 },
  semibold: { file: 'Geist-SemiBold.ttf', family: 'WMSR Geist', weight: 600 },
  bold: { file: 'Geist-Bold.ttf', family: 'WMSR Geist', weight: 700 },
  mono: { file: 'GeistMono-Medium.ttf', family: 'WMSR Geist Mono', weight: 500 },
  monoBold: { file: 'GeistMono-Bold.ttf', family: 'WMSR Geist Mono', weight: 700 },
  rounded: { file: 'Manrope-ExtraBold.ttf', family: 'WMSR Manrope', weight: 800 },
  grotesk: { file: 'SpaceGrotesk-Bold.ttf', family: 'WMSR Space Grotesk', weight: 700 },
  serif: { file: 'Fraunces-SemiBold.ttf', family: 'WMSR Fraunces', weight: 600 },
};
export const FONT_KEYS = Object.keys(REPORT_FONTS) as FontKey[];

/** Font files as binary strings (one char per byte), the form jsPDF reads from its virtual file system. */
export type FontBinaries = Record<FontKey, string>;

export function bytesToBinary(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return out;
}

export const pdfFontName = (key: FontKey) => `wmsr-${key}`;

export function registerFonts(doc: jsPDF, fonts: FontBinaries): void {
  for (const key of FONT_KEYS) {
    const file = `${pdfFontName(key)}.ttf`;
    doc.addFileToVFS(file, fonts[key]);
    doc.addFont(file, pdfFontName(key), 'normal');
  }
}

export interface Measurer {
  /** Advance width in points of a single line of text. */
  width(text: string, font: FontKey, size: number, spacing?: number): number;
}

/**
 * Widths come from the embedded font files themselves (jsPDF reads their metrics), so the layout computed for the
 * preview is the layout written to the PDF. The preview draws the same files without kerning or ligatures.
 */
export function createMeasurer(fonts: FontBinaries): Measurer {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: false });
  registerFonts(doc, fonts);
  const cache = new Map<string, number>();
  return {
    width(text, font, size, spacing = 0) {
      if (!text) return 0;
      const key = `${font}|${text}`;
      let unit = cache.get(key);
      if (unit === undefined) {
        doc.setFont(pdfFontName(font), 'normal');
        unit = doc.getStringUnitWidth(text);
        cache.set(key, unit);
      }
      return unit * size + Math.max(0, text.length - 1) * spacing;
    },
  };
}
