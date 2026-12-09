import { formatCell } from './format';
import type { ReportColumn, ReportSection } from './model';

export type BasicSection = Extract<ReportSection, { kind: 'kpis' | 'table' | 'bars' | 'text' }>;

/**
 * Charts and focus cards as plain sections (text, KPIs and tables) for Excel and CSV, with the same values the
 * preview and the PDF draw.
 */
export function basicSections(sections: ReportSection[]): BasicSection[] {
  const out: BasicSection[] = [];
  for (const s of sections) {
    if (s.kind === 'program-detail') {
      const d=s.detail;
      out.push({id:s.id+'-kpis',title:d.program,kind:'kpis',items:[{label:'Finished goods',value:d.finished,format:'money'},{label:'Net Workloss',value:d.net,format:'acct'},{label:'Workloss %',value:d.rate,format:'pct'},{label:'Good qty',value:d.goodQty,format:'int'},{label:'Affected qty',value:d.affectedQty,format:'int'},{label:'Unexplained cost',value:d.unexplained,format:'acct'},{label:'Unexplained %',value:d.unexplainedRate,format:'pct'},...(d.periodShare!==undefined?[{label:'Share of period Net Workloss',value:d.periodShare,format:'pct' as const},{label:'Share of positive named-program loss',value:d.positiveShare??null,format:'pct' as const}]:[]),...(d.previous?[{label:'Prior Finished Goods Cost',value:d.previous.finished,format:'money' as const,sub:`${d.previous.from} to ${d.previous.to}`},{label:'Prior Net Workloss',value:d.previous.net,format:'acct' as const},{label:'Prior Workloss %',value:d.previous.rate,format:'pct' as const}]:[])]});
      out.push({id:s.id,title:d.program+' defects',kind:'table',columns:[{key:'code',label:'Defect',format:'text'},{key:'cost',label:'Cost',format:'money'},{key:'quantity',label:'Quantity',format:'int'}],rows:d.defects.map(x=>({...x})),note:s.note});
    } else if (s.kind === 'combo') {
      const columns: ReportColumn[] = [
        { key: 'label', label: 'Period', format: 'text' },
        { key: 'bar', label: s.bar.label, format: s.bar.format },
        { key: 'line', label: s.line.label, format: s.line.format },
        ...(s.points.some(p=>p.target!=null)?[{key:'target',label:'Target',format:s.line.format},{key:'evaluation',label:'Evaluation',format:'text' as const}]:[]),
        { key: 'state', label: 'State', format: 'text' },
      ];
      out.push({
        id: s.id, title: s.title, kind: 'table', columns,
        rows: s.points.map((p) => ({ label: p.label, bar: p.bar, line: p.line, target:p.target??null, evaluation:p.target==null||p.line==null||p.line<0?'Not evaluated':p.line>p.target?'Above target':'On target', state: p.partial ? 'Partial' : 'Closed' })),
        note: [s.verdict?.text, s.note].filter(Boolean).join(' '),
      });
    } else if (s.kind === 'focus') {
      const c = s.card;
      out.push({ id: `${s.id}-text`, title: s.title, kind: 'text', lines: [c.eyebrow, c.program, c.context, `Trend: ${c.trend.text}`, `Root cause: ${c.rootCause}${c.investigation ? ` (${c.investigation.code})` : ''}`] });
      out.push({ id: `${s.id}-kpis`, title: `${s.title}: figures`, kind: 'kpis', items: c.metrics });
      out.push({
        id: `${s.id}-days`, title: `${s.title}: production days`, kind: 'table',
        columns: [
          { key: 'label', label: 'Production day', format: 'text' },
          { key: 'bar', label: c.chart.bar.label, format: c.chart.bar.format },
          { key: 'line', label: c.chart.line.label, format: c.chart.line.format },
        ],
        rows: c.chart.points.map((p) => ({ label: p.label, bar: p.bar, line: p.line })),
      });
      out.push({ id: `${s.id}-orders`, title: `${s.title}: orders`, kind: 'table', columns: c.orders.columns, rows: c.orders.rows });
      out.push({
        id: `${s.id}-actions`, title: `${s.title}: corrective actions`, kind: 'table',
        columns: [
          { key: 'code', label: 'Action', format: 'text' },
          { key: 'title', label: 'Title', format: 'text' },
          { key: 'owner', label: 'Owner', format: 'text' },
          { key: 'due', label: 'Due', format: 'text' },
          { key: 'status', label: 'Status', format: 'text' },
        ],
        rows: c.actions.map((a) => ({ ...a })),
        note: s.note,
      });
    } else if (s.kind === 'bars' && s.markerFormat) {
      out.push({
        id: s.id, title: s.title, kind: 'table',
        columns: [
          { key: 'label', label: 'Item', format: 'text' },
          { key: 'value', label: 'Value', format: s.format },
          { key: 'marker', label: s.markerLabel ?? 'Share', format: s.markerFormat },
          { key: 'sub', label: 'Detail', format: 'text' },
        ],
        rows: s.items.map((i) => ({ label: `${i.label}${i.highlight ? ' (in focus)' : ''}`, value: i.value, marker: i.marker ?? null, sub: i.sub ?? '' })),
        note: [s.headline, s.note].filter(Boolean).join('. '),
      });
    } else {
      out.push(s as BasicSection);
    }
  }
  return out;
}

export { formatCell };
