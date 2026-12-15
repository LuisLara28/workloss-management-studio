import {
  BarChart3,
  Boxes,
  ClipboardList,
  Database,
  FileBarChart2,
  FolderKanban,
  Factory,
  Flame,
  Gauge,
  LayoutGrid,
  ListChecks,
  Search,
  Settings,
  TimerOff,
  type LucideIcon,
} from 'lucide-react';

export interface RouteMeta {
  id: string;
  path: string;
  label: string;
  icon: LucideIcon;
  group: 'Monitor' | 'Improve' | 'Output' | 'System';
  /** Second key of the "G" navigation sequence. */
  key: string;
  summary: string;
}

export const ROUTES: RouteMeta[] = [
  { id: 'overview', path: '/', label: 'Overview', icon: LayoutGrid, group: 'Monitor', key: 'o', summary: 'Executive operational performance, Workloss, equipment and continuous improvement; specialized and Classic views remain available.' },
  {
    id: 'analytics', path: '/analytics', label: 'Workloss Analytics', icon: BarChart3, group: 'Monitor', key: 'a',
    summary: 'Pareto, trends, heatmaps and recurrence analysis with drill-down to orders.',
  },
  { id: 'plant', path: '/plant', label: 'Plant Intelligence', icon: Factory, group: 'Monitor', key: 'l', summary: 'Explore historical workloss and defects by interactive equipment schematic.' },
  {
    id: 'orders', path: '/orders', label: 'Production Orders', icon: Search, group: 'Monitor', key: 'w',
    summary: 'Order history with quantities, defects, Net Workloss and linked investigations.',
  },
  {
    id: 'flame', path: '/flame', label: 'Flame Productivity', icon: Flame, group: 'Monitor', key: 'f',
    summary: 'OEE of SLF01 and SLF02: trend, where the planned time went, programs, orders and shifts.',
  },
  {
    id: 'downtime', path: '/downtime', label: 'Downtime', icon: TimerOff, group: 'Monitor', key: 'n',
    summary: 'Machine event log of every machine: unplanned downtime by reason, machine and shift, with each event traceable.',
  },
  { id: 'programs', path: '/programs', label: 'Program Explorer', icon: Boxes, group: 'Improve', key: 'm', summary: 'Browse programs by Program + Class as visual cards and open each program’s profile.' },
  { id: 'program-investigation', path: '/program-investigation', label: 'Program Investigation', icon: Search, group: 'Improve', key: 'g', summary: 'Explore program performance, construction metadata and linked production orders.' },
  {
    id: 'investigations', path: '/investigations', label: 'Investigations', icon: ClipboardList, group: 'Improve', key: 'i',
    summary: 'Structured problem solving with TBP / A3, 5 Whys, Ishikawa, 8D and PDCA.',
  },
  {
    id: 'actions', path: '/actions', label: 'Action Tracker', icon: ListChecks, group: 'Improve', key: 't',
    summary: 'Countermeasures in Kanban, table, calendar and timeline views.',
  },
  {
    id: 'projects', path: '/projects', label: 'Projects', icon: FolderKanban, group: 'Improve', key: 'p',
    summary: 'Continuous improvement portfolio, Gantt, milestones and savings.',
  },
  {
    id: 'reports', path: '/reports', label: 'Report Center', icon: FileBarChart2, group: 'Output', key: 'r',
    summary: 'Daily, weekly and monthly reports with PDF, Excel and CSV export.',
  },
  {
    id: 'data', path: '/data', label: 'Data Management', icon: Database, group: 'System', key: 'd',
    summary: 'Import Cognos and Jomar files, mappings, history and rollback.',
  },
  {
    id: 'productivity', path: '/productivity', label: 'Productivity Data', icon: Gauge, group: 'System', key: 'u',
    summary: 'Cognos productivity sources: snapshots, data quality, reconciliation and preliminary KPIs.',
  },
  {
    id: 'settings', path: '/settings', label: 'Settings', icon: Settings, group: 'System', key: 's',
    summary: 'Appearance, targets, general preferences, master data and calculation rules.',
  },
];

/** Route of a path; a detail page (/investigations/12) belongs to its list's route. */
export const routeByPath = (path: string) =>
  ROUTES.find((r) => r.path === path) ?? ROUTES.find((r) => r.path !== '/' && path.startsWith(`${r.path}/`)) ?? ROUTES[0]!;
