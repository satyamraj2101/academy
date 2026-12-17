import React from 'react';
import { HapticButton } from './HapticButton';

/* ==========================================================================
   Button — the one true CTA (docs/design-system.md).
   Variants: primary = solid navy (one per view), secondary = surface fill with
   a strong edge, ghost = link-coloured text, accent = the navy-to-blue gradient
   (the hero CTA only, one per page), danger = destructive actions.
   Sizes: sm 32 (dense desktop only), md 40, lg 48. Sentence case, never uppercase.
   ========================================================================== */

type Variant = 'primary' | 'secondary' | 'ghost' | 'accent' | 'danger';
type Size = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  children: React.ReactNode;
}

const base =
  'inline-flex items-center justify-center gap-2 font-semibold rounded-control transition-colors duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

const variants: Record<Variant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover shadow-rest',
  secondary: 'border border-strong bg-surface text-ink hover:bg-surface-2',
  ghost: 'text-link hover:bg-surface-2',
  accent: 'bg-gradient-to-r from-[#0A255C] to-[#0070B8] text-white shadow-raised hover:shadow-floating',
  danger: 'bg-danger text-white hover:opacity-90',
};

const sizes: Record<Size, string> = {
  sm: 'min-h-[32px] px-3 text-sm',
  md: 'min-h-[40px] px-5 text-sm',
  lg: 'min-h-[48px] px-7 text-base',
};

export const Button: React.FC<ButtonProps> = ({ variant = 'primary', size = 'md', className = '', children, ...rest }) => (
  <HapticButton className={`${base} ${variants[variant]} ${sizes[size]} ${className}`} {...rest}>
    {children}
  </HapticButton>
);
