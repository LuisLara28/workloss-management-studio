import { Check, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { TextArea } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { cn } from '@/utils/cn';
import { EIGHT_D, ISHIKAWA_CATEGORIES, type InvestigationAnalysis } from '@/validators/improvement.schema';

type Tool = 'whys' | 'ishikawa' | '8d' | 'pdca';

export function AnalysisTools({ value, onChange, problem }: { value: InvestigationAnalysis; onChange: (v: InvestigationAnalysis) => void; problem: string }) {
  const [tool, setTool] = useState<Tool>('whys');
  return (
    <div className="space-y-4">
      <Segmented
        label="Analysis tool"
        value={tool}
        onChange={setTool}
        options={[
          { value: 'whys', label: '5 Whys' },
          { value: 'ishikawa', label: 'Ishikawa' },
          { value: '8d', label: '8D' },
          { value: 'pdca', label: 'PDCA' },
        ]}
      />
      {tool === 'whys' ? <FiveWhys value={value} onChange={onChange} problem={problem} /> : null}
      {tool === 'ishikawa' ? <Ishikawa value={value} onChange={onChange} problem={problem} /> : null}
      {tool === '8d' ? <EightD value={value} onChange={onChange} /> : null}
      {tool === 'pdca' ? <Pdca value={value} onChange={onChange} /> : null}
    </div>
  );
}

function FiveWhys({ value, onChange, problem }: { value: InvestigationAnalysis; onChange: (v: InvestigationAnalysis) => void; problem: string }) {
  const whys = [...(value.fiveWhys ?? []), '', '', '', '', ''].slice(0, Math.max(5, (value.fiveWhys ?? []).length));
  const set = (i: number, text: string) => {
    const next = [...whys];
    next[i] = text;
    while (next.length > 1 && !next[next.length - 1]) next.pop();
    onChange({ ...value, fiveWhys: next });
  };
  return (
    <div className="space-y-2">
      <p className="text-xs text-ink-3">Start from the problem and ask why until the answer is a cause you can act on.</p>
      <div className="rounded-md border border-line bg-surface-2 px-3 py-2 text-xs">{problem || 'Describe the problem in the Details tab first.'}</div>
      {whys.map((w, i) => (
        <div key={i} className="flex gap-2">
          <span className="mt-2 w-12 shrink-0 text-2xs font-medium text-ink-3">Why {i + 1}</span>
          <TextArea value={w} onChange={(e) => set(i, e.target.value)} className="min-h-9" placeholder={i === 0 ? 'Why does the problem happen?' : `Why: ${whys[i - 1] || '…'}`} />
        </div>
      ))}
      <div className="flex gap-2">
        <span className="mt-2 w-12 shrink-0 text-2xs font-medium text-ink-3">Root cause</span>
        <TextArea value={value.fiveWhysConclusion ?? ''} onChange={(e) => onChange({ ...value, fiveWhysConclusion: e.target.value })} className="min-h-9" placeholder="Conclusion; copy it to Root Cause in Details when confirmed" />
      </div>
    </div>
  );
}

function Ishikawa({ value, onChange, problem }: { value: InvestigationAnalysis; onChange: (v: InvestigationAnalysis) => void; problem: string }) {
  const data = value.ishikawa ?? {};
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const add = (cat: string) => {
    const t = (drafts[cat] ?? '').trim();
    if (!t) return;
    onChange({ ...value, ishikawa: { ...data, [cat]: [...(data[cat] ?? []), t] } });
    setDrafts({ ...drafts, [cat]: '' });
  };
  const remove = (cat: string, i: number) => onChange({ ...value, ishikawa: { ...data, [cat]: (data[cat] ?? []).filter((_, j) => j !== i) } });
  const top = ISHIKAWA_CATEGORIES.slice(0, 3);
  const bottom = ISHIKAWA_CATEGORIES.slice(3);
  return (
    <div className="space-y-3">
      <svg viewBox="0 0 640 210" className="w-full" role="img" aria-label="Ishikawa diagram">
        <line x1="30" y1="105" x2="520" y2="105" stroke="var(--ink-3)" strokeWidth="2" />
        <polygon points="520,97 534,105 520,113" fill="var(--ink-3)" />
        <foreignObject x="538" y="70" width="100" height="70">
          <div className="flex h-full items-center overflow-hidden rounded-md border border-line-strong bg-surface-2 px-2 py-1 text-[9px] leading-tight text-ink">
            <span className="line-clamp-5">{problem || 'Problem'}</span>
          </div>
        </foreignObject>
        {[...top, ...bottom].map((cat, i) => {
          const isTop = i < 3;
          const x = 120 + (i % 3) * 150;
          const yEnd = isTop ? 20 : 190;
          const causes = data[cat] ?? [];
          return (
            <g key={cat}>
              <line x1={x} y1={yEnd} x2={x + 60} y2={105} stroke="var(--line-strong)" strokeWidth="1.5" />
              <text x={x - 4} y={isTop ? 14 : 204} fontSize="11" fontWeight="600" fill="var(--ink)">
                {cat}
              </text>
              {causes.slice(0, 3).map((c, j) => (
                <text key={j} x={x + 8 + (isTop ? j * 9 : (2 - j) * 9)} y={isTop ? 40 + j * 18 : 132 + j * 18} fontSize="9.5" fill="var(--ink-2)">
                  {c.length > 22 ? `${c.slice(0, 21)}…` : c}
                </text>
              ))}
              {causes.length > 3 ? (
                <text x={x + 34} y={isTop ? 94 : 186} fontSize="9" fill="var(--ink-3)">
                  +{causes.length - 3} more
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <div className="grid grid-cols-2 gap-3">
        {ISHIKAWA_CATEGORIES.map((cat) => (
          <div key={cat} className="rounded-lg border border-line p-2.5">
            <p className="mb-1.5 text-xs font-medium">{cat}</p>
            <ul className="mb-1.5 space-y-1">
              {(data[cat] ?? []).map((c, i) => (
                <li key={i} className="group flex items-start gap-1.5 text-xs">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-ink-3" />
                  <span className="flex-1">{c}</span>
                  <button type="button" aria-label="Remove cause" onClick={() => remove(cat, i)} className="text-ink-3 opacity-0 group-hover:opacity-100 hover:text-ink">
                    <X size={11} />
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex gap-1">
              <input
                value={drafts[cat] ?? ''}
                onChange={(e) => setDrafts({ ...drafts, [cat]: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add(cat))}
                placeholder="Add a possible cause"
                aria-label={`Add a ${cat} cause`}
                className="h-7 min-w-0 flex-1 rounded-md border border-line bg-surface-2 px-2 text-xs"
              />
              <button type="button" aria-label={`Add ${cat} cause`} onClick={() => add(cat)} className="rounded-md border border-line px-1.5 text-ink-3 hover:text-ink">
                <Plus size={12} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function EightD({ value, onChange }: { value: InvestigationAnalysis; onChange: (v: InvestigationAnalysis) => void }) {
  const d = value.eightD ?? {};
  const done = EIGHT_D.filter(([k]) => d[k]?.done).length;
  const set = (k: string, patch: Partial<{ text: string; done: boolean }>) =>
    onChange({ ...value, eightD: { ...d, [k]: { text: d[k]?.text ?? '', done: d[k]?.done ?? false, ...patch } } });
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
          <div className="h-full rounded-full bg-good" style={{ width: `${(done / EIGHT_D.length) * 100}%` }} />
        </div>
        <span className="text-2xs text-ink-3 tabular">
          {done} of {EIGHT_D.length} disciplines done
        </span>
      </div>
      {EIGHT_D.map(([k, label]) => (
        <div key={k} className="rounded-lg border border-line p-2.5">
          <div className="mb-1.5 flex items-center gap-2">
            <button
              type="button"
              role="checkbox"
              aria-checked={Boolean(d[k]?.done)}
              aria-label={`${k} done`}
              onClick={() => set(k, { done: !d[k]?.done })}
              className={cn('flex h-4 w-4 items-center justify-center rounded border', d[k]?.done ? 'border-good bg-good text-white' : 'border-line-strong')}
            >
              {d[k]?.done ? <Check size={11} strokeWidth={3} /> : null}
            </button>
            <span className="text-xs font-medium">
              {k} <span className="font-normal text-ink-2">{label}</span>
            </span>
          </div>
          <TextArea value={d[k]?.text ?? ''} onChange={(e) => set(k, { text: e.target.value })} className="min-h-12" />
        </div>
      ))}
    </div>
  );
}

function Pdca({ value, onChange }: { value: InvestigationAnalysis; onChange: (v: InvestigationAnalysis) => void }) {
  const p = value.pdca ?? {};
  const cells: [keyof NonNullable<InvestigationAnalysis['pdca']>, string, string][] = [
    ['plan', 'Plan', 'Problem, target, root cause and the countermeasure to test'],
    ['do', 'Do', 'What was implemented, where and when'],
    ['check', 'Check', 'Result against the target, with data'],
    ['act', 'Act', 'Standardize, adjust or start a new cycle'],
  ];
  return (
    <div className="grid grid-cols-2 gap-3">
      {cells.map(([k, label, hint]) => (
        <div key={k} className="rounded-lg border border-line p-2.5">
          <p className="text-xs font-medium">{label}</p>
          <p className="mb-1.5 text-2xs text-ink-3">{hint}</p>
          <TextArea value={p[k] ?? ''} onChange={(e) => onChange({ ...value, pdca: { ...p, [k]: e.target.value } })} className="min-h-24" />
        </div>
      ))}
    </div>
  );
}
