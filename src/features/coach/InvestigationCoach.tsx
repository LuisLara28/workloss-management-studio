import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { investigationScope, useCalcConfig } from '@/features/tbp/doc';
import { listEvidence } from '@/repositories/evidence.repo';
import { scopeFigures } from '@/repositories/tbp-breakdown.repo';
import type { TbpHeader, WorkItem } from '@/repositories/tbp.repo';
import { insightItems } from '@/services/coach/ai';
import { investigationItems } from '@/services/coach/ai-items';
import { investigationInsights, type InvestigationCoachInput } from '@/services/coach/investigation';
import { DRAFT_FIELD_LABEL, type DraftField } from '@/services/coach/model';
import type { Cause, CauseCategory, TbpData } from '@/services/tbp/model';
import { todayISO } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { AskAi } from './AskAi';
import { BasisLegend, InsightCard } from './InsightCard';

type Patch = <K extends keyof TbpData>(section: K, p: Partial<TbpData[K]>) => void;

/** Reads and writes the text fields a draft may go into (and nothing else). */
function fieldText(doc: TbpData, f: DraftField): string {
  switch (f) {
    case 'clarify.statement': return doc.clarify.statement ?? '';
    case 'clarify.current': return doc.clarify.current ?? '';
    case 'clarify.impact': return doc.clarify.impact ?? '';
    case 'breakdown.conclusion': return doc.breakdown.conclusion ?? '';
    case 'evaluate.conclusion': return doc.evaluate.conclusion ?? '';
    case 'summary': return '';
  }
}
function writeField(patch: Patch, f: DraftField, text: string) {
  switch (f) {
    case 'clarify.statement': return patch('clarify', { statement: text });
    case 'clarify.current': return patch('clarify', { current: text });
    case 'clarify.impact': return patch('clarify', { impact: text });
    case 'breakdown.conclusion': return patch('breakdown', { conclusion: text });
    case 'evaluate.conclusion': return patch('evaluate', { conclusion: text });
    case 'summary': return undefined;
  }
}

/**
 * Coach view of the investigation workspace. Inserting a draft is the only write, always on the user's click, and a
 * field that already has text is never replaced without asking. It never changes cause status, steps or approvals.
 */
export function InvestigationCoach({ h, doc, patch, causes, work, categories }: {
  h: TbpHeader; doc: TbpData; patch: Patch; causes: Cause[]; work: WorkItem[]; categories: CauseCategory[];
}) {
  const cfg = useCalcConfig();
  const toast = useToast();
  const [pending, setPending] = useState<{ field: DraftField; text: string } | null>(null);
  const scope = investigationScope(h, doc);
  const support = useQuery({
    queryKey: ['coach-investigation', h.id, scope, doc.breakdown.levels, cfg],
    enabled: Boolean(cfg),
    queryFn: async () => {
      const db = await getDb();
      const [evidence, baseline] = await Promise.all([listEvidence(db, h.id), scopeFigures(db, scope, cfg!, []).catch(() => null)]);
      return { evidence, baseline };
    },
  });
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => toast.success('Copied'), (e) => toast.error('Not copied', errorMessage(e)));
  const apply = (field: DraftField, text: string, mode: 'replace' | 'append') => {
    const current = fieldText(doc, field).trim();
    writeField(patch, field, mode === 'append' && current ? `${current}\n\n${text}` : text);
    setPending(null);
    toast.success(`${DRAFT_FIELD_LABEL[field]} updated`, 'Edit it in its step; the change is saved like any other edit.');
  };
  const insert = (field: DraftField, text: string) => (fieldText(doc, field).trim() ? setPending({ field, text }) : apply(field, text, 'replace'));

  if (support.isPending) return <div className="space-y-3"><Skeleton className="h-28" /><Skeleton className="h-28" /></div>;
  if (support.isError) return <p role="alert" className="text-xs text-bad-ink">The review could not run: {errorMessage(support.error)}</p>;
  const input: InvestigationCoachInput = { header: h, data: doc, causes, work, evidence: support.data.evidence, categories, baseline: support.data.baseline, today: todayISO() };
  const insights = investigationInsights(input);

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold">Coach</h2>
        <p className="mt-0.5 text-xs text-ink-2">A review of this investigation from what is recorded, computed on this computer. It suggests; it never marks causes verified, moves steps, approves or closes anything.</p>
      </div>
      <BasisLegend />
      {insights.map((i) => <InsightCard key={i.id} insight={i} onInsert={insert} onCopy={copy} />)}
      <AskAi scope="investigation" context={`investigation ${h.code}`} items={[...investigationItems(input), ...insightItems(insights)]} onInsert={insert} />
      <Dialog open={pending !== null} onClose={() => setPending(null)} title={`${pending ? DRAFT_FIELD_LABEL[pending.field] : ''} already has text`} description="Choose what to do with the draft. Nothing changes until you choose.">
        <div className="space-y-3 px-5 pb-4">
          <div className="max-h-40 overflow-y-auto rounded-md bg-surface-2 p-2 text-xs whitespace-pre-wrap text-ink-2">{pending ? fieldText(doc, pending.field) : ''}</div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
            <Button size="sm" onClick={() => pending && apply(pending.field, pending.text, 'append')}>Add below</Button>
            <Button size="sm" variant="primary" onClick={() => pending && apply(pending.field, pending.text, 'replace')}>Replace</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
