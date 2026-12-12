import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Boxes } from 'lucide-react';
import { useBounds, useSettings } from '@/app/queries';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Select, TextInput } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { getDb } from '@/database/client';
import { CATALOG_KEY, normalize, type ConstructionCatalog } from '@/features/program-investigation/catalog';
import { CompactProgramCard, KpiProgramCard, ProgramListRow } from '@/features/programs/ProgramCards';
import { ProgramProfile } from '@/features/programs/ProgramProfile';
import { ComparisonView } from '@/features/programs/Comparison';
import type { CompareItem } from '@/repositories/program-compare.repo';
import type { ProgramCard } from '@/repositories/program-explorer.repo';
import { listTargets } from '@/repositories/performance-targets.repo';
import { programCards, sortCards, type ExplorerGrouping, type ExplorerSort } from '@/repositories/program-explorer.repo';
import { getRawSetting } from '@/repositories/settings.repo';
import { shiftISO } from '@/utils/dates';
import { date } from '@/utils/format';
import { usePageSession } from '@/hooks/use-page-session';

type Preset = '7' | '14' | '28' | '91' | '182' | '365' | 'custom';
const PRESETS: { value: Preset; label: string }[] = [
  { value: '7', label: '7 d' }, { value: '14', label: '14 d' }, { value: '28', label: '28 d' }, { value: '91', label: '3 m' }, { value: '182', label: '6 m' }, { value: '365', label: '12 m' }, { value: 'custom', label: 'Custom' },
];
const PAGE = 24;

/**
 * Program Explorer (specification sections 14–15): visual browsing of Program + Class (or program totals) with search,
 * sort and filters; a card opens the program profile. State lives in the URL so a view can be linked to.
 */
