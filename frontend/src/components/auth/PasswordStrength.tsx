import { evaluatePasswordStrength } from '../../schemas/auth.schemas';

interface PasswordStrengthProps {
  password: string;
}

export function PasswordStrength({ password }: PasswordStrengthProps) {
  const { score, label, checks } = evaluatePasswordStrength(password);

  const labelTone =
    score === 0
      ? 'text-text-muted'
      : score <= 2
        ? 'text-error'
        : score === 3
          ? 'text-amber-400'
          : 'text-emerald-400';

  const getSegmentClass = (segmentIndex: number): string => {
    if (segmentIndex > score) return 'bg-white/10';
    if (score <= 2) return 'bg-accent shadow-accent-glow';
    if (score === 3) return 'bg-amber-400';
    return 'bg-success shadow-[0_0_8px_rgba(16,185,129,0.4)]';
  };

  const requirements = [
    { ok: checks.minLength, text: '8+ chars' },
    { ok: checks.hasUpper, text: 'Uppercase' },
    { ok: checks.hasLower, text: 'Lowercase' },
    { ok: checks.hasNumber, text: 'Number' },
    { ok: checks.hasSpecial, text: 'Symbol' },
  ];

  return (
    <div className="space-y-2 pt-0.5">
      <div className="flex items-center justify-between text-[10px] font-semibold tracking-[0.12em] uppercase">
        <span className="text-text-secondary">SECURITY SCORE</span>
        <span className={labelTone}>{label}</span>
      </div>

      <div
        className="grid grid-cols-4 gap-1.5"
        role="progressbar"
        aria-label="Password strength"
        aria-valuenow={score}
        aria-valuemin={0}
        aria-valuemax={4}
      >
        {[1, 2, 3, 4].map((segment) => (
          <div
            key={segment}
            className={`h-1 rounded-full transition-all duration-[var(--duration-normal)] ${getSegmentClass(
              segment,
            )}`}
          />
        ))}
      </div>

      {password.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {requirements.map((item) => (
            <span
              key={item.text}
              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors duration-[var(--duration-fast)] ${
                item.ok
                  ? 'border-success/30 bg-success/10 text-emerald-300'
                  : 'border-white/[0.07] bg-white/[0.03] text-text-muted'
              }`}
            >
              {item.text}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
