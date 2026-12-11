import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, TextArea, TextInput } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import {
  dependencies,
  listMerges,
  listProgramRows,
  mergePreview,
  mergePrograms,
  safeDelete,
  setArchived,
  setEffectiveDates,
  undoMerge,
  updateProgram,
  type LifecycleEntity,
  type MergePreview,
  type ProgramRow,
} from '@/repositories/master-lifecycle.repo';
import { cn } from '@/utils/cn';
import { errorMessage } from '@/utils/errors';
import { date, num } from '@/utils/format';
import { SettingsCard } from './GeneralSettings';

const cell = 'px-3 py-1.5';

function useRun() {
  const qc = useQueryClient();
  const toast = useToast();
  return async <T,>(fn: () => Promise<T>, done: string | ((r: T) => string)) => {
    try {
      const r = await fn();
      await qc.invalidateQueries();
      toast.success(typeof done === 'string' ? done : done(r));
      return true;
    } catch (e) {
      toast.error('Not saved', errorMessage(e));
      return false;
    }
  };
}

const range = (a: string | null, b: string | null) => (a || b ? `${a ? date(a) : '…'} – ${b ? date(b) : '…'}` : '—');

/** Usage of a record by id and by code, with delete when nothing refers to it. */
export function UsagePopover({
  entity,
  id,
  code,
  disabled,
  effective,
}: {
  entity: LifecycleEntity;
  id: number;
  code: string;
  disabled?: boolean;
  /** Machines: effective dates edited here. */
  effective?: { from: string | null; to: string | null };
}) {
  const run = useRun();
  const [eff, setEff] = useState({ from: effective?.from ?? '', to: effective?.to ?? '' });
  const effDirty = effective != null && (eff.from !== (effective.from ?? '') || eff.to !== (effective.to ?? ''));
  const [confirm, setConfirm] = useState(false);
  const [open, setOpen] = useState(false);
  const deps = useQuery({ queryKey: ['usage', entity, id], queryFn: async () => dependencies(await getDb(), entity, id), enabled: open });
  const total = deps.data?.reduce((n, d) => n + d.count, 0) ?? null;
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Usage of ${code}`}>Usage</Button>
      <Dialog open={open} onClose={() => { setOpen(false); setConfirm(false); }} title={`Where ${code} is used`} className="max-w-sm">
        {deps.data ? (
          <ul className="space-y-0.5 text-xs">
            {deps.data.map((d) => (
              <li key={d.label} className="flex justify-between gap-3">
                <span className={d.count ? 'text-ink-2' : 'text-ink-3'}>{d.label}</span>
                <span className="tabular">{num(d.count)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-ink-3">Counting…</p>
        )}
        {effective && entity === 'machine' && (
          <div className="mt-3 space-y-1.5 border-t border-line pt-2">
            <p className="text-2xs text-ink-3">Effective dates (informational)</p>
            <div className="flex gap-1.5">
              <TextInput type="date" className="h-7" value={eff.from} disabled={disabled} onChange={(e) => setEff({ ...eff, from: e.target.value })} aria-label={`${code} effective from`} />
              <TextInput type="date" className="h-7" value={eff.to} disabled={disabled} onChange={(e) => setEff({ ...eff, to: e.target.value })} aria-label={`${code} effective to`} />
            </div>
            <Button size="sm" variant={effDirty ? 'primary' : 'ghost'} disabled={!effDirty || disabled} onClick={() => void run(async () => setEffectiveDates(await getDb(), 'machine', id, { from: eff.from || null, to: eff.to || null }), `${code} effective dates saved`)}>
              Save dates
            </Button>
          </div>
        )}
        <div className="mt-3 border-t border-line pt-2">
          {total === 0 ? (
            confirm ? (
              <span className="flex items-center gap-1.5 text-xs">
                Delete {code}?
                <Button size="sm" variant="danger" onClick={() => void run(async () => safeDelete(await getDb(), entity, id), `${code} deleted`).then((ok) => ok && setOpen(false))}>Delete</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>Keep</Button>
              </span>
            ) : (
              <Button size="sm" variant="ghost" disabled={disabled} onClick={() => setConfirm(true)}>Delete (not used anywhere)</Button>
            )
          ) : total != null ? (
            <p className="text-2xs text-ink-3">Used records cannot be deleted; deactivate them instead. Their history stays.</p>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}

function ProgramDialog({ p, programs, onClose }: { p: ProgramRow; programs: ProgramRow[]; onClose: () => void }) {
  const run = useRun();
  const [v, setV] = useState({ name: p.name ?? '', customer: p.customer ?? '', notes: p.notes ?? '', from: p.effectiveFrom ?? '', to: p.effectiveTo ?? '' });
  const [targetId, setTargetId] = useState<number | ''>('');
  const [targetQuery, setTargetQuery] = useState('');
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [mergeNote, setMergeNote] = useState('');
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deps = useQuery({ queryKey: ['usage', 'program', p.id], queryFn: async () => dependencies(await getDb(), 'program', p.id) });
  const used = deps.data?.reduce((n, d) => n + d.count, 0) ?? null;
  const candidates = programs.filter((x) => x.id !== p.id && x.mergedIntoId == null && !x.isDemo && (!targetQuery || `${x.code} ${x.name ?? ''}`.toLowerCase().includes(targetQuery.toLowerCase())));
  const merged = p.mergedIntoId != null;
  const locked = p.isDemo || merged;
  const dirty = v.name !== (p.name ?? '') || v.customer !== (p.customer ?? '') || v.notes !== (p.notes ?? '') || v.from !== (p.effectiveFrom ?? '') || v.to !== (p.effectiveTo ?? '');

  async function save() {
    const ok = await run(async () => {
      const db = await getDb();
      if (v.name !== (p.name ?? '') || v.customer !== (p.customer ?? '') || v.notes !== (p.notes ?? '')) await updateProgram(db, p.id, { name: v.name, customer: v.customer, notes: v.notes });
      if (v.from !== (p.effectiveFrom ?? '') || v.to !== (p.effectiveTo ?? '')) await setEffectiveDates(db, 'program', p.id, { from: v.from || null, to: v.to || null });
    }, `${p.code} saved`);
    if (ok) onClose();
  }

  async function loadPreview(id: number) {
    setError('');
    setPreview(null);
    try {
      setPreview(await mergePreview(await getDb(), p.id, id));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Program ${p.code}`}
      description={merged ? `Merged into ${p.mergedIntoCode}. Its orders now belong to ${p.mergedIntoCode}; imports of this code land there too.` : p.isDemo ? 'Demo record (read-only).' : `${num(p.orders)} orders · production ${range(p.firstDay, p.lastDay)}`}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button variant="primary" disabled={!dirty || locked} onClick={() => void save()}>Save details</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name"><TextInput value={v.name} disabled={locked} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="Customer"><TextInput value={v.customer} disabled={locked} onChange={(e) => setV({ ...v, customer: e.target.value })} /></Field>
          <Field label="Effective from" hint="Start of production for this program"><TextInput type="date" value={v.from} disabled={locked} onChange={(e) => setV({ ...v, from: e.target.value })} /></Field>
          <Field label="Effective to" hint="End of life; blank while active"><TextInput type="date" value={v.to} disabled={locked} onChange={(e) => setV({ ...v, to: e.target.value })} /></Field>
        </div>
        <Field label="Notes"><TextArea value={v.notes} disabled={locked} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
        {p.outsideEffective > 0 && (
          <p className="text-xs text-warn-ink">{num(p.outsideEffective)} orders were produced outside the effective dates. They stay as they are; check the dates or the program of those orders.</p>
        )}

        <section>
          <h3 className="mb-1 text-xs font-medium text-ink">Usage</h3>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-0.5 text-xs">
            {deps.data?.map((d) => (
              <li key={d.label} className="flex justify-between"><span className={d.count ? 'text-ink-2' : 'text-ink-3'}>{d.label}</span><span className="tabular">{num(d.count)}</span></li>
            ))}
          </ul>
        </section>

        {!locked && (
          <section className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <Button size="sm" onClick={() => void run(async () => setArchived(await getDb(), 'program', p.id, p.active), `${p.code} ${p.active ? 'archived' : 'restored'}`).then((ok) => ok && onClose())}>
              {p.active ? 'Archive' : 'Restore'}
            </Button>
            <span className="text-2xs text-ink-3">{p.active ? 'Archived programs leave pickers and filters; their orders keep counting.' : 'Restoring puts it back in pickers and filters.'}</span>
            <span className="flex-1" />
            {used === 0 &&
              (confirmDelete ? (
                <span className="flex items-center gap-1.5 text-xs">
                  Delete {p.code}?
                  <Button size="sm" variant="danger" onClick={() => void run(async () => safeDelete(await getDb(), 'program', p.id), `${p.code} deleted`).then((ok) => ok && onClose())}>Delete</Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Keep</Button>
                </span>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)}>Delete (not used)</Button>
              ))}
          </section>
        )}

        {!locked && (
          <section className="space-y-2 border-t border-line pt-3">
            <h3 className="text-xs font-medium text-ink">Merge into another program</h3>
            <p className="text-2xs text-ink-3">
              For one program that Cognos writes in two ways. Orders, subprograms, investigations and actions move to the program you choose; {p.code} stays as an
              archived record pointing at it, and later imports of {p.code} land there. Totals do not change. You can undo the merge from the history.
            </p>
            <div className="flex flex-wrap gap-2">
              <TextInput className="max-w-48" placeholder="Search programs" value={targetQuery} onChange={(e) => setTargetQuery(e.target.value)} aria-label="Search the program to keep" />
              <Select
                className="max-w-72"
                value={targetId}
                aria-label="Program to keep"
                onChange={(e) => {
                  const id = e.target.value ? Number(e.target.value) : '';
                  setTargetId(id);
                  if (id) void loadPreview(id);
                  else setPreview(null);
                }}
              >
                <option value="">Program to keep…</option>
                {candidates.slice(0, 300).map((x) => (
                  <option key={x.id} value={x.id}>{x.code}{x.name && x.name !== x.code ? ` · ${x.name}` : ''} ({num(x.orders)} orders)</option>
                ))}
              </Select>
            </div>
            {error && <p className="text-xs text-bad-ink">{error}</p>}
            {preview && (
              <div className="space-y-2 rounded-lg border border-line bg-surface-2 p-3 text-xs">
                <p>
                  Moves to <strong>{preview.target.code}</strong>: {num(preview.orders)} orders, {num(preview.subprogramsMoved)} subprograms
                  {preview.subprogramsCombined.length ? `, and combines subprograms ${preview.subprogramsCombined.join(', ')} with the ones of the same code` : ''}, {num(preview.investigations)} investigations, {num(preview.actions)} actions.
                </p>
                <p className="text-ink-3">
                  Production: {preview.source.code} {range(...preview.overlap.source)} · {preview.target.code} {range(...preview.overlap.target)}.
                  {preview.targetsKept ? ` ${preview.targetsKept} target${preview.targetsKept === 1 ? '' : 's'} stay with ${preview.source.code}; recreate ${preview.targetsKept === 1 ? 'it' : 'them'} for ${preview.target.code} if still needed.` : ''}
                  {preview.rollsByCode ? ` ${num(preview.rollsByCode)} productivity rolls name ${preview.source.code} as text and are not changed.` : ''}
                </p>
                <TextInput placeholder="Reason (kept with the merge)" value={mergeNote} onChange={(e) => setMergeNote(e.target.value)} aria-label="Reason for the merge" />
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => void run(async () => mergePrograms(await getDb(), p.id, preview.target.id, mergeNote.trim()), `${p.code} merged into ${preview.target.code}`).then((ok) => ok && onClose())}
                >
                  Merge {p.code} into {preview.target.code}
                </Button>
              </div>
            )}
          </section>
        )}
      </div>
    </Dialog>
  );
}

