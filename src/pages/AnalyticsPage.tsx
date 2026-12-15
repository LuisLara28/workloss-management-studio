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

export function AnalyticsPage() {
  const { filters } = useFilters();
  const [tab, setTab, views] = useModuleView('analytics');
  return (
    <div className="mx-auto max-w-[1600px] px-6 pt-4 pb-10">
      <div className="sticky top-0 z-20 -mx-6 mb-3 border-b border-line bg-canvas/85 px-6 py-2.5 backdrop-blur">
        <FilterBar />
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        className="mb-4"
        items={[...views]}
      />
      {!filters ? null : tab === 'premium' ? (
        <PremiumAnalytics filters={filters} onView={setTab} />
      ) : tab === 'performance' ? (
        <div className="grid grid-cols-12 gap-(--gap)">
          <PerformanceCard filters={filters} />
        </div>
      ) : tab === 'pareto' ? (
        <ParetoSection filters={filters} />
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
