import { Flame } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { useFlameData, useFlameSelection, type MachineChoice } from '@/features/flame/data';
import { OrderSheet } from '@/features/flame/OrderSheet';
import { CascadeCard, KpiTiles, OrdersCard, PillarsCard, ProgramsCard, ShiftsCard, TrendCard } from '@/features/flame/sections';
import { KpiStatusBadge, monthLabel } from '@/features/productivity/labels';
import { useResolvedOee } from '@/features/productivity/oee';
import { OeeStudioCard, SixBigLossesCard } from '@/features/flame/OeeStudio';
import { CaptureEvidenceButton } from '@/features/evidence/CaptureEvidence';
import type { FlameOrder } from '@/services/productivity/flame';
import { usePageSession } from '@/hooks/use-page-session';
import { CoachButton } from '@/features/coach/PlantCoach';
import { FlamePremiumSummary } from '@/features/flame/FlamePremiumSummary';
import { flameChartEngine, type FlameChartEngine } from '@/features/flame/flame-chart-model';
import { isTauri } from '@tauri-apps/api/core';

/**
 * Flame Productivity (Manufacturing Performance Studio, phase 2): OEE of the flame laminators SLF01 and SLF02 from the
 * imported Cognos OEE and machine event exports. Reads productivity data only; Workloss figures are not touched.
 */
export function FlameProductivityPage() {
  const sel = useFlameSelection();
  const q = useFlameData(sel.filter, sel.previousFilter);
  const [program, setProgram] = usePageSession<string | null>('flame.program', null);
  const [order, setOrder] = useState<FlameOrder | null>(null);
  const [presentation, setPresentation] = useState<'premium' | 'classic'>(() => {
    try { return localStorage.getItem('wms.flame.presentation') === 'classic' ? 'classic' : 'premium'; } catch { return 'premium'; }
  });
  const changePresentation = (next: 'premium' | 'classic') => {
    setPresentation(next);
    try { localStorage.setItem('wms.flame.presentation', next); } catch { /* session only */ }
  };
  const [engine,setEngine]=usePageSession<FlameChartEngine>('flame.chart-engine',flameChartEngine(null));
  const activeEngine=presentation==='classic'?'classic':engine;
  const d = q.data;
  const days = d ? [...new Set(d.daily.map((r) => r.date))].sort() : [];
  // Targets of the last day shown: the machine when one is selected, otherwise the flame process (CC Group FLM).
  const oeeSettings = useResolvedOee(sel.machine === 'both' ? { process: 'FLM' } : { machine: sel.machine, process: 'FLM' }, days[days.length - 1]);

  return (
    <div className="mx-auto max-w-[1600px] px-6 pb-10">
      <div className="sticky top-0 z-20 -mx-6 mb-(--gap) flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-canvas/85 px-6 py-2.5 backdrop-blur">
        <Segmented label="Period" value={sel.period} onChange={(v) => { sel.setPeriod(v); setProgram(null); }} options={[{ value: 'all', label: 'All months' }, ...sel.periods.map((p) => ({ value: p, label: monthLabel(p) }))]} />
        <Segmented<MachineChoice> label="Machine" value={sel.machine} onChange={(v) => { sel.setMachine(v); setProgram(null); }} options={[{ value: 'both', label: 'SLF01 + SLF02' }, { value: 'SLF01', label: 'SLF01' }, { value: 'SLF02', label: 'SLF02' }]} />
        <span className="text-2xs text-ink-3">{days.length ? `RunDate ${days[0]} to ${days[days.length - 1]} · ${d!.orders.length} orders` : ''}</span>
        <span className="ml-auto flex items-center gap-2">
          {days.length ? <CaptureEvidenceButton recipe={{ builder: 'oee' }} scope={{ filter: { from: days[0]!, to: days[days.length - 1]!, machineIds: [], programIds: [], classIds: [] }, label: sel.machine === 'both' ? 'SLF01 + SLF02' : sel.machine, machineCode: sel.machine === 'both' ? null : sel.machine }} /> : null}
          {days.length ? <CoachButton filter={{ from: days[0]!, to: days[days.length - 1]!, machineIds: [], programIds: [], classIds: [] }} /> : null}
          <Segmented<'premium' | 'classic'> label="Flame presentation" value={presentation} onChange={changePresentation} options={[{value:'premium',label:'Premium'},{value:'classic',label:'Classic'}]} />
          {presentation==='premium'&&<Segmented<FlameChartEngine> label="Flame chart engine" value={engine} onChange={setEngine} options={[{value:'echarts',label:'ECharts'},{value:'classic',label:'Classic charts'}]}/>}
          <KpiStatusBadge id="flame_oee" />
        </span>
      </div>

      {q.isLoading ? (
        <div className="grid gap-(--gap) sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>
      ) : !d?.total ? (
        <Card>
          <EmptyState icon={Flame} title="No flame OEE data yet">
            Import the Cognos productivity exports in <Link to="/settings?section=productivity" className="underline underline-offset-2">Settings › Productivity sources</Link>. Their status and
            data quality are in <Link to="/productivity" className="underline underline-offset-2">Productivity Data</Link>.
            {import.meta.env.DEV && !isTauri() ? <p className="mt-3"><a className="font-medium underline underline-offset-2" href={window.location.pathname + '?productivityDemo=1#/flame'}>Open isolated productivity demo</a> — synthetic OEE, events and program data; no changes to your existing database.</p> : null}
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-(--gap)">
          {presentation === 'premium' ? <FlamePremiumSummary engine={activeEngine} k={d.total} previous={d.previousTotal} previousLabel={sel.previous ? monthLabel(sel.previous) : null} settings={oeeSettings} scope={sel.machine === 'both' ? 'SLF01 + SLF02' : sel.machine} from={days[0]} to={days[days.length-1]} orders={d.orders.length} /> : <KpiTiles k={d.total} prev={d.previousTotal} prevLabel={sel.previous ? monthLabel(sel.previous) : null} settings={oeeSettings} />}
          <OeeStudioCard daily={d.daily} settings={oeeSettings} />
          <TrendCard engine={activeEngine} daily={d.daily} machine={sel.machine} />
          <PillarsCard daily={d.daily} />
          <CascadeCard k={d.total} events={d.events} />
          <SixBigLossesCard filter={sel.filter} k={d.total} />
          <ProgramsCard programs={d.programs} selected={program} onSelect={setProgram} />
          <OrdersCard orders={d.orders} program={program} onClearProgram={() => setProgram(null)} onOpen={setOrder} />
          <ShiftsCard oee={d.oeeRows} events={d.events} crew={d.crew} />
          <p className="text-2xs text-ink-3">
            Source: active OEE and Machine Run Details snapshots (<Link to="/productivity" className="underline underline-offset-2">Productivity Data</Link>). Flame OEE definition approved in
            Settings › Productivity sources; End Of Shift and Break are planned stops; quantities in yards.
          </p>
        </div>
      )}
      <OrderSheet order={order} oeeRows={d?.oeeRows ?? []} events={d?.events ?? []} onClose={() => setOrder(null)} />
    </div>
  );
}
