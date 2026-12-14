import { useQueryClient } from '@tanstack/react-query';
import { isTauri } from '@tauri-apps/api/core';
import { BadgeCheck, FolderOpen } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useSettings } from '@/app/queries';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, TextInput } from '@/components/ui/form';
import { getDb } from '@/database/client';
import { ImportControls, LastImport } from '@/features/productivity/ImportControls';
import { KPI_DEFINITIONS, PreliminaryBadge, type KpiId } from '@/features/productivity/labels';
import { useToast } from '@/features/notifications/toast';
import { saveSettings } from '@/repositories/settings.repo';
import { errorMessage } from '@/utils/errors';
import { EventClockSchema, KpiApprovalsSchema, ProductivityRootSchema, SETTING_KEYS, type EventClock } from '@/validators/settings.schema';
import { todayISO } from '@/utils/dates';
import { SettingsCard } from './GeneralSettings';

/** Where the Cognos productivity exports live, and a way to import them now. */
export function ProductivitySourceSettings() {
  const settings = useSettings();
  const qc = useQueryClient();
  const toast = useToast();
  const desktop = isTauri();
  const [root, setRoot] = useState('');
  const [saving, setSaving] = useState(false);
  const saved = settings.data?.productivityRoot ?? '';
  useEffect(() => setRoot(saved), [saved]);

  const save = async (value: string) => {
    setSaving(true);
    try {
      await saveSettings(await getDb(), { [SETTING_KEYS.productivityRoot]: ProductivityRootSchema.parse(value.trim()) }, 'Productivity source folder changed');
      await qc.invalidateQueries({ queryKey: ['settings'] });
      toast.success('Folder saved');
    } catch (e) {
      toast.error('Folder not saved', errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const pick = async () => {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const dir = await open({ directory: true, multiple: false, title: 'Productivity Reports folder' });
      if (typeof dir === 'string') {
        setRoot(dir);
        await save(dir);
      }
    } catch (e) {
      toast.error('Folder not selected', errorMessage(e));
    }
  };

  return (
    <div className="space-y-(--gap)">
      <SettingsCard
        title="Productivity Reports folder"
        description="The folder written by the Cognos downloader, with the oee, events, inspection, rolls and setup folders inside. The app only reads it."
        footer={
          desktop ? (
            <Button variant="primary" size="sm" disabled={saving || root.trim() === saved} onClick={() => void save(root)}>
              {saving ? 'Saving…' : 'Save folder'}
            </Button>
          ) : undefined
        }
      >
        {desktop ? (
          <Field label="Folder" hint="Only manifest.json and .csv files inside the five source folders are read. Diagnostics, Quarantine and rejection notes are ignored.">
            <div className="flex gap-2">
              <TextInput value={root} onChange={(e) => setRoot(e.target.value)} placeholder="C:\Users\…\Workloss\Productivity Reports" className="flex-1" spellCheck={false} />
              <Button size="sm" className="h-8" onClick={() => void pick()}>
                <FolderOpen size={13} /> Choose
              </Button>
            </div>
          </Field>
        ) : (
          <p className="text-xs text-ink-3">
            The browser preview cannot keep a folder path. Pick the Productivity Reports folder below each time you import; its files are read in this
            browser and never leave this computer.
          </p>
        )}
      </SettingsCard>
      <SettingsCard
        title="Import"
        description="New downloads become active per source and month; a file seen before changes nothing. Rejected files never count."
      >
        <div className="space-y-3">
          <ImportControls />
          <LastImport />
          {desktop ? (
            <label className="flex items-start gap-2 text-xs">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={settings.data?.autoImport ?? true}
                onChange={async (e) => {
                  try {
                    await saveSettings(await getDb(), { [SETTING_KEYS.productivityAutoImport]: e.target.checked }, e.target.checked ? 'Productivity import at start turned on' : 'Productivity import at start turned off');
                    await qc.invalidateQueries({ queryKey: ['settings'] });
                  } catch (err) { toast.error('Not saved', errorMessage(err)); }
                }}
              />
              <span>
                Import new files when the app opens
                <span className="block text-2xs text-ink-3">A few seconds after start, once per session. Files already imported are recognised and change nothing.</span>
              </span>
            </label>
          ) : null}
          <p className="text-xs text-ink-3">
            Snapshots, data quality, reconciliation and the preliminary KPIs are in <Link to="/productivity" className="text-ink-2 underline underline-offset-2">Productivity Data</Link>.
          </p>
        </div>
      </SettingsCard>
      <KpiDefinitionsCard />
    </div>
  );
}

/**
 * Which productivity KPI definitions the business has approved, and the clock of the event log. An approved KPI is
 * shown as Approved everywhere; the rest stay Preliminary. Every change is audited (saveSettings).
 */
function KpiDefinitionsCard() {
  const settings = useSettings();
  const qc = useQueryClient();
  const toast = useToast();
  const approvals = settings.data?.kpiApprovals ?? {};
  const clock = settings.data?.eventClock ?? 'us_central';
  const [pending, setPending] = useState<{ id: KpiId; approve: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const target = pending ? KPI_DEFINITIONS.find((k) => k.id === pending.id)! : null;

  const save = async (values: Record<string, unknown>, summary: string, done: string) => {
    setBusy(true);
    try {
      await saveSettings(await getDb(), values, summary);
      await qc.invalidateQueries({ queryKey: ['settings'] });
      toast.success(done);
      setPending(null);
    } catch (e) {
      toast.error('Not saved', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const apply = () => {
    if (!pending || !target) return;
    const next = { ...approvals };
    if (pending.approve) next[pending.id] = { approvedOn: todayISO(), definition: target.definition };
    else delete next[pending.id];
    void save({ [SETTING_KEYS.productivityKpis]: KpiApprovalsSchema.parse(next) }, `${target.label}: ${pending.approve ? 'approved' : 'approval revoked'}`, pending.approve ? 'KPI approved' : 'Approval revoked');
  };

  return (
    <SettingsCard title="KPI definitions" description="An approved definition is shown as Approved wherever the KPI appears; the others stay Preliminary. Changes are recorded in the audit log.">
      <ul className="divide-y divide-line">
        {KPI_DEFINITIONS.map((k) => {
          const a = approvals[k.id];
          return (
            <li key={k.id} className="flex flex-wrap items-start gap-3 py-2.5 first:pt-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-ink">{k.label}</p>
                <p className="mt-0.5 text-2xs text-ink-3">{a ? a.definition : k.definition}</p>
                <p className="mt-0.5 text-2xs text-ink-3">Shown in {k.where}.</p>
              </div>
              {a ? (
                <Badge tone="good"><BadgeCheck size={11} strokeWidth={2} aria-hidden /> Approved {a.approvedOn}</Badge>
              ) : (
                <PreliminaryBadge />
              )}
              <Button size="sm" variant="ghost" onClick={() => setPending({ id: k.id, approve: !a })}>{a ? 'Revoke' : 'Approve…'}</Button>
            </li>
          );
        })}
      </ul>
      <div className="mt-4 border-t border-line pt-4">
        <Field
          label="Clock of the machine event times"
          hint="Used only to place events in plant shifts. In the Sep–Nov 2026 exports End Of Shift starts at 08:50 until October 31 and at 07:50 from November 3: the event times follow US daylight saving time (US Central)."
        >
          <Select
            value={clock}
            className="max-w-sm"
            onChange={(e) => void save({ [SETTING_KEYS.productivityEventClock]: EventClockSchema.parse(e.target.value as EventClock) }, 'Event clock changed', 'Event clock saved')}
          >
            <option value="us_central">US Central time (one hour ahead of the plant during US daylight saving time)</option>
            <option value="plant_local">Plant local time (León)</option>
          </Select>
        </Field>
      </div>
      <Dialog
        open={Boolean(pending)}
        onClose={() => setPending(null)}
        title={pending?.approve ? 'Approve this KPI definition?' : 'Revoke this approval?'}
        description={
          target
            ? pending?.approve
              ? `${target.label} will be shown as Approved with this definition: ${target.definition}`
              : `${target.label} will be shown as Preliminary again.`
            : undefined
        }
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
            <Button size="sm" variant="primary" disabled={busy} onClick={apply}>{pending?.approve ? 'Approve' : 'Revoke approval'}</Button>
          </>
        }
      />
    </SettingsCard>
  );
}
