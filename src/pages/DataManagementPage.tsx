import { ReconciliationPanel } from '@/features/reconciliation/ReconciliationPanel';
import { Tabs } from '@/components/ui/tabs';
import { ImportPanel } from '@/features/data/ImportPanel';
import { BackupPanel, HistoryPanel, SourcesPanel } from '@/features/data/ManagePanels';
import { useModuleView } from '@/hooks/use-module-view';
import { ValidationPanel } from '@/features/data/ValidationPanel';

export function DataManagementPage() {
  const [tab, setTab, views] = useModuleView('data');
  return (
    <div className="mx-auto max-w-[1600px] px-6 pt-3 pb-10">
      <Tabs
        value={tab}
        onChange={setTab}
        className="mb-4"
        items={[...views]}
      />
      {tab === 'import' ? <ImportPanel /> : tab === 'history' ? <HistoryPanel /> : tab === 'sources' ? <SourcesPanel /> : tab === 'reconciliation' ? <ReconciliationPanel /> : tab === 'validation' ? <ValidationPanel /> : <BackupPanel />}
    </div>
  );
}
