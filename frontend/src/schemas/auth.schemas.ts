import { z } from 'zod';
import type { ApiValidationIssue } from '../types/auth.types';

export const PASSWORD_RULES = {
  minLength: 8,
  maxLength: 128,
} as const;

export const strongPasswordSchema = z
  .string()
  .min(
    PASSWORD_RULES.minLength,
    `Password must be at least ${PASSWORD_RULES.minLength} characters long.`,
  )
  .max(
    PASSWORD_RULES.maxLength,
    `Password must not exceed ${PASSWORD_RULES.maxLength} characters.`,
  )
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter.')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter.')
  .regex(/[0-9]/, 'Password must contain at least one number.')
  .regex(
    /[^A-Za-z0-9]/,
    'Password must contain at least one special character.',
  );

export const userNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Username is required.')
  .min(3, 'Username must be at least 3 characters long.')
  .max(50, 'Username must not exceed 50 characters.')
  .regex(
    /^[a-z0-9_]+$/,
    'Username may contain only letters, numbers, and underscores.',
  )
  .regex(/[a-z]/, 'Username must contain at least one letter.');

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Display name is required.')
  .min(2, 'Display name must be at least 2 characters long.')
  .max(100, 'Display name must not exceed 100 characters.')
  .regex(/\p{L}/u, 'Display name must contain at least one letter.')
  .regex(
    /^[\p{L}\p{M}\s.'’-]+$/u,
    'Display name may contain only letters, spaces, hyphens, apostrophes, and periods.',
  );

export const registerFormSchema = z
  .object({
    userName: userNameSchema,
    displayName: displayNameSchema,
    email: z
      .string()
      .trim()
      .toLowerCase()
      .min(1, 'Please enter a valid email address before we continue.')
      .email('Please enter a valid email address before we continue.')
      .max(255, 'Email must not exceed 255 characters.'),
    password: strongPasswordSchema,
    confirmPassword: z
      .string()
      .min(1, 'Please confirm your password.'),
    acceptTerms: z.boolean().refine((val) => val === true, {
      message: 'You must agree to the Terms of Service and Privacy Policy.',
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export type RegisterFormValues = z.infer<typeof registerFormSchema>;

export const verifyOtpFormSchema = z.object({
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit numeric verification code.'),
});

export type VerifyOtpFormValues = z.infer<typeof verifyOtpFormSchema>;

export const loginFormSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'Email is required.')
    .email('Must be a valid email address.')
    .max(255, 'Email must not exceed 255 characters.'),
  password: z
    .string()
    .min(1, 'Password is required.')
    .max(128, 'Password must not exceed 128 characters.'),
});

export type LoginFormValues = z.infer<typeof loginFormSchema>;

export const forgotPasswordFormSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'Email is required.')
    .email('Must be a valid email address.')
    .max(255, 'Email must not exceed 255 characters.'),
});

export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordFormSchema>;

export const resetPasswordFormSchema = z
  .object({
    newPassword: strongPasswordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your new password.'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export type ResetPasswordFormValues = z.infer<typeof resetPasswordFormSchema>;

export interface PasswordStrengthEvaluation {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  checks: {
    minLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
  };
}

export function evaluatePasswordStrength(
  password: string,
): PasswordStrengthEvaluation {
  const checks = {
    minLength: password.length >= PASSWORD_RULES.minLength,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
  };

  if (password.length === 0) {
    return { score: 0, label: 'ENTER PASSWORD', checks };
  }

  const passedCount = [
    checks.minLength,
    checks.hasUpper && checks.hasLower,
    checks.hasNumber,
    checks.hasSpecial,
  ].filter(Boolean).length;

  const score = Math.min(4, Math.max(1, passedCount)) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, string> = {
    1: 'WEAK (1/4)',
    2: 'FAIR (2/4)',
    3: 'GOOD (3/4)',
    4: 'STRONG (4/4)',
  };

  return {
    score,
    label: labels[score],
    checks,
  };
}

export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) return trimmed;

  const localPart = trimmed.slice(0, atIndex);
  const domainPart = trimmed.slice(atIndex);

  if (localPart.length <= 2) {
    return `${localPart[0] ?? ''}*${domainPart}`;
  }
  if (localPart.length <= 4) {
    return `${localPart.slice(0, 2)}${'*'.repeat(localPart.length - 2)}${domainPart}`;
  }
  return `${localPart.slice(0, 2)}${'*'.repeat(Math.min(5, localPart.length - 3))}${localPart.slice(-1)}${domainPart}`;
}

