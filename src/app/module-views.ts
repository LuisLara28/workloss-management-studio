/**
 * Sub-views of each module. One list feeds the page's tabs and the context panel of the Field style,
 * and the selected view lives in the URL (?view=…), so both stay in sync and a view can be linked to.
 */
export interface ModuleView {
  value: string;
  label: string;
}

export const MODULE_VIEWS = {
  analytics: [
    { value: 'premium', label: 'Premium' },
    { value: 'performance', label: '28-Day Performance' },
    { value: 'pareto', label: 'Pareto' },
    { value: 'defects', label: 'Defects' },
    { value: 'trends', label: 'Trends' },
    { value: 'heatmap', label: 'Heatmap' },
    { value: 'recurrence', label: 'Concentration' },
    { value: 'cost-flow', label: 'Cost flow' },
    { value: 'personnel', label: 'Personnel' },
  ],
  actions: [
    { value: 'kanban', label: 'Kanban' },
    { value: 'table', label: 'Table' },
    { value: 'calendar', label: 'Calendar' },
    { value: 'timeline', label: 'Timeline' },
    { value: 'gantt', label: 'Gantt' },
  ],
  projects: [
    { value: 'portfolio', label: 'Portfolio' },
    { value: 'gantt', label: 'Gantt' },
    { value: 'progress', label: 'Progress' },
    { value: 'savings', label: 'Savings' },
  ],
  data: [
    { value: 'import', label: 'Import' },
    { value: 'history', label: 'History' },
    { value: 'sources', label: 'Data sources' },
    { value: 'backups', label: 'Backups' },
    { value: 'reconciliation', label: 'Reconciliation' },
    { value: 'validation', label: 'Validation' },
  ],
  settings: [
    { value: 'appearance', label: 'Appearance' },
    { value: 'targets', label: 'Performance Targets' },
    { value: 'general', label: 'General' },
    { value: 'regional', label: 'Numbers & regional' },
    { value: 'master', label: 'Master data' },
    { value: 'rules', label: 'Calculation rules' },
    { value: 'defects', label: 'Defect classification' },
    { value: 'downtime', label: 'Downtime classification' },
    { value: 'oee', label: 'OEE calculation' },
    // Shift schedule, supervisors and leaders: one place (it was also a Data Management tab, same component).
    { value: 'personnel', label: 'Personnel Management' },
    { value: 'productivity', label: 'Productivity sources' },
    { value: 'assistant', label: 'Assistant Studio' },
    { value: 'ai', label: 'AI Coach' },
    { value: 'updates', label: 'Updates' },
  ],
  productivity: [
    { value: 'sources', label: 'Sources' },
    { value: 'snapshots', label: 'Snapshots' },
    { value: 'quality', label: 'Data quality' },
    { value: 'reconciliation', label: 'Reconciliation' },
    { value: 'kpis', label: 'Preliminary KPIs' },
  ],
} as const satisfies Record<string, readonly ModuleView[]>;

export type ModuleWithViews = keyof typeof MODULE_VIEWS;
export type ViewOf<M extends ModuleWithViews> = (typeof MODULE_VIEWS)[M][number]['value'];

/** Query parameter that carries the view; Settings uses ?section= so links read naturally. */
export const VIEW_PARAM: Record<ModuleWithViews, string> = { analytics: 'view', actions: 'view', projects: 'view', data: 'view', settings: 'section', productivity: 'view' };
