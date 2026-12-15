import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  configureApiAuthHandlers,
  readCookieValue,
  resetApiRefreshState,
} from '../services/api';
import { authService } from '../services/auth.service';
import {
  ACCOUNT_STATUS,
  type AccountStatus,
  type CurrentUserResult,
  type LoginResult,
  type LoginUser,
  type RegisterUserResult,
  type VerificationStatusResult,
  type VerifyEmailResult,
} from '../types/auth.types';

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
  activeClubMembership: null;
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
  clearAuthSession: () => void;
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

      setAuthenticatedSession: (result) =>
        set({
          accessToken: result.accessToken,
          accessTokenExpiresAtMs: Date.now() + result.expiresInSeconds * 1000,
          currentUser: mapLoginUserToSessionUser(result.user),
          isAuthenticated: true,
          isRestoringSession: false,
          sessionInitialized: true,
        }),

      setAccessToken: (accessToken, expiresInSeconds) =>
        set({
          accessToken,
          accessTokenExpiresAtMs: Date.now() + expiresInSeconds * 1000,
        }),

      setCurrentUserProfile: (profile) =>
        set({
          currentUser: mapCurrentUserToSessionUser(profile),
          isAuthenticated: true,
          sessionInitialized: true,
        }),

      clearAuthSession: () => {
        resetApiRefreshState();
        set({
          accessToken: null,
          accessTokenExpiresAtMs: null,
          currentUser: null,
          isAuthenticated: false,
          isRestoringSession: false,
          sessionInitialized: true,
        });
      },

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
            get().setAccessToken(
              refreshed.accessToken,
              refreshed.expiresInSeconds,
            );
            const me = await authService.getCurrentUser();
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