export function ProgramsSettings() {
  const run = useRun();
  const programs = useQuery({ queryKey: ['program-rows'], queryFn: async () => listProgramRows(await getDb()) });
  const merges = useQuery({ queryKey: ['program-merges'], queryFn: async () => listMerges(await getDb()) });
  const [query, setQuery] = useState('');
  const [show, setShow] = useState<'active' | 'archived' | 'all'>('active');
  const [openId, setOpenId] = useState<number | null>(null);
  const [limit, setLimit] = useState(60);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (programs.data ?? []).filter(
      (p) =>
        (show === 'all' || (show === 'active' ? p.active : !p.active)) &&
        (!q || `${p.code} ${p.name ?? ''} ${p.customer ?? ''}`.toLowerCase().includes(q)),
    );
  }, [programs.data, query, show]);
  const open = programs.data?.find((p) => p.id === openId) ?? null;
  const openMerges = merges.data?.filter((m) => !m.undoneAt) ?? [];

  return (
    <SettingsCard
      title="Programs"
      description="Programs come from the imported files. Add a name, customer and effective dates; archive programs that are no longer made; merge a program that Cognos writes in two ways into the one to keep. Orders and totals never change by archiving, and a merge can be undone."
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <TextInput className="max-w-64" placeholder="Search code, name or customer" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(60); }} aria-label="Search programs" />
        <Segmented label="Show" value={show} onChange={(v) => { setShow(v); setLimit(60); }} options={[{ value: 'active', label: 'Active' }, { value: 'archived', label: 'Archived & merged' }, { value: 'all', label: 'All' }]} />
        <span className="text-2xs text-ink-3">{num(rows.length)} programs</span>
      </div>
      <div className="-mx-5 overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-2xs text-ink-3">
            <tr>{['Code', 'Name', 'Customer', 'Orders', 'Production', 'Effective', 'Status', ''].map((h) => <th key={h} className={cn('px-3 py-1.5 text-left font-medium', h === 'Orders' && 'text-right')}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((p) => (
              <tr key={p.id} className="border-t border-line">
                <td className={cn(cell, 'font-mono')}>{p.code}</td>
                <td className={cell}>{p.name && p.name !== p.code ? p.name : <span className="text-ink-3">—</span>}</td>
                <td className={cell}>{p.customer ?? <span className="text-ink-3">—</span>}</td>
                <td className={cn(cell, 'text-right tabular')}>{num(p.orders)}</td>
                <td className={cn(cell, 'whitespace-nowrap')}>{range(p.firstDay, p.lastDay)}</td>
                <td className={cn(cell, 'whitespace-nowrap')}>
                  {range(p.effectiveFrom, p.effectiveTo)}
                  {p.outsideEffective > 0 && <Badge tone="warn" className="ml-1.5">{num(p.outsideEffective)} outside</Badge>}
                </td>
                <td className={cell}>
                  {p.mergedIntoCode ? <Badge tone="outline">Merged into {p.mergedIntoCode}</Badge> : p.active ? <Badge tone="good">Active</Badge> : <Badge>Archived</Badge>}
                  {p.isDemo ? <Badge className="ml-1">Demo</Badge> : null}
                </td>
                <td className={cn(cell, 'text-right')}><Button size="sm" variant="ghost" onClick={() => setOpenId(p.id)}>Manage</Button></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="px-3 py-3 text-ink-3">No programs match.</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <Button size="sm" variant="ghost" className="mt-2" onClick={() => setLimit(limit + 200)}>Show {num(Math.min(200, rows.length - limit))} more</Button>
      )}

      {(merges.data?.length ?? 0) > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <h3 className="mb-1 text-xs font-medium text-ink">Merge history</h3>
          <ul className="space-y-1 text-xs">
            {merges.data!.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-2">
                <span className="font-mono">{m.sourceCode}</span> → <span className="font-mono">{m.targetCode}</span>
                <span className="text-ink-3">{num(m.orders)} orders · {date(m.mergedAt.slice(0, 10))}{m.note ? ` · ${m.note}` : ''}</span>
                {m.undoneAt ? (
                  <Badge>Undone {date(m.undoneAt.slice(0, 10))}</Badge>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={openMerges.some((x) => x.sourceId === m.targetId)}
                    title={openMerges.some((x) => x.sourceId === m.targetId) ? `${m.targetCode} was merged afterwards; undo that merge first` : undefined}
                    onClick={() =>
                      void run(
                        async () => undoMerge(await getDb(), m.id),
                        (r) => `Merge of ${m.sourceCode} undone: ${num(r.restored)} orders back${r.skipped ? `, ${num(r.skipped)} left where a later import put them` : ''}`,
                      )
                    }
                  >
                    Undo
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {open && <ProgramDialog key={open.id} p={open} programs={programs.data ?? []} onClose={() => setOpenId(null)} />}
    </SettingsCard>
  );
}
