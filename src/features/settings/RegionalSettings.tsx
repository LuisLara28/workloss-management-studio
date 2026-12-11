import { useQueryClient } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSettings } from '@/app/queries';
import { Button } from '@/components/ui/button';
import { Field, Select, TextInput } from '@/components/ui/form';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { saveSettings } from '@/repositories/settings.repo';
import { errorMessage } from '@/utils/errors';
import { activeConversion, compact, date, DEFAULT_NUMBER_FORMAT, hours, money, num, pct, pp, time, withFormatting, type NumberFormatConfig } from '@/utils/format';
import { NumberFormatSchema, SETTING_KEYS } from '@/validators/settings.schema';
import { SettingsCard } from './GeneralSettings';

const LOCALES: [string, string][] = [
  ['en-US', 'English (United States) · 1,234.56'],
  ['es-MX', 'Español (México) · 1,234.56'],
  ['en-GB', 'English (United Kingdom) · 1,234.56'],
  ['en-CA', 'English (Canada) · 1,234.56'],
  ['fr-CA', 'Français (Canada) · 1 234,56'],
  ['de-DE', 'Deutsch · 1.234,56'],
  ['es-ES', 'Español (España) · 1.234,56'],
  ['fr-FR', 'Français · 1 234,56'],
  ['pt-BR', 'Português (Brasil) · 1.234,56'],
  ['ja-JP', '日本語 · 1,234.56'],
];
const CURRENCIES = ['USD', 'MXN', 'EUR', 'GBP', 'CAD', 'BRL', 'JPY', 'CNY'];
const DECIMAL_KINDS: [keyof NumberFormatConfig['decimals'], string, string][] = [
  ['currency', 'Currency', 'Net Workloss, costs, savings'],
  ['percent', 'Percentages', 'Workloss %, OEE, shares'],
  ['quantity', 'Quantities', 'Yards, orders, events'],
  ['duration', 'Durations', 'Hours of downtime and run time'],
];

function Opt({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <Field label={label} hint={hint}>
      {children}
    </Field>
  );
}

/**
 * Settings › Numbers & regional. Presentation only: every figure keeps its full precision in the database and in the
 * calculations; these choices change how it is written on screen, in reports, PDF and exports.
 */
