import '@testing-library/jest-dom/vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { createQueryClient } from './lib/queryClient';
import { ApiServiceError } from './services/api';
import { authService } from './services/auth.service';
import { playerService } from './services/player.service';
import { useAuthStore } from './store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from './types/auth.types';

function createTestQueryClient() {
  const client = createQueryClient();
  client.setDefaultOptions({
    queries: { staleTime: 60_000, retry: false, gcTime: 0 },
    mutations: { retry: false },
  });
  return client;
}

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location-probe">{loc.pathname}</div>;
}

describe('TryTrial Forgot Password Flow', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    useAuthStore.getState().clearAuthSession();
    useAuthStore.setState({
      splashCompleted: true,
      sessionInitialized: true,
      isRestoringSession: false,
      isAuthenticated: false,
    });
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('navigates from Login Forgot password link to /forgot-password', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>,
    );

    const forgotLink = screen.getByRole('link', { name: /forgot password\?/i });
    expect(forgotLink).toHaveAttribute('href', '/forgot-password');

    await user.click(forgotLink);

    expect(screen.getByTestId('location-probe')).toHaveTextContent(
      '/forgot-password',
    );
    expect(
      screen.getByRole('heading', { name: /forgot password/i }),
    ).toBeInTheDocument();
  });

  it('validates empty and invalid emails without calling forgotPassword API', async () => {
    const user = userEvent.setup();
    const forgotSpy = vi.spyOn(authService, 'forgotPassword');

    render(
      <MemoryRouter initialEntries={['/forgot-password']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: /send reset link/i }));

    await waitFor(() => {
      expect(screen.getByText(/email is required\./i)).toBeInTheDocument();
    });
    expect(forgotSpy).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/email address/i), 'invalid-email');
    await user.click(screen.getByRole('button', { name: /send reset link/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/must be a valid email address\./i),
      ).toBeInTheDocument();
    });
    expect(forgotSpy).not.toHaveBeenCalled();
  });

  it('shows loading/disabled state, prevents duplicate submit, and renders exact generic response', async () => {
    const user = userEvent.setup();
    let resolveRequest!: (value: { requested: boolean; message: string }) => void;

    const forgotSpy = vi
      .spyOn(authService, 'forgotPassword')
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveRequest = resolve;
          }),
      );

    render(
      <MemoryRouter initialEntries={['/forgot-password']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const emailInput = screen.getByLabelText(/email address/i);
    await user.type(emailInput, '  Rahul@Example.COM ');

    const submitBtn = screen.getByRole('button', { name: /send reset link/i });
    await user.click(submitBtn);
    await user.click(submitBtn);

    expect(forgotSpy).toHaveBeenCalledTimes(1);
    expect(forgotSpy).toHaveBeenCalledWith({ email: 'rahul@example.com' });
    expect(emailInput).toBeDisabled();
    expect(screen.getByRole('button', { name: /sending reset link/i })).toBeDisabled();

    resolveRequest({
      requested: true,
      message:
        'If an account with that email exists, password reset instructions have been sent.',
    });

    expect(
      await screen.findByText(
        /if an account with that email exists, password reset instructions have been sent\./i,
      ),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('link', { name: /back to sign in/i }),
    ).toHaveAttribute('href', '/login');
  });

  it('displays cooldown error with retryAfterSeconds and handles network errors', async () => {
    const user = userEvent.setup();
    const forgotSpy = vi
      .spyOn(authService, 'forgotPassword')
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 429,
          code: 'PASSWORD_RESET_COOLDOWN',
          message: 'Please wait before requesting another password reset email.',
          details: { retryAfterSeconds: 45 },
          isNetworkError: false,
        }),
      )
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: null,
          code: 'NETWORK_ERROR',
          message: 'Unable to reach the TryTrial server.',
          isNetworkError: true,
        }),
      );

    render(
      <MemoryRouter initialEntries={['/forgot-password']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    await user.type(
      screen.getByLabelText(/email address/i),
      'rahul@example.com',
    );
    await user.click(screen.getByRole('button', { name: /send reset link/i }));

    expect(
      await screen.findByText(/try again in about 45s\./i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /send reset link/i }));
    expect(
      await screen.findByText(/unable to reach the trytrial server\./i),
    ).toBeInTheDocument();
    expect(forgotSpy).toHaveBeenCalledTimes(2);
  });

  it('redirects already authenticated users away from /forgot-password to /passport', () => {
    useAuthStore.getState().setAuthenticatedSession({
      accessToken: 'active-token',
      expiresInSeconds: 900,
      user: {
        id: 'user-1',
        email: 'rahul@example.com',
        role: USER_ROLE.USER,
        status: ACCOUNT_STATUS.ACTIVE,
        userName: 'rahul_kerala',
        displayName: 'Rahul Menon',
        hasPlayerProfile: false,
        activeClubMembership: null,
      },
    });

    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter initialEntries={['/forgot-password']}>
          <AppRoutes />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId('location-probe')).toHaveTextContent('/passport');
  });
});
