import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { queryClient } from '../lib/queryClient';
import {
  configureApiAuthHandlers,
  readCookieValue,
  resetApiRefreshState,
} from '../services/api';
import { authService } from '../services/auth.service';
import {
  ACCOUNT_STATUS,
  USER_ROLE,
  type AccountStatus,
  type ActiveClubMembershipSummary,
  type CurrentUserResult,
  type LoginResult,
  type LoginUser,
  type RegisterUserResult,
  type VerificationStatusResult,
  type VerifyEmailResult,
} from '../types/auth.types';
import type {
  AccountErasureSession,
  AccountErasureStatusResult,
  CancelAccountErasureResult,
  OwnUserProfile,
  RequestAccountErasureResult,
} from '../types/profile.types';

export interface AuthSessionUser {
  id: string;
  email: string;
  role: LoginUser['role'];
  status: AccountStatus;
  userName: string;
  displayName: string;
  emailVerifiedAt: string | null;
  profileImageUrl: string | null;
  location: string | null;
  showOnlineStatus: boolean;
  hasPlayerProfile: boolean;
  activeClubMembership: ActiveClubMembershipSummary | null;
}

interface PersistedRegistrationState {
  pendingUserId: string | null;
  pendingEmail: string | null;
  accountStatus: AccountStatus | null;
  verificationToken: string | null;
  verificationTokenConsumed: boolean;
  otpSentOnRegister: boolean;
  otpExpiresAtMs: number | null;
  resendAvailableAtMs: number | null;
  emailVerifiedAt: string | null;
}

interface AuthStoreState extends PersistedRegistrationState {
  splashCompleted: boolean;
  // In-memory session state only (never written to web storage)
  accessToken: string | null;
  accessTokenExpiresAtMs: number | null;
  currentUser: AuthSessionUser | null;
  isAuthenticated: boolean;
  isRestoringSession: boolean;
  sessionInitialized: boolean;
  erasureSession: AccountErasureSession | null;
  accountDeactivatedNotice: boolean;
  verifyError: string | null;
  verifyInfo: string | null;
  markSplashCompleted: () => void;
  setVerifyError: (message: string | null) => void;
  setVerifyInfo: (message: string | null) => void;
  setPendingRegistration: (result: RegisterUserResult) => void;
  setPendingRecoveryEmail: (email: string) => void;
  claimVerificationToken: () => string | null;
  applyVerificationStatus: (result: VerificationStatusResult) => void;
  markVerificationTokenConsumed: () => void;
  updateResendTimers: (
    otpExpiresInSeconds: number,
    resendCooldownSeconds: number,
  ) => void;
  setResendCooldownUntil: (resendAvailableAtMs: number) => void;
  markEmailVerified: (result: VerifyEmailResult) => void;
  resetRegistrationFlow: () => void;
  setAuthenticatedSession: (result: LoginResult) => void;
  setAccessToken: (accessToken: string, expiresInSeconds: number) => void;
  setCurrentUserProfile: (profile: CurrentUserResult) => void;
  syncCurrentUserSummary: (profile: OwnUserProfile) => void;
  clearAuthSession: () => void;
  markAccountDeactivated: () => void;
  clearAccountDeactivatedNotice: () => void;
  setErasureSessionFromRequest: (result: RequestAccountErasureResult) => void;
  setErasureSessionFromLoginError: (details: {
    erasureRequestedAt: string;
    erasureScheduledAt: string;
    erasureActionToken?: string | null;
  }) => void;
  applyErasureStatusResult: (result: AccountErasureStatusResult) => void;
  applyErasureCancelResult: (result: CancelAccountErasureResult) => void;
  invalidateErasureToken: () => void;
  clearErasureSession: () => void;
  restoreSession: () => Promise<boolean>;
}

const initialPersistedState: PersistedRegistrationState = {
  pendingUserId: null,
  pendingEmail: null,
  accountStatus: null,
  verificationToken: null,
  verificationTokenConsumed: false,
  otpSentOnRegister: true,
  otpExpiresAtMs: null,
  resendAvailableAtMs: null,
  emailVerifiedAt: null,
};

function mapLoginUserToSessionUser(user: LoginUser): AuthSessionUser {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    status: user.status,
    userName: user.userName,
    displayName: user.displayName,
    emailVerifiedAt: null,
    profileImageUrl: null,
    location: null,
    showOnlineStatus: true,
    hasPlayerProfile: user.hasPlayerProfile,
    activeClubMembership: user.activeClubMembership,
  };
}

