import { ZodError } from 'zod';

/** Readable message for a toast or inline error. Validation errors list their messages, not JSON. */
export function errorMessage(e: unknown): string {
  if (e instanceof ZodError) return [...new Set(e.issues.map((i) => i.message))].join('. ');
  return e instanceof Error ? e.message : String(e);
}
