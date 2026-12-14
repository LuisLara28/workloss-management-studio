import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createHashRouter, RouterProvider } from 'react-router';
import { PaletteProvider } from '@/features/command-palette/palette-context';
import { DemoProvider } from '@/features/demo/demo-context';
import { FiltersProvider } from '@/features/filters/filters-context';
import { ToastProvider } from '@/features/notifications/toast';
import { UpdateWatcher } from '@/features/settings/UpdateWatcher';
import { AppearanceProvider } from '@/features/appearance/appearance';
import { MotionProvider } from '@/features/motion/prefs';
import { DailyDetailsProvider } from '@/features/performance/daily-details';
import { ThemeProvider } from '@/features/theme/theme';
import { AppShell } from '@/layouts/AppShell';
import { AssistantProvider } from '@/features/assistant/AssistantProvider';
import { AutoImportOnStart } from '@/features/filters/DataFreshness';
import { LayoutProvider } from '@/layouts/layout-context';
import { OverviewPage } from '@/pages/OverviewPage';
import { OrderPanelProvider } from '@/features/orders/order-panel';
import { StartInvestigationProvider } from '@/features/investigations/start-investigation';
import { ImprovementPanelProvider } from '@/features/improvement/improvement-panel';
import { lazy } from 'react';

/** Pages other than the Overview load on first visit, so the app starts with a smaller bundle. */
const DataManagementPage = lazy(() => import('@/pages/DataManagementPage').then((m) => ({ default: m.DataManagementPage })));
const PlantIntelligencePage = lazy(() => import('@/pages/PlantIntelligencePage').then((m) => ({ default: m.PlantIntelligencePage })));
const AnalyticsPage = lazy(() => import('@/pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const ProductionOrdersPage = lazy(() => import('@/pages/ProductionOrdersPage').then((m) => ({ default: m.ProductionOrdersPage })));
const ProgramExplorerPage = lazy(() => import('@/pages/ProgramExplorerPage').then((m) => ({ default: m.ProgramExplorerPage })));
const ProgramInvestigationPage = lazy(() => import('@/pages/ProgramInvestigationPage').then((m) => ({ default: m.ProgramInvestigationPage })));
const InvestigationsPage = lazy(() => import('@/pages/InvestigationsPage').then((m) => ({ default: m.InvestigationsPage })));
const ActionTrackerPage = lazy(() => import('@/pages/ActionTrackerPage').then((m) => ({ default: m.ActionTrackerPage })));
const ProjectsPage = lazy(() => import('@/pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage })));
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const DowntimePage = lazy(() => import('@/pages/DowntimePage').then((m) => ({ default: m.DowntimePage })));
const FlameProductivityPage = lazy(() => import('@/pages/FlameProductivityPage').then((m) => ({ default: m.FlameProductivityPage })));
const ProductivityPage = lazy(() => import('@/pages/ProductivityPage').then((m) => ({ default: m.ProductivityPage })));
const InvestigationWorkspacePage = lazy(() => import('@/pages/InvestigationWorkspacePage').then((m) => ({ default: m.InvestigationWorkspacePage })));
const InvestigationA3Page = lazy(() => import('@/pages/InvestigationA3Page').then((m) => ({ default: m.InvestigationA3Page })));
const ReportsPage = lazy(() => import('@/pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
});

function Providers() {
  return (
    <DemoProvider>
      <FiltersProvider>
        <LayoutProvider>
          <PaletteProvider>
            <StartInvestigationProvider>
              <OrderPanelProvider>
                <ImprovementPanelProvider>
                  <DailyDetailsProvider>
                    <AssistantProvider>
                      <AppShell />
                    </AssistantProvider>
                    <UpdateWatcher />
                    <AutoImportOnStart />
                  </DailyDetailsProvider>
                </ImprovementPanelProvider>
              </OrderPanelProvider>
            </StartInvestigationProvider>
          </PaletteProvider>
        </LayoutProvider>
      </FiltersProvider>
    </DemoProvider>
  );
}

const router = createHashRouter([
  {
    path: '/',
    element: <Providers />,
    children: [
      { index: true, element: <OverviewPage /> },
      { path: 'data', element: <DataManagementPage /> },
      { path: 'analytics', element: <AnalyticsPage /> },
      { path: 'plant', element: <PlantIntelligencePage /> },
      { path: 'orders', element: <ProductionOrdersPage /> },
      { path: 'programs', element: <ProgramExplorerPage /> },
      { path: 'program-investigation', element: <ProgramInvestigationPage /> },
      { path: 'investigations', element: <InvestigationsPage /> },
      { path: 'investigations/:id', element: <InvestigationWorkspacePage /> },
      { path: 'investigations/:id/a3', element: <InvestigationA3Page /> },
      { path: 'actions', element: <ActionTrackerPage /> },
      { path: 'projects', element: <ProjectsPage /> },
      { path: 'flame', element: <FlameProductivityPage /> },
      { path: 'downtime', element: <DowntimePage /> },
      { path: 'productivity', element: <ProductivityPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'reports', element: <ReportsPage /> },
      { path: '*', element: <OverviewPage /> },
    ],
  },
]);

export function App() {
  return (
    <ThemeProvider>
      <AppearanceProvider>
        <MotionProvider>
          <ToastProvider>
            <QueryClientProvider client={queryClient}>
              <RouterProvider router={router} />
            </QueryClientProvider>
          </ToastProvider>
        </MotionProvider>
      </AppearanceProvider>
    </ThemeProvider>
  );
}
