import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader } from './Loader';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  isLoading?: boolean;
  loadingText?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-gradient-to-r from-accent-start to-accent-end text-text-primary shadow-accent hover:brightness-110 focus:ring-2 focus:ring-accent-bright/60',
  secondary:
    'bg-bg-input border border-white/10 text-zinc-200 hover:border-white/25 hover:text-text-primary focus:ring-2 focus:ring-white/20',
  outline:
    'bg-transparent border border-border-strong text-zinc-300 hover:border-white/30 hover:text-text-primary focus:ring-2 focus:ring-white/20',
  ghost:
    'bg-transparent text-zinc-300 hover:text-text-primary focus:ring-2 focus:ring-white/15',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[var(--height-btn-sm)] px-3 py-2 text-xs rounded-input',
  md: 'min-h-[var(--height-btn-md)] px-4 py-2.5 text-xs rounded-input',
  lg: 'min-h-[var(--height-btn-lg)] px-5 py-3.5 text-xs tracking-[0.14em] uppercase rounded-button',
};

export function Button({
  variant = 'primary',
  size = 'lg',
  fullWidth = false,
  isLoading = false,
  loadingText,
  leftIcon,
  rightIcon,
  disabled = false,
  type = 'button',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || isLoading;

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={isLoading || undefined}
      className={`inline-flex cursor-pointer items-center justify-center gap-2 font-bold transition-all duration-[var(--duration-fast)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-55 ${
        fullWidth ? 'w-full' : ''
      } ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {isLoading ? (
        <>
          <Loader size="md" className="text-current" />
          <span>{loadingText ?? children}</span>
        </>
      ) : (
        <>
          {leftIcon ? <span className="shrink-0">{leftIcon}</span> : null}
          <span>{children}</span>
          {rightIcon ? <span className="shrink-0">{rightIcon}</span> : null}
        </>
      )}
    </button>
  );
}
