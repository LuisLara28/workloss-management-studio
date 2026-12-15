import { applyPerformancePolicy, oeeAfterPolicy, type ResolvedOee } from '@/services/productivity/oee-settings';
import type { FlameOee } from '@/services/productivity/kpi';
/** Reuse the approved engine/display policy; do not average or cap ratios. */
export function premiumOee(k: FlameOee, settings?: ResolvedOee) {
  const performance = applyPerformancePolicy(k.performance, settings?.performanceOver100 ?? 'show_flagged');
  return {
    oee: oeeAfterPolicy(k.availability, performance, k.quality),
    availability:k.availability, performance, quality:k.quality,
  };
}
