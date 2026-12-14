import { AssistantStudio } from '@/features/settings/AssistantStudio';
import { PersonnelSchedule } from '@/features/data/PersonnelSchedule';
import { Tabs } from '@/components/ui/tabs';
import { AppearanceSettings } from '@/features/settings/AppearanceSettings';
import { DefectClassificationSettings } from '@/features/settings/DefectClassificationSettings';
import { RegionalSettings } from '@/features/settings/RegionalSettings';
import { GeneralSettings } from '@/features/settings/GeneralSettings';
import { MasterDataSettings } from '@/features/settings/MasterDataSettings';
import { ProductivitySourceSettings } from '@/features/settings/ProductivitySourceSettings';
import { DowntimeClassificationSettings } from '@/features/settings/DowntimeClassificationSettings';
import { OeeSettings } from '@/features/settings/OeeSettings';
import { RulesSettings } from '@/features/settings/RulesSettings';
import { TargetsSettings } from '@/features/settings/TargetsSettings';
import { UpdateSettings } from '@/features/settings/UpdateSettings';
import { AiSettings } from '@/features/settings/AiSettings';
import { useModuleView } from '@/hooks/use-module-view';

export function SettingsPage() {
  const [section, setSection, views] = useModuleView('settings');
  return (
    <div className="mx-auto max-w-[1280px] px-6 pt-3 pb-10">
      <Tabs value={section} onChange={setSection} className="mb-4" items={[...views]} />
      {section === 'appearance' ? (
        <AppearanceSettings />
      ) : section === 'targets' ? (
        <TargetsSettings />
      ) : section === 'general' ? (
        <GeneralSettings />
      ) : section === 'regional' ? (
        <RegionalSettings />
      ) : section === 'personnel' ? (
        <PersonnelSchedule />
      ) : section === 'master' ? (
        <MasterDataSettings />
      ) : section === 'defects' ? (
        <DefectClassificationSettings />
      ) : section === 'downtime' ? (
        <DowntimeClassificationSettings />
      ) : section === 'oee' ? (
        <OeeSettings />
      ) : section === 'productivity' ? (
        <ProductivitySourceSettings />
      ) : section === 'assistant' ? (
        <AssistantStudio />
      ) : section === 'ai' ? (
        <AiSettings />
      ) : section === 'updates' ? (
        <UpdateSettings />
      ) : (
        <RulesSettings />
      )}
      <p className="mt-4 text-2xs text-ink-3">Data sources and column mappings are edited in Data Management, Data sources. The shift schedule, supervisors and leaders are edited here, in Personnel Management.</p>
    </div>
  );
}
