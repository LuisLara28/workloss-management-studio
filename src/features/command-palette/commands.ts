import { CalendarRange, Database, Keyboard, Moon, PanelLeft, Sun, Trash2, type LucideIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import { ROUTES } from '@/app/routes';
import { areaForRoute } from '@/app/navigation-areas';
import { useDemo } from '@/features/demo/demo-context';
import { useFilters } from '@/features/filters/filters-context';
import { useTheme } from '@/features/theme/theme';
import { useLayout } from '@/layouts/layout-context';
import { usePalette } from './palette-context';

export interface Command {
  id: string;
  group: string;
  label: string;
  icon: LucideIcon;
  hint?: string;
  keywords?: string;
  run: () => void;
}

export function useAppCommands(): Command[] {
  const navigate = useNavigate();
  const theme = useTheme();
  const filters = useFilters();
  const demo = useDemo();
  const layout = useLayout();
  const palette = usePalette();

  const go: Command[] = ROUTES.map((r) => ({
    id: `go-${r.id}`,
    group: 'Go to',
    label: r.label,
    icon: r.icon,
    hint: `G ${r.key.toUpperCase()}`,
    keywords: `${areaForRoute(r).label} ${r.summary}`,
    run: () => navigate(r.path),
  }));

  const presets = [
    ['7d', 'Last 7 days'],
    ['14d', 'Last 14 days'],
    ['28d', 'Last 28 days'],
    ['90d', 'Last 90 days'],
    ['mtd', 'Month to date'],
  ] as const;

  const range: Command[] = presets.map(([p, label], i) => ({
    id: `range-${p}`,
    group: 'Date range',
    label,
    icon: CalendarRange,
    hint: String(i + 1),
    run: () => filters.setPreset(p),
  }));

  const app: Command[] = [
    {
      id: 'theme',
      group: 'Preferences',
      label: theme.resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
      icon: theme.resolved === 'dark' ? Sun : Moon,
      hint: 'Ctrl Shift L',
      keywords: 'theme dark light mode appearance',
      run: () => theme.toggle(),
    },
    { id: 'sidebar', group: 'Preferences', label: layout.collapsed ? 'Expand sidebar' : 'Collapse sidebar', icon: PanelLeft, hint: 'Ctrl B', run: layout.toggle },
    { id: 'shortcuts', group: 'Help', label: 'Keyboard shortcuts', icon: Keyboard, hint: '?', run: () => palette.setShortcutsOpen(true) },
    demo.hasDemo
      ? { id: 'demo-remove', group: 'Data', label: 'Remove demo data', icon: Trash2, keywords: 'delete sample', run: demo.requestRemove }
      : { id: 'demo-load', group: 'Data', label: 'Load demo data', icon: Database, keywords: 'sample synthetic', run: demo.load },
  ];

  return [...go, ...range, ...app];
}
