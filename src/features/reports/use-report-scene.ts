import { useEffect, useMemo, useState } from 'react';
import type { Report, ReportSection } from '@/services/reports/model';
import { composeReport } from '@/services/reports/presentation/compose';
import { loadReportFonts, type ReportFonts } from '@/services/reports/presentation/fonts-browser';
import type { PrintOptions } from '@/services/reports/presentation/options';
import type { SceneDocument } from '@/services/reports/presentation/scene';
import { errorMessage } from '@/utils/errors';

/**
 * The print scene of a report: composed once per change of report or print options, then shown in the preview
 * and written to the PDF unchanged.
 */
export function useReportScene(report: Report | null, lookup: readonly ReportSection[] | undefined, options: PrintOptions) {
  const [fonts, setFonts] = useState<ReportFonts | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadReportFonts().then((f) => alive && setFonts(f)).catch((e: unknown) => alive && setError(errorMessage(e)));
    return () => { alive = false; };
  }, []);
  const scene = useMemo<SceneDocument | null>(() => {
    if (!report || !fonts) return null;
    try {
      return composeReport({ report, lookup, options, measurer: fonts.measurer });
    } catch (e) {
      console.error(e);
      return null;
    }
  }, [report, lookup, options, fonts]);
  return { scene, fonts, error };
}
