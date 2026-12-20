export interface DividerProps {
  label?: string;
  className?: string;
}

export function Divider({ label, className = '' }: DividerProps) {
  if (!label) {
    return <div className={`h-px w-full bg-border-subtle ${className}`} />;
  }

  return (
    <div className={`relative flex items-center gap-3 ${className}`}>
      <div className="h-px flex-1 bg-border-subtle" />
      <span className="text-[10px] font-semibold tracking-[0.18em] uppercase text-text-muted">
        {label}
      </span>
      <div className="h-px flex-1 bg-border-subtle" />
    </div>
  );
}
