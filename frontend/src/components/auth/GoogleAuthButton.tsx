import { useState } from 'react';
import { authService } from '../../services/auth.service';
import { Button } from '../common/Button';

interface GoogleAuthButtonProps {
  label?: string;
  redirectPath?: string;
  disabled?: boolean;
  showDivider?: boolean;
  onStart?: () => void;
}

function GoogleMarkIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
      />
      <path
        fill="#34A853"
        d="M3.3 7.3l3.2 2.3C7.4 7.7 9.5 6.4 12 6.4c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2c-3.8 0-7.1 2.2-8.7 5.1z"
      />
      <path
        fill="#FBBC05"
        d="M12 21.8c2.6 0 4.9-.9 6.5-2.4l-3-2.5c-.8.6-1.9 1-3.5 1-2.6 0-4.8-1.7-5.6-4.1l-3.2 2.5c1.6 3.2 4.9 5.5 8.8 5.5z"
      />
      <path
        fill="#4285F4"
        d="M21.4 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.5c-.3 1.4-1.1 2.5-2 3.2l3 2.5c1.8-1.6 2.9-4.1 2.9-8z"
      />
    </svg>
  );
}

export function GoogleAuthButton({
  label = 'CONTINUE WITH GOOGLE',
  redirectPath,
  disabled = false,
  showDivider = true,
  onStart,
}: GoogleAuthButtonProps) {
  const [isRedirecting, setIsRedirecting] = useState(false);

  const handleClick = (): void => {
    if (disabled || isRedirecting) {
      return;
    }

    setIsRedirecting(true);
    onStart?.();
    authService.startGoogleAuth(redirectPath);
  };

  return (
    <div className="space-y-4">
      {showDivider ? (
        <div className="relative flex items-center py-0.5">
          <div className="h-px flex-1 bg-white/10" />
          <span className="px-3 text-[10px] font-semibold tracking-[0.2em] text-zinc-500 uppercase">
            OR
          </span>
          <div className="h-px flex-1 bg-white/10" />
        </div>
      ) : null}

      <Button
        type="button"
        variant="secondary"
        fullWidth
        disabled={disabled}
        isLoading={isRedirecting}
        loadingText="REDIRECTING TO GOOGLE..."
        leftIcon={<GoogleMarkIcon />}
        onClick={handleClick}
      >
        {label}
      </Button>
    </div>
  );
}
