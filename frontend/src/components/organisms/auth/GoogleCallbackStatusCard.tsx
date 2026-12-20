import { Card } from '../../atoms/Card';
import { Loader } from '../../atoms/Loader';
import { AuthHeader } from '../../molecules/AuthHeader';

export function GoogleCallbackStatusCard() {
  return (
    <Card>
      <AuthHeader
        title="COMPLETING GOOGLE SIGN IN"
        subtitle="Restoring your encrypted TryTrial passport session..."
        badgeText="GOOGLE OAUTH"
      />
      <div
        className="mt-8 flex flex-col items-center justify-center gap-3 py-6"
        role="status"
        aria-live="polite"
      >
        <Loader size="lg" className="text-accent-bright" />
        <p className="text-xs font-medium tracking-wide text-zinc-400">
          Verifying session credentials...
        </p>
      </div>
    </Card>
  );
}
