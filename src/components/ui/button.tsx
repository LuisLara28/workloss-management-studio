import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'icon';

const variants: Record<Variant, string> = {
  primary: 'bg-primary text-primary-ink hover:opacity-90 border border-transparent',
  secondary: 'bg-surface text-ink border border-line hover:border-line-strong hover:bg-surface-2',
  ghost: 'text-ink-2 hover:text-ink hover:bg-surface-3 border border-transparent',
  danger: 'bg-bad text-white hover:opacity-90 border border-transparent',
};

const sizes: Record<Size, string> = {
  sm: 'h-7 px-2.5 text-xs gap-1.5 rounded-(--r-button)',
  md: 'h-8 px-3.5 text-[13px] gap-2 rounded-(--r-button)',
  icon: 'h-7 w-7 rounded-(--r-button) justify-center',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', className, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      data-material-control={variant === 'secondary' ? 'secondary' : undefined}
      className={cn(
        'inline-flex shrink-0 items-center font-medium whitespace-nowrap transition-[background-color,border-color,opacity,color] duration-150 disabled:pointer-events-none disabled:opacity-45 active:translate-y-px',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  );
});
