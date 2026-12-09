import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { getDb } from '@/database/client';
import { PQ, useActivePeriods } from '@/features/productivity/state';
import { crewSchedule, flameDaily, flameEvents, flameOeeRows, flameOrders } from '@/repositories/productivity-flame.repo';
import type { ProdFilter } from '@/repositories/productivity-kpi.repo';
import { FLAME_MACHINES } from '@/services/productivity/contracts';
import { buildOrders, buildPrograms, sumAll } from '@/services/productivity/flame';
import { flameOeeFrom } from '@/services/productivity/kpi';

export type MachineChoice = 'both' | (typeof FLAME_MACHINES)[number];

/** Period (a month or all imported months) and machine, kept in the URL so a view can be linked to. */
export function useFlameSelection() {
  const [params, setParams] = useSearchParams();
  const periods = useActivePeriods();
  const all = periods.data ?? [];
  const rawPeriod = params.get('period') ?? 'all';
  const period = rawPeriod === 'all' || all.includes(rawPeriod) ? rawPeriod : 'all';
  const rawMachine = params.get('machine') ?? 'both';
  const machine: MachineChoice = (FLAME_MACHINES as readonly string[]).includes(rawMachine) ? (rawMachine as MachineChoice) : 'both';
  const set = (key: 'period' | 'machine', value: string) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      n.set(key, value);
      return n;
    }, { replace: true });
  const filter: ProdFilter = { ...(period === 'all' ? {} : { periodKeys: [period] }), ...(machine === 'both' ? {} : { machines: [machine] }) };
  const idx = all.indexOf(period);
  const previous = idx > 0 ? all[idx - 1]! : null;
  const previousFilter: ProdFilter | null = previous ? { ...filter, periodKeys: [previous] } : null;
  return { periods: all, period, machine, filter, previous, previousFilter, setPeriod: (v: string) => set('period', v), setMachine: (v: MachineChoice) => set('machine', v) };
}

/** Every query of the page for one selection; all from the active snapshots, recalculated on each import. */
export function useFlameData(filter: ProdFilter, previousFilter: ProdFilter | null) {
  return useQuery({
    queryKey: [...PQ, 'flame', filter, previousFilter],
    queryFn: async () => {
      const db = await getDb();
      const [daily, orderRows, events, oeeRows, crew, prevDaily] = await Promise.all([
        flameDaily(db, filter), flameOrders(db, filter), flameEvents(db, filter), flameOeeRows(db, filter), crewSchedule(db),
        previousFilter ? flameDaily(db, previousFilter) : Promise.resolve([]),
      ]);
      const totalSums = sumAll(daily);
      const prevSums = sumAll(prevDaily);
      const orders = buildOrders(orderRows);
      return {
        daily, events, oeeRows, crew, orders,
        programs: buildPrograms(orders),
        total: totalSums ? flameOeeFrom(totalSums) : null,
        previousTotal: prevSums ? flameOeeFrom(prevSums) : null,
      };
    },
  });
}
