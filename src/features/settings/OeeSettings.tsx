import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Select, TextInput } from '@/components/ui/form';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { listPrograms } from '@/repositories/masterdata.repo';
import { endOeeSetting, listOeeSettings, saveOeeSetting } from '@/repositories/oee-settings.repo';
import { eventMachines } from '@/repositories/productivity-downtime.repo';
import {
  OEE_FIELDS,
  OEE_LEVEL_LABEL,
  OEE_LEVELS,
  resolveOee,
  type OeeContext,
  type OeeField,
  type OeeScope,
  type OeeSettingRow,
  type PerformancePolicy,
} from '@/services/productivity/oee-settings';
import { cn } from '@/utils/cn';
import { errorMessage } from '@/utils/errors';
import { date } from '@/utils/format';
import { todayISO } from '@/utils/dates';
import { SettingsCard } from './GeneralSettings';

const cell = 'px-3 py-1.5';
const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(1)}%`);
const POLICY: Record<PerformancePolicy, string> = { show_flagged: 'Show as it is, flagged', not_available: 'Show as Not available' };
const FIELD_LABEL: Record<OeeField, string> = {
  oeeTarget: 'OEE target', availabilityTarget: 'Availability target', performanceTarget: 'Performance target', qualityTarget: 'Quality target',
  performanceOver100: 'Performance above 100 %', decimals: 'Decimals',
};
const valueText = (f: OeeField, v: unknown) => (v === null || v === undefined ? '—' : f === 'performanceOver100' ? POLICY[v as PerformancePolicy] : f === 'decimals' ? String(v) : pct(v as number));
const scopeText = (r: Pick<OeeSettingRow, 'scope' | 'key'>) => (r.scope === 'global' ? 'All machines' : r.key.replace('|', ' · '));

/** Parts of a scope a level needs. */
const NEEDS: Record<OeeScope, (keyof OeeContext)[]> = {
  global: [], process: ['process'], machine: ['machine'], program: ['program'], stock_item: ['stockItem'], program_class: ['program', 'cls'], machine_program: ['machine', 'program'],
};

function ScopeFields({ need, c, set, machines, groups, programs }: { need: (keyof OeeContext)[]; c: OeeContext; set: (k: keyof OeeContext, v: string) => void; machines: string[]; groups: string[]; programs: string[] }) {
  return (
    <>
      {need.includes('process') && (
        <Field label="Process (CC Group)"><Select value={c.process ?? ''} onChange={(e) => set('process', e.target.value)}><option value="">Choose…</option>{groups.map((g) => <option key={g}>{g}</option>)}</Select></Field>
      )}
      {need.includes('machine') && (
        <Field label="Machine"><Select value={c.machine ?? ''} onChange={(e) => set('machine', e.target.value)}><option value="">Choose…</option>{machines.map((m) => <option key={m}>{m}</option>)}</Select></Field>
      )}
      {need.includes('program') && (
        <Field label="Program">
          <TextInput list="oee-programs" value={c.program ?? ''} onChange={(e) => set('program', e.target.value)} placeholder="Program code" />
          <datalist id="oee-programs">{programs.map((p) => <option key={p} value={p} />)}</datalist>
        </Field>
      )}
      {need.includes('cls') && <Field label="Class"><TextInput value={c.cls ?? ''} onChange={(e) => set('cls', e.target.value)} placeholder="e.g. P" /></Field>}
      {need.includes('stockItem') && <Field label="Stock item"><TextInput value={c.stockItem ?? ''} onChange={(e) => set('stockItem', e.target.value)} /></Field>}
    </>
  );
}

const rateIn = (s: string) => (s.trim() === '' ? null : Number(s) / 100);

export function OeeSettings() {
  const qc = useQueryClient();
  const toast = useToast();
  const rows = useQuery({ queryKey: ['oee-settings'], queryFn: async () => listOeeSettings(await getDb()) });
  const machinesQ = useQuery({ queryKey: ['oee-machines'], queryFn: async () => eventMachines(await getDb()) });
  const programsQ = useQuery({ queryKey: ['oee-programs'], queryFn: async () => listPrograms(await getDb()) });
  const machines = [...new Set([...(machinesQ.data ?? []).map((m) => m.machine), 'SLF01', 'SLF02'])].sort();
  const groups = [...new Set((machinesQ.data ?? []).map((m) => m.cc_group ?? '').filter(Boolean))].sort();
  const programs = (programsQ.data ?? []).map((p) => p.code);
  const today = todayISO();

  const [scope, setScope] = useState<OeeScope>('machine');
  const [ctx, setCtx] = useState<OeeContext>({});
  const [form, setForm] = useState({ from: today, oee: '', a: '', p: '', q: '', policy: '', decimals: '', note: '' });
  const [error, setError] = useState('');
  const [check, setCheck] = useState<OeeContext & { date: string }>({ date: today });
  const [ending, setEnding] = useState<{ id: number; from: string } | null>(null);

  const all = rows.data ?? [];
  const inForce = all.filter((r) => r.supersededAt === null && (r.to === null || r.to >= today)).sort((a, b) => OEE_LEVELS.indexOf(b.scope) - OEE_LEVELS.indexOf(a.scope) || a.key.localeCompare(b.key) || a.from.localeCompare(b.from));
  const history = all.filter((r) => r.supersededAt !== null || (r.to !== null && r.to < today));
  const resolved = useMemo(() => resolveOee(all, check, check.date), [all, check]);

  async function save() {
    setError('');
    try {
      const key = await saveOeeSetting(await getDb(), {
        scope, context: ctx, from: form.from,
        oeeTarget: rateIn(form.oee), availabilityTarget: rateIn(form.a), performanceTarget: rateIn(form.p), qualityTarget: rateIn(form.q),
        performanceOver100: (form.policy || null) as PerformancePolicy | null, decimals: form.decimals === '' ? null : Number(form.decimals), note: form.note,
      });
      await qc.invalidateQueries();
      toast.success('OEE settings saved', `${OEE_LEVEL_LABEL[scope]}${key ? ` ${key.replace('|', ' · ')}` : ''} from ${date(form.from)}`);
      setForm({ ...form, oee: '', a: '', p: '', q: '', policy: '', decimals: '', note: '' });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const rowCells = (r: OeeSettingRow) => (
    <>
      <td className={cell}>{OEE_LEVEL_LABEL[r.scope]}</td>
      <td className={cn(cell, 'font-mono')}>{scopeText(r)}</td>
      <td className={cn(cell, 'whitespace-nowrap')}>{date(r.from)} – {r.to ? date(r.to) : 'open'}</td>
      <td className={cn(cell, 'tabular')}>{pct(r.oeeTarget)}</td>
      <td className={cn(cell, 'tabular')}>{pct(r.availabilityTarget)}</td>
      <td className={cn(cell, 'tabular')}>{pct(r.performanceTarget)}</td>
      <td className={cn(cell, 'tabular')}>{pct(r.qualityTarget)}</td>
      <td className={cell}>{r.performanceOver100 ? POLICY[r.performanceOver100] : '—'}</td>
      <td className={cell}>{r.decimals ?? '—'}</td>
      <td className={cn(cell, 'text-ink-3')}>{r.note}</td>
    </>
  );
  const head = (extra: string[] = []) => (
    <thead className="text-2xs text-ink-3">
      <tr>{['Level', 'Scope', 'Effective', 'OEE', 'Availability', 'Performance', 'Quality', 'Above 100 %', 'Decimals', 'Note', ...extra].map((h) => <th key={h} className={cn(cell, 'text-left font-medium')}>{h}</th>)}</tr>
    </thead>
  );

  return (
    <div className="space-y-(--gap)">
      <SettingsCard
        title="OEE settings in force"
        description="Targets and display rules by level. Each value comes from the most specific level that sets it: machine + program, program + class, stock item, program, machine, process, global; blank inherits. OEE is always Availability × Performance × Quality from summed hours and quantities, never an average of percentages; performance is never capped at 100 %."
      >
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full text-xs">
            {head([''])}
            <tbody>
              {inForce.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  {rowCells(r)}
                  <td className={cn(cell, 'whitespace-nowrap text-right')}>
                    {ending?.id === r.id ? (
                      <span className="inline-flex items-center gap-1">
                        <TextInput type="date" className="h-7 w-36" value={ending.from} onChange={(e) => setEnding({ id: r.id, from: e.target.value })} aria-label="End from" />
                        <Button size="sm" variant="danger" disabled={!ending.from} onClick={async () => {
                          try {
                            await endOeeSetting(await getDb(), r.scope, r.key, ending.from);
                            await qc.invalidateQueries();
                            setEnding(null);
                          } catch (e) {
                            toast.error('Not saved', errorMessage(e));
                          }
                        }}>End</Button>
                        <Button size="sm" variant="ghost" onClick={() => setEnding(null)}>Keep</Button>
                      </span>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setEnding({ id: r.id, from: today })}>End from…</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SettingsCard>

      <SettingsCard title="Set or change settings" description="Applies from the chosen date until the next change. The settings in force the day before end there; past dates keep theirs. Leave a value blank to inherit it.">
        <div className="grid gap-3 md:grid-cols-4">
          <Field label="Level">
            <Select value={scope} onChange={(e) => { setScope(e.target.value as OeeScope); setCtx({}); }}>
              {[...OEE_LEVELS].reverse().map((l) => <option key={l} value={l}>{OEE_LEVEL_LABEL[l]}</option>)}
            </Select>
          </Field>
          <ScopeFields need={NEEDS[scope]} c={ctx} set={(k, v) => setCtx({ ...ctx, [k]: v })} machines={machines} groups={groups} programs={programs} />
          <Field label="From"><TextInput type="date" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} /></Field>
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-4">
          {([['oee', 'OEE target %'], ['a', 'Availability target %'], ['p', 'Performance target %'], ['q', 'Quality target %']] as const).map(([k, l]) => (
            <Field key={k} label={l}><TextInput inputMode="decimal" placeholder="Inherit" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></Field>
          ))}
          <Field label="Performance above 100 %" hint="Never capped">
            <Select value={form.policy} onChange={(e) => setForm({ ...form, policy: e.target.value })}>
              <option value="">Inherit</option>
              <option value="show_flagged">{POLICY.show_flagged}</option>
              <option value="not_available">{POLICY.not_available}</option>
            </Select>
          </Field>
          <Field label="Decimals (OEE percentages)">
            <Select value={form.decimals} onChange={(e) => setForm({ ...form, decimals: e.target.value })}>
              <option value="">Inherit</option>
              {[0, 1, 2, 3].map((d) => <option key={d} value={d}>{d}</option>)}
            </Select>
          </Field>
          <Field label="Note" className="md:col-span-2"><TextInput value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Why, or where the target comes from" /></Field>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <Button variant="primary" onClick={() => void save()}>Save settings</Button>
          {error && <span className="text-xs text-bad-ink">{error}</span>}
        </div>
      </SettingsCard>

      <SettingsCard title="Which settings apply" description="Pick a machine, program, class or stock item and a date to see each value and the level it comes from.">
        <div className="grid gap-3 md:grid-cols-6">
          <Field label="Machine"><Select value={check.machine ?? ''} onChange={(e) => setCheck({ ...check, machine: e.target.value })}><option value="">Any</option>{machines.map((m) => <option key={m}>{m}</option>)}</Select></Field>
          <Field label="Process"><Select value={check.process ?? ''} onChange={(e) => setCheck({ ...check, process: e.target.value })}><option value="">Any</option>{groups.map((g) => <option key={g}>{g}</option>)}</Select></Field>
          <Field label="Program"><TextInput list="oee-programs" value={check.program ?? ''} onChange={(e) => setCheck({ ...check, program: e.target.value })} /></Field>
          <Field label="Class"><TextInput value={check.cls ?? ''} onChange={(e) => setCheck({ ...check, cls: e.target.value })} /></Field>
          <Field label="Stock item"><TextInput value={check.stockItem ?? ''} onChange={(e) => setCheck({ ...check, stockItem: e.target.value })} /></Field>
          <Field label="Date"><TextInput type="date" value={check.date} onChange={(e) => setCheck({ ...check, date: e.target.value || today })} /></Field>
        </div>
        <ul className="mt-3 grid gap-1 text-xs md:grid-cols-2">
          {OEE_FIELDS.map((f) => (
            <li key={f} className="flex justify-between gap-3 border-t border-line py-1">
              <span className="text-ink-2">{FIELD_LABEL[f]}</span>
              <span className="tabular">
                {valueText(f, resolved[f])}{' '}
                {resolved.source[f] ? <Badge tone="outline">{OEE_LEVEL_LABEL[resolved.source[f]!.scope]}{resolved.source[f]!.key ? ` ${resolved.source[f]!.key.replace('|', ' · ')}` : ''}</Badge> : <span className="text-2xs text-ink-3">{f === 'performanceOver100' || f === 'decimals' ? 'built-in default' : 'no target'}</span>}
              </span>
            </li>
          ))}
        </ul>
      </SettingsCard>

      {history.length > 0 && (
        <SettingsCard title="History" description="Settings that ended or were replaced. Kept so that every past date shows the settings it had.">
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full text-xs text-ink-2">
              {head(['Status'])}
              <tbody>
                {history.map((r) => (
                  <tr key={r.id} className="border-t border-line">
                    {rowCells(r)}
                    <td className={cell}>{r.supersededAt ? <Badge>Replaced {date(r.supersededAt.slice(0, 10))}</Badge> : <Badge tone="outline">Ended</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SettingsCard>
      )}
      <p className="text-2xs text-ink-3">
        Not configurable here yet: the definition of Planned Production Time for Flame OEE (it stays the approved Cognos formula; the event-log alternative is the time model on the
        Downtime page), production standards and ideal rates (they come from StdHours of the OEE export), rework treatment and units of production.
      </p>
    </div>
  );
}