export function RegionalSettings() {
  const settings = useSettings();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState<NumberFormatConfig>(DEFAULT_NUMBER_FORMAT);
  const [rateText, setRateText] = useState('');
  const [saving, setSaving] = useState(false);
  const source = settings.data?.currency ?? 'USD';

  useEffect(() => {
    const s = settings.data?.numberFormat;
    if (s) {
      setForm(s);
      setRateText(s.display.rate === null ? '' : String(s.display.rate));
    }
  }, [settings.data]);

  const set = <K extends keyof NumberFormatConfig>(k: K, v: NumberFormatConfig[K]) => setForm((f) => ({ ...f, [k]: v }));
  const parsed = NumberFormatSchema.safeParse(form);
  const converting = form.display.currency !== null && form.display.currency !== source;
  const conversion = activeConversion(form, source);
  const conversionError = converting && !conversion ? `Showing amounts in ${form.display.currency} needs a rate, its date and its source; until then they stay in ${source}.` : null;

  const preview = useMemo(
    () =>
      withFormatting(form, () => [
        ['Net Workloss', money(95_388.24, { decimals: 2 })],
        ['Net Workloss, card', money(95_388.24)],
        ['Unexplained cost', money(-11_945.4)],
        ['Finished goods cost, axis', money(4_808_274, { compact: true })],
        ['Workloss', pct(0.022987)],
        ['Change vs target', pp(-0.0041)],
        ['OEE', pct(0.345, 1)],
        ['Produced', `${num(2_184_527)} yd`],
        ['Downtime', `${hours(1_167.33)} h`],
        ['Compact count', compact(95_388)],
        ['Date', date('2026-12-09')],
        ['Time', time('14:05')],
      ]),
    [form],
  );

  const save = async () => {
    setSaving(true);
    try {
      const value = NumberFormatSchema.parse(form);
      await saveSettings(await getDb(), { [SETTING_KEYS.numberFormat]: value }, 'Numbers & regional settings changed');
      await qc.invalidateQueries();
      toast.success('Settings saved', conversionError ?? 'Every screen, report and export uses the new format.');
    } catch (e) {
      toast.error('Settings not saved', errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid max-w-6xl grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-4">
        <SettingsCard title="Numbers" description="Separators, negative amounts and abbreviations. Stored values and calculations keep their full precision.">
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-3">
            <Opt label="Region" hint="Sets the thousands and decimal marks and where the currency symbol goes">
              <Select value={form.locale} onChange={(e) => set('locale', e.target.value)}>
                {LOCALES.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </Select>
            </Opt>
            <Opt label="Decimal mark">
              <Select value={form.decimalSeparator} onChange={(e) => set('decimalSeparator', e.target.value as NumberFormatConfig['decimalSeparator'])}>
                <option value="locale">From the region</option>
                <option value=".">Point (1.5)</option>
                <option value=",">Comma (1,5)</option>
              </Select>
            </Opt>
            <Opt label="Thousands mark">
              <Select value={form.groupSeparator} onChange={(e) => set('groupSeparator', e.target.value as NumberFormatConfig['groupSeparator'])}>
                <option value="locale">From the region</option>
                <option value=",">Comma (1,234)</option>
                <option value=".">Point (1.234)</option>
                <option value=" ">Space (1 234)</option>
                <option value="'">Apostrophe (1'234)</option>
                <option value="none">None (1234)</option>
              </Select>
            </Opt>
            <Opt label="Negative amounts">
              <Select value={form.negative} onChange={(e) => set('negative', e.target.value as NumberFormatConfig['negative'])}>
                <option value="minus">Minus sign (-$11,945)</option>
                <option value="parentheses">Parentheses (($11,945))</option>
              </Select>
            </Opt>
            <Opt label="Abbreviated amounts" hint="Where a screen has little room, such as chart axes">
              <Select value={form.compact} onChange={(e) => set('compact', e.target.value as NumberFormatConfig['compact'])}>
                <option value="auto">Abbreviate large amounts (95.4K)</option>
                <option value="never">Always the full amount</option>
              </Select>
            </Opt>
            <Opt label="Abbreviation letters">
              <Select value={form.compactCase} onChange={(e) => set('compactCase', e.target.value as NumberFormatConfig['compactCase'])}>
                <option value="upper">Capitals (95.4K, 4.8M)</option>
                <option value="lower">Lowercase (95.4k, 4.8m)</option>
              </Select>
            </Opt>
          </div>
          {!parsed.success ? <p className="mt-3 text-xs text-bad">{parsed.error.issues[0]?.message}</p> : null}
        </SettingsCard>

        <SettingsCard title="Decimals" description="Each screen has its own precision (a KPI card and a table can differ). Choose a number to use the same everywhere.">
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-4">
            {DECIMAL_KINDS.map(([k, label, hint]) => (
              <Opt key={k} label={label} hint={hint}>
                <Select
                  value={form.decimals[k] === null ? 'screen' : String(form.decimals[k])}
                  onChange={(e) => set('decimals', { ...form.decimals, [k]: e.target.value === 'screen' ? null : Number(e.target.value) })}
                >
                  <option value="screen">Each screen's own</option>
                  {[0, 1, 2, 3, 4].map((d) => (
                    <option key={d} value={d}>{d} decimal{d === 1 ? '' : 's'}</option>
                  ))}
                </Select>
              </Opt>
            ))}
          </div>
        </SettingsCard>

        <SettingsCard title="Currency" description={`Imported amounts are in ${source} (Settings › General). Showing another currency needs an explicit exchange rate; the stored amounts never change.`}>
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-3">
            <Opt label="How amounts are written">
              <Select value={form.currencyStyle} onChange={(e) => set('currencyStyle', e.target.value as NumberFormatConfig['currencyStyle'])}>
                <option value="symbol">Symbol ($95,388)</option>
                <option value="code-before">Code first (USD 95,388)</option>
                <option value="code-after">Code last (95,388 USD)</option>
              </Select>
            </Opt>
            <Opt label="Custom symbol" hint="Empty: the standard symbol (for example MX$ to tell pesos from dollars)">
              <TextInput value={form.currencySymbol} maxLength={6} onChange={(e) => set('currencySymbol', e.target.value)} placeholder="Standard" />
            </Opt>
            <Opt label="Display currency">
              <Select value={form.display.currency ?? source} onChange={(e) => set('display', { ...form.display, currency: e.target.value === source ? null : e.target.value })}>
                {[...new Set([source, ...CURRENCIES])].map((c) => (
                  <option key={c} value={c}>{c === source ? `${c} (source, no conversion)` : c}</option>
                ))}
              </Select>
            </Opt>
            {converting ? (
              <>
                <Opt label={`Rate (${form.display.currency} per 1 ${source})`}>
                  <TextInput
                    value={rateText}
                    inputMode="decimal"
                    onChange={(e) => {
                      setRateText(e.target.value);
                      const v = Number(e.target.value);
                      set('display', { ...form.display, rate: e.target.value.trim() && Number.isFinite(v) && v > 0 ? v : null });
                    }}
                    placeholder="e.g. 17.25"
                  />
                </Opt>
                <Opt label="Rate date">
                  <TextInput type="date" value={form.display.rateDate ?? ''} onChange={(e) => set('display', { ...form.display, rateDate: e.target.value || null })} />
                </Opt>
                <Opt label="Rate source">
                  <TextInput value={form.display.rateSource} maxLength={120} onChange={(e) => set('display', { ...form.display, rateSource: e.target.value })} placeholder="e.g. Banxico FIX" />
                </Opt>
              </>
            ) : null}
          </div>
          {conversionError ? <p className="mt-3 text-xs text-bad">{conversionError}</p> : null}
          {conversion ? (
            <p className="mt-3 text-xs text-ink-2">
              Amounts are shown in {conversion.to} at {conversion.rate} per {conversion.from} ({conversion.source || 'no source given'}, {conversion.date}). Reports print this
              note in their footer. Stored amounts stay in {conversion.from}.
            </p>
          ) : null}
        </SettingsCard>

        <SettingsCard title="Dates and calendar" description="Date format is in Settings › General.">
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-3">
            <Opt label="Time format">
              <Select value={form.timeFormat} onChange={(e) => set('timeFormat', e.target.value as NumberFormatConfig['timeFormat'])}>
                <option value="24h">24 hours (14:05)</option>
                <option value="12h">12 hours (2:05 PM)</option>
              </Select>
            </Opt>
            <Opt label="First day of the week" hint="Weekly charts and calendars group from this day">
              <Select value={form.weekStart} onChange={(e) => set('weekStart', e.target.value as NumberFormatConfig['weekStart'])}>
                <option value="monday">Monday</option>
                <option value="sunday">Sunday</option>
              </Select>
            </Opt>
          </div>
        </SettingsCard>
      </div>

      <aside className="space-y-3 xl:sticky xl:top-4 xl:self-start">
        <section className="rounded-xl border border-line bg-surface p-4 shadow-card" aria-label="Preview">
          <h2 className="text-[13px] font-medium">Preview</h2>
          <p className="text-2xs text-ink-3">Sample values with the settings on this page, saved or not</p>
          <dl className="mt-3 divide-y divide-line text-xs">
            {preview.map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-3 py-1.5">
                <dt className="text-ink-3">{k}</dt>
                <dd className="font-medium tabular">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => { setForm(DEFAULT_NUMBER_FORMAT); setRateText(''); }}>
            <RotateCcw size={12} /> Defaults
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={saving || !parsed.success}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </aside>
    </div>
  );
}
