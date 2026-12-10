/** Display-only separation. Keep the qualified label intact in report data, keys and exports. */
export function splitProgramLabel(label: string, fallbackClass = ''): { name: string; classLabel: string } {
  const match = /^(.*) (?:·|\|) (Class .+|Unclassified)$/.exec(label);
  if (match) return { name: match[1]!, classLabel: match[2] === 'Class Unclassified' ? 'Unclassified' : match[2]! };
  return { name: label, classLabel: fallbackClass ? (fallbackClass === 'Unclassified' ? fallbackClass : 'Class ' + fallbackClass) : '' };
}
