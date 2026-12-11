import type { ReactNode } from 'react';
import { Field, TextArea, TextInput } from '@/components/ui/form';
import { cn } from '@/utils/cn';

/** A labelled text area that grows with its content (TBP narrative fields). */
export function Txt({ label, value, onChange, placeholder, hint, rows = 3, className }: { label: string; value: string | undefined; onChange: (v: string) => void; placeholder?: string; hint?: string; rows?: number; className?: string }) {
  return (
    <Field label={label} hint={hint} className={className}>
      <TextArea value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} rows={rows} className="field-sizing-content min-h-16" />
    </Field>
  );
}

export function DateField({ label, value, onChange, hint }: { label: string; value: string | undefined | null; onChange: (v: string | undefined) => void; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <TextInput type="date" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} />
    </Field>
  );
}

/** Number input that keeps "empty" distinct from zero. */
export function NumField({ label, value, onChange, hint, step = 'any', suffix }: { label: string; value: number | null | undefined; onChange: (v: number | null) => void; hint?: string; step?: string; suffix?: string }) {
  return (
    <Field label={suffix ? `${label} (${suffix})` : label} hint={hint}>
      <TextInput
        type="number"
        inputMode="decimal"
        step={step}
        value={value == null ? '' : String(value)}
        onChange={(e) => {
          const t = e.target.value.trim();
          if (!t) return onChange(null);
          const n = Number(t);
          if (Number.isFinite(n)) onChange(n);
        }}
        className="tabular"
      />
    </Field>
  );
}

/** Step section: the guiding question on top, then the content. */
export function StepSection({ title, question, children, aside }: { title: string; question: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight text-ink">{title}</h2>
          <p className="mt-0.5 max-w-[70ch] text-sm text-ink-2">{question}</p>
        </div>
        {aside}
      </header>
      {children}
    </section>
  );
}

/** A light, borderless group inside a step (keeps the workspace from becoming a wall of cards). */
export function Group({ title, description, children, className, actions }: { title?: string; description?: string; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <div className={cn('rounded-xl border border-line bg-surface p-4', className)}>
      {title || actions ? (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {title ? <h3 className="text-[13px] font-medium text-ink">{title}</h3> : null}
            {description ? <p className="mt-0.5 text-xs text-ink-3">{description}</p> : null}
          </div>
          {actions}
        </div>
      ) : null}
      {children}
    </div>
  );
}

/** Inline notice used for method warnings (largest is not the root cause, correlation is not causation…). */
export function Note({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }) {
  return <p className={cn('rounded-lg px-3 py-2 text-xs', tone === 'warn' ? 'bg-warn-soft text-warn-ink' : 'bg-surface-2 text-ink-2')}>{children}</p>;
}
