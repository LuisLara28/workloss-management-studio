import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, TextInput } from '@/components/ui/form';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { clearAiLog, listAiRequests, monthSpend, type AiLogEntry } from '@/repositories/ai-log.repo';
import { AiSettingsSchema, DEFAULT_AI, PROVIDER_TEMPLATES, endpointProblem, isLocalEndpoint, type AiProvider, type AiSettings as Settings } from '@/services/coach/ai';
import { aiAvailable, clearProviderKey, loadAiSettings, providerKeyStored, saveAiSettings, sendReviewed, setProviderKey } from '@/services/coach/ai-client';
import { cn } from '@/utils/cn';
import { todayISO } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { SettingsCard } from './GeneralSettings';

const slug = (name: string, taken: string[]) => {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'provider';
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}-${i}`;
  return id;
};

/**
 * Settings › AI Coach. Off by default; the Coach findings never need it. Providers are addresses and model names;
 * keys go to the operating system's credential store through Rust and are never shown again.
 */
export function AiSettings() {
  const toast = useToast();
  const qc = useQueryClient();
  const desktop = aiAvailable();
  const q = useQuery({ queryKey: ['ai-settings'], queryFn: loadAiSettings });
  const [s, setS] = useState<Settings>(DEFAULT_AI);
  // Loaded once; later edits live here and are written through, so a refetch never overwrites what is being typed.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { if (q.data && !loaded) { setS(q.data); setLoaded(true); } }, [q.data, loaded]);
  // Edits show at once; they are stored when valid (an empty name, for example, waits until it is filled in).
  const save = async (next: Settings) => {
    setS(next);
    const parsed = AiSettingsSchema.safeParse(next);
    if (!parsed.success) return;
    try { await saveAiSettings(parsed.data); qc.setQueryData(['ai-settings'], parsed.data); } catch (e) { toast.error('AI settings not saved', errorMessage(e)); }
  };
  const update = (id: string, p: Partial<AiProvider>) => void save({ ...s, providers: s.providers.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  const add = (t: (typeof PROVIDER_TEMPLATES)[number]) => {
    const id = slug(t.provider.name, s.providers.map((p) => p.id));
    void save({ ...s, providers: [...s.providers, { ...t.provider, id }], activeId: s.activeId ?? id });
  };
  const remove = async (p: AiProvider) => {
    try { if (desktop) await clearProviderKey(p.id); } catch { /* the key may not exist */ }
    void save({ ...s, providers: s.providers.filter((x) => x.id !== p.id), activeId: s.activeId === p.id ? (s.providers.find((x) => x.id !== p.id)?.id ?? null) : s.activeId });
  };

  return (
    <div className="space-y-(--gap)">
      <SettingsCard title="AI Coach" description="The Coach findings are computed on this computer and always work. A language model is optional: it only adds suggestions, labelled as AI hypotheses, after you review exactly what is sent.">
        <div className="space-y-3">
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" className="mt-0.5" checked={s.enabled} onChange={(e) => void save({ ...s, enabled: e.target.checked })} />
            <span><span className="font-medium">Use a language model in the Coach</span><span className="block text-2xs text-ink-3">Off: no request is ever made. On: requests are made only when you press Send after reviewing them.</span></span>
          </label>
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" className="mt-0.5" checked={s.allowExternal} onChange={(e) => void save({ ...s, allowExternal: e.target.checked })} />
            <span><span className="font-medium">Allow providers outside this computer</span><span className="block text-2xs text-ink-3">Off: only a model running on this computer (localhost) can be used. On: each request to an external provider still needs your confirmation. Check your company's policy before sending plant data to an external service.</span></span>
          </label>
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" className="mt-0.5" checked={s.redact} onChange={(e) => void save({ ...s, redact: e.target.checked })} />
            <span><span className="font-medium">Replace names and codes before sending to an external provider</span><span className="block text-2xs text-ink-3">Program codes and names, people (owners, supervisors, leaders), the plant name and order numbers become aliases (PROGRAM-1, PERSON-1, ORDER-1) and are put back in the answer on this computer. Figures are not changed.</span></span>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Monthly spending limit (USD)" hint="Checked before every request with its worst-case cost."><TextInput type="number" min={0} step={0.5} value={s.monthlyBudget} onChange={(e) => void save({ ...s, monthlyBudget: Number(e.target.value) || 0 })} /></Field>
            <Field label="Longest answer (tokens)" hint="100 to 8,000. Longer answers cost more."><TextInput type="number" min={100} max={8000} step={100} value={s.maxOutputTokens} onChange={(e) => void save({ ...s, maxOutputTokens: Math.round(Number(e.target.value)) || 1200 })} /></Field>
          </div>
        </div>
      </SettingsCard>

      <SettingsCard title="Providers" description="A provider is an address and a model name. Local models (Ollama, LM Studio) run on this computer and send nothing out. Prices are yours to enter from the provider's price list; they are used for the limit and the log.">
        <div className="space-y-3">
          {s.providers.map((p) => <ProviderRow key={p.id} p={p} active={s.activeId === p.id} desktop={desktop} settings={s} onActive={() => void save({ ...s, activeId: p.id })} onChange={(x) => update(p.id, x)} onRemove={() => void remove(p)} />)}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-2xs text-ink-3">Add</span>
            {PROVIDER_TEMPLATES.map((t) => <Button key={t.label} size="sm" onClick={() => add(t)}><Plus size={12} /> {t.label}</Button>)}
          </div>
        </div>
      </SettingsCard>

      <AiLog />
    </div>
  );
}

function ProviderRow({ p, active, desktop, settings, onActive, onChange, onRemove }: {
  p: AiProvider; active: boolean; desktop: boolean; settings: Settings;
  onActive: () => void; onChange: (p: Partial<AiProvider>) => void; onRemove: () => void;
}) {
  const toast = useToast();
  const [key, setKey] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [testing, setTesting] = useState(false);
  const stored = useQuery({ queryKey: ['ai-key', p.id], queryFn: () => providerKeyStored(p.id), enabled: desktop });
  const local = isLocalEndpoint(p.endpoint);
  const problem = endpointProblem(p.endpoint);
  const saveKey = async () => {
    try { await setProviderKey(p.id, key); setKey(''); await stored.refetch(); toast.success('Key stored', 'Kept in Windows Credential Manager; it is not shown again.'); } catch (e) { toast.error('Key not stored', errorMessage(e)); }
  };
  const removeKey = async () => {
    try { await clearProviderKey(p.id); await stored.refetch(); } catch (e) { toast.error('Key not removed', errorMessage(e)); }
  };
  // A connection test sends one fixed sentence and no plant data; it is logged like any request.
  const test = async () => {
    setTesting(true);
    const r = await sendReviewed({ settings: { ...settings, maxOutputTokens: 100 }, provider: p, purpose: 'connection test', context: 'settings', items: 0, redacted: false, message: 'Connection test. Reply with the single word OK.' });
    setTesting(false);
    if (r.ok) toast.success(`${p.name} answered`, r.text.slice(0, 120));
    else toast.error(`${p.name} did not answer`, r.error);
  };
  return (
    <div className={cn('rounded-lg border p-3', active ? 'border-ink' : 'border-line')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs font-medium"><input type="radio" name="ai-active" checked={active} onChange={onActive} /> {p.name}</label>
        <span className="text-2xs text-ink-3">{local ? 'On this computer' : 'External'} · {p.kind === 'anthropic' ? 'Anthropic Messages API' : 'OpenAI-compatible API'}</span>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Name"><TextInput value={p.name} maxLength={60} onChange={(e) => onChange({ name: e.target.value })} /></Field>
        <Field label="Address" error={problem ?? undefined}><TextInput value={p.endpoint} onChange={(e) => onChange({ endpoint: e.target.value })} /></Field>
        <Field label="Model" hint={p.model ? undefined : 'As the provider names it'}><TextInput value={p.model} onChange={(e) => onChange({ model: e.target.value })} /></Field>
        <Field label="Format"><Select value={p.kind} onChange={(e) => onChange({ kind: e.target.value as AiProvider['kind'] })}><option value="openai">OpenAI-compatible</option><option value="anthropic">Anthropic</option></Select></Field>
        <Field label="Price in (USD / 1M tokens)"><TextInput type="number" min={0} step={0.01} value={p.priceIn} onChange={(e) => onChange({ priceIn: Number(e.target.value) || 0 })} /></Field>
        <Field label="Price out (USD / 1M tokens)"><TextInput type="number" min={0} step={0.01} value={p.priceOut} onChange={(e) => onChange({ priceOut: Number(e.target.value) || 0 })} /></Field>
        <Field label={`API key${stored.data ? ' · stored' : local ? ' · not needed for most local models' : ''}`}>
          <span className="flex gap-1">
            <TextInput type="password" autoComplete="off" placeholder={stored.data ? '••••••••' : 'Paste the key'} value={key} onChange={(e) => setKey(e.target.value)} disabled={!desktop} />
            <Button size="sm" disabled={!key.trim()} onClick={() => void saveKey()}><KeyRound size={12} /> Store</Button>
          </span>
        </Field>
        <div className="flex items-end gap-1.5">
          {stored.data ? <Button size="sm" variant="ghost" onClick={() => void removeKey()}>Remove key</Button> : null}
          <Button size="sm" disabled={!desktop || testing || Boolean(problem) || !p.model} onClick={() => void test()}>{testing ? 'Testing…' : 'Test connection'}</Button>
          <Button size="sm" variant="ghost" aria-label={`Remove ${p.name}`} onClick={() => setConfirm(true)}><Trash2 size={12} /></Button>
        </div>
      </div>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title={`Remove ${p.name}?`} description="The provider and its stored key are removed. The request log keeps its entries.">
        <div className="flex justify-end gap-2 px-5 pb-4">
          <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
          <Button size="sm" variant="danger" onClick={() => { setConfirm(false); onRemove(); }}>Remove</Button>
        </div>
      </Dialog>
    </div>
  );
}

function AiLog() {
  const qc = useQueryClient();
  const toast = useToast();
  const month = todayISO().slice(0, 7);
  const log = useQuery({ queryKey: ['ai-log'], queryFn: async () => listAiRequests(await getDb(), 200) });
  const spent = useQuery({ queryKey: ['ai-spent', month], queryFn: async () => monthSpend(await getDb(), month) });
  const [open, setOpen] = useState<AiLogEntry | null>(null);
  const [clearing, setClearing] = useState(false);
  const clear = async () => {
    try { await clearAiLog(await getDb()); await qc.invalidateQueries({ queryKey: ['ai-log'] }); await qc.invalidateQueries({ queryKey: ['ai-spent'] }); setClearing(false); } catch (e) { toast.error('Log not cleared', errorMessage(e)); }
  };
  const rows = log.data ?? [];
  return (
    <SettingsCard title="Request log" description={`Every request sent or blocked, with the exact text, the answer and its cost. Kept only in this database. This month: $${(spent.data ?? 0).toFixed(4)}.`}
      footer={rows.length ? <Button size="sm" variant="ghost" onClick={() => setClearing(true)}>Clear log</Button> : undefined}>
      {!rows.length ? <p className="text-xs text-ink-3">No requests yet.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-2xs text-ink-3"><th className="py-1 pr-3 font-normal">When</th><th className="pr-3 font-normal">Provider</th><th className="pr-3 font-normal">Purpose</th><th className="pr-3 font-normal">Status</th><th className="pr-3 text-right font-normal">Tokens</th><th className="text-right font-normal">Cost</th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id} className="cursor-pointer hover:bg-surface-2" onClick={() => setOpen(r)}>
                  <td className="py-1.5 pr-3 whitespace-nowrap tabular">{r.at.slice(0, 16).replace('T', ' ')}</td>
                  <td className="pr-3">{r.providerName}{r.external ? <span className="text-ink-3"> · external</span> : null}</td>
                  <td className="pr-3">{r.purpose}<span className="text-ink-3"> · {r.context}</span></td>
                  <td className={cn('pr-3', r.status === 'ok' ? 'text-good-ink' : 'text-bad-ink')}>{r.status}</td>
                  <td className="pr-3 text-right tabular">{r.inputTokens ?? '—'} / {r.outputTokens ?? '—'}{r.estimated && r.status === 'ok' ? '*' : ''}</td>
                  <td className="text-right tabular">${r.cost.toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-2xs text-ink-3">* estimated: the provider did not report token counts.</p>
        </div>
      )}
      <Dialog open={open !== null} onClose={() => setOpen(null)} title={open ? `${open.purpose} · ${open.providerName}` : ''} className="w-[760px]!"
        description={open ? `${open.at} · ${open.endpointHost} · ${open.model} · ${open.items} items${open.redacted ? ' · names replaced' : ''} · SHA-256 ${open.promptSha256.slice(0, 16)}…` : undefined}>
        {open ? (
          <div className="max-h-[70vh] space-y-2 overflow-y-auto px-5 pb-4 text-xs">
            {open.error ? <p className="text-bad-ink">{open.error}</p> : null}
            <p className="font-medium">Sent</p>
            <pre className="max-h-60 overflow-auto rounded-md bg-surface-2 p-2 text-[11px] whitespace-pre-wrap">{open.prompt}</pre>
            {open.response ? <><p className="font-medium">Answer (as received)</p><pre className="max-h-60 overflow-auto rounded-md bg-surface-2 p-2 text-[11px] whitespace-pre-wrap">{open.response}</pre></> : null}
          </div>
        ) : null}
      </Dialog>
      <Dialog open={clearing} onClose={() => setClearing(false)} title="Clear the request log?" description="All logged requests and answers are deleted from this database. This cannot be undone. Spending this month restarts at zero.">
        <div className="flex justify-end gap-2 px-5 pb-4">
          <Button size="sm" variant="ghost" onClick={() => setClearing(false)}>Cancel</Button>
          <Button size="sm" variant="danger" onClick={() => void clear()}>Clear log</Button>
        </div>
      </Dialog>
    </SettingsCard>
  );
}
