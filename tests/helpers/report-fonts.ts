import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bytesToBinary, createMeasurer, FONT_KEYS, REPORT_FONTS, type FontBinaries, type Measurer } from '@/services/reports/presentation/fonts';

/** The bundled report fonts read from disk, for tests that compose and export reports in Node. */
export function nodeReportFonts(): { binaries: FontBinaries; measurer: Measurer } {
  const dir = fileURLToPath(new URL('../../src/assets/fonts/report/', import.meta.url));
  const binaries = Object.fromEntries(FONT_KEYS.map((k) => [k, bytesToBinary(readFileSync(dir + REPORT_FONTS[k].file))])) as FontBinaries;
  return { binaries, measurer: createMeasurer(binaries) };
}
