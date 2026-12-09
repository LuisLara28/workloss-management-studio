import { useLayoutEffect, useState } from 'react';
// View state only, for the lifetime of the app. No cached data, credentials or in-flight operations.
const session = new Map<string, unknown>();
export function usePageSession<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => session.has(key) ? session.get(key) as T : initial);
  useLayoutEffect(() => { session.set(key, value); }, [key, value]);
  return [value, setValue] as const;
}
