import { GripVertical, Maximize2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { ActionsCard, ClassCard, MachineCard } from '@/features/overview/breakdowns';
import { FlameComparisonCard, MonthlyTrendCard } from '@/features/overview/charts';
import { KpiSection } from '@/features/overview/kpis';
import { PerformanceCard } from '@/features/performance/PerformanceCard';
import type { OverviewData } from '@/services/overview.service';
import type { GlobalFilters } from '@/types/filters';
import { cn } from '@/utils/cn';
import { moveWidget, removeWidget, resizeWidget, SIZE_LABEL, SIZE_SPAN, type LayoutItem, type WidgetId, type WidgetSize } from './layout';
import { ActionsListCard, DailyTableCard, NeedsAttentionCard, OpenInvestigationsCard, ParetoCard, ProjectProgressCard, SavingsCard } from './widget-cards';

export interface WidgetCtx {
  data: OverviewData;
  filters: GlobalFilters;
  machineOrder: Map<number, number>;
}

export interface WidgetDef {
  id: WidgetId;
  title: string;
  description: string;
  sizes: WidgetSize[];
  defaultSize: WidgetSize;
  render: (ctx: WidgetCtx) => ReactNode;
}

/** Every widget is an existing card; the registry only says how big it may be and how to draw it. */
export const WIDGETS: Record<WidgetId, WidgetDef> = {
  kpis: {
    id: 'kpis', title: 'KPI Cards', description: 'Net Workloss, rate, unexplained cost and percentage, target, orders, critical programs and improvement counts',
    sizes: ['full'], defaultSize: 'full',
    render: ({ data }) => <KpiSection data={data} />,
  },
  attention: { id: 'attention', title: 'Needs Attention', description: 'Overdue work, high Workloss days, recurring programs, pending validations', sizes: ['sm', 'md', 'lg', 'full'], defaultSize: 'md', render: ({ filters }) => <NeedsAttentionCard filters={filters} /> },
  performance: { id: 'performance', title: '28-Day Performance', description: 'Chart, table and calendar of the period against its targets', sizes: ['lg', 'full'], defaultSize: 'full', render: ({ filters }) => <PerformanceCard filters={filters} /> },
  monthly: { id: 'monthly', title: 'Monthly Performance', description: 'Net Workloss or rate per month with the target', sizes: ['sm', 'md', 'lg', 'full'], defaultSize: 'md', render: ({ data }) => <MonthlyTrendCard data={data} /> },
  'daily-table': { id: 'daily-table', title: 'Daily Summary Table', description: 'The Cognos 28-day summary columns', sizes: ['lg', 'full'], defaultSize: 'full', render: ({ filters }) => <DailyTableCard filters={filters} /> },
  machines: { id: 'machines', title: 'Machine Performance', description: 'Net Workloss and rate by machine', sizes: ['sm', 'md', 'lg'], defaultSize: 'sm', render: ({ data, machineOrder }) => <MachineCard data={data} machineOrder={machineOrder} /> },
  classes: { id: 'classes', title: 'Class Performance', description: 'Share of loss by class', sizes: ['sm', 'md', 'lg'], defaultSize: 'sm', render: ({ data }) => <ClassCard data={data} /> },
  'program-pareto': { id: 'program-pareto', title: 'Program Pareto', description: 'Top programs with daily micro bars', sizes: ['sm', 'md', 'lg', 'full'], defaultSize: 'md', render: ({ filters }) => <ParetoCard filters={filters} dim="program" /> },
  'defect-pareto': { id: 'defect-pareto', title: 'Defect Pareto', description: 'Top defects by cost', sizes: ['sm', 'md', 'lg', 'full'], defaultSize: 'md', render: ({ filters }) => <ParetoCard filters={filters} dim="defect" /> },
  'open-investigations': { id: 'open-investigations', title: 'Open Investigations', description: 'Investigations not closed', sizes: ['sm', 'md', 'lg'], defaultSize: 'md', render: () => <OpenInvestigationsCard /> },
  'upcoming-actions': { id: 'upcoming-actions', title: 'Upcoming Actions', description: 'Due in the next 14 days', sizes: ['sm', 'md', 'lg'], defaultSize: 'md', render: () => <ActionsListCard mode="upcoming" /> },
  'overdue-actions': { id: 'overdue-actions', title: 'Overdue Actions', description: 'Past due and not closed', sizes: ['sm', 'md', 'lg'], defaultSize: 'sm', render: () => <ActionsListCard mode="overdue" /> },
  'project-progress': { id: 'project-progress', title: 'Project Progress', description: 'Active projects against their schedule', sizes: ['md', 'lg', 'full'], defaultSize: 'md', render: () => <ProjectProgressCard /> },
  savings: { id: 'savings', title: 'Savings Tracker', description: 'Verified and estimated savings this fiscal year', sizes: ['sm', 'md', 'lg'], defaultSize: 'md', render: () => <SavingsCard /> },
  flame: { id: 'flame', title: 'Flame 1 vs Flame 2', description: 'Weekly rate by flame laminator', sizes: ['md', 'lg', 'full'], defaultSize: 'md', render: ({ data, machineOrder }) => <FlameComparisonCard data={data} machineOrder={machineOrder} /> },
  'action-completion': { id: 'action-completion', title: 'Action Completion', description: 'Completed, open on time and overdue actions', sizes: ['sm', 'md'], defaultSize: 'sm', render: ({ data }) => <ActionsCard data={data} /> },
};

export function Dashboard({ ctx, layout, onChange, editing }: { ctx: WidgetCtx; layout: LayoutItem[]; onChange: (l: LayoutItem[]) => void; editing: boolean }) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [fullscreen, setFullscreen] = useState<WidgetId | null>(null);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFullscreen(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  return (
    <>
      <div className="grid grid-cols-12 gap-(--gap)">
        {layout.map((item, i) => {
          const def = WIDGETS[item.id];
          return (
            <div
              key={item.id}
              id={`widget-${item.id}`}
              draggable={editing}
              onDragStart={(e) => {
                setDragFrom(i);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (dragFrom === null) return;
                e.preventDefault();
                setOver(i);
              }}
              onDragEnd={() => {
                setDragFrom(null);
                setOver(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragFrom !== null) onChange(moveWidget(layout, dragFrom, i));
                setDragFrom(null);
                setOver(null);
              }}
              className={cn(
                'group/widget relative min-w-0 [&>section]:h-full',
                item.id === 'kpis' ? '' : '[&>section]:col-span-12',
                SIZE_SPAN[item.size],
                editing && 'rounded-xl outline-2 outline-offset-2 outline-dashed outline-line-strong',
                editing && over === i && dragFrom !== i && 'outline-accent-strong',
                dragFrom === i && 'opacity-50',
              )}
            >
              {editing ? (
                <div className="absolute -top-3 right-3 z-20 flex items-center gap-1 rounded-(--r-button) border border-line bg-surface px-1 py-0.5 shadow-pop">
                  <span className="flex cursor-grab items-center gap-1 px-1.5 text-2xs font-medium text-ink-2" title="Drag to move">
                    <GripVertical size={12} /> {def.title}
                  </span>
                  {def.sizes.length > 1 ? (
                    <select
                      aria-label={`Size of ${def.title}`}
                      value={item.size}
                      onChange={(e) => onChange(resizeWidget(layout, item.id, e.target.value as WidgetSize))}
                      className="h-6 rounded-(--r-button) border border-line bg-surface-2 px-1.5 text-2xs"
                    >
                      {def.sizes.map((s) => (
                        <option key={s} value={s}>
                          {SIZE_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <button type="button" onClick={() => onChange(removeWidget(layout, item.id))} aria-label={`Remove ${def.title}`} title="Remove widget" className="rounded-full p-1 text-ink-3 hover:bg-surface-3 hover:text-ink">
                    <X size={12} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setFullscreen(item.id)}
                  aria-label={`Show ${def.title} full screen`}
                  title="Full screen"
                  className="absolute -top-2 -right-2 z-20 hidden h-6 w-6 items-center justify-center rounded-full border border-line bg-surface text-ink-3 shadow-pop group-hover/widget:flex hover:text-ink"
                >
                  <Maximize2 size={11} />
                </button>
              )}
              {def.render(ctx)}
            </div>
          );
        })}
      </div>
      {/* Expanding a widget: the full-screen view scales in from slightly smaller and fades; it closes the same way. */}
      <AnimatePresence>
        {fullscreen ? (
          <motion.div
            key="fullscreen"
            className="fixed inset-0 z-40 overflow-y-auto bg-canvas p-6"
            role="dialog"
            aria-label={`${WIDGETS[fullscreen].title}, full screen`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <motion.div className="mx-auto max-w-[1800px]" initial={{ scale: 0.985, y: 8 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.985, y: 8 }} transition={{ duration: 0.24, ease: [0.2, 0.7, 0.2, 1] }}>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-lg font-semibold tracking-tight">{WIDGETS[fullscreen].title}</h2>
                <button type="button" onClick={() => setFullscreen(null)} className="flex items-center gap-1.5 rounded-(--r-button) border border-line bg-surface px-3 py-1 text-xs hover:border-line-strong">
                  <X size={12} /> Close (Esc)
                </button>
              </div>
              <div className="grid grid-cols-12 gap-(--gap) [&>section]:col-span-12">{WIDGETS[fullscreen].render(ctx)}</div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
