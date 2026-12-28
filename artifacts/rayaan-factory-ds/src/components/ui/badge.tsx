import * as React from 'react';
import { cn } from '../../lib/utils';

export type BadgeVariant =
  | 'default'
  | 'secondary'
  | 'destructive'
  | 'outline'
  | 'success'
  | 'warning'
  | 'info'
  | 'purple';

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: BadgeVariant;
}

export const Badge = React.forwardRef<HTMLDivElement, BadgeProps>(
  ({ className, variant = 'default', ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors',
        variant === 'default' && 'border-transparent bg-primary/10 text-primary hover:bg-primary/20',
        variant === 'secondary' && 'border-transparent bg-secondary text-secondary-foreground',
        variant === 'destructive' && 'border-transparent bg-red-500/15 text-red-700',
        variant === 'success' && 'border-transparent bg-emerald-500/15 text-emerald-700',
        variant === 'warning' && 'border-transparent bg-amber-500/15 text-amber-700',
        variant === 'info' && 'border-transparent bg-blue-500/15 text-blue-700',
        variant === 'purple' && 'border-transparent bg-purple-500/15 text-purple-700',
        variant === 'outline' && 'text-foreground',
        className,
      )}
      {...props}
    />
  ),
);
Badge.displayName = 'Badge';
