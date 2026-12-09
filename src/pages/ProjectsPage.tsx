import { usePageSession } from '@/hooks/use-page-session';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSettings } from '@/app/queries';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Tabs } from '@/components/ui/tabs';
import { getDb } from '@/database/client';
import { useImprovementPanel } from '@/features/improvement/improvement-panel';
import { NewProjectDialog } from '@/features/projects/NewProjectDialog';
import { useModuleView } from '@/hooks/use-module-view';
import { GanttView, PortfolioView, ProgressView, SavingsView, type SavingsRange } from '@/features/projects/views';
import { listMilestones, listProjects, listSavingsEntries } from '@/repositories/projects.repo';
import { fiscalYearStart, monthOf, todayISO } from '@/utils/dates';
import { date, money, num } from '@/utils/format';

type Scope = 'active' | 'completed' | 'all';
const ACTIVE = new Set(['idea', 'planned', 'in_progress', 'on_hold']);

export function ProjectsPage() {
  const panel = useImprovementPanel();
  const settings = useSettings();
  const [view, setView, views] = useModuleView('projects');
  const [search, setSearch] = usePageSession('projects.search', '');
  const [scope, setScope] = usePageSession<Scope>('projects.scope', 'active');
  const [range, setRange] = usePageSession<SavingsRange>('projects.range', 'fy');
  const [creating, setCreating] = useState(false);

  const projects = useQuery({ queryKey: ['projects', 'list', search], placeholderData: (p) => p, queryFn: async () => listProjects(await getDb(), { search }) });
  const allProjects = useQuery({ queryKey: ['projects', 'all'], queryFn: async () => listProjects(await getDb()) });
  const milestones = useQuery({ queryKey: ['milestones', 'all'], queryFn: async () => listMilestones(await getDb()) });
  const savings = useQuery({ queryKey: ['savings', 'all'], queryFn: async () => listSavingsEntries(await getDb()) });

  const rows = useMemo(() => {
    const all = projects.data ?? [];
    if (scope === 'active') return all.filter((r) => ACTIVE.has(r.status));
    if (scope === 'completed') return all.filter((r) => r.status === 'completed' || r.status === 'cancelled');
    return all;
  }, [projects.data, scope]);

  const today = todayISO();
  const fyStart = fiscalYearStart(today, settings.data?.fiscalYearStartMonth ?? 1);
  const [ty, tm] = today.split('-').map(Number) as [number, number];
  const monthShift = (y: number, m: number, n: number) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
  const [fy, fm] = fyStart.split('-').map(Number) as [number, number];
  const period: { from: string | null; to: string | null } =
    range === 'fy' ? { from: monthOf(fyStart), to: monthShift(fy, fm, 11) } : range === '12m' ? { from: monthShift(ty, tm, -11), to: today.slice(0, 7) } : { from: null, to: null };
  const rangeLabel =
    range === 'fy'
      ? `Fiscal year ${date(`${period.from}-01`, 'MMM yyyy')} – ${date(`${period.to}-01`, 'MMM yyyy')}`
      : range === '12m'
        ? `${date(`${period.from}-01`, 'MMM yyyy')} – ${date(`${period.to}-01`, 'MMM yyyy')}`
        : 'All time';

  const all = allProjects.data ?? [];
  const activeCount = all.filter((r) => ACTIVE.has(r.status)).length;
  const counted = all.reduce((s, r) => s + r.savings.combined, 0);

  return (
    <div className="mx-auto max-w-[1700px] px-6 pt-3 pb-8">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs
          value={view}
          onChange={setView}
          className="mr-2 border-b-0"
          items={[...views]}
        />
        {view === 'portfolio' || view === 'gantt' ? (
          <>
            <label className="flex h-7 w-64 items-center gap-2 rounded-md border border-line bg-surface px-2.5 focus-within:border-line-strong">
              <Search size={13} className="text-ink-3" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ID, name, owner or objective" aria-label="Search projects" className="flex-1 bg-transparent text-xs outline-none placeholder:text-ink-3" />
            </label>
            <Segmented
              label="Scope"
              value={scope}
              onChange={setScope}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'completed', label: 'Closed' },
                { value: 'all', label: 'All' },
              ]}
            />
          </>
        ) : null}
        {view === 'savings' ? (
          <Segmented
            label="Savings period"
            value={range}
            onChange={setRange}
            options={[
              { value: 'fy', label: 'Fiscal year' },
              { value: '12m', label: 'Last 12 months' },
              { value: 'all', label: 'All time' },
            ]}
          />
        ) : null}
        <span className="ml-2 text-xs text-ink-3">
          <span className="font-medium text-ink tabular">{num(activeCount)}</span> active, <span className="font-medium text-ink tabular">{money(counted)}</span> counted savings to date
        </span>
        <Button variant="primary" size="sm" className="ml-auto" onClick={() => setCreating(true)}>
          <Plus size={13} /> New project
        </Button>
      </div>
      {view === 'portfolio' ? <PortfolioView rows={rows} loading={projects.isLoading} onOpen={panel.openProject} /> : null}
      {view === 'gantt' ? <GanttView rows={rows} milestones={milestones.data ?? []} onOpen={panel.openProject} /> : null}
      {view === 'progress' ? <ProgressView rows={all} milestones={milestones.data ?? []} onOpen={panel.openProject} /> : null}
      {view === 'savings' ? <SavingsView rows={all} entries={savings.data ?? []} fromMonth={period.from} toMonth={period.to} rangeLabel={rangeLabel} onOpen={panel.openProject} /> : null}
      <NewProjectDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
