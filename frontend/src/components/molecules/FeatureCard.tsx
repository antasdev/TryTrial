import type { ReactNode } from 'react';

export interface FeatureCardProps {
  icon: ReactNode;
  title: string;
  description: string;
}

export function FeatureCard({ icon, title, description }: FeatureCardProps) {
  return (
    <div className="group flex items-start gap-3 rounded-otp border border-white/[0.07] bg-bg-secondary/90 px-3.5 py-2.5 xl:px-4 xl:py-3 transition-all duration-[var(--duration-normal)] hover:border-accent/35 hover:bg-bg-pill">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-input border border-accent/25 bg-bg-accent-subtle text-accent-bright transition-colors duration-[var(--duration-normal)] group-hover:border-accent/50">
        {icon}
      </div>
      <div className="min-w-0">
        <h3 className="text-[13px] font-semibold tracking-tight text-text-primary">
          {title}
        </h3>
        <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
          {description}
        </p>
      </div>
    </div>
  );
}
