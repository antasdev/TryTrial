import type { ReactNode } from 'react';

export interface AuthenticationTemplateProps {
  branding: ReactNode;
  children: ReactNode;
}

export function AuthenticationTemplate({
  branding,
  children,
}: AuthenticationTemplateProps) {
  return (
    <main className="relative flex min-h-screen min-h-[100dvh] w-full items-center justify-center overflow-x-hidden bg-bg-primary px-4 py-6 sm:px-6 lg:px-8 lg:py-4 xl:py-6">
      {/* Subtle dark crimson stadium atmosphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_18%_30%,rgba(225,29,46,0.12),transparent_48%),radial-gradient(circle_at_85%_80%,rgba(225,29,46,0.06),transparent_42%)]"
      />

      <div className="relative z-10 mx-auto grid w-full max-w-[var(--spacing-container)] min-h-0 grid-cols-1 items-center gap-6 lg:grid-cols-12 lg:gap-8 xl:gap-12 animate-fade-in-up">
        <div className="min-w-0 lg:col-span-5">{branding}</div>
        <div className="min-w-0 lg:col-span-7">{children}</div>
      </div>
    </main>
  );
}
