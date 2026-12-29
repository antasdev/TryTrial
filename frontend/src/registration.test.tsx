import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { registerFormSchema } from './schemas/auth.schemas';
import { authService } from './services/auth.service';
import { useAuthStore } from './store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from './types/auth.types';

describe('TryTrial Registration Validation, Schema & Simplification', () => {
  beforeEach(() => {
    sessionStorage.clear();
    useAuthStore.getState().resetRegistrationFlow();
    useAuthStore.setState({ splashCompleted: true, isAuthenticated: false });
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  describe('registerFormSchema rules', () => {
    const validBase = {
      userName: 'player_123',
      displayName: 'John Doe',
      email: 'player@example.com',
      password: 'Athletic_Pro2026#',
      confirmPassword: 'Athletic_Pro2026#',
      acceptTerms: true,
    };

    it('trims leading/trailing whitespace and normalizes userName while rejecting invalid values', () => {
      expect(
        registerFormSchema.parse({ ...validBase, userName: '   player123' })
          .userName,
      ).toBe('player123');
      expect(
        registerFormSchema.parse({ ...validBase, userName: 'player123   ' })
          .userName,
      ).toBe('player123');
      expect(
        registerFormSchema.parse({ ...validBase, userName: '  Player_123  ' })
          .userName,
      ).toBe('player_123');

      for (const badUsername of [
        '',
        '   ',
        '__%^',
        '____',
        '123456',
        '__123__',
        'player 123',
        'ab',
      ]) {
        const result = registerFormSchema.safeParse({
          ...validBase,
          userName: badUsername,
        });
        expect(result.success).toBe(false);
      }
    });

    it('trims displayName, supports spaces/hyphens/apostrophes/Unicode names, and rejects symbol-only or numeric-only names', () => {
      expect(
        registerFormSchema.parse({ ...validBase, displayName: '   John Doe' })
          .displayName,
      ).toBe('John Doe');
      expect(
        registerFormSchema.parse({ ...validBase, displayName: 'John Doe   ' })
          .displayName,
      ).toBe('John Doe');

      for (const goodDisplayName of [
        'John Doe',
        'Mary-Jane',
        "O'Connor",
        'José García',
        'രാഹുൽ മേനോൻ',
        'राम शर्मा',
      ]) {
        const result = registerFormSchema.safeParse({
          ...validBase,
          displayName: goodDisplayName,
        });
        expect(result.success).toBe(true);
      }

      for (const badDisplayName of ['', '   ', '__%^', '123456', '---', 'A']) {
        const result = registerFormSchema.safeParse({
          ...validBase,
          displayName: badDisplayName,
        });
        expect(result.success).toBe(false);
      }
    });
  });

  it('omits Date of Birth and Phone Number from initial registration and avoids premature errors before interaction', async () => {
    const user = userEvent.setup();
    const registerSpy = vi.spyOn(authService, 'register');

    render(
      <MemoryRouter initialEntries={['/register']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole('heading', { name: /create trytrial account/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/create player account/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/date of birth/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/phone number/i)).not.toBeInTheDocument();
    expect(screen.queryAllByRole('alert')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(screen.getByText(/username is required\./i)).toBeInTheDocument();
      expect(
        screen.getByText(/display name is required\./i),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/please enter a valid email address before we continue\./i),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          /you must agree to the terms of service and privacy policy\./i,
        ),
      ).toBeInTheDocument();
    });
    expect(registerSpy).not.toHaveBeenCalled();
  });

  it('shows inline validation errors on paste and typing for invalid usernames and display names', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/register']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const userNameInput = screen.getByLabelText(/user name/i);
    const displayNameInput = screen.getByLabelText(/display name/i);

    await user.click(userNameInput);
    await user.paste('__%^');
    await user.tab();

    expect(
      await screen.findByText(
        /username may contain only letters, numbers, and underscores\./i,
      ),
    ).toBeInTheDocument();

    await user.clear(userNameInput);
    await user.type(userNameInput, '123456');
    await user.tab();
    expect(
      await screen.findByText(/username must contain at least one letter\./i),
    ).toBeInTheDocument();

    await user.click(displayNameInput);
    await user.paste('__%^');
    await user.tab();

    expect(
      await screen.findByText(/display name must contain at least one letter\./i),
    ).toBeInTheDocument();

    await user.clear(displayNameInput);
    await user.type(displayNameInput, '123456');
    await user.tab();
    expect(
      await screen.findByText(/display name must contain at least one letter\./i),
    ).toBeInTheDocument();
  });

  it('submits trimmed normalized payload when pasting padded values and transitions cleanly to email OTP verification', async () => {
    const user = userEvent.setup();

    const registerSpy = vi.spyOn(authService, 'register').mockResolvedValueOnce({
      userId: 'user-500',
      email: 'john.doe@example.com',
      role: USER_ROLE.USER,
      status: ACCOUNT_STATUS.PENDING_VERIFICATION,
      verificationToken: 'opaque_tok_500',
      verificationTokenExpiresInSeconds: 600,
      otpSent: true,
      otpExpiresInSeconds: 600,
      resendCooldownSeconds: 60,
    });

    vi.spyOn(authService, 'getVerificationStatus').mockResolvedValueOnce({
      status: ACCOUNT_STATUS.PENDING_VERIFICATION,
      isVerified: false,
      emailVerifiedAt: null,
      resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
    });

    const verifySpy = vi.spyOn(authService, 'verifyEmail').mockResolvedValueOnce({
      userId: 'user-500',
      status: ACCOUNT_STATUS.ACTIVE,
      emailVerifiedAt: '2026-12-20T09:00:00.000Z',
    });

    render(
      <MemoryRouter initialEntries={['/register']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const userNameInput = screen.getByLabelText(/user name/i);
    const displayNameInput = screen.getByLabelText(/display name/i);

    await user.click(userNameInput);
    await user.paste('   Player_123   ');

    await user.click(displayNameInput);
    await user.paste("   Mary-Jane O'Connor   ");

    await user.type(
      screen.getByLabelText(/email address/i),
      '  John.Doe@Example.COM ',
    );
    await user.type(screen.getByLabelText(/^password$/i), 'Athletic_Pro2026#');
    await user.type(
      screen.getByLabelText(/^confirm password$/i),
      'Athletic_Pro2026#',
    );
    await user.click(
      screen.getByLabelText(/agree to trytrial terms of service/i),
    );

    await user.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(registerSpy).toHaveBeenCalledTimes(1);
    });

    const submitted = registerSpy.mock.calls[0]?.[0];
    expect(submitted).toEqual({
      email: 'john.doe@example.com',
      password: 'Athletic_Pro2026#',
      userName: 'player_123',
      displayName: "Mary-Jane O'Connor",
    });
    expect(submitted).not.toHaveProperty('confirmPassword');
    expect(submitted).not.toHaveProperty('dateOfBirth');
    expect(submitted).not.toHaveProperty('phoneNumber');

    expect(
      await screen.findByRole('heading', { name: /verify your email/i }),
    ).toBeInTheDocument();

    for (let i = 0; i < 6; i += 1) {
      await user.type(
        screen.getByLabelText(`OTP digit ${i + 1}`),
        String(i + 1),
      );
    }

    await user.click(screen.getByRole('button', { name: /^verify email$/i }));

    await waitFor(() => {
      expect(verifySpy).toHaveBeenCalledWith({
        email: 'john.doe@example.com',
        otp: '123456',
      });
    });

    expect(
      await screen.findByRole('heading', {
        name: /email verified & account active/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('ACCOUNT VERIFIED')).toBeInTheDocument();
    expect(screen.queryByText(/passport verified/i)).not.toBeInTheDocument();
  }, 15_000);
});
