import { Check, Database, FlaskConical, LayoutGrid, Plus, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useBounds, useMasterData, useOverview, useSettings } from '@/app/queries';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useDemo } from '@/features/demo/demo-context';
import { FilterBar } from '@/features/filters/FilterBar';
import { useFilters } from '@/features/filters/filters-context';
import { Popover } from '@/components/ui/popover';
import { useAppearance } from '@/features/appearance/appearance';
import { Dashboard, WIDGETS } from '@/features/dashboard/Dashboard';
import { addWidget, PRESET_INFO, PRESET_LAYOUTS, WIDGET_IDS } from '@/features/dashboard/layout';
import { useDashboardLayout } from '@/features/dashboard/store';
import { MotionScope } from '@/features/motion/scope';
import { todayISO } from '@/utils/dates';
import { date, money, num } from '@/utils/format';
import { CoachButton } from '@/features/coach/PlantCoach';
import { PremiumOverview } from '@/features/overview/PremiumOverview';
import { ExecutiveOverview } from '@/features/overview/ExecutiveOverview';
import { overviewPresentation, type OverviewPresentation } from '@/features/overview/executive-model';

export function OverviewPage() {
  const bounds = useBounds();
  const settings = useSettings();
  const master = useMasterData();
  const { filters } = useFilters();
  const demo = useDemo();
  const navigate = useNavigate();
  const { appearance } = useAppearance();
  const [layout, setLayout] = useDashboardLayout(appearance.dashboardLayout);
  const [editing, setEditing] = useState(false);
  // Separate preference: switching views never rewrites the saved Classic widget layout.
  const [presentation, setPresentation] = useState<OverviewPresentation>(() => {
    try { return overviewPresentation(localStorage.getItem('wms.overview.presentation')); } catch { return 'executive'; }
  });
  const premium = presentation === 'workloss';
  const overview = useOverview(presentation === 'executive' ? null : filters, settings.data);
  function changePresentation(next: OverviewPresentation) {
    setPresentation(next);
    setEditing(false);
    try { localStorage.setItem('wms.overview.presentation', next); } catch { /* session only */ }
  }
  const picker = <div role="group" aria-label="Overview presentation" className="flex items-center gap-0.5 rounded-(--r-button) border border-line bg-surface-2 p-0.5">
    {(['executive','workloss','classic'] as const).map(view=><Button key={view} size="sm" variant={presentation===view?'primary':'ghost'} aria-pressed={presentation===view} onClick={()=>changePresentation(view)}>{view==='executive'?'Executive':view==='workloss'?'Workloss':'Classic'}</Button>)}
  </div>;
  const demoNotice = demo.hasDemo ? (
    <div className="mb-3 flex items-center gap-3 rounded-lg border border-dashed border-line-strong px-3.5 py-2 text-xs text-ink-2">
      <FlaskConical size={14} className="shrink-0 text-ink-3" />
      <span className="flex-1">Demo data is loaded: fictional programs and orders{settings.data?.demoMeta ? `, generated for ${date(settings.data.demoMeta.anchorDate, 'MMM d, yyyy')}` : ''}. Your own records are never mixed into it.</span>
      <Button variant="ghost" size="sm" onClick={demo.requestRemove} disabled={demo.busy}>Remove demo data</Button>
    </div>
  ) : null;
  const hidden = WIDGET_IDS.filter((id) => !layout.some((l) => l.id === id));

  const machineOrder = useMemo(() => new Map((master.data?.machines ?? []).map((m, i) => [m.id, i])), [master.data]);

  if (presentation === 'executive') {
    return <Page>{demoNotice}<header className="mb-3 flex flex-wrap items-end gap-3"><div className="mr-auto"><h1 className="wms-page-heading text-[26px] leading-tight font-semibold tracking-[-0.02em]">Executive Overview</h1><p className="label-meta mt-0.5">Operational performance · quality · equipment · improvement</p></div>{picker}</header>
      <MotionScope><ExecutiveOverview /></MotionScope>
      {bounds.data?.orders===0 && !demo.hasDemo && <div className="mt-4 flex flex-wrap items-center gap-2"><Button size="sm" onClick={()=>navigate('/data')}><Database size={14}/> Import Workloss data</Button><Button size="sm" onClick={demo.load} disabled={demo.busy}><FlaskConical size={14}/> {demo.busy?'Loading demo data…':'Load Workloss demo'}</Button></div>}
    </Page>;
  }
  if (bounds.isError || settings.isError) {
    return (
      <Page>
        <div className="mb-3 flex justify-end">{picker}</div>
        <Card>
          <EmptyState icon={Database} title="The database could not be opened">
            {String((bounds.error ?? settings.error)?.message ?? 'Unknown error')}
          </EmptyState>
        </Card>
      </Page>
    );
  }

  if (bounds.data && bounds.data.orders === 0) {
    return (
      <Page>
        <div className="mb-3 flex justify-end">{picker}</div>
        <Card className="mt-2">
          <EmptyState
            icon={FlaskConical}
            title="No production data yet"
            actions={
              <>
                <Button variant="primary" onClick={() => navigate('/data')}>
                  <Database size={14} /> Import files
                </Button>
                <Button onClick={demo.load} disabled={demo.busy}>
                  <FlaskConical size={14} /> {demo.busy ? 'Loading demo data…' : 'Load demo data'}
                </Button>
              </>
            }
          >
            Import Workloss_Full_Detail and Jomar_Defect_Details exports or the master workbook in Data Management, or load the 90-day demo
            dataset to explore first. Demo records are flagged and can be removed at any time without touching your own data.
          </EmptyState>
        </Card>
      </Page>
    );
  }

  const data = overview.data;
  return (
    <Page>
      {demoNotice}
      <header className="mb-3 flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="wms-page-heading text-[26px] leading-tight font-semibold tracking-[-0.02em]">Overview</h1>
          <p className="label-meta mt-0.5">
            {date(todayISO(), 'EEEE, MMMM d')}
            {bounds.data?.lastDate ? `, data through ${date(bounds.data.lastDate, 'MMM d')}` : ''}
          </p>
        </div>
        {picker}
        {editing ? (
          <>
            <Popover
              align="end"
              className="w-80 p-1.5"
              trigger={({ toggle }) => (
                <Button size="sm" onClick={toggle} disabled={!hidden.length}>
                  <Plus size={13} /> Add widget
                </Button>
              )}
            >
              {(close) => (
                <ul className="max-h-96 overflow-y-auto">
                  {hidden.map((id) => (
                    <li key={id}>
                      <button
                        type="button"
                        onClick={() => {
                          setLayout(addWidget(layout, id, WIDGETS[id].defaultSize));
                          close();
                        }}
                        className="w-full rounded-md px-2.5 py-2 text-left hover:bg-surface-2"
                      >
                        <span className="block text-xs font-medium">{WIDGETS[id].title}</span>
                        <span className="block text-2xs text-ink-3">{WIDGETS[id].description}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Popover>
            <Button size="sm" variant="ghost" onClick={() => setLayout(PRESET_LAYOUTS[appearance.dashboardLayout])} title={`Back to the ${PRESET_INFO[appearance.dashboardLayout].label} layout`}>
              <RotateCcw size={12} /> Reset layout
            </Button>
            <Button size="sm" variant="primary" onClick={() => setEditing(false)}>
              <Check size={13} /> Done
            </Button>
          </>
        ) : (
          <>
            <CoachButton />
            {!premium ? <Button size="sm" onClick={() => setEditing(true)}>
              <LayoutGrid size={13} /> Customize
            </Button> : null}
          </>
        )}
      </header>
      <div className="sticky top-0 z-20 -mx-6 mb-4 border-b border-line bg-canvas/85 px-6 py-2.5 backdrop-blur">
        <FilterBar />
      </div>
      {editing ? (
        <p className="mb-4 text-xs text-ink-2">
          Drag widgets by their label to reorder, pick a size, or remove them. Add widget brings back hidden ones. The layout is saved on this computer.
        </p>
      ) : null}
      {!data || !filters ? (
        <OverviewSkeleton />
      ) : (
        <div className={overview.isFetching ? 'opacity-80 transition-opacity' : 'transition-opacity'}>
          {data.hiddenScope && data.hiddenScope.orders > 0 && <div className="mb-3 rounded-lg border border-line bg-surface-2 px-4 py-2 text-xs text-ink-2">
            <strong className="text-ink">Scope note:</strong> {num(data.hiddenScope.orders)} costed orders on hidden machines contribute {money(data.hiddenScope.net,{decimals:2})} to the financial totals. Enable Include hidden machines (UNKNOWN) in Production Orders to inspect them.
          </div>}
          {premium ? (
            overview.isPlaceholderData ? <OverviewSkeleton /> : <MotionScope><PremiumOverview data={data} filters={filters} /></MotionScope>
          ) : layout.length ? (
            <MotionScope>
              <Dashboard ctx={{ data, filters, machineOrder }} layout={layout} onChange={setLayout} editing={editing} />
            </MotionScope>
          ) : (
            <Card>
              <EmptyState icon={LayoutGrid} title="No widgets on the Overview" actions={<Button onClick={() => setLayout(PRESET_LAYOUTS[appearance.dashboardLayout])}>Restore the default layout</Button>}>
                Add widgets with Customize, or restore the default layout.
              </EmptyState>
            </Card>
          )}
          <p className="mt-4 text-2xs text-ink-3">
            Workloss Rate (Net Work Cost %) = Net Workloss ÷ (Finished goods cost − adjusted Pre-Lam), the same formula as the Cognos 28-day
            summary. Targets come from Settings, Performance Targets; see docs/CALCULATIONS.md.
          </p>
        </div>
      )}
    </Page>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  // wms-motion-scope: hover and selection effects of the motion system (styles/motion.css), Overview only for now.
  return <div className="wms-motion-scope mx-auto max-w-[1600px] px-6 pt-4 pb-10">{children}</div>;
}

function OverviewSkeleton() {
  return (
    <div className="grid grid-cols-12 gap-(--gap)" aria-busy="true" aria-label="Loading overview">
      <Skeleton className="col-span-12 h-[244px] rounded-xl xl:col-span-6" />
      <div className="col-span-12 grid grid-cols-2 gap-3 xl:col-span-6">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[112px] rounded-xl" />
        ))}
      </div>
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} className="col-span-6 h-[112px] rounded-xl md:col-span-4 xl:col-span-2" />
      ))}
      <Skeleton className="col-span-12 h-[300px] rounded-xl xl:col-span-8" />
      <Skeleton className="col-span-12 h-[300px] rounded-xl xl:col-span-4" />
    </div>
  );
}