export function extractValidationDetails(
  details: unknown,
): ApiValidationIssue[] {
  if (!Array.isArray(details)) return [];
  return details.filter(
    (item): item is ApiValidationIssue =>
      typeof item === 'object' &&
      item !== null &&
      'field' in item &&
      'message' in item &&
      typeof item.field === 'string' &&
      typeof item.message === 'string',
  );
}

const PUBLIC_AUTH_REDIRECT_EXCLUSIONS = new Set([
  '/login',
  '/register',
  '/verify-email',
  '/forgot-password',
  '/reset-password',
  '/account-erasure',
  '/auth/google/callback',
]);

function parseSafeRelativeFromLocation(locationState: unknown): {
  pathname: string;
  destination: string;
} | null {
  if (typeof locationState !== 'object' || locationState === null) {
    return null;
  }

  const from = (locationState as { from?: unknown }).from;
  if (typeof from !== 'object' || from === null) {
    return null;
  }

  const record = from as {
    pathname?: unknown;
    search?: unknown;
    hash?: unknown;
  };

  if (typeof record.pathname !== 'string') {
    return null;
  }

  const rawPathname = record.pathname.trim();
  if (
    !rawPathname.startsWith('/') ||
    rawPathname.startsWith('//') ||
    rawPathname.includes('\\') ||
    /[\r\n\0]/.test(rawPathname)
  ) {
    return null;
  }

  const rawSearch =
    typeof record.search === 'string' &&
    record.search.startsWith('?') &&
    !/[\r\n\0]/.test(record.search)
      ? record.search
      : '';

  const rawHash =
    typeof record.hash === 'string' &&
    record.hash.startsWith('#') &&
    !/[\r\n\0]/.test(record.hash)
      ? record.hash
      : '';

  try {
    const dummyOrigin = 'https://trytrial.local';
    const parsed = new URL(`${rawPathname}${rawSearch}${rawHash}`, dummyOrigin);
    if (
      parsed.origin !== dummyOrigin ||
      !parsed.pathname.startsWith('/') ||
      parsed.pathname.startsWith('//')
    ) {
      return null;
    }

    return {
      pathname: parsed.pathname,
      destination: `${parsed.pathname}${parsed.search}${parsed.hash}`,
    };
  } catch {
    return null;
  }
}

function normalizeRoutePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed.length > 0 ? trimmed : '/';
}

export function resolveSafeAdminDestination(locationState: unknown): string {
  const parsed = parseSafeRelativeFromLocation(locationState);
  if (!parsed) {
    return '/admin';
  }

  const normalizedPath = normalizeRoutePath(parsed.pathname);
  const isApprovedAdminPath =
    normalizedPath === '/admin' || normalizedPath.startsWith('/admin/');

  if (!isApprovedAdminPath || normalizedPath === '/admin/login') {
    return '/admin';
  }

  return parsed.destination;
}

export function resolveSafePostLoginDestination(
  locationState: unknown,
): string {
  const parsed = parseSafeRelativeFromLocation(locationState);
  if (!parsed) {
    return '/passport';
  }

  const normalizedPath = normalizeRoutePath(parsed.pathname);
  if (PUBLIC_AUTH_REDIRECT_EXCLUSIONS.has(normalizedPath)) {
    return '/passport';
  }

  return parsed.destination;
}

export function isSafeInternalRedirectPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.startsWith('/') &&
    !path.startsWith('//') &&
    !path.includes('\\') &&
    !/[\r\n\0]/.test(path)
  );
}
