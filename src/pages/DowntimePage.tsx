import { TimerOff } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Tabs } from '@/components/ui/tabs';
import { DOWNTIME_VIEWS, downtimeView, type DowntimeView } from '@/features/downtime/premium-downtime-model';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Select } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { useDowntimeData, useDowntimeSelection, useTimeModel } from '@/features/downtime/data';
import { PremiumDowntime } from '@/features/downtime/PremiumDowntime';
import type {DowntimeChartEngine} from '@/features/downtime/downtime-chart-model';
import { usePageSession } from '@/hooks/use-page-session';
import { TimeModelCard } from '@/features/downtime/TimeModelCard';
import { DowntimeAnalyticsCard } from '@/features/downtime/AnalyticsCard';
import { CaptureEvidenceButton } from '@/features/evidence/CaptureEvidence';
import { useResolvedOee } from '@/features/productivity/oee';
import { daysOfMonths } from '@/services/productivity/time-model';
import { EventsSheet, type EventsOpen } from '@/features/downtime/EventsSheet';
import { DowntimeShiftsCard, DowntimeTiles, DowntimeTrendCard, IssuesCard, MachinesCard, MatrixCard, ParetoCard, ProgramsCard } from '@/features/downtime/sections';
import { monthLabel } from '@/features/productivity/labels';
import type { EventListQuery } from '@/repositories/productivity-downtime.repo';
import { NO_REASON, totals } from '@/services/productivity/downtime';

/**
 * Downtime (Manufacturing Performance Studio): every machine of the Cognos machine event log, classified by
 * Settings › Downtime classification (unclassified descriptions count as unplanned). Reads productivity data only.
 */