export function ProgramExplorerPage() {
  const [params, setParams] = useSearchParams();
  const bounds = useBounds();
  const cfg = useSettings().data?.calcConfig;
  const last = bounds.data?.lastDate ?? '';
  const preset = (params.get('period') as Preset) || '28';
  const grouping = (params.get('group') as ExplorerGrouping) || 'class';
  const view = params.get('view') || 'cards';
  const to = preset === 'custom' ? params.get('to') || last : last;
  const from = preset === 'custom' ? params.get('from') || (last ? shiftISO(last, -27) : '') : last ? shiftISO(last, -(Number(preset) - 1)) : '';
  const selected = params.get('program');
  const set = (patch: Record<string, string | null>) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      for (const [k, v] of Object.entries(patch)) (v === null ? n.delete(k) : n.set(k, v));
      return n;
    }, { replace: true });

  const [query, setQuery] = usePageSession('programs.query', '');
  const [sort, setSort] = usePageSession<ExplorerSort>('programs.sort', 'net');
  const [onlyAbove, setOnlyAbove] = usePageSession('programs.onlyAbove', false);
  const [onlyOpen, setOnlyOpen] = usePageSession('programs.onlyOpen', false);
  const [limit, setLimit] = useState(PAGE);
  const [picked, setPicked] = usePageSession<string[]>('programs.picked', []);
  const [compare, setCompare] = useState<{ title: string; items: CompareItem[] } | null>(null);
  const filter = useMemo(() => ({ from, to, machineIds: [], programIds: [], classIds: [] }), [from, to]);
  const targets = useQuery({ queryKey: ['targets-list'], queryFn: async () => listTargets(await getDb()) });
  const cards = useQuery({
    enabled: Boolean(cfg && from && to && targets.data),
    queryKey: ['program-cards', filter, grouping, cfg, targets.data],
    queryFn: async () => programCards(await getDb(), filter, cfg!, grouping, targets.data!),
  });
  const catalog = useQuery({ queryKey: ['pi-catalog'], queryFn: async () => (await getRawSetting(await getDb(), CATALOG_KEY)) as ConstructionCatalog | null });
  const plmBy = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const r of catalog.data?.rows ?? []) {
      const k = normalize(r['Program Nameplate (Workloss Program)']);
      const plm = r['PLM Code (PPS - Program)'];
      if (k && plm) m.set(k, (m.get(k) ?? new Set()).add(plm));
    }
    return m;
  }, [catalog.data]);

  const list = useMemo(() => {
    const q = normalize(query);
    const filtered = (cards.data ?? []).filter(
      (c) =>
        (!q || normalize(`${c.program} ${c.name ?? ''} ${c.cls ?? ''} ${[...(plmBy.get(normalize(c.program)) ?? [])].join(' ')}`).includes(q)) &&
        (!onlyAbove || c.target.status === 'above_target') &&
        (!onlyOpen || c.openInvestigations > 0),
    );
    return sortCards(filtered, sort);
  }, [cards.data, query, sort, onlyAbove, onlyOpen, plmBy]);
  const card = selected ? (cards.data ?? []).find((c) => c.key === selected) : undefined;
  const itemOf = (c: ProgramCard): CompareItem => ({
    label: c.cls === null ? c.program : `${c.program} · ${c.cls === 'Unclassified' ? 'Unclassified' : `Class ${c.cls}`}`,
    filter: { ...filter, programIds: [c.programId], ...(c.cls !== null ? { classIdExact: c.classId } : {}) },
  });
  const togglePick = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : p.length >= 6 ? p : [...p, k]));
  const pickBox = (c: ProgramCard) => (
    <label className="absolute right-3 bottom-2.5 z-10 flex items-center gap-1 rounded bg-surface/80 px-1 text-2xs text-ink-2" onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" checked={picked.includes(c.key)} onChange={() => togglePick(c.key)} aria-label={`Compare ${itemOf(c).label}`} /> Compare
    </label>
  );
  const periodLabel = from && to ? `${date(from)} – ${date(to)}` : '';

  return (
    <div className="mx-auto max-w-[1600px] px-6 pb-10">
      <div className="sticky top-0 z-20 -mx-6 mb-(--gap) flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-canvas/85 px-6 py-2.5 backdrop-blur">
        <Segmented label="Period" value={preset} onChange={(v) => set({ period: v })} options={PRESETS} />
        {preset === 'custom' && (
          <>
            <span className="w-36"><TextInput type="date" className="h-7" value={from} onChange={(e) => set({ from: e.target.value })} aria-label="From" /></span>
            <span className="w-36"><TextInput type="date" className="h-7" value={to} onChange={(e) => set({ to: e.target.value })} aria-label="To" /></span>
          </>
        )}
        <Segmented label="Grouping" value={grouping} onChange={(v) => set({ group: v, program: null })} options={[{ value: 'class', label: 'Program + Class' }, { value: 'program', label: 'Program total' }]} />
        {!card && (
          <>
            <Segmented label="View" value={view} onChange={(v) => set({ view: v })} options={[{ value: 'cards', label: 'Cards' }, { value: 'compact', label: 'Compact' }, { value: 'list', label: 'List' }]} />
            <span className="w-52"><TextInput className="h-7" placeholder="Search program, class, PLM" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} aria-label="Search programs" /></span>
            <span className="w-40">
              <Select className="h-7" value={sort} onChange={(e) => setSort(e.target.value as ExplorerSort)} aria-label="Sort by">
                <option value="net">Net Workloss</option>
                <option value="rate">Workloss %</option>
                <option value="fgc">Finished goods cost</option>
                <option value="unexplained">Unexplained</option>
                <option value="trend">Worsening trend</option>
                <option value="orders">Orders</option>
                <option value="name">Name</option>
              </Select>
            </span>
            <label className="flex items-center gap-1 text-2xs text-ink-2"><input type="checkbox" checked={onlyAbove} onChange={(e) => setOnlyAbove(e.target.checked)} /> Above target</label>
            <label className="flex items-center gap-1 text-2xs text-ink-2"><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> Open investigations</label>
          </>
        )}
        <span className="ml-auto text-2xs text-ink-3">{periodLabel}{cards.data && !card ? ` · ${list.length} of ${cards.data.length}` : ''}</span>
      </div>

      {compare ? (
        <ComparisonView title={compare.title} items={compare.items} onBack={() => setCompare(null)} />
      ) : cards.isLoading || !cards.data ? (
        <div className="grid gap-(--gap) sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-56" />)}</div>
      ) : card ? (
        <ProgramProfile
          card={card}
          filter={filter}
          periodLabel={periodLabel}
          onBack={() => set({ program: null })}
          siblings={(cards.data ?? []).filter((c) => c.programId === card.programId && c.cls !== null).map(itemOf)}
          onCompare={(title, items) => setCompare({ title, items })}
        />
      ) : !cards.data.length ? (
        <Card><EmptyState icon={Boxes} title="No programs in this period">Choose a longer period or import Workloss data.</EmptyState></Card>
      ) : view === 'list' ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-2xs text-ink-3"><tr>{['Program', 'Net Workloss', 'Workloss %', 'FG cost', 'Unexplained', 'Orders', 'Trend', 'Target', 'Weeks'].map((h, i) => <th key={h} className={`px-2.5 py-1.5 font-medium ${i >= 1 && i <= 5 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
            <tbody>{list.slice(0, limit).map((c) => <ProgramListRow key={c.key} c={c} onOpen={() => set({ program: c.key })} />)}</tbody>
          </table>
        </Card>
      ) : (
        <div className={view === 'compact' ? 'grid gap-2 sm:grid-cols-3 xl:grid-cols-6' : 'grid gap-(--gap) sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'}>
          {list.slice(0, limit).map((c) =>
            <div key={c.key} className="relative">
              {view === 'compact' ? <CompactProgramCard c={c} onOpen={() => set({ program: c.key })} /> : <KpiProgramCard c={c} plm={[...(plmBy.get(normalize(c.program)) ?? [])]} onOpen={() => set({ program: c.key })} />}
              {view !== 'compact' && pickBox(c)}
            </div>,
          )}
        </div>
      )}
      {!card && !compare && picked.length > 0 && (
        <div className="fixed bottom-24 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-xs shadow-pop">
          <span>{picked.length} selected (up to 6)</span>
          <Button size="sm" variant="primary" disabled={picked.length < 2} onClick={() => setCompare({ title: 'Program comparison', items: (cards.data ?? []).filter((c) => picked.includes(c.key)).map(itemOf) })}>Compare</Button>
          <Button size="sm" variant="ghost" onClick={() => setPicked([])}>Clear</Button>
        </div>
      )}
      {!card && !compare && list.length > limit && (
        <div className="mt-3 flex justify-center"><Button size="sm" onClick={() => setLimit(limit + PAGE * 2)}>Show more ({list.length - limit} left)</Button></div>
      )}
    </div>
  );
}
