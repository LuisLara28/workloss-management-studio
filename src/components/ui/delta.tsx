import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '@/utils/cn';

/**
 * Change indicator. `lowerIsBetter` flips the semantic color: for loss, a decrease is good.
 * Direction is always shown with an icon so color never carries the meaning alone.
 */
export function Delta({
  value,
  text,
  lowerIsBetter = true,
  className,
}: {
  value: number | null;
  text: string;
  lowerIsBetter?: boolean;
  className?: string;
}) {
  if (value === null || !Number.isFinite(value) || Math.abs(value) < 1e-9) {
    return (
      <span className={cn('inline-flex items-center gap-0.5 text-xs text-ink-3', className)}>
        <Minus size={13} /> {value === null ? 'No comparison' : text}
      </span>
    );
  }
  const up = value > 0;
  const good = lowerIsBetter ? !up : up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-xs font-medium tabular', good ? 'text-good-ink' : 'text-bad-ink', className)}>
      <Icon size={13} strokeWidth={2.25} />
      {text}
    </span>
  );
}
