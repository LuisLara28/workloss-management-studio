import { AlertTriangle, BadgeCheck, Ban, Clock3, History, ShieldCheck, UserCheck } from 'lucide-react';
import { hours as fmtHours, num as fmtNum } from '@/utils/format';
import { useSettings } from '@/app/queries';
import { Badge } from '@/components/ui/badge';
import type { SnapshotRow } from '@/repositories/productivity.repo';
import { CONTRACTS, type SourceId } from '@/services/productivity/contracts';
import type { Ratio } from '@/services/productivity/kpi';
import type { KpiId } from '@/services/productivity/kpi-definitions';

export { KPI_DEFINITIONS, type KpiId } from '@/services/productivity/kpi-definitions';

/** Plain names of the five Cognos sources. */
export const SOURCE_LABEL: Record<SourceId, string> = {
  oee: 'OEE',
  events: 'Machine events',
  inspection: 'Inspection efficiency',
  rolls: 'Roll production',
  setup: 'Flame setup',
};
export const sourceReport = (s: SourceId) => CONTRACTS[s].reports[0] ?? CONTRACTS[s].label;

/**
 * The trust level of a snapshot, in words a reader can act on. Verified: every row checked by the app. Manually
 * confirmed: the rows were checked, but the Cognos filter scope rests on a person's confirmation. Neither rejected,
 * superseded nor held files ever count in a figure.
 */
export type Trust = 'verified' | 'confirmed' | 'review' | 'rejected' | 'superseded';
export function trustOf(s: Pick<SnapshotRow, 'status' | 'scope'>): Trust {
  if (s.status === 'active') return s.scope === 'manually_confirmed' ? 'confirmed' : 'verified';
  return s.status;
}
export const TRUST_LABEL: Record<Trust, string> = {
  verified: 'Verified',
  confirmed: 'Manually confirmed',
  review: 'Needs review',
  rejected: 'Rejected',
  superseded: 'Superseded',
};
export const TRUST_HELP: Record<Trust, string> = {
  verified: 'Active. Every row passed the checks of the specification (hash, header, dates, plant, record count).',
  confirmed: 'Active. Every row passed the checks; the Cognos filter scope was confirmed by a person, not by the export itself.',
  review: 'Held. Valid rows, but the period is not a calendar month or a month to date, or its scope is not confirmed. Not counted.',
  rejected: 'Failed a check. Kept with its reasons only; never counted.',
  superseded: 'Valid, replaced by a newer download of the same month. Kept for audit; not counted.',
};

export function TrustBadge({ trust, short }: { trust: Trust; short?: boolean }) {
  const icon = { verified: ShieldCheck, confirmed: UserCheck, review: Clock3, rejected: Ban, superseded: History }[trust];
  const Icon = icon;
  const tone = { verified: 'good', confirmed: 'outline', review: 'warn', rejected: 'bad', superseded: 'neutral' }[trust] as 'good' | 'outline' | 'warn' | 'bad' | 'neutral';
  return (
    <Badge tone={tone} title={TRUST_HELP[trust]}>
      <Icon size={11} strokeWidth={2} aria-hidden />
      {short && trust === 'confirmed' ? 'Confirmed' : TRUST_LABEL[trust]}
    </Badge>
  );
}

/** Every KPI of phase 1 carries this badge until the business decisions of the specification are approved. */
export function PreliminaryBadge() {
  return (
    <Badge tone="warn" title="Calculated from the imported records with the Cognos definitions; not approved as an official KPI yet.">
      <AlertTriangle size={11} strokeWidth={2} aria-hidden /> Preliminary
    </Badge>
  );
}



/** Approved (with the day and definition in its tooltip) or Preliminary, from the approvals stored in Settings. */
export function KpiStatusBadge({ id }: { id: KpiId }) {
  const approval = useSettings().data?.kpiApprovals[id];
  if (!approval) return <PreliminaryBadge />;
  return (
    <Badge tone="good" title={`Approved on ${approval.approvedOn}. ${approval.definition}`}>
      <BadgeCheck size={11} strokeWidth={2} aria-hidden /> Approved
    </Badge>
  );
}
export function useKpiApproved(id: KpiId): boolean {
  return Boolean(useSettings().data?.kpiApprovals[id]);
}

export const SEVERITY_TONE = { critical: 'bad', warning: 'warn', info: 'neutral' } as const;

/** What each anomaly code means, in one line. */
export const ANOMALY_LABEL: Record<string, string> = {
  duplicate_key: 'Repeated candidate key',
  coverage_gap: 'Days without rows in the period',
  oee_outside_flame_scope: 'Machine outside Flame OEE scope',
  oee_missing_component: 'OEE component blank',
  oee_nonpositive_run_hours: 'RunHours zero or negative',
  oee_performance_over_100: 'Performance above 100%',
  oee_quality_over_100: 'Quality above 100%',
  oee_over_100: 'Row OEE above 100%',
  oee_ratio_mismatch: 'Ratio in file differs from components',
  event_missing_elapsed: 'Event without duration',
  event_negative_elapsed: 'Negative event duration',
  event_over_24h: 'Event longer than 24 h',
  event_unknown_status: 'Unknown event status',
  event_downtime_without_reason: 'Downtime without reason',
  inspection_outside_scope: 'Machine outside SLI01–SLI08',
  inspection_staffed_identity: 'Staffed hours do not add up',
  inspection_tasks_sum: 'Task hours do not add up',
  inspection_missing_quantity: 'Actual Quantity blank',
  inspection_web_moving: 'Web Moving hours differ from quantity / speed',
  roll_yd_without_conversion: 'YD roll without conversion',
  roll_unconverted_uom: 'Unit other than yards',
  roll_id_repeated: 'Roll ID repeated',
  setup_blank_document: 'Setup without document',
  setup_negative_qty: 'Negative setup quantity',
};
export const anomalyLabel = (code: string) => ANOMALY_LABEL[code] ?? code.replace(/_/g, ' ');

/** A month key as a short label (2026-11 → Nov 2026). */
export function monthLabel(key: string | null | undefined): string {
  if (!key) return 'Other range';
  const [y, m] = key.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[Number(m) - 1] ?? m} ${y}`;
}

/** A ratio as a percentage, or a dash whose tooltip says why it cannot be calculated. */
export function RatioCell({ r, decimals = 2 }: { r: Ratio; decimals?: number }) {
  if (r.value === null) {
    return (
      <span className="text-ink-3" title={r.reason}>
        —
      </span>
    );
  }
  const over = r.value > 1;
  return (
    <span className={over ? 'text-warn-ink' : undefined} title={over ? 'Above 100%: kept as calculated, never clipped.' : undefined}>
      {(r.value * 100).toFixed(decimals)}%
    </span>
  );
}

export const hours = (n: number | null | undefined, decimals = 2) => fmtHours(n === null || n === undefined ? n : Number(n), decimals);
export const count = (n: number | null | undefined) => fmtNum(n === null || n === undefined ? n : Number(n));
