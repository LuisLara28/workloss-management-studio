import { Tabs } from '@/components/ui/tabs';
import { ImportControls } from '@/features/productivity/ImportControls';
import { KpiPanel } from '@/features/productivity/KpiPanel';
import { QualityPanel } from '@/features/productivity/QualityPanel';
import { ReconcilePanel } from '@/features/productivity/ReconcilePanel';
import { SnapshotsPanel } from '@/features/productivity/SnapshotsPanel';
import { SourcesPanel } from '@/features/productivity/SourcesPanel';
import { useModuleView } from '@/hooks/use-module-view';

/**
 * Productivity Data (phase 1 of Manufacturing Performance Studio): the Cognos productivity sources, their snapshots and
 * data quality. Separate from Workloss: nothing here reads or changes Workloss data, settings or figures.
 */
export function ProductivityPage() {
  const [view, setView, views] = useModuleView('productivity');
  return (
    <div className="mx-auto max-w-[1600px] px-6 pt-3 pb-10">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-line">
        <Tabs value={view} onChange={setView} className="border-b-0" items={[...views]} />
        <div className="pb-1.5">
          <ImportControls compact />
        </div>
      </div>
      {view === 'sources' ? (
        <SourcesPanel />
      ) : view === 'snapshots' ? (
        <SnapshotsPanel />
      ) : view === 'quality' ? (
        <QualityPanel />
      ) : view === 'reconciliation' ? (
        <ReconcilePanel />
      ) : (
        <KpiPanel />
      )}
    </div>
  );
}
