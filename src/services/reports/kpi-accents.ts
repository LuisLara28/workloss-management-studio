export const KPI_ACCENTS: Record<string, string> = {
  'Finished Goods': '#269bb5', 'Pre-Lam Alloc': '#478e98', 'Net Workloss': '#327ca9',
  'Unexplained Cost': '#c65d56', 'Workloss %': '#429e84', 'Unexplained %': '#c65d56',
  'Allocated Cost': '#507aaf', 'Production Orders': '#5e8c9d',
};


/** Screen tokens follow the active style; PDF uses the printable hex palette above. */
export function kpiAccent(label: string): string {
  const key = label.toLowerCase();
  if (key.includes('unexplained')) return 'var(--viz-unexplained)';
  if (key.includes('workloss %') || key.includes('target')) return 'var(--viz-rate)';
  if (key.includes('net workloss') || key.includes('critical')) return 'var(--viz-workloss)';
  if (key.includes('pre-lam')) return 'var(--viz-prelam)';
  if (key.includes('finished') || key.includes('produced')) return 'var(--viz-finished)';
  if (key.includes('order') || key.includes('allocated')) return 'var(--viz-orders)';
  if (key.includes('savings')) return 'var(--viz-savings)';
  return 'var(--viz-neutral)';
}
