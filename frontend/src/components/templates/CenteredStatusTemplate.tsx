import type { ReactNode } from 'react';

export interface CenteredStatusTemplateProps {
  children: ReactNode;
}

export function CenteredStatusTemplate({
  children,
}: CenteredStatusTemplateProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg-primary px-4">
      {children}
    </main>
  );
}
