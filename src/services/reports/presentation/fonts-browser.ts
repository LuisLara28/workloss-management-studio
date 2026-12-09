import { bytesToBinary, createMeasurer, FONT_KEYS, REPORT_FONTS, type FontBinaries, type Measurer } from './fonts';

/**
 * Loads the bundled report fonts once: as binary strings for jsPDF (embedding and text metrics) and as FontFace
 * objects for the SVG preview, so both use the very same font files. Works offline in the desktop app.
 */
const URLS = import.meta.glob('/src/assets/fonts/report/*.ttf', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

export interface ReportFonts { binaries: FontBinaries; measurer: Measurer }
let cache: Promise<ReportFonts> | null = null;

export function loadReportFonts(): Promise<ReportFonts> {
  cache ??= (async () => {
    const binaries = {} as FontBinaries;
    await Promise.all(FONT_KEYS.map(async (key) => {
      const f = REPORT_FONTS[key];
      const url = Object.entries(URLS).find(([path]) => path.endsWith(`/${f.file}`))?.[1];
      if (!url) throw new Error(`Report font ${f.file} is missing from the application bundle.`);
      const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
      binaries[key] = bytesToBinary(bytes);
      if (typeof FontFace !== 'undefined' && typeof document !== 'undefined') {
        const face = new FontFace(f.family, bytes, { weight: String(f.weight), style: 'normal' });
        await face.load();
        document.fonts.add(face);
      }
    }));
    return { binaries, measurer: createMeasurer(binaries) };
  })().catch((e: unknown) => {
    cache = null;
    throw e;
  });
  return cache;
}
