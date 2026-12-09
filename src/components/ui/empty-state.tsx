import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

export function EmptyState({
  icon: Icon,
  title,
  children,
  actions,
  className,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface-2 text-ink-3">
        <Icon size={17} strokeWidth={1.75} />
      </div>
      <p className="text-[13px] font-medium text-ink">{title}</p>
      {children ? <div className="mt-1 max-w-md text-xs text-ink-3">{children}</div> : null}
      {actions ? <div className="mt-4 flex items-center gap-2">{actions}</div> : null}
    </div>
  );
}
