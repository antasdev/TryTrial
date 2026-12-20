import type { ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import {
  getButtonClassName,
  type ButtonSize,
  type ButtonVariant,
} from '../atoms/buttonVariants';

export interface ButtonLinkProps extends Omit<LinkProps, 'className'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function ButtonLink({
  variant = 'primary',
  size = 'lg',
  fullWidth = true,
  leftIcon,
  rightIcon,
  className = '',
  children,
  ...rest
}: ButtonLinkProps) {
  return (
    <Link
      className={getButtonClassName({ variant, size, fullWidth, className })}
      {...rest}
    >
      {leftIcon ? <span className="shrink-0">{leftIcon}</span> : null}
      <span>{children}</span>
      {rightIcon ? <span className="shrink-0">{rightIcon}</span> : null}
    </Link>
  );
}
