/**
 * Workloss class of a program. Lists that rank programs show one row per program and class, so there is one tag; where
 * a program is shown once for several classes, every class is written out (most orders first), never "+1".
 */
export function ClassTag({ classes }: { classes: readonly string[] }) {
  if (!classes.length) return null;
  return (
    <span className="inline-flex shrink-0 flex-wrap gap-0.5" title={`Class ${classes.join(', ')}`}>
      {classes.map((c) => (
        <span key={c} className="rounded-[4px] border border-line px-1 text-2xs leading-4 font-medium text-ink-2 tabular">
          {c}
        </span>
      ))}
    </span>
  );
}
