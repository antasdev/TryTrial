# TryTrial Frontend — Atomic Design Architecture

> **Status:** Active architectural standard for `frontend/src`  
> **Stack:** React 19 · TypeScript · Vite · React Router · Tailwind CSS v4 · Zustand · Axios · React Hook Form · Zod · Vitest + React Testing Library  
> **Design Tokens:** [`src/styles/tokens.css`](../src/styles/tokens.css) · **Design System:** [`docs/DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md)

---

## 1. What Atomic Design Is & Why TryTrial Uses It

**Atomic Design** (introduced by Brad Frost) is a UI composition methodology that organizes user interfaces into five progressive levels of abstraction—from indivisible UI primitives up to complete, state-connected route views:

```text
Atoms  ──▶  Molecules  ──▶  Organisms  ──▶  Templates  ──▶  Pages
```

In a React + TypeScript + Tailwind CSS application, Atomic Design prevents three common failure modes:
1. **Prop-bloated "common" components** that mix labels, layout wrappers, validation messages, icons, and native `<input>` tags into one monolithic primitive (`Input.tsx` + `PasswordInput.tsx` duplicating chrome).
2. **Domain/API leakage into reusable UI** (e.g., a button directly importing `authService` or `axios` instead of receiving an event callback).
3. **Fat route pages** that inline raw markup, business orchestration, and duplicated card shells instead of composing templates and feature organisms.

---

## 2. Layer Responsibilities & Dependency Rules

### Unidirectional Dependency Rule

```text
src/pages/
   ├──▶ src/components/templates/     (layout skeletons + slots)
   ├──▶ src/components/organisms/     (feature UI sections)
   └──▶ src/hooks/, src/store/        (route & session orchestration)

src/components/organisms/
   ├──▶ src/components/molecules/
   ├──▶ src/components/atoms/
   ├──▶ src/hooks/                    (feature workflow hooks; NEVER direct services/axios)
   └──▶ src/schemas/, src/types/      (form validation & type contracts)

src/components/molecules/
   ├──▶ src/components/atoms/
   └──▶ src/types/                    (pure presentation types only)

src/components/atoms/
   └──▶ src/components/atoms/         (minimal, e.g. Button using Loader)
        src/styles/tokens.css         (via Tailwind utility classes)
```

### Layer-by-Layer Contract

| Layer | Location | Responsibility | Allowed Dependencies | Forbidden Dependencies |
| :--- | :--- | :--- | :--- | :--- |
| **Atoms** | `src/components/atoms/` | Indivisible UI building blocks (`Button`, `Input`, `Label`, `Checkbox`, `Badge`, `Alert`, `FormError`, `Loader`, `Divider`, `Card`, plus shared `buttonVariants.ts` helper). Minimal props, single UI concern, full WCAG/ARIA support. | React, `lucide-react`, design-token classes, peer atoms only when strictly structural (e.g. `Button` -> `Loader`). | `hooks/`, `services/`, `store/`, `schemas/`, `react-router-dom`, domain copy. |
| **Molecules** | `src/components/molecules/` | Small, domain-agnostic or focused functional groups combining atoms and UI behavior (`FormField`, `PasswordInput`, `CheckboxField`, `OTPInput`, `PasswordStrength`, `Modal`, `AuthHeader`, `AuthFooter`, `ButtonLink`, `FeatureCard`, `TestimonialCard`, `GoogleAuthButton`). Local ephemeral UI state only (e.g. password visibility toggle, OTP digit focus). | `atoms/`, `lucide-react`, pure UI helper libs, `Link` only for navigation molecules (`AuthFooter`, `ButtonLink`). | `services/`, `apiClient`, `store/`, business hooks, Zod schema execution. |
| **Organisms** | `src/components/organisms/` | Distinct feature sections with domain context (`LoginForm`, `RegistrationForm`, `OTPVerificationForm`, `ForgotPasswordForm`, `ResetPasswordForm`, `PassportSummaryCard`, `GoogleCallbackStatusCard`, `BrandingSection`, `SplashScreen`, `TryTrialLogoAnimation`). | `molecules/`, `atoms/`, `hooks/`, `schemas/`, `types/`, `react-router-dom` (`Link`). | Direct `services/auth.service.ts` or `apiClient` calls (must go through `hooks/`). |
| **Templates** | `src/components/templates/` | Page-level structural skeletons & responsive grids (`AuthenticationTemplate`, `CenteredStatusTemplate`). Define named layout slots (`branding`, `children`) and viewport spacing. | `ReactNode` slots/props, Tailwind layout classes. | `hooks/`, `services/`, `store/`, hardcoded domain forms or data fetching. |
| **Pages** | `src/pages/` | Route entry points (`LoginPage`, `RegisterPage`, `VerifyEmailPage`, `ForgotPasswordPage`, `ResetPasswordPage`, `GoogleAuthCallbackPage`, `PassportPage`). Wire templates + organisms + page-level hooks/redirects/URL params. | `templates/`, `organisms/`, `hooks/`, `store/`, `react-router-dom`. | Direct JSX duplication of card/form markup that belongs in organisms, raw `apiClient` calls. |

### Supporting Non-Atomic Layers (Preserved Outside `components/`)

Atomic Design governs **UI components**, not application architecture. The following folders remain outside `src/components/`:
- `src/hooks/` — Workflow and side-effect orchestration (`useLoginFlow`, `useRegistrationFlow`, `usePasswordRecovery`)
- `src/services/` — HTTP/Axios transport and backend API client (`api.ts`, `auth.service.ts`)
- `src/store/` — Global Zustand client/session state (`auth.store.ts`)
- `src/schemas/` — Zod validation schemas and pure domain formatting helpers (`auth.schemas.ts`)
- `src/types/` — API & domain TypeScript contracts (`auth.types.ts`)
- `src/styles/` — Centralized CSS design tokens (`tokens.css`)

---

## 3. Pre-Refactor Frontend Audit Findings

Before refactoring, `frontend/src/components/` grouped everything into `common/`, `auth/`, and `splash/`. Inspection identified six architectural issues:

1. **Composite `FormField` misclassified as `common/Input.tsx`:** `Input.tsx` combined `<label>`, required asterisk, `rightLabel` slot, input box container, left/right adornments, `<input>`, `FormError`, and helper text.
2. **Duplicated field chrome in `common/PasswordInput.tsx`:** `PasswordInput` copied the `<label>`, border/focus input container styles, and `<FormError>` from `Input.tsx` instead of composing primitive `Label`, `Input`, and `FormError` atoms.
3. **Molecule-to-Service coupling in `auth/GoogleAuthButton.tsx`:** `GoogleAuthButton` imported `authService` directly and invoked `authService.startGoogleAuth(redirectPath)`, violating UI-layer isolation and making the button non-reusable outside auth service coupling.
4. **Organism-to-Service & schema coupling:** `LoginForm` imported `mapGoogleOAuthErrorMessage` directly from `services/auth.service.ts`; `PasswordStrength` imported `evaluatePasswordStrength` directly from `schemas/auth.schemas.ts` instead of receiving evaluated score/checks props.
5. **Hardcoded organism inside `auth/AuthLayout.tsx`:** `AuthLayout` functioned as a template structurally, but hardcoded `<BrandingSection />` inside the layout rather than accepting a composable `branding` slot.
6. **Page-level inline organisms & duplicated CTA styles:** `PassportPage` and `GoogleAuthCallbackPage` inlined full card/profile/status layouts instead of delegating to focused organisms (`PassportSummaryCard`, `GoogleCallbackStatusCard`); `AuthCard`, `AuthHeader`, `AuthFooter`, and `Modal` were mixed alongside complex forms under `auth/` or `common/`.

---

## 4. Target Directory Structure & Classification Matrix

### Directory Layout

```text
frontend/src/
├── components/
│   ├── atoms/
│   │   ├── Alert.tsx
│   │   ├── Badge.tsx
│   │   ├── Button.tsx
│   │   ├── buttonVariants.ts
│   │   ├── Card.tsx
│   │   ├── Checkbox.tsx
│   │   ├── Divider.tsx
│   │   ├── FormError.tsx
│   │   ├── Input.tsx
│   │   ├── Label.tsx
│   │   ├── Loader.tsx
│   │   └── atoms.test.tsx
│   ├── molecules/
│   │   ├── AuthFooter.tsx
│   │   ├── AuthHeader.tsx
│   │   ├── ButtonLink.tsx
│   │   ├── CheckboxField.tsx
│   │   ├── FeatureCard.tsx
│   │   ├── FormField.tsx
│   │   ├── GoogleAuthButton.tsx
│   │   ├── Modal.tsx
│   │   ├── OTPInput.tsx
│   │   ├── PasswordInput.tsx
│   │   ├── PasswordStrength.tsx
│   │   ├── TestimonialCard.tsx
│   │   └── molecules.test.tsx
│   ├── organisms/
│   │   ├── auth/
│   │   │   ├── ForgotPasswordForm.tsx
│   │   │   ├── GoogleCallbackStatusCard.tsx
│   │   │   ├── LoginForm.tsx
│   │   │   ├── OTPVerificationForm.tsx
│   │   │   ├── RegistrationForm.tsx
│   │   │   └── ResetPasswordForm.tsx
│   │   ├── branding/
│   │   │   └── BrandingSection.tsx
│   │   ├── passport/
│   │   │   └── PassportSummaryCard.tsx
│   │   └── splash/
│   │       ├── SplashScreen.tsx
│   │       └── TryTrialLogoAnimation.tsx
│   └── templates/
│       ├── AuthenticationTemplate.tsx
│       ├── CenteredStatusTemplate.tsx
│       └── templates.test.tsx
├── pages/
│   ├── ForgotPasswordPage.tsx
│   ├── GoogleAuthCallbackPage.tsx
│   ├── LoginPage.tsx
│   ├── PassportPage.tsx
│   ├── RegisterPage.tsx
│   ├── ResetPasswordPage.tsx
│   └── VerifyEmailPage.tsx
├── hooks/
├── schemas/
├── services/
├── store/
├── styles/
└── types/
```

### Legacy-to-Atomic Migration Mapping

| Previous Location | New Atomic Location | Classification & Change Rationale |
| :--- | :--- | :--- |
| `components/common/Button.tsx` | `components/atoms/Button.tsx` | True atom; retains variants/sizes/loading via `Loader` atom. |
| `components/common/FormError.tsx` | `components/atoms/FormError.tsx` | True atom; accessible error `<p role="alert">`. |
| `components/common/Loader.tsx` | `components/atoms/Loader.tsx` | True atom; status spinner. |
| `components/common/Alert.tsx` | `components/atoms/Alert.tsx` | True atom; feedback banner (`error\|success\|warning\|info`). |
| *(New extraction)* | `components/atoms/Label.tsx` | Extracted shared uppercase field `<label>` + required indicator + `rightLabel` slot. |
| `components/common/Input.tsx` | `components/atoms/Input.tsx` + `components/molecules/FormField.tsx` | Split primitive `<input>` box (`Input` atom) from labeled field (`FormField` molecule). |
| `components/common/PasswordInput.tsx` | `components/molecules/PasswordInput.tsx` | Refactored to compose `Label` + `Input` + `FormError` without duplicating input styles. |
| `components/common/Checkbox.tsx` | `components/atoms/Checkbox.tsx` + `components/molecules/CheckboxField.tsx` | Split visual checkbox atom from labeled checkbox field with `FormError`. |
| *(New extraction)* | `components/atoms/Badge.tsx` | Extracted shared crimson/emerald/neutral pill badge. |
| *(New extraction)* | `components/atoms/Divider.tsx` | Extracted horizontal labeled separator used by auth actions. |
| `components/auth/AuthCard.tsx` | `components/atoms/Card.tsx` | Generalized dark glassmorphic surface container (`default\|success` tone). |
| *(New extraction)* | `components/atoms/buttonVariants.ts` + `components/molecules/ButtonLink.tsx` | Extracted shared button classes and router-aware CTA link component. |
| `components/common/Modal.tsx` | `components/molecules/Modal.tsx` | Self-contained dialog overlay with backdrop, `Escape` key handling, title, close icon button, body, and `footer` slot. |
| `components/auth/AuthHeader.tsx` | `components/molecules/AuthHeader.tsx` | Composes `Badge` + display title + subtitle. |
| `components/auth/AuthFooter.tsx` | `components/molecules/AuthFooter.tsx` | Composes trust verification copy + navigation link. |
| `components/auth/FeatureCard.tsx` | `components/molecules/FeatureCard.tsx` | Icon container + feature title + copy. |
| `components/auth/TestimonialCard.tsx` | `components/molecules/TestimonialCard.tsx` | Avatar monogram + verified mark + quote + `Badge` (all testimonial copy passed via props). |
| `components/auth/PasswordStrength.tsx` | `components/molecules/PasswordStrength.tsx` | Pure presentational strength meter accepting evaluated `score`, `label`, `requirements`, and `showRequirements`. |
| `components/auth/OTPInput.tsx` | `components/molecules/OTPInput.tsx` | 6-box segmented OTP molecule composing `Label` and `FormError`. |
| `components/auth/GoogleAuthButton.tsx` | `components/molecules/GoogleAuthButton.tsx` | Decoupled from `authService`; accepts `onStart` callback and composes `Divider` + `Button`. |
| `components/auth/BrandingSection.tsx` | `components/organisms/branding/BrandingSection.tsx` | Marketing & social-proof hero panel composing `Badge`, `FeatureCard`, `TestimonialCard`. |
| `components/auth/*Form.tsx` | `components/organisms/auth/*Form.tsx` | Form workflows wired to `hooks/` instead of `services/`. |
| *(Extracted from pages)* | `components/organisms/passport/PassportSummaryCard.tsx`, `components/organisms/auth/GoogleCallbackStatusCard.tsx` | Extracted multi-block feature cards out of route pages. |
| `components/splash/*` | `components/organisms/splash/*` | Animated splash overlay and TryTrial wordmark animation. |
| `components/auth/AuthLayout.tsx` | `components/templates/AuthenticationTemplate.tsx` | Layout skeleton accepting `branding` slot + `children` main content. |
| *(Extracted from `App.tsx`)* | `components/templates/CenteredStatusTemplate.tsx` | Full-viewport centered shell for session bootstrap states. |

---

## 5. Composition Rules & Developer Guidelines

1. **Adding a new form input:** Always reuse `atoms/Input` inside `molecules/FormField` (or create a specialized molecule that wraps `atoms/Label`, `atoms/Input`, and `atoms/FormError`). Never duplicate input border/focus CSS classes.
2. **Adding an API call or redirect:** Put HTTP calls in `services/`, orchestrate state and error mapping in `hooks/`, and pass callbacks + view data down to `organisms/`. Never import `authService` or `apiClient` in `components/`.
3. **Adding a new page:** Create a route file in `src/pages/`, choose or add a `Template` in `src/components/templates/`, pass feature `Organisms` into its slots, and wire route hooks/effects at the page or organism boundary.
4. **Updating visual styles:** Modify CSS custom properties in `src/styles/tokens.css` rather than scattering raw hex values across components.
