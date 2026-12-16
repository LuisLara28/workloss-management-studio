import { PremiumAnalytics } from '@/features/analytics/PremiumAnalytics';
import { PersonnelSection } from '@/features/analytics/personnel';
import { CostFlowSection } from '@/features/analytics/cost-flow';
import { Tabs } from '@/components/ui/tabs';
import { DefectsSection } from '@/features/analytics/defects';
import { HeatmapSection, ParetoSection, RecurrenceSection, TrendsSection } from '@/features/analytics/sections';
import { FilterBar } from '@/features/filters/FilterBar';
import { useFilters } from '@/features/filters/filters-context';
import { PerformanceCard } from '@/features/performance/PerformanceCard';
import { useModuleView } from '@/hooks/use-module-view';
import { usePageSession } from '@/hooks/use-page-session';
import { Segmented } from '@/components/ui/segmented';
import type { AnalyticsChartEngine } from '@/features/analytics/analytics-chart-model';

export function AnalyticsPage() {
  const { filters } = useFilters();
  const [tab, setTab, views] = useModuleView('analytics');
  const [engine,setEngine]=usePageSession<AnalyticsChartEngine>('analytics.chart-engine','echarts');
  return (
    <div className="mx-auto max-w-[1600px] px-6 pt-4 pb-10">
      <div className="sticky top-0 z-20 -mx-6 mb-3 border-b border-line bg-canvas/85 px-6 py-2.5 backdrop-blur">
        <FilterBar />
        <div className="flex flex-wrap items-center justify-between gap-2"><Tabs value={tab} onChange={setTab} className="mt-2" items={[...views]}/>{(tab==='premium'||tab==='pareto')&&<Segmented<AnalyticsChartEngine> label="Analytics chart engine" value={engine} onChange={setEngine} options={[{value:'echarts',label:'ECharts'},{value:'classic',label:'Classic charts'}]}/>}</div>
      </div>
      {!filters ? null : tab === 'premium' ? (
        <PremiumAnalytics filters={filters} onView={setTab} engine={engine} />
      ) : tab === 'performance' ? (
        <div className="grid grid-cols-12 gap-(--gap)">
          <PerformanceCard filters={filters} />
        </div>
      ) : tab === 'pareto' ? (
        <ParetoSection filters={filters} engine={engine} />
      ) : tab === 'defects' ? (
        <DefectsSection filters={filters} />
      ) : tab === 'trends' ? (
        <TrendsSection filters={filters} />
      ) : tab === 'cost-flow' ? (
        <CostFlowSection filters={filters} />
      ) : tab === 'personnel' ? (
        <PersonnelSection filters={filters} />
      ) : tab === 'heatmap' ? (
        <HeatmapSection filters={filters} />
      ) : (
        <RecurrenceSection filters={filters} />
      )}
    </div>
  );
}
