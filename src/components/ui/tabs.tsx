import { motion } from 'motion/react';
import { useId } from 'react';
import { cn } from '@/utils/cn';

export function Tabs<T extends string>({
  value,
  onChange,
  items,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: string; count?: number }[];
  className?: string;
}) {
  const id = useId();
  return (
    <div role="tablist" className={cn('flex min-w-0 flex-wrap items-center gap-1 border-b border-line', className)}>
      {items.map((it) => {
        const active = it.value === value;
        return (
          <button
            key={it.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(it.value)}
            className={cn('relative flex min-h-9 items-center gap-1.5 whitespace-normal px-2.5 py-1.5 text-[13px] transition-colors', active ? 'text-ink' : 'text-ink-3 hover:text-ink-2')}
          >
            {it.label}
            {it.count !== undefined ? <span className="rounded bg-surface-3 px-1 text-2xs text-ink-3 tabular">{it.count}</span> : null}
            {active ? <motion.span layoutId={`tab-${id}`} className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-ink" /> : null}
          </button>
        );
      })}
    </div>
  );
}
