# TryTrial Frontend Design System

Centralized dark-theme UI tokens and reusable component conventions for the TryTrial web application.

## 1. Design Tokens

All tokens live in [`src/styles/tokens.css`](../src/styles/tokens.css) using Tailwind CSS v4 `@theme` and `:root` CSS custom properties, imported once in [`src/index.css`](../src/index.css).

### Colors
| Token / Utility | Value | Usage |
|---|---|---|
| `bg-bg-primary` (`--color-bg-primary`) | `#070709` | Page canvas background |
| `bg-bg-secondary` (`--color-bg-secondary`) | `#121216` | Feature & testimonial cards |
| `bg-bg-card` (`--color-bg-card`) | `#141418` | Auth & modal card surfaces |
| `bg-bg-input` (`--color-bg-input`) | `#1d1d22` | Form inputs, OTP boxes, secondary buttons |
| `bg-bg-pill` / `bg-bg-accent-subtle` | `#1e1316` / `#241216` | Crimson-tinted pills and icon wells |
| `text-text-primary` / `text-text-body` | `#ffffff` / `#f4f4f5` | Headings and primary copy |
| `text-text-secondary` / `text-text-muted` | `#a1a1aa` / `#71717a` | Subtitles, helpers, and metadata |
| `accent` / `accent-bright` | `#e11d2e` / `#ef233c` | TryTrial crimson CTA, highlights, active badges |
| `success` / `warning` / `error` | `#10b981` / `#f59e0b` / `#ef233c` | Semantic feedback states |
| `border-border-subtle` / `border-border-accent` | `rgba(255,255,255,0.08)` / `rgba(225,29,46,0.30)` | Card, input, and badge borders |

### Typography
- **Display (`font-display`)**: `Barlow Condensed` (extrabold/black uppercase headlines & OTP digits).
- **Body (`font-sans`)**: `Inter` (form fields, descriptions, labels).
- **Hierarchy**:
  - Hero display: `text-4xl sm:text-5xl font-display font-extrabold uppercase leading-[var(--leading-hero)]`
  - Card title: `text-2xl sm:text-[26px] font-display font-extrabold uppercase`
  - Field label: `text-[11px] font-semibold tracking-[0.08em] uppercase text-zinc-300`
  - Micro badge / seal: `text-[10px] font-semibold tracking-[0.14em] uppercase`

### Spacing, Radii, Shadows & Sizing
- **Card padding**: `p-5 sm:p-8` (`20px` mobile, `32px` desktop)
- **Container max width**: `max-w-[var(--spacing-container)]` (`1160px`)
- **Form vertical rhythm**: `space-y-4` (or `space-y-5` for focused OTP forms)
- **Radii**: `rounded-input` (`8px`), `rounded-otp` (`12px`), `rounded-button` (`12px`), `rounded-card` (`16px`)
- **Shadows**: `shadow-card`, `shadow-accent`, `shadow-accent-glow`
- **Responsive breakpoints**: `sm` (`640px`), `md` (`768px`), `lg` (`1024px`), `xl` (`1280px`)

---

## 2. Button Variants & Usage

```tsx
import { Button } from '../components/atoms/Button';

<Button type="submit" variant="primary" size="lg" fullWidth isLoading={isSaving} loadingText="SAVING...">
  SAVE PASSPORT
</Button>

<Button variant="secondary" size="md">Cancel</Button>
<Button variant="outline" size="sm">Edit Profile</Button>
<Button variant="ghost" size="sm">Resend Verification Code</Button>
```

---

## 3. Input Variants & Usage

```tsx
import { FormField } from '../components/molecules/FormField';
import { PasswordInput } from '../components/molecules/PasswordInput';

<FormField
  id="clubName"
  label="CLUB NAME"
  required
  placeholder="Bengaluru FC"
  helperText="Current registered academy or club"
  error={errors.clubName?.message}
/>

<PasswordInput
  id="password"
  label="PASSWORD"
  error={errors.password?.message}
/>
```

---

## 4. Creating New Reusable Components (Atomic Design)

See [`docs/ATOMIC_DESIGN_ARCHITECTURE.md`](./ATOMIC_DESIGN_ARCHITECTURE.md) for the complete layer rules and dependency contract:

1. Follow Atomic Design layers under `src/components/`:
   - `atoms/`: indivisible UI primitives (`Button`, `Input`, `Label`, `Checkbox`, `Badge`, `Alert`, `FormError`, `Loader`, `Divider`, `Card`).
   - `molecules/`: small compositions of atoms (`FormField`, `PasswordInput`, `CheckboxField`, `OTPInput`, `PasswordStrength`, `Modal`, `AuthHeader`, `AuthFooter`, `GoogleAuthButton`, `ButtonLink`, `FeatureCard`, `TestimonialCard`).
   - `organisms/`: domain feature sections (`organisms/auth/*`, `organisms/branding/*`, `organisms/passport/*`, `organisms/splash/*`).
   - `templates/`: slot-based layout skeletons (`AuthenticationTemplate`, `CenteredStatusTemplate`).
2. Consume semantic design tokens (`bg-bg-card`, `text-text-secondary`, `border-border-subtle`, `rounded-input`, etc.) instead of raw hex literals.
3. Keep atoms, molecules, and templates free of Axios, `authService`, and Zustand store calls; pass data and callbacks via strict TypeScript props or wire side effects through hooks inside organisms/pages.
4. Preserve accessibility (`aria-invalid`, `aria-describedby`, `role="alert"` / `role="status"`, keyboard navigation) and test responsive layout at `< 640px` (`mobile`) and `>= 1024px` (`lg`).
