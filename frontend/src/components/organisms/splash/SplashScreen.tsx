import { useCallback, useEffect, useState } from 'react';
import { TryTrialLogoAnimation } from './TryTrialLogoAnimation';

interface SplashScreenProps {
  onComplete: () => void;
}

const FADE_OUT_DURATION_MS = 350;

export function SplashScreen({ onComplete }: SplashScreenProps) {
  const [isFadingOut, setIsFadingOut] = useState(false);

  const handleSequenceComplete = useCallback(() => {
    setIsFadingOut(true);
  }, []);

  useEffect(() => {
    if (!isFadingOut) return;
    const timer = window.setTimeout(() => {
      onComplete();
    }, FADE_OUT_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [isFadingOut, onComplete]);

  return (
    <div
      role="status"
      aria-label="Loading TryTrial"
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black transition-all duration-350 ease-out ${
        isFadingOut
          ? 'pointer-events-none opacity-0 scale-[1.03]'
          : 'opacity-100 scale-100'
      }`}
    >
      <TryTrialLogoAnimation onSequenceComplete={handleSequenceComplete} />
    </div>
  );
}
