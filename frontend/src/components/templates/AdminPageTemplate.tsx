import type { ReactNode } from 'react';

export interface AdminPageTemplateProps {
  header: ReactNode;
  sidebar: ReactNode;
  sectionLabel?: string;
  children: ReactNode;
}

export function AdminPageTemplate({
  header,
  sidebar,
  sectionLabel = 'Operations Centre',
  children,
}: AdminPageTemplateProps) {
  const currentYear = new Date().getUTCFullYear();

  return (
    <div className="relative flex min-h-screen min-h-[100dvh] w-full flex-col overflow-x-hidden bg-bg-primary">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_20%_18%,rgba(225,29,46,0.09),transparent_44%),radial-gradient(circle_at_88%_82%,rgba(225,29,46,0.05),transparent_40%)]"
      />

      <div className="relative z-10 flex flex-1 flex-col">
        {header}

        <div className="border-b border-border-subtle bg-bg-secondary/80 px-4 py-2 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <p className="font-medium text-text-secondary">
              <span className="font-semibold text-accent-bright">
                Admin Panel
              </span>{' '}
              <span aria-hidden="true" className="mx-1 text-text-muted">
                /
              </span>{' '}
              <span>{sectionLabel}</span>
            </p>
            <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] uppercase text-text-muted">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-accent-bright"
              />
              <span>ADMIN WORKSPACE</span>
            </span>
          </div>
        </div>

        <div className="flex flex-1 flex-col lg:flex-row">
          <aside className="w-full shrink-0 border-b border-border-subtle bg-bg-secondary/95 lg:w-60 lg:border-r lg:border-b-0">
            {sidebar}
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8 animate-fade-in-up">
              {children}
            </main>

            <footer className="border-t border-border-subtle bg-bg-secondary/75 px-4 py-4 sm:px-6 lg:px-8">
              <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
                <span className="font-display text-sm font-black italic tracking-tight">
                  <span className="text-text-primary">Try</span>
                  <span className="text-accent-bright">Trial</span>{' '}
                  <span className="font-sans text-[11px] font-normal not-italic text-text-muted">
                    © {currentYear} Administration Console
                  </span>
                </span>
                <span className="text-[10px] font-semibold tracking-[0.14em] uppercase text-text-muted">
                  ROLE-VERIFIED GOVERNANCE
                </span>
              </div>
            </footer>
          </div>
        </div>
      </div>
    </div>
  );
}
