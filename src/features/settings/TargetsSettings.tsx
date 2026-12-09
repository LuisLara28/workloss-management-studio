import { CalendarClock, Plus, Target } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useMasterData, useSettings } from '@/app/queries';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field, Select, TextArea, TextInput } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { getDb } from '@/database/client';
import { History } from '@/features/improvement/Discussion';
import { useToast } from '@/features/notifications/toast';
import { percentToFraction, useRefreshAfterTargetChange, useTargets } from '@/features/targets/use-targets';
import { createTarget, deleteTarget, endTarget, updateTarget, type TargetRow } from '@/repositories/performance-targets.repo';
import { covers } from '@/services/targets.service';
import { cn } from '@/utils/cn';
import { fiscalYearStart, shiftISO, todayISO } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { date } from '@/utils/format';
import { TARGET_SCOPE_LABEL, TARGET_SCOPES, TARGET_STATUS_LABEL, type PerformanceTargetInput, type TargetScope, type TargetStatus } from '@/validators/targets.schema';

/** Target values print with two decimals; comparisons always use the stored, unrounded value. */
const showPct = (r: number) => `${(r * 100).toFixed(2)} %`;
const STATUS_TONE: Record<TargetStatus, 'good' | 'outline' | 'neutral'> = { active: 'good', scheduled: 'outline', archived: 'neutral' };

