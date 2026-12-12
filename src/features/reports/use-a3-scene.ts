import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { getDb } from '@/database/client';
import { listEvidence } from '@/repositories/evidence.repo';
import { getCauseCategories, getTbp, getTbpHeader, listCauses, listWork } from '@/repositories/tbp.repo';
import { composeA3 } from '@/services/a3/compose';
import { loadReportFonts, type ReportFonts } from '@/services/reports/presentation/fonts-browser';
import { printIdentity } from '@/services/reports/presentation/identity';
import type { PrintOptions } from '@/services/reports/presentation/options';
import type { SceneDocument } from '@/services/reports/presentation/scene';
import { todayISO } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';

/** The A3 page of an investigation in the Report Center's theme, arranged as saved in its A3 storyboard. */
export function useA3Scene(investigationId: number | null, options: PrintOptions) {
  const [fonts, setFonts] = useState<ReportFonts | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadReportFonts().then((f) => alive && setFonts(f)).catch((e: unknown) => alive && setError(errorMessage(e)));
    return () => { alive = false; };
  }, []);
  const input = useQuery({
    queryKey: ['a3-input', investigationId],
    enabled: investigationId != null,
    queryFn: async () => {
      const db = await getDb();
      const id = investigationId!;
      const header = await getTbpHeader(db, id);
      if (!header) return null;
      const [doc, causes, categories, work, evidence] = await Promise.all([getTbp(db, id), listCauses(db, id), getCauseCategories(db), listWork(db, id), listEvidence(db, id)]);
      return { header, doc, causes, categories, work, evidence, today: todayISO() };
    },
  });
  const scene = useMemo<SceneDocument | null>(() => {
    if (!fonts || !input.data) return null;
    return composeA3(input.data, printIdentity(options.style, options.mode), fonts.measurer, 'executive').scene;
  }, [fonts, input.data, options.style, options.mode]);
  return { scene, fonts, error };
}
