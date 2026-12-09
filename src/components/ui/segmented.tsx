import type { LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T;
  options: { value: T; label: string; icon?: LucideIcon }[];
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('inline-flex h-7 items-center rounded-(--r-button) border border-line bg-surface-2 p-0.5', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-(--r-segment) px-2 text-2xs font-medium transition-colors',
            value === o.value ? 'bg-surface text-ink shadow-[0_0_0_1px_var(--line)]' : 'text-ink-3 hover:text-ink',
          )}
        >
          {o.icon ? <o.icon size={12} aria-hidden /> : null}
          {o.label}
        </button>
      ))}
    </div>
  );
}
