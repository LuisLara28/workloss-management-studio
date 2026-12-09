import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { useMasterData, useSettings } from '@/app/queries';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { orderDefects } from '@/repositories/defects.repo';
import { createInvestigation, listOwnerNames, listPriorities } from '@/repositories/investigations.repo';
import { listDefects } from '@/repositories/masterdata.repo';
import { listOrders } from '@/repositories/orders.repo';
import { topDefects } from '@/repositories/workloss.repo';
import { todayISO } from '@/utils/dates';
import { money, num, shortDate } from '@/utils/format';
import { NewInvestigationSchema, type NewInvestigation } from '@/validators/investigation.schema';

export interface InvestigationPrefill {
  title: string;
  context: string;
  programId?: number | null;
  machineId?: number | null;
  /** Defect to preselect. Without one, the order's largest defect, else the program's (or machine's) largest in the period. */
  defectId?: number | null;
  subprogramId?: number | null;
  /** Orders of the selection the investigation was started from. */
  orderIds?: number[];
  financialImpact?: number;
  recurrence?: NewInvestigation['recurrence'];
  sourceType: NewInvestigation['sourceType'];
  /** Period looked at: ranks the defects offered and finds the program's orders to link. */
  period?: { from: string; to: string; through?: string | null };
  /** Set when started from one production order. */
  order?: { id: number; number: string };
}

const Ctx = createContext<((p: InvestigationPrefill) => void) | null>(null);

/** Lets any screen open the "Start investigation" form with the context it was started from. */
export function StartInvestigationProvider({ children }: { children: ReactNode }) {
  const [prefill, setPrefill] = useState<InvestigationPrefill | null>(null);
  return (
    <Ctx.Provider value={setPrefill}>
      {children}
      {prefill ? <StartInvestigationDialog key={JSON.stringify(prefill)} prefill={prefill} onClose={() => setPrefill(null)} /> : null}
    </Ctx.Provider>
  );
}

export function useStartInvestigation() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useStartInvestigation outside its provider');
  return ctx;
}

type LinkScope = 'program' | 'selection';

