/** Overview layout: an ordered list of widgets with a size each. Pure functions, saved locally by the page. */
export const WIDGET_IDS = [
  'kpis',
  'attention',
  'performance',
  'monthly',
  'daily-table',
  'machines',
  'classes',
  'program-pareto',
  'defect-pareto',
  'open-investigations',
  'upcoming-actions',
  'overdue-actions',
  'project-progress',
  'savings',
  'flame',
  'action-completion',
] as const;
export type WidgetId = (typeof WIDGET_IDS)[number];
export type WidgetSize = 'sm' | 'md' | 'lg' | 'full';
export interface LayoutItem {
  id: WidgetId;
  size: WidgetSize;
}

export const SIZE_LABEL: Record<WidgetSize, string> = { sm: 'Small', md: 'Medium', lg: 'Large', full: 'Full width' };
export const SIZE_SPAN: Record<WidgetSize, string> = {
  sm: 'col-span-12 md:col-span-6 xl:col-span-4',
  md: 'col-span-12 xl:col-span-6',
  lg: 'col-span-12 xl:col-span-8',
  full: 'col-span-12',
};

export const DASHBOARD_PRESETS = ['standard', 'executive', 'analysis', 'operations', 'intelligence'] as const;
export type DashboardPreset = (typeof DASHBOARD_PRESETS)[number];
export const PRESET_INFO: Record<DashboardPreset, { label: string; text: string }> = {
  standard: { label: 'Standard', text: 'KPIs, 28-day performance, trends, machines, classes and top programs' },
  executive: { label: 'Executive', text: 'KPIs, Needs Attention, 28-day performance, savings and projects' },
  analysis: { label: 'Analysis', text: 'Performance, daily table, Paretos, machines and classes' },
  intelligence: { label: 'Intelligence', text: 'Compact KPI cockpit, program and defect rankings, machine and flame performance' },
  operations: { label: 'Operations', text: 'Needs Attention first, then overdue and upcoming work and investigations' },
};

const L = (...items: [WidgetId, WidgetSize][]): LayoutItem[] => items.map(([id, size]) => ({ id, size }));
export const PRESET_LAYOUTS: Record<DashboardPreset, LayoutItem[]> = {
  intelligence: L(['kpis','full'], ['program-pareto','md'], ['defect-pareto','md'], ['machines','sm'], ['classes','sm'], ['action-completion','sm'], ['flame','md'], ['monthly','md'], ['performance','full'], ['attention','md']),
  standard: L(['kpis', 'full'], ['performance', 'full'], ['monthly', 'md'], ['flame', 'md'], ['machines', 'sm'], ['classes', 'sm'], ['action-completion', 'sm'], ['program-pareto', 'md'], ['attention', 'md']),
  executive: L(['kpis', 'full'], ['attention', 'md'], ['savings', 'md'], ['performance', 'full'], ['project-progress', 'md'], ['monthly', 'md']),
  analysis: L(['performance', 'full'], ['daily-table', 'full'], ['program-pareto', 'md'], ['defect-pareto', 'md'], ['machines', 'sm'], ['classes', 'sm'], ['monthly', 'sm']),
  operations: L(['attention', 'lg'], ['overdue-actions', 'sm'], ['performance', 'full'], ['upcoming-actions', 'md'], ['open-investigations', 'md'], ['machines', 'sm'], ['project-progress', 'lg']),
};

export function isValidLayout(x: unknown): x is LayoutItem[] {
  return (
    Array.isArray(x) &&
    x.every((i) => typeof i === 'object' && i !== null && (WIDGET_IDS as readonly string[]).includes((i as LayoutItem).id) && ((i as LayoutItem).size in SIZE_SPAN)) &&
    new Set(x.map((i) => (i as LayoutItem).id)).size === x.length
  );
}

export function moveWidget(layout: LayoutItem[], from: number, to: number): LayoutItem[] {
  if (from === to || from < 0 || to < 0 || from >= layout.length || to >= layout.length) return layout;
  const next = [...layout];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

export function resizeWidget(layout: LayoutItem[], id: WidgetId, size: WidgetSize): LayoutItem[] {
  return layout.map((i) => (i.id === id ? { ...i, size } : i));
}

export function removeWidget(layout: LayoutItem[], id: WidgetId): LayoutItem[] {
  return layout.filter((i) => i.id !== id);
}

/** Adds a widget at the top (where the person is looking); a widget is never added twice. */
export function addWidget(layout: LayoutItem[], id: WidgetId, size: WidgetSize): LayoutItem[] {
  return layout.some((i) => i.id === id) ? layout : [{ id, size }, ...layout];
}
