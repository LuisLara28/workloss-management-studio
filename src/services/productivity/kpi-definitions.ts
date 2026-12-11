/** Productivity KPIs whose definition can be approved in Settings › Productivity sources, with the definition approved. */
export const KPI_DEFINITIONS = [
  {
    id: 'flame_oee', label: 'Flame OEE (availability, performance, quality)', where: 'Flame Productivity; Productivity Data › Preliminary KPIs',
    definition: 'Availability = RunHours / (RunHours + DownHours − BreakHours): End Of Shift and Break are planned stops, not losses. Performance = StdHours / RunHours. Quality = FQRun / QtyRun. OEE = A × P × Q. Quantities in yards. Ratios of sums, never averaged or clipped.',
  },
  {
    id: 'flame_shifts', label: 'Shift assignment (by shift, supervisor and leader)', where: 'Flame Productivity › By shift; Downtime › By shift',
    definition: 'Each event counts in the shift where it started, on the plant clock (event clock set below; Day 07:00–19:00). Standard hours and yards of each order and day are shared out by its running time per shift.',
  },
  {
    id: 'event_time', label: 'Machine event time, downtime by reason and event-log availability', where: 'Downtime; Flame Productivity; Productivity Data › Preliminary KPIs',
    definition: 'ElapsedTime summed by machine, status and reason, on the event start date. Each DownTime description is classified in Settings › Downtime classification: planned or unplanned, and separately availability loss, performance loss or excluded from planned time (End Of Shift and Break: planned, excluded). Descriptions not classified yet count as unplanned availability loss. Availability = (Running + performance-loss stops) ÷ (Running + performance-loss stops + availability-loss stops).',
  },
  {
    id: 'inspection_ratio', label: 'Inspection standard-time ratio', where: 'Productivity Data › Preliminary KPIs',
    definition: '(Web Moving HRS + Tasks @ Standard HRS) / Staffed HRS for SLI01–SLI08; Staffed HRS includes breaks.',
  },
] as const;
export type KpiId = (typeof KPI_DEFINITIONS)[number]['id'];
export const kpiDefinition = (id: KpiId) => KPI_DEFINITIONS.find((k) => k.id === id)!.definition;
