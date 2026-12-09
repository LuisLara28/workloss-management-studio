import type { HTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'outline' | 'accent';

const tones: Record<Tone, string> = {
  neutral: 'bg-surface-3 text-ink-2',
  good: 'bg-good-soft text-good-ink',
  warn: 'bg-warn-soft text-warn-ink',
  bad: 'bg-bad-soft text-bad-ink',
  outline: 'border border-line text-ink-2',
  accent: 'bg-accent text-accent-ink',
};

export function Badge({ tone = 'neutral', className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn('inline-flex h-5 items-center gap-1 rounded-(--r-badge) px-1.5 text-2xs font-medium whitespace-nowrap', tones[tone], className)}
      {...props}
    />
  );
}
