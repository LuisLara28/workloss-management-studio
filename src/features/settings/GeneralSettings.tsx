import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, RotateCcw } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useDbStatus, useSettings } from '@/app/queries';
import { BRAND } from '@/app/brand';
import { BrandMark } from '@/components/brand/BrandMark';
import { Button } from '@/components/ui/button';
import { Field, Select, TextInput } from '@/components/ui/form';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { errorMessage } from '@/utils/errors';
import { saveSettings } from '@/repositories/settings.repo';
import { BackupFolderSchema, CurrencySchema, DatePresetSchema, DateFormatSchema, SETTING_KEYS, ShortTextSchema } from '@/validators/settings.schema';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PRESET_LABEL: Record<string, string> = { '7d': 'Last 7 days', '14d': 'Last 14 days', '28d': 'Last 28 days', '90d': 'Last 90 days', mtd: 'Month to date', prev_month: 'Previous month' };

export function SettingsCard({ title, description, children, footer }: { title: string; description: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface shadow-card">
      <header className="border-b border-line px-5 py-3">
        <h2 className="text-[13px] font-medium">{title}</h2>
        <p className="text-xs text-ink-3">{description}</p>
      </header>
      <div className="px-5 py-4">{children}</div>
      {footer ? <footer className="flex justify-end gap-2 border-t border-line px-5 py-2.5">{footer}</footer> : null}
    </section>
  );
}

export function GeneralSettings() {
  const settings = useSettings();
  const db = useDbStatus();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ currency: 'USD', dateFormat: 'MM/dd/yyyy', fiscal: 1, preset: '28d', plant: '', author: '', backup: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const s = settings.data;
    if (s) setForm({ currency: s.currency, dateFormat: s.dateFormat, fiscal: s.fiscalYearStartMonth, preset: s.defaultPreset, plant: s.plantName, author: s.reportAuthor, backup: s.backupFolder });
  }, [settings.data]);

  const save = async () => {
    setSaving(true);
    try {
      await saveSettings(
        await getDb(),
        {
          [SETTING_KEYS.currency]: CurrencySchema.parse(form.currency.trim().toUpperCase()),
          [SETTING_KEYS.dateFormat]: DateFormatSchema.parse(form.dateFormat),
          [SETTING_KEYS.fiscalYearStartMonth]: form.fiscal,
          [SETTING_KEYS.defaultPreset]: DatePresetSchema.parse(form.preset),
          [SETTING_KEYS.plantName]: ShortTextSchema.parse(form.plant.trim()),
          [SETTING_KEYS.reportAuthor]: ShortTextSchema.parse(form.author.trim()),
          [SETTING_KEYS.backupFolder]: BackupFolderSchema.parse(form.backup.trim()),
        },
        'General settings changed',
      );
      await qc.invalidateQueries();
      toast.success('Settings saved');
    } catch (e) {
      toast.error('Settings not saved', errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const pickFolder = async () => {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const dir = await open({ directory: true, multiple: false, title: 'Backup folder' });
      if (typeof dir === 'string') setForm((f) => ({ ...f, backup: dir }));
    } catch (e) {
      toast.error('Folder not selected', errorMessage(e));
    }
  };

  return (
    <div className="space-y-(--gap)">
      <SettingsCard
        title="Formats and period"
        description="How amounts and dates are shown, and which period the filters start with."
        footer={
          <Button variant="primary" size="sm" disabled={saving} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save general settings'}
          </Button>
        }
      >
        <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-3">
          <Field label="Source currency (ISO code)" hint="Currency of the imported amounts. Changing it relabels them; it never converts. Display currency: Numbers & regional.">
            <TextInput value={form.currency} maxLength={3} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} />
          </Field>
          <Field label="Date format">
            <Select value={form.dateFormat} onChange={(e) => setForm({ ...form, dateFormat: e.target.value })}>
              <option value="MM/dd/yyyy">MM/dd/yyyy (11/30/2026)</option>
              <option value="dd/MM/yyyy">dd/MM/yyyy (30/11/2026)</option>
              <option value="yyyy-MM-dd">yyyy-MM-dd (2026-11-30)</option>
            </Select>
          </Field>
          <Field label="Fiscal year starts in">
            <Select value={form.fiscal} onChange={(e) => setForm({ ...form, fiscal: Number(e.target.value) })}>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Default period">
            <Select value={form.preset} onChange={(e) => setForm({ ...form, preset: e.target.value })}>
              {Object.entries(PRESET_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Plant name (report header)">
            <TextInput value={form.plant} onChange={(e) => setForm({ ...form, plant: e.target.value })} />
          </Field>
          <Field label="Prepared by (report header)">
            <TextInput value={form.author} onChange={(e) => setForm({ ...form, author: e.target.value })} />
          </Field>
          <Field label="Backup folder" className="md:col-span-3" hint="Empty: the app's own backups folder. Backups created from Data Management go here.">
            <div className="flex gap-2">
              <TextInput value={form.backup} onChange={(e) => setForm({ ...form, backup: e.target.value })} placeholder="Default backups folder" className="flex-1" />
              {db.data === 'tauri' ? (
                <Button size="sm" className="h-8" onClick={() => void pickFolder()}>
                  <FolderOpen size={13} /> Choose
                </Button>
              ) : null}
              {form.backup ? (
                <Button size="sm" variant="ghost" className="h-8" onClick={() => setForm({ ...form, backup: '' })}>
                  <RotateCcw size={12} /> Default
                </Button>
              ) : null}
            </div>
          </Field>
        </div>
      </SettingsCard>
      <AboutCard />
    </div>
  );
}

/** Version and storage facts, useful when reporting a problem or checking an upgrade. */
function AboutCard() {
  const db = useDbStatus();
  const schema = useQuery({
    queryKey: ['schema-version'],
    queryFn: async () => Number((await (await getDb()).select<{ v: number }>('SELECT MAX(version) AS v FROM schema_migrations'))[0]?.v ?? 0),
  });
  return (
    <SettingsCard title="About" description="Local-first operational intelligence. Plant data stays on this computer unless you explicitly configure an external service.">
      <div className="mb-4 flex items-center gap-3">
        <BrandMark size={44} />
        <div><h3 className="text-base font-semibold">{BRAND.name}</h3><p className="text-xs text-ink-2">{BRAND.descriptor}</p><p className="mt-1 text-xs text-ink-3">{BRAND.tagline}</p></div>
      </div>
      <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-xs">
        <dt className="text-ink-3">Version</dt>
        <dd className="tabular">{__APP_VERSION__}</dd>
        <dt className="text-ink-3">Database schema</dt>
        <dd className="tabular">{schema.data ? `Migration ${schema.data}` : '…'}</dd>
        <dt className="text-ink-3">Database</dt>
        <dd>{db.data === 'tauri' ? 'Desktop database file (location, size and backups in Data Management, Backup)' : 'Browser preview database (stored in this browser only)'}</dd>
      </dl>
    </SettingsCard>
  );
}
