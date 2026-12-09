import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/utils/cn';

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <section className={cn('wms-card min-w-0 rounded-xl border border-line bg-surface shadow-card', className)} {...props} />;
}

export function CardHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('wms-card-header flex flex-wrap items-start justify-between gap-3 px-4 pt-3.5', className)}>
      <div className="min-w-0">
        <h2 className="break-words text-[13px] font-medium text-ink">{title}</h2>
        {description ? <p className="mt-0.5 break-words text-xs text-ink-3">{description}</p> : null}
      </div>
      {actions ? <div className="flex min-w-0 flex-wrap items-center gap-1.5">{actions}</div> : null}
    </header>
  );
}
