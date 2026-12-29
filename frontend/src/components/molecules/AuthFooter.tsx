import { ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';

export interface AuthFooterProps {
  verificationText?: string;
  promptText?: string;
  linkLabel?: string;
  linkTo?: string;
  onLinkClick?: () => void;
}

export function AuthFooter({
  verificationText = 'SECURE TRYTRIAL ACCOUNT AUTHENTICATION',
  promptText,
  linkLabel,
  linkTo,
  onLinkClick,
}: AuthFooterProps) {
  return (
    <div className="space-y-2 pt-1 text-center">
      {verificationText ? (
        <p className="inline-flex items-center justify-center gap-1.5 text-[10px] font-semibold tracking-[0.16em] uppercase text-text-muted">
          <ShieldCheck
            className="h-3.5 w-3.5 text-accent-bright/80"
            aria-hidden="true"
          />
          <span>{verificationText}</span>
        </p>
      ) : null}

      {promptText && linkLabel && linkTo ? (
        <p className="text-xs text-text-secondary">
          {promptText}{' '}
          <Link
            to={linkTo}
            onClick={onLinkClick}
            className="font-semibold tracking-wide text-text-primary underline underline-offset-4 transition-colors duration-[var(--duration-fast)] hover:text-accent-bright"
          >
            {linkLabel}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