function StartInvestigationDialog({ prefill, onClose }: { prefill: InvestigationPrefill; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const cfg = useSettings().data?.calcConfig;
  const master = useMasterData();
  const lookups = useQuery({
    queryKey: ['investigation-lookups'],
    queryFn: async () => {
      const db = await getDb();
      const [priorities, owners, defects] = await Promise.all([listPriorities(db), listOwnerNames(db), listDefects(db)]);
      return { priorities, owners, defects };
    },
  });
  const [programId, setProgramId] = useState<number | null>(prefill.programId ?? null);
  const [programText, setProgramText] = useState<string | null>(null);
  const [machineId, setMachineId] = useState<number | null>(prefill.machineId ?? null);
  const [defectChoice, setDefectChoice] = useState<number | null | undefined>(prefill.defectId === undefined || prefill.defectId === null ? undefined : prefill.defectId);
  const canLinkProgram = Boolean(prefill.period);
  const [scope, setScope] = useState<LinkScope>(canLinkProgram && (prefill.sourceType === 'order' || prefill.sourceType === 'program') ? 'program' : 'selection');
  const [impactEdited, setImpactEdited] = useState(false);
  const [form, setForm] = useState({
    title: prefill.title,
    problem: '',
    priority: 'medium',
    owner: '',
    due: '',
    impact: String(Math.round((prefill.financialImpact ?? 0) * 100) / 100),
    recurrence: prefill.recurrence ?? 'unknown',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const programs = master.data?.programs ?? [];
  const programCode = programs.find((p) => p.id === programId)?.code ?? '';
  const period = prefill.period;

  // Defects of the order and of the program (or machine) in the period, plus the program's orders with loss.
  const scopeData = useQuery({
    queryKey: ['investigation-scope', programId, machineId, period, prefill.order?.id, cfg],
    enabled: Boolean(cfg),
    queryFn: async () => {
      const db = await getDb();
      const f = period
        ? { from: period.from, to: period.to, through: period.through ?? null, machineIds: !programId && machineId ? [machineId] : [], programIds: programId ? [programId] : [], classIds: [] }
        : null;
      const [ofOrder, ranked, orders] = await Promise.all([
        prefill.order ? orderDefects(db, prefill.order.id, cfg!) : Promise.resolve([]),
        f ? topDefects(db, f, cfg!, 8) : Promise.resolve([]),
        f && programId ? listOrders(db, { ...f, sort: { id: 'net', desc: true }, limit: 5000 }, cfg!) : Promise.resolve(null),
      ]);
      return {
        ofOrder,
        ranked,
        programOrderIds: orders ? orders.rows.filter((r) => r.m.netWorkloss > 0).map((r) => r.id) : [],
        programNet: orders?.totals.netWorkloss ?? null,
      };
    },
  });
  const suggestedDefect = scopeData.data?.ofOrder[0]?.defectId ?? scopeData.data?.ranked[0]?.defectId ?? null;
  const defectId = defectChoice === undefined ? suggestedDefect : defectChoice;

  const linkedIds =
    scope === 'program' && programId ? [...new Set([...(prefill.order ? [prefill.order.id] : []), ...(scopeData.data?.programOrderIds ?? [])])] : (prefill.orderIds ?? []);
  const suggestedImpact = scope === 'program' && scopeData.data?.programNet != null ? scopeData.data.programNet : (prefill.financialImpact ?? 0);
  const impact = impactEdited ? form.impact : String(Math.round(Math.max(0, suggestedImpact) * 100) / 100);

  const input: NewInvestigation = {
      title: form.title,
      problemDescription: form.problem.trim() || null,
      programId,
      machineId,
      defectId,
      subprogramId: programId === (prefill.programId ?? null) ? (prefill.subprogramId ?? null) : null,
      orderIds: linkedIds,
      financialImpact: Number(impact) || 0,
      recurrence: form.recurrence as NewInvestigation['recurrence'],
      detectionDate: todayISO(),
      dueDate: form.due || null,
      ownerName: form.owner.trim() || null,
      priority: form.priority,
      sourceType: scope === 'program' && programId ? 'program' : prefill.sourceType,
  };

  const submit = async () => {
    const parsed = NewInvestigationSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setSaving(true);
    try {
      const created = await createInvestigation(await getDb(), parsed.data);
      await qc.invalidateQueries();
      toast.success(`${created.code} created`, 'Open it from Investigations to record the analysis and add actions.');
      onClose();
    } catch (e) {
      toast.error('Investigation not created', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const field = 'mt-1 w-full rounded-md border border-line bg-surface-2 px-2 text-xs text-ink';
  const ofOrder = scopeData.data?.ofOrder ?? [];
  const ranked = (scopeData.data?.ranked ?? []).filter((d) => !ofOrder.some((o) => o.defectId === d.defectId));
  const shown = new Set([...ofOrder.map((d) => d.defectId), ...ranked.map((d) => d.defectId)]);
  const scopeName = programCode || (machineId ? (master.data?.machines.find((m) => m.id === machineId)?.code ?? 'machine') : 'plant');
  const periodText = period ? `${shortDate(period.from)} – ${shortDate(period.to)}` : '';

  return (
    <Dialog
      open
      onClose={onClose}
      title="Start investigation"
      description={prefill.context}
      className="w-[580px]"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={saving} onClick={() => void submit()}>
            {saving ? 'Creating…' : 'Create investigation'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <label className="block text-2xs text-ink-3">
          Title
          <input className={`${field} h-8`} value={form.title} onChange={(e) => set('title', e.target.value)} autoFocus />
          {errors.title ? <span className="text-bad-ink">{errors.title}</span> : null}
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-2xs text-ink-3">
            Program
            <input
              className={`${field} h-8`}
              list="investigation-programs"
              value={programText ?? programCode}
              placeholder="Any program"
              onChange={(e) => {
                const text = e.target.value;
                setProgramText(text);
                const match = programs.find((p) => p.code.toUpperCase() === text.trim().toUpperCase());
                setProgramId(match ? match.id : null);
                setDefectChoice(undefined);
                if (match && !form.title.trim()) set('title', `${match.code}: Workloss above normal`);
              }}
            />
            <datalist id="investigation-programs">
              {programs.map((p) => (
                <option key={p.id} value={p.code} />
              ))}
            </datalist>
          </label>
          <label className="block text-2xs text-ink-3">
            Machine
            <select className={`${field} h-8`} value={machineId ?? ''} onChange={(e) => setMachineId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Any machine</option>
              {(master.data?.machines ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.code} {m.name !== m.code ? `(${m.name})` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-2 block text-2xs text-ink-3">
            Defect
            <select className={`${field} h-8`} value={defectId ?? ''} onChange={(e) => setDefectChoice(e.target.value ? Number(e.target.value) : null)}>
              <option value="">No specific defect</option>
              {ofOrder.length ? (
                <optgroup label={`Defects of order ${prefill.order?.number ?? ''}`}>
                  {ofOrder.map((d) => (
                    <option key={d.defectId} value={d.defectId}>
                      {d.code}, {money(d.cost)}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {ranked.length ? (
                <optgroup label={`Largest defects of ${scopeName}${periodText ? `, ${periodText}` : ''}`}>
                  {ranked.map((d) => (
                    <option key={d.defectId} value={d.defectId}>
                      {d.code}, {money(d.cost)} in {num(d.orders)} orders
                    </option>
                  ))}
                </optgroup>
              ) : null}
              <optgroup label="All defects">
                {(lookups.data?.defects ?? [])
                  .filter((d) => !shown.has(d.id))
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code}
                    </option>
                  ))}
              </optgroup>
            </select>
            {defectChoice === undefined && suggestedDefect !== null ? (
              <span className="mt-0.5 block text-ink-3">Preselected: the largest defect {ofOrder.length ? 'of the order' : `of ${scopeName} in the period`}.</span>
            ) : null}
          </label>
        </div>
        {canLinkProgram && programId ? (
          <fieldset className="rounded-md border border-line px-3 py-2 text-xs">
            <legend className="px-1 text-2xs text-ink-3">Orders to link</legend>
            <label className="flex items-center gap-2 py-0.5">
              <input type="radio" checked={scope === 'program'} onChange={() => setScope('program')} />
              All orders of {programCode} with loss, {periodText}
              <span className="text-ink-3 tabular">({scopeData.data ? num(scopeData.data.programOrderIds.length) : '…'})</span>
            </label>
            <label className="flex items-center gap-2 py-0.5">
              <input type="radio" checked={scope === 'selection'} onChange={() => setScope('selection')} />
              {prefill.order
                ? `Only order ${prefill.order.number}`
                : prefill.orderIds?.length
                  ? `The ${num(prefill.orderIds.length)} orders of the selection`
                  : 'No orders now (link them later from the investigation)'}
            </label>
          </fieldset>
        ) : null}
        <label className="block text-2xs text-ink-3">
          Problem description
          <textarea className={`${field} min-h-16 py-1.5`} value={form.problem} onChange={(e) => set('problem', e.target.value)} placeholder="What happens, where and since when" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-2xs text-ink-3">
            Priority
            <select className={`${field} h-8`} value={form.priority} onChange={(e) => set('priority', e.target.value)}>
              {(lookups.data?.priorities ?? []).map((p) => (
                <option key={p.code} value={p.code}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-2xs text-ink-3">
            Owner
            <input className={`${field} h-8`} list="owner-names" value={form.owner} onChange={(e) => set('owner', e.target.value)} placeholder="Name" />
            <datalist id="owner-names">
              {(lookups.data?.owners ?? []).map((o) => (
                <option key={o} value={o} />
              ))}
            </datalist>
          </label>
          <label className="block text-2xs text-ink-3">
            Due date
            <input type="date" className={`${field} h-8`} value={form.due} onChange={(e) => set('due', e.target.value)} />
          </label>
          <label className="block text-2xs text-ink-3">
            Recurrence
            <select className={`${field} h-8`} value={form.recurrence} onChange={(e) => set('recurrence', e.target.value)}>
              <option value="unknown">Unknown</option>
              <option value="isolated">Isolated event</option>
              <option value="recurrent">Recurrent</option>
              <option value="chronic">Chronic</option>
            </select>
          </label>
          <label className="col-span-2 block text-2xs text-ink-3">
            Financial impact ($)
            <input
              inputMode="decimal"
              className={`${field} h-8 tabular`}
              value={impact}
              onChange={(e) => {
                setImpactEdited(true);
                set('impact', e.target.value);
              }}
            />
          </label>
        </div>
        <p className="text-2xs text-ink-3">
          {num(linkedIds.length)} orders will be linked. Impact suggested from {scope === 'program' && programId ? `${programCode}'s Net Workloss in the period` : 'the selection'}:{' '}
          {money(Math.max(0, suggestedImpact), { decimals: 2 })}.
        </p>
      </div>
    </Dialog>
  );
}