export function TargetsSettings() {
  const targets = useTargets();
  const [filter, setFilter] = useState<'all' | TargetStatus>('all');
  const [editing, setEditing] = useState<TargetRow | 'new' | null>(null);
  const today = todayISO();
  const rows = targets.data ?? [];
  const plantNow = rows.find((t) => t.scopeType === 'plant' && covers(t, today)) ?? null;
  const nextChange = rows.filter((t) => t.status === 'scheduled').sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))[0] ?? null;
  const shown = filter === 'all' ? rows : rows.filter((t) => t.status === filter);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-(--gap) md:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
          <p className="text-xs text-ink-3">Plant target in effect today</p>
          <p className="mt-1 text-[26px] font-semibold tracking-tight tabular">{plantNow ? `≤ ${showPct(plantNow.targetRate)}` : 'None'}</p>
          <p className="text-2xs text-ink-3">{plantNow ? `${plantNow.name}, since ${date(plantNow.effectiveFrom, 'MMM d, yyyy')}` : 'Add a plant target so every view can evaluate Workloss %'}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
          <p className="text-xs text-ink-3">Next scheduled change</p>
          <p className="mt-1 text-[26px] font-semibold tracking-tight tabular">{nextChange ? `≤ ${showPct(nextChange.targetRate)}` : 'None'}</p>
          <p className="text-2xs text-ink-3">
            {nextChange ? `${TARGET_SCOPE_LABEL[nextChange.scopeType]}${nextChange.scopeName ? ` ${nextChange.scopeName}` : ''} from ${date(nextChange.effectiveFrom, 'MMM d, yyyy')}` : 'Schedule a future target without editing past ones'}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 text-xs shadow-card">
          <p className="mb-2 text-ink-3">How targets are evaluated</p>
          <ul className="space-y-1.5">
            <li className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-good" /> On Target: Workloss % at or below the target</li>
            <li className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-bad" /> Above Target: Workloss % above the target</li>
            <li className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-series-neutral" /> No Data: no production or no valid rate</li>
          </ul>
          <p className="mt-2 text-2xs text-ink-3">Unrounded values are compared. Machines, classes and programs without their own target use the plant target.</p>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-surface shadow-card">
        <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
          <h2 className="mr-2 text-[13px] font-medium">Targets</h2>
          <Segmented
            label="Target status"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'active', label: 'Active' },
              { value: 'scheduled', label: 'Scheduled' },
              { value: 'archived', label: 'Archived' },
            ]}
          />
          <Button variant="primary" size="sm" className="ml-auto" onClick={() => setEditing('new')}>
            <Plus size={13} /> New target
          </Button>
        </header>
        {shown.length === 0 && !targets.isLoading ? (
          <EmptyState icon={Target} title={filter === 'all' ? 'No targets yet' : `No ${TARGET_STATUS_LABEL[filter as TargetStatus].toLowerCase()} targets`} className="py-10">
            New target adds a plant, machine, class or program target with its effective dates.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-2xs text-ink-3">
                <tr className="border-b border-line">
                  {['Name', 'Scope', 'Target', 'Effective from', 'Effective to', 'Fiscal year', 'Status', 'Last change'].map((h, i) => (
                    <th key={h} className={cn('px-4 py-2 font-medium', i === 2 || i === 5 ? 'text-right' : 'text-left')}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((t) => (
                  <tr key={t.id} onClick={() => setEditing(t)} className="cursor-pointer border-b border-line last:border-b-0 hover:bg-surface-2">
                    <td className="px-4 py-(--cell-py) font-medium">{t.name}</td>
                    <td className="px-4">
                      {TARGET_SCOPE_LABEL[t.scopeType]}
                      {t.scopeType !== 'plant' ? <span className="ml-1 font-mono text-ink-2">{t.scopeName ?? `#${t.scopeId} (deleted)`}</span> : null}
                    </td>
                    <td className="px-4 text-right font-medium tabular">≤ {showPct(t.targetRate)}</td>
                    <td className="px-4 tabular">{date(t.effectiveFrom, 'MMM d, yyyy')}</td>
                    <td className="px-4 tabular">{t.effectiveTo ? date(t.effectiveTo, 'MMM d, yyyy') : <span className="text-ink-3">Open</span>}</td>
                    <td className="px-4 text-right tabular">{t.fiscalYear ?? '—'}</td>
                    <td className="px-4">
                      <Badge tone={STATUS_TONE[t.status]}>{TARGET_STATUS_LABEL[t.status]}</Badge>
                    </td>
                    <td className="px-4 text-ink-3 tabular">{t.updatedAt.slice(0, 10)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-2xs text-ink-3">
        Status follows the dates: Scheduled before the start, Active while in effect, Archived after the end. Archived and active targets keep their
        percentage so past days are always judged against the target of their time. Estimated excess Workloss cost is not shown until a financial
        formula is validated.
      </p>
      {editing ? <TargetDialog target={editing === 'new' ? null : editing} existing={rows} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function TargetDialog({ target, existing, onClose }: { target: TargetRow | null; existing: TargetRow[]; onClose: () => void }) {
  const master = useMasterData();
  const settings = useSettings();
  const toast = useToast();
  const refresh = useRefreshAfterTargetChange();
  const today = todayISO();
  const fyStartMonth = settings.data?.fiscalYearStartMonth ?? 1;
  const fyOf = (iso: string) => Number(fiscalYearStart(iso, fyStartMonth).slice(0, 4));
  const [form, setForm] = useState({
    name: target?.name ?? '',
    percent: target ? String(+(target.targetRate * 100).toFixed(6)) : '2.70',
    scopeType: (target?.scopeType ?? 'plant') as TargetScope,
    scopeId: target?.scopeId ?? null,
    effectiveFrom: target?.effectiveFrom ?? shiftISO(today, 1),
    effectiveTo: target?.effectiveTo ?? '',
    fiscalYear: target?.fiscalYear ? String(target.fiscalYear) : String(fyOf(shiftISO(today, 1))),
    comments: target?.comments ?? '',
  });
  const [endPrevious, setEndPrevious] = useState(true);
  const [tab, setTab] = useState<'details' | 'history'>('details');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = target !== null && target.effectiveFrom <= today;

  const scopeOptions = useMemo(() => {
    const m = master.data;
    if (!m) return [];
    if (form.scopeType === 'machine') return m.machines.map((x) => ({ id: x.id, label: `${x.code} ${x.name !== x.code ? x.name : ''}`.trim() }));
    if (form.scopeType === 'class') return m.classes.map((x) => ({ id: x.id, label: x.code }));
    if (form.scopeType === 'program') return m.programs.map((x) => ({ id: x.id, label: x.code }));
    return [];
  }, [master.data, form.scopeType]);

  // A new target that starts after an open target of the same scope can end that one the day before.
  const openPrevious =
    target === null
      ? existing.find(
          (t) =>
            t.scopeType === form.scopeType &&
            t.scopeId === (form.scopeType === 'plant' ? null : form.scopeId) &&
            t.effectiveFrom < form.effectiveFrom &&
            (t.effectiveTo === null || t.effectiveTo >= form.effectiveFrom),
        ) ?? null
      : null;

  const input = (): PerformanceTargetInput | null => {
    const rate = percentToFraction(form.percent);
    if (rate === null) {
      setError('Enter the target percentage, for example 2.70.');
      return null;
    }
    return {
      name: form.name,
      targetRate: rate,
      scopeType: form.scopeType,
      scopeId: form.scopeType === 'plant' ? null : form.scopeId,
      effectiveFrom: form.effectiveFrom,
      effectiveTo: form.effectiveTo || null,
      fiscalYear: form.fiscalYear ? Number(form.fiscalYear) : null,
      comments: form.comments.trim() || null,
    };
  };

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await refresh();
      toast.success(done);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const v = input();
    if (!v) return;
    void run(
      async () => (target ? updateTarget(await getDb(), target.id, v) : createTarget(await getDb(), v, { endPrevious })),
      target ? 'Target saved' : v.effectiveFrom > today ? 'Target scheduled' : 'Target added',
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={target ? target.name : 'New performance target'}
      description={
        target
          ? locked
            ? 'This target has already been applied: its percentage, scope and start date are kept so past evaluations do not change.'
            : 'Scheduled target: every field can still change.'
          : 'A target applies from its start date until its end date, or until the next target of the same scope.'
      }
      className="w-[600px]"
      footer={
        <>
          {target?.status === 'active' ? (
            <Button
              variant="ghost"
              className="mr-auto"
              disabled={busy}
              onClick={() => void run(async () => endTarget(await getDb(), target.id, today), `${target.name} ends today`)}
            >
              <CalendarClock size={13} /> End today
            </Button>
          ) : null}
          {target?.status === 'scheduled' ? (
            <Button variant="ghost" className="mr-auto" disabled={busy} onClick={() => void run(async () => deleteTarget(await getDb(), target.id), 'Scheduled target deleted')}>
              Delete scheduled target
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} disabled={busy || form.name.trim().length < 2}>
            {busy ? 'Saving…' : target ? 'Save target' : form.effectiveFrom > today ? 'Schedule target' : 'Add target'}
          </Button>
        </>
      }
    >
      {target ? (
        <div className="mb-3 flex gap-1 border-b border-line">
          {(['details', 'history'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn('-mb-px border-b-2 px-2 pb-1.5 text-xs', tab === t ? 'border-ink font-medium text-ink' : 'border-transparent text-ink-3')}
            >
              {t === 'details' ? 'Details' : 'Modification history'}
            </button>
          ))}
        </div>
      ) : null}
      {tab === 'history' && target ? (
        <History type="performance_target" id={target.id} />
      ) : (
        <form
          className="grid grid-cols-2 gap-x-4 gap-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Field label="Target name" className="col-span-2">
            <TextInput value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Plant Workloss target FY2027" autoFocus />
          </Field>
          <Field label="Target percentage (Workloss % at or below)">
            <div className="relative">
              <TextInput inputMode="decimal" value={form.percent} disabled={locked} onChange={(e) => setForm({ ...form, percent: e.target.value })} className="pr-7 tabular" />
              <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-ink-3">%</span>
            </div>
          </Field>
          <Field label="Fiscal year">
            <TextInput inputMode="numeric" value={form.fiscalYear} onChange={(e) => setForm({ ...form, fiscalYear: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
          </Field>
          <Field label="Scope">
            <Select value={form.scopeType} disabled={locked} onChange={(e) => setForm({ ...form, scopeType: e.target.value as TargetScope, scopeId: null })}>
              {TARGET_SCOPES.map((s) => (
                <option key={s} value={s}>
                  {TARGET_SCOPE_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={form.scopeType === 'plant' ? 'Applies to' : TARGET_SCOPE_LABEL[form.scopeType]}>
            {form.scopeType === 'plant' ? (
              <TextInput value="Whole plant" disabled />
            ) : (
              <Select value={form.scopeId ?? ''} disabled={locked} onChange={(e) => setForm({ ...form, scopeId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Choose…</option>
                {scopeOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Effective from">
            <TextInput
              type="date"
              value={form.effectiveFrom}
              disabled={locked}
              onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value, fiscalYear: e.target.value && !target ? String(fyOf(e.target.value)) : form.fiscalYear })}
            />
          </Field>
          <Field label="Effective to (optional)">
            <TextInput type="date" value={form.effectiveTo} onChange={(e) => setForm({ ...form, effectiveTo: e.target.value })} />
          </Field>
          <Field label="Comments" className="col-span-2">
            <TextArea value={form.comments} onChange={(e) => setForm({ ...form, comments: e.target.value })} placeholder="Source of the target, approval, scope notes" />
          </Field>
          {openPrevious ? (
            <label className="col-span-2 flex items-start gap-2 rounded-md bg-surface-2 p-2.5 text-xs">
              <input type="checkbox" checked={endPrevious} onChange={(e) => setEndPrevious(e.target.checked)} className="mt-0.5" />
              <span>
                End “{openPrevious.name}” ({showPct(openPrevious.targetRate)}) on {form.effectiveFrom ? date(shiftISO(form.effectiveFrom, -1), 'MMM d, yyyy') : 'the day before'}.
                <span className="block text-2xs text-ink-3">Its percentage and past days stay as they are.</span>
              </span>
            </label>
          ) : null}
          {error ? <p className="col-span-2 text-xs text-bad-ink">{error}</p> : null}
          <button type="submit" hidden aria-hidden tabIndex={-1} />
        </form>
      )}
    </Dialog>
  );
}
