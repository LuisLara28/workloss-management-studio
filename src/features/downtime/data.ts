import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { getDb } from '@/database/client';
import { PQ, useActivePeriods } from '@/features/productivity/state';
import { eventList, eventMachines, eventsByProgram, eventsByStartHour, eventsDaily, programOrderCounts } from '@/repositories/productivity-downtime.repo';
import type { ProdFilter } from '@/repositories/productivity-kpi.repo';

/** Period, CC Group and machine, kept in the URL so a view can be linked to. */
export function useDowntimeSelection() {
  const [params, setParams] = useSearchParams();
  const periods = useActivePeriods();
  const machines = useQuery({ queryKey: [...PQ, 'event-machines'], queryFn: async () => eventMachines(await getDb()) });
  const all = periods.data ?? [];
  const list = machines.data ?? [];
  const groups = [...new Set(list.map((m) => m.cc_group ?? ''))].filter(Boolean).sort();
  const rawPeriod = params.get('period') ?? 'all';
  const period = rawPeriod === 'all' || all.includes(rawPeriod) ? rawPeriod : 'all';
  const rawGroup = params.get('group') ?? 'all';
  const group = rawGroup === 'all' || groups.includes(rawGroup) ? rawGroup : 'all';
  const inGroup = list.filter((m) => group === 'all' || m.cc_group === group).map((m) => m.machine);
  const rawMachine = params.get('machine') ?? 'all';
  const machine = rawMachine === 'all' || inGroup.includes(rawMachine) ? rawMachine : 'all';
  const set = (patch: Record<string, string>) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      for (const [k, v] of Object.entries(patch)) n.set(k, v);
      return n;
    }, { replace: true });
  const machinesOf = machine !== 'all' ? [machine] : group !== 'all' ? inGroup : [];
  const filter: ProdFilter = { ...(period === 'all' ? {} : { periodKeys: [period] }), ...(machinesOf.length ? { machines: machinesOf } : {}) };
  return {
    periods: all, groups, period, group, machine, inGroup, filter, ready: machines.isSuccess && periods.isSuccess,
    groupMachines: (g: string) => list.filter((m) => m.cc_group === g).map((m) => m.machine),
    setPeriod: (v: string) => set({ period: v }),
    setGroup: (v: string) => set({ group: v, machine: 'all' }),
    setMachine: (v: string) => set({ machine: v }),
  };
}

export function useDowntimeData(filter: ProdFilter, enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: [...PQ, 'downtime', filter],
    queryFn: async () => {
      const db = await getDb();
      const [daily, hourly, programs, programOrders, long, noDuration, noReason] = await Promise.all([
        eventsDaily(db, filter), eventsByStartHour(db, filter), eventsByProgram(db, filter), programOrderCounts(db, filter),
        eventList(db, filter, { kind: 'long', limit: 0 }), eventList(db, filter, { kind: 'no_duration', limit: 0 }), eventList(db, filter, { kind: 'no_reason', limit: 0 }),
      ]);
      return { daily, hourly, programs, programOrders, issues: { long: long.total, noDuration: noDuration.total, noReason: noReason.total, noReasonHours: noReason.hours } };
    },
  });
}
