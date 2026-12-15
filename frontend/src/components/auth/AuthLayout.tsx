import type { ReactNode } from 'react';
import { BrandingSection } from './BrandingSection';

interface AuthLayoutProps {
  children: ReactNode;
}

export function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <main className="relative flex min-h-screen w-full items-center justify-center overflow-x-hidden bg-bg-primary px-4 py-8 sm:px-6 lg:px-10 lg:py-12">
      {/* Subtle dark crimson stadium atmosphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_18%_30%,rgba(225,29,46,0.12),transparent_48%),radial-gradient(circle_at_85%_80%,rgba(225,29,46,0.06),transparent_42%)]"
      />

      <div className="relative z-10 mx-auto grid w-full max-w-[var(--spacing-container)] grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12 animate-fade-in-up">
        <div className="lg:col-span-5">
          <BrandingSection />
        </div>
        <div className="lg:col-span-7">{children}</div>
      </div>
    </main>
  );
}
