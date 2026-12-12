import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

const base = 'w-full rounded-md border border-line bg-surface-2 px-2 text-xs text-ink outline-none transition-colors focus:border-line-strong disabled:opacity-60';

export function Field({ label, error, hint, children, className }: { label: string; error?: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('block text-2xs text-ink-3', className)}>
      <span>{label}</span>
      <div className="mt-1">{children}</div>
      {error ? <span className="mt-0.5 block text-bad-ink">{error}</span> : hint ? <span className="mt-0.5 block">{hint}</span> : null}
    </label>
  );
}

export function TextInput({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return <input data-surface="input" className={cn(base, 'h-8', className)} {...p} />;
}

export function TextArea({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea data-surface="input" className={cn(base, 'min-h-16 resize-y py-1.5 leading-relaxed', className)} {...p} />;
}

export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select data-surface="input" className={cn(base, 'h-8', className)} {...p}>
      {children}
    </select>
  );
}
