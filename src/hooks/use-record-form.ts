import { useCallback, useState } from 'react';

/**
 * Edit state for a record shown in a side sheet.
 *
 * The form is derived: while nothing has been edited it is the loaded record itself, so
 * opening the same record again (served from the query cache) shows it at once. Edits are
 * kept with the id they belong to, so switching records drops them without an effect.
 */
export function useRecordForm<T extends object>(id: number | null, data: T | null | undefined) {
  const [edit, setEdit] = useState<{ id: number | null; form: T } | null>(null);
  // A different record (or closing the sheet) drops unsaved edits, adjusted during render.
  const [shownId, setShownId] = useState(id);
  if (shownId !== id) {
    setShownId(id);
    if (edit !== null) setEdit(null);
  }
  const dirty = edit !== null && edit.id === id;
  const form: T | null = dirty ? edit.form : (data ?? null);

  const patch = useCallback(
    (p: Partial<T>) =>
      setEdit((e) => {
        const base = e && e.id === id ? e.form : data;
        return base ? { id, form: { ...base, ...p } } : e;
      }),
    [id, data],
  );
  const discard = useCallback(() => setEdit(null), []);

  return { form, dirty, patch, discard };
}
