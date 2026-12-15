import type { AssistantInsight } from './insights';

/** Global findings are independent of the currently selected page filters. Keep the actual rule period visible. */
export function findingWindow(insight: Pick<AssistantInsight,'range'>, formatDate:(value:string)=>string):string {
  return insight.range ? `${formatDate(insight.range.from)} – ${formatDate(insight.range.to)}` : 'No fixed date range';
}

/** A displayed note must still represent a current finding. A changed or resolved finding stays in the panel, not the strip. */
export function isCurrentFinding(note:Pick<AssistantInsight,'id'|'fingerprint'>, insights:readonly Pick<AssistantInsight,'id'|'fingerprint'>[]):boolean {
  return insights.some(i=>i.id===note.id&&i.fingerprint===note.fingerprint);
}
