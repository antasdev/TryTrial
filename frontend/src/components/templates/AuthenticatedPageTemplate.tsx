import type { ReactNode } from 'react';
import { AppNavHeader } from '../organisms/passport/AppNavHeader';

export interface AuthenticatedPageTemplateProps {
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthenticatedPageTemplate({
  children,
  footer,
}: AuthenticatedPageTemplateProps) {
  return (
    <div className="relative flex min-h-screen min-h-[100dvh] w-full flex-col overflow-x-hidden bg-bg-primary">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_18%_30%,rgba(225,29,46,0.12),transparent_48%),radial-gradient(circle_at_85%_80%,rgba(225,29,46,0.06),transparent_42%)]"
      />

      <div className="relative z-10 flex flex-1 flex-col">
        <AppNavHeader />
        <main className="mx-auto w-full max-w-[var(--spacing-container)] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8 animate-fade-in-up">
          {children}
        </main>
        {footer ?? null}
      </div>
    </div>
  );
}
