import { useState } from 'react';
import { User } from 'lucide-react';

export type AvatarSize = 'sm' | 'md' | 'lg' | 'xl';

export interface AvatarProps {
  src?: string | null;
  name?: string | null;
  alt?: string;
  size?: AvatarSize;
  className?: string;
  onImageError?: () => void;
}

const SIZE_CLASSES: Record<AvatarSize, { frame: string; icon: string }> = {
  sm: { frame: 'h-9 w-9 text-xs', icon: 'h-4 w-4' },
  md: { frame: 'h-12 w-12 text-sm', icon: 'h-5 w-5' },
  lg: { frame: 'h-16 w-16 text-lg', icon: 'h-7 w-7' },
  xl: { frame: 'h-20 w-20 sm:h-24 sm:w-24 text-2xl', icon: 'h-8 w-8 sm:h-9 sm:w-9' },
};

function extractInitials(name?: string | null): string {
  if (!name) return '';
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);

  if (parts.length === 0) return '';
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function Avatar({
  src,
  name,
  alt,
  size = 'lg',
  className = '',
  onImageError,
}: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const normalizedSrc = src?.trim() || null;
  const shouldShowImage = Boolean(normalizedSrc && failedSrc !== normalizedSrc);
  const initials = extractInitials(name);
  const sizeStyles = SIZE_CLASSES[size];
  const label = alt ?? (name?.trim() ? `${name.trim()} avatar` : 'User avatar');

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-accent/40 bg-bg-accent-subtle font-display font-bold uppercase tracking-wider text-text-primary ${sizeStyles.frame} ${className}`}
    >
      {shouldShowImage && normalizedSrc ? (
        <img
          src={normalizedSrc}
          alt={label}
          onError={() => {
            setFailedSrc(normalizedSrc);
            onImageError?.();
          }}
          className="h-full w-full object-cover"
        />
      ) : initials ? (
        <span role="img" aria-label={label}>
          {initials}
        </span>
      ) : (
        <span role="img" aria-label={label} className="text-accent-bright">
          <User className={sizeStyles.icon} aria-hidden="true" />
        </span>
      )}
    </div>
  );
}