export function DowntimePage() {
  const sel = useDowntimeSelection();
  const q = useDowntimeData(sel.filter, sel.ready);
  const [presentation,setPresentation]=usePageSession<'premium'|'classic'>('downtime.presentation','premium');
  const [engine,setEngine]=usePageSession<DowntimeChartEngine>('downtime.chart-engine','echarts');
  const activeEngine=presentation==='classic'?'classic':engine;
  const [params,setParams]=useSearchParams();
  const view=downtimeView(params.get('view'));
  const setView=(next:DowntimeView)=>setParams(p=>{const n=new URLSearchParams(p);n.set('view',next);return n;},{replace:true});
  const show=(v:DowntimeView)=>presentation==='classic'||view===v;
  const tm = useTimeModel(sel.filter, sel.months, sel.selectedMachines, sel.ready && show('time-model'));
  const oeeSettings = useResolvedOee({ machine: sel.machine !== 'all' ? sel.machine : null, process: sel.group !== 'all' ? sel.group : null }, daysOfMonths(sel.months).at(-1));
  const [events, setEvents] = useState<EventsOpen | null>(null);
  const d = q.data;
  const t = useMemo(() => (d ? totals(d.daily) : null), [d]);
  const scope = `${sel.period === 'all' ? 'All months' : monthLabel(sel.period)} · ${sel.machine !== 'all' ? sel.machine : sel.group !== 'all' ? `${sel.group} machines` : 'all machines'}`;
  const openEvents = (query: EventListQuery, title: string, machine?: string) =>
    setEvents({ query, title, filter: machine ? { ...sel.filter, machines: [machine] } : sel.filter, scope: machine ? `${sel.period === 'all' ? 'All months' : monthLabel(sel.period)} · ${machine}` : scope });

  return (
    <div className="mx-auto max-w-[1600px] px-6 pb-10">
      <div className="sticky top-0 z-20 -mx-6 mb-(--gap) flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-canvas/85 px-6 py-2.5 backdrop-blur">
        <Segmented label="Period" value={sel.period} onChange={sel.setPeriod} options={[{ value: 'all', label: 'All months' }, ...sel.periods.map((p) => ({ value: p, label: monthLabel(p) }))]} />
        <Segmented
          label="CC Group"
          value={sel.group}
          onChange={sel.setGroup}
          options={[{ value: 'all', label: 'All groups' }, ...sel.groups.map((g) => ({ value: g, label: g }))]}
        />
        <div className="w-44">
        <Select value={sel.machine} onChange={(e) => sel.setMachine(e.target.value)} className="h-7" aria-label="Machine">
          <option value="all">{sel.group === 'all' ? 'All machines' : `All ${sel.group} machines`}</option>
          {sel.inGroup.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </Select>
        </div>
        <span className="text-2xs text-ink-3">{sel.group !== 'all' ? sel.groupMachines(sel.group).join(', ') : ''}</span>
        <Segmented<'premium'|'classic'> label="Downtime presentation" value={presentation} onChange={setPresentation} options={[{value:'premium',label:'Premium'},{value:'classic',label:'Classic'}]}/>
        {presentation==='premium'&&(view==='summary'||view==='loss-analysis')&&<Segmented<DowntimeChartEngine> label="Downtime chart engine" value={engine} onChange={setEngine} options={[{value:'echarts',label:'ECharts'},{value:'classic',label:'Classic charts'}]}/>}
        {presentation==='premium'?<Tabs<DowntimeView> className="w-full" value={view} onChange={setView} items={[...DOWNTIME_VIEWS]}/>:null}
      </div>

      {!sel.ready || q.isLoading ? (
        <div className="grid gap-(--gap) sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>
      ) : !d || !t || !t.events ? (
        <Card>
          <EmptyState icon={TimerOff} title="No machine events in this selection">
            Import the Cognos productivity exports in <Link to="/settings?section=productivity" className="underline underline-offset-2">Settings › Productivity sources</Link>.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-(--gap)">
          {d.daily.length ? (
            <div className="flex justify-end">
              <CaptureEvidenceButton
                recipe={{ builder: 'downtime' }}
                scope={{
                  filter: { from: d.daily.reduce((a, r) => (r.date < a ? r.date : a), d.daily[0]!.date), to: d.daily.reduce((a, r) => (r.date > a ? r.date : a), d.daily[0]!.date), machineIds: [], programIds: [], classIds: [] },
                  label: sel.machine !== 'all' ? sel.machine : 'All machines',
                  machineCode: sel.machine !== 'all' ? sel.machine : null,
                }}
              />
            </div>
          ) : null}
          {presentation==='classic'?<DowntimeTiles t={t}/>:view==='summary'?<PremiumDowntime engine={activeEngine} rows={d.daily} programs={d.programs} orderCounts={d.programOrders} scope={scope} onOpen={openEvents} onMachine={sel.setMachine} onView={setView}/>:null}
          {show('time-model')?<TimeModelCard model={tm.data} loading={tm.isLoading} settings={oeeSettings}/>:null}
          {show('loss-analysis')?<><ParetoCard rows={d.daily} onOpen={openEvents}/><DowntimeAnalyticsCard engine={activeEngine} rows={d.daily} onOpen={openEvents} onMachine={sel.setMachine}/></>:null}
          {show('programs')?<ProgramsCard rows={d.programs} orderCounts={d.programOrders} onOpen={openEvents}/>:null}
          {show('loss-analysis')?<DowntimeTrendCard engine={activeEngine} rows={d.daily}/>:null}
          {show('machines-shifts')?<><div className="grid gap-(--gap) 2xl:grid-cols-2"><MachinesCard rows={d.daily} onMachine={sel.setMachine}/><DowntimeShiftsCard hourly={d.hourly}/></div>
          <MatrixCard rows={d.daily} onCell={(machine,reason)=>openEvents({kind:'reason',reason:reason===NO_REASON?null:reason,unplannedOnly:true},reason,machine)}/></>:null}
          {show('data-quality')?<>{presentation==='premium'?<Card className="p-4"><h2 className="font-medium">Unclassified downtime</h2><p className="mt-2 text-xl font-semibold tabular">{t.unclassified.toFixed(1)} h · {t.unclassifiedEvents} events</p><p className="mt-1 text-xs text-ink-3">Provisionally counted as unplanned availability loss until classified.</p><div className="mt-3 flex flex-wrap gap-4 text-xs">{t.unclassifiedEvents>0?<button type="button" className="underline" onClick={()=>openEvents({kind:'standard',standardId:null,unplannedOnly:true},'Unclassified downtime')}>Review events</button>:null}<Link to="/settings?section=downtime" className="underline">Downtime classification</Link></div></Card>:null}<IssuesCard counts={d.issues} onOpen={openEvents}/></>:null}
          <p className="text-2xs text-ink-3">
            Source: active Machine Run Details snapshots (<Link to="/productivity" className="underline underline-offset-2">Productivity Data</Link>). Hours are ElapsedTime on the event
            start date; planned or unplanned and the OEE treatment come from{' '}
            <Link to="/settings?section=downtime" className="underline underline-offset-2">Settings › Downtime classification</Link> (End Of Shift and Break planned and excluded, decision of 2026-12-08).
          </p>
        </div>
      )}
      <EventsSheet open={events} onClose={() => setEvents(null)} />
    </div>
  );
}