function mapCurrentUserToSessionUser(user: CurrentUserResult): AuthSessionUser {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    status: user.status,
    userName: user.profile?.userName ?? '',
    displayName: user.profile?.displayName ?? user.email,
    emailVerifiedAt: user.emailVerifiedAt,
    profileImageUrl: user.profile?.profileImageUrl ?? null,
    location: user.profile?.location ?? null,
    showOnlineStatus: user.profile?.showOnlineStatus ?? true,
    hasPlayerProfile: user.hasPlayerProfile,
    activeClubMembership: user.activeClubMembership,
  };
}

// Single-flight promise prevents StrictMode double-mount from triggering
// duplicate refresh requests (which would trigger backend reuse detection).
let restoreInFlightPromise: Promise<boolean> | null = null;

export function resetAuthSessionBootstrap(): void {
  restoreInFlightPromise = null;
  resetApiRefreshState();
}

export const useAuthStore = create<AuthStoreState>()(
  persist(
    (set, get) => ({
      ...initialPersistedState,
      splashCompleted: false,
      accessToken: null,
      accessTokenExpiresAtMs: null,
      currentUser: null,
      isAuthenticated: false,
      isRestoringSession: false,
      sessionInitialized: false,
      erasureSession: null,
      accountDeactivatedNotice: false,
      verifyError: null,
      verifyInfo: null,

      markSplashCompleted: () => set({ splashCompleted: true }),

      setVerifyError: (message) => set({ verifyError: message }),

      setVerifyInfo: (message) => set({ verifyInfo: message }),

      setPendingRegistration: (result) => {
        const now = Date.now();
        set({
          pendingUserId: result.userId,
          pendingEmail: result.email,
          accountStatus: result.status,
          verificationToken: result.verificationToken,
          verificationTokenConsumed: false,
          otpSentOnRegister: result.otpSent,
          otpExpiresAtMs: now + result.otpExpiresInSeconds * 1000,
          resendAvailableAtMs:
            result.resendCooldownSeconds > 0
              ? now + result.resendCooldownSeconds * 1000
              : null,
          emailVerifiedAt: null,
          verifyError: null,
          verifyInfo: null,
        });
      },

      setPendingRecoveryEmail: (email) =>
        set({
          pendingUserId: null,
          pendingEmail: email.trim().toLowerCase(),
          accountStatus: ACCOUNT_STATUS.PENDING_VERIFICATION,
          verificationToken: null,
          verificationTokenConsumed: true,
          otpSentOnRegister: false,
          otpExpiresAtMs: null,
          resendAvailableAtMs: null,
          emailVerifiedAt: null,
          verifyError: null,
          verifyInfo: null,
        }),

      claimVerificationToken: () => {
        const { verificationToken, verificationTokenConsumed } = get();
        if (!verificationToken || verificationTokenConsumed) {
          return null;
        }
        set({ verificationTokenConsumed: true, verificationToken: null });
        return verificationToken;
      },

      applyVerificationStatus: (result) =>
        set({
          accountStatus: result.status,
          verificationToken: null,
          verificationTokenConsumed: true,
          emailVerifiedAt: result.emailVerifiedAt,
          resendAvailableAtMs: result.resendAvailableAt
            ? new Date(result.resendAvailableAt).getTime()
            : null,
        }),

      markVerificationTokenConsumed: () =>
        set({
          verificationToken: null,
          verificationTokenConsumed: true,
        }),

      updateResendTimers: (otpExpiresInSeconds, resendCooldownSeconds) => {
        const now = Date.now();
        set({
          otpSentOnRegister: true,
          otpExpiresAtMs: now + otpExpiresInSeconds * 1000,
          resendAvailableAtMs:
            resendCooldownSeconds > 0
              ? now + resendCooldownSeconds * 1000
              : null,
        });
      },

      setResendCooldownUntil: (resendAvailableAtMs) =>
        set({ resendAvailableAtMs }),

      markEmailVerified: (result) =>
        set({
          pendingUserId: result.userId,
          accountStatus: result.status,
          emailVerifiedAt: result.emailVerifiedAt,
          verificationToken: null,
          verificationTokenConsumed: true,
          resendAvailableAtMs: null,
          verifyError: null,
        }),

      resetRegistrationFlow: () =>
        set({
          ...initialPersistedState,
          verifyError: null,
          verifyInfo: null,
        }),

      setAuthenticatedSession: (result) => {
        // Clear any prior user's cached server queries when starting a new login session.
        queryClient.clear();
        set({
          accessToken: result.accessToken,
          accessTokenExpiresAtMs: Date.now() + result.expiresInSeconds * 1000,
          currentUser: mapLoginUserToSessionUser(result.user),
          isAuthenticated: true,
          isRestoringSession: false,
          sessionInitialized: true,
          erasureSession: null,
          accountDeactivatedNotice: false,
        });
      },

      setAccessToken: (accessToken, expiresInSeconds) =>
        set({
          accessToken,
          accessTokenExpiresAtMs: Date.now() + expiresInSeconds * 1000,
        }),

      setCurrentUserProfile: (profile) => {
        const previousUserId = get().currentUser?.id;
        // Preserve cache on normal session restoration/refresh; clear only on account switch.
        if (previousUserId && previousUserId !== profile.id) {
          queryClient.clear();
        }
        set({
          currentUser: mapCurrentUserToSessionUser(profile),
          isAuthenticated: true,
          sessionInitialized: true,
        });
      },

      syncCurrentUserSummary: (profile) => {
        const currentUser = get().currentUser;
        if (!currentUser || currentUser.id !== profile.id) {
          return;
        }
        set({
          currentUser: {
            ...currentUser,
            userName: profile.userName,
            displayName: profile.displayName,
            profileImageUrl: profile.profileImage,
            location: profile.location,
            showOnlineStatus: profile.showOnlineStatus,
          },
        });
      },

      clearAuthSession: () => {
        resetApiRefreshState();
        queryClient.clear();
        set({
          accessToken: null,
          accessTokenExpiresAtMs: null,
          currentUser: null,
          isAuthenticated: false,
          isRestoringSession: false,
          sessionInitialized: true,
        });
      },

      markAccountDeactivated: () =>
        set({
          accountDeactivatedNotice: true,
        }),

      clearAccountDeactivatedNotice: () =>
        set({
          accountDeactivatedNotice: false,
        }),

      setErasureSessionFromRequest: (result) =>
        set({
          erasureSession: {
            erasureActionToken: result.erasureActionToken,
            erasureRequestedAt: result.erasureRequestedAt,
            erasureScheduledAt: result.erasureScheduledAt,
            erasureStatus: result.erasureStatus,
            erasureCancelledAt: null,
            erasureCompletedAt: null,
            accountStatus: result.status,
          },
        }),

      setErasureSessionFromLoginError: (details) =>
        set({
          erasureSession: {
            erasureActionToken:
              typeof details.erasureActionToken === 'string' &&
              details.erasureActionToken.trim().length > 0
                ? details.erasureActionToken.trim()
                : null,
            erasureRequestedAt: details.erasureRequestedAt,
            erasureScheduledAt: details.erasureScheduledAt,
            erasureStatus: 'PENDING',
            erasureCancelledAt: null,
            erasureCompletedAt: null,
            accountStatus: ACCOUNT_STATUS.INACTIVE,
          },
        }),

      applyErasureStatusResult: (result) =>
        set((state) => ({
          erasureSession: {
            erasureActionToken: state.erasureSession?.erasureActionToken ?? null,
            erasureRequestedAt: result.erasureRequestedAt,
            erasureScheduledAt: result.erasureScheduledAt,
            erasureStatus: result.erasureStatus,
            erasureCancelledAt: result.erasureCancelledAt,
            erasureCompletedAt: result.erasureCompletedAt,
            accountStatus: state.erasureSession?.accountStatus ?? null,
          },
        })),

      applyErasureCancelResult: (result) =>
        set((state) => ({
          erasureSession: {
            // Single-use token is consumed by the backend on cancellation
            erasureActionToken: null,
            erasureRequestedAt: state.erasureSession?.erasureRequestedAt ?? null,
            erasureScheduledAt: null,
            erasureStatus: result.erasureStatus,
            erasureCancelledAt: result.erasureCancelledAt,
            erasureCompletedAt: null,
            accountStatus: result.accountStatus,
          },
        })),

      invalidateErasureToken: () =>
        set((state) => ({
          erasureSession: state.erasureSession
            ? {
                ...state.erasureSession,
                erasureActionToken: null,
              }
            : null,
        })),

      clearErasureSession: () => set({ erasureSession: null }),

      restoreSession: async () => {
        if (get().isAuthenticated && get().accessToken) {
          set({ sessionInitialized: true, isRestoringSession: false });
          return true;
        }

        if (restoreInFlightPromise) {
          return restoreInFlightPromise;
        }

        // Only attempt silent refresh when the backend XSRF-TOKEN cookie is present
        if (!readCookieValue('XSRF-TOKEN')) {
          set({
            isRestoringSession: false,
            sessionInitialized: true,
          });
          return false;
        }

        set({ isRestoringSession: true });

        restoreInFlightPromise = (async () => {
          try {
            const refreshed = await authService.refresh();
            if (
              typeof refreshed?.accessToken !== 'string' ||
              refreshed.accessToken.length === 0 ||
              typeof refreshed.expiresInSeconds !== 'number' ||
              !Number.isFinite(refreshed.expiresInSeconds)
            ) {
              throw new Error('Malformed refresh response payload.');
            }
            get().setAccessToken(
              refreshed.accessToken,
              refreshed.expiresInSeconds,
            );
            const me = await authService.getCurrentUser();
            if (
              typeof me?.id !== 'string' ||
              me.id.length === 0 ||
              typeof me?.email !== 'string' ||
              me.email.length === 0 ||
              (me?.role !== USER_ROLE.USER && me?.role !== USER_ROLE.ADMIN)
            ) {
              throw new Error('Malformed current user payload.');
            }
            get().setCurrentUserProfile(me);
            set({ isRestoringSession: false, sessionInitialized: true });
            return true;
          } catch {
            get().clearAuthSession();
            return false;
          } finally {
            restoreInFlightPromise = null;
          }
        })();

        return restoreInFlightPromise;
      },
    }),
    {
      name: 'trytrial-auth-flow',
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state): PersistedRegistrationState => ({
        pendingUserId: state.pendingUserId,
        pendingEmail: state.pendingEmail,
        accountStatus: state.accountStatus,
        verificationToken: state.verificationToken,
        verificationTokenConsumed: state.verificationTokenConsumed,
        otpSentOnRegister: state.otpSentOnRegister,
        otpExpiresAtMs: state.otpExpiresAtMs,
        resendAvailableAtMs: state.resendAvailableAtMs,
        emailVerifiedAt: state.emailVerifiedAt,
      }),
      merge: (persistedState, currentState) => {
        if (typeof persistedState !== 'object' || persistedState === null) {
          return currentState;
        }
        const safe = persistedState as Partial<PersistedRegistrationState>;
        // Strictly hydrate registration flow keys only; never trust persisted role, token, or auth flags.
        return {
          ...currentState,
          pendingUserId:
            typeof safe.pendingUserId === 'string' || safe.pendingUserId === null
              ? safe.pendingUserId
              : currentState.pendingUserId,
          pendingEmail:
            typeof safe.pendingEmail === 'string' || safe.pendingEmail === null
              ? safe.pendingEmail
              : currentState.pendingEmail,
          accountStatus:
            typeof safe.accountStatus === 'string' || safe.accountStatus === null
              ? safe.accountStatus
              : currentState.accountStatus,
          verificationToken:
            typeof safe.verificationToken === 'string' ||
            safe.verificationToken === null
              ? safe.verificationToken
              : currentState.verificationToken,
          verificationTokenConsumed:
            typeof safe.verificationTokenConsumed === 'boolean'
              ? safe.verificationTokenConsumed
              : currentState.verificationTokenConsumed,
          otpSentOnRegister:
            typeof safe.otpSentOnRegister === 'boolean'
              ? safe.otpSentOnRegister
              : currentState.otpSentOnRegister,
          otpExpiresAtMs:
            typeof safe.otpExpiresAtMs === 'number' || safe.otpExpiresAtMs === null
              ? safe.otpExpiresAtMs
              : currentState.otpExpiresAtMs,
          resendAvailableAtMs:
            typeof safe.resendAvailableAtMs === 'number' ||
            safe.resendAvailableAtMs === null
              ? safe.resendAvailableAtMs
              : currentState.resendAvailableAtMs,
          emailVerifiedAt:
            typeof safe.emailVerifiedAt === 'string' ||
            safe.emailVerifiedAt === null
              ? safe.emailVerifiedAt
              : currentState.emailVerifiedAt,
        };
      },
    },
  ),
);

configureApiAuthHandlers({
  getAccessToken: () => useAuthStore.getState().accessToken,
  refreshAccessToken: async () => {
    const result = await authService.refresh();
    useAuthStore
      .getState()
      .setAccessToken(result.accessToken, result.expiresInSeconds);
    return result.accessToken;
  },
  onAuthFailure: () => {
    useAuthStore.getState().clearAuthSession();
  },
});
