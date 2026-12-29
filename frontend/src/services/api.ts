import axios, {
  AxiosError,
  AxiosHeaders,
  type InternalAxiosRequestConfig,
} from 'axios';
import type { ApiErrorEnvelope, NormalizedApiError } from '../types/auth.types';

const DEFAULT_API_BASE_URL = '/api/v1';

export const apiBaseUrl =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
  DEFAULT_API_BASE_URL;

export const apiClient = axios.create({
  baseURL: apiBaseUrl,
  timeout: 15_000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

interface ApiAuthHandlers {
  getAccessToken: () => string | null;
  refreshAccessToken: () => Promise<string | null>;
  onAuthFailure: () => void;
}

let authHandlers: ApiAuthHandlers | null = null;
let refreshInFlightPromise: Promise<string | null> | null = null;

export function configureApiAuthHandlers(handlers: ApiAuthHandlers): void {
  authHandlers = handlers;
}

export function resetApiRefreshState(): void {
  refreshInFlightPromise = null;
}

export function readCookieValue(cookieName: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) {
    return null;
  }

  const encodedName = `${encodeURIComponent(cookieName)}=`;
  const cookies = document.cookie.split(';');
  for (const cookie of cookies) {
    const trimmed = cookie.trim();
    if (trimmed.startsWith(encodedName)) {
      const rawValue = trimmed.slice(encodedName.length);
      try {
        return decodeURIComponent(rawValue);
      } catch {
        return rawValue;
      }
    }
  }
  return null;
}

const PUBLIC_AUTH_PATHS = [
  '/auth/register',
  '/auth/verify-email',
  '/auth/resend-otp',
  '/auth/verification-status',
  '/auth/login',
  '/auth/refresh',
  '/auth/logout',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/users/me/erasure-request/status',
  '/users/me/erasure-request/cancel',
];

function isPublicAuthRequest(url?: string): boolean {
  if (!url) return false;
  return PUBLIC_AUTH_PATHS.some((path) => url.includes(path));
}

function shouldAttachCsrfHeader(url?: string): boolean {
  if (!url) return false;
  return url.includes('/auth/refresh') || url.includes('/auth/logout');
}

apiClient.interceptors.request.use((config) => {
  const headers = AxiosHeaders.from(config.headers);

  if (!isPublicAuthRequest(config.url)) {
    const token = authHandlers?.getAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  if (shouldAttachCsrfHeader(config.url)) {
    const csrfToken = readCookieValue('XSRF-TOKEN');
    if (csrfToken) {
      headers.set('X-CSRF-Token', csrfToken);
    }
  }

  config.headers = headers;
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (!axios.isAxiosError(error)) {
      return Promise.reject(error);
    }

    const originalConfig = error.config as RetryableRequestConfig | undefined;
    const status = error.response?.status;

    if (
      status !== 401 ||
      !originalConfig ||
      originalConfig._retry ||
      isPublicAuthRequest(originalConfig.url) ||
      !authHandlers
    ) {
      return Promise.reject(error);
    }

    originalConfig._retry = true;

    try {
      if (!refreshInFlightPromise) {
        refreshInFlightPromise = authHandlers
          .refreshAccessToken()
          .finally(() => {
            refreshInFlightPromise = null;
          });
      }

      const newAccessToken = await refreshInFlightPromise;
      if (!newAccessToken) {
        authHandlers.onAuthFailure();
        return Promise.reject(error);
      }

      const nextHeaders = AxiosHeaders.from(originalConfig.headers);
      nextHeaders.set('Authorization', `Bearer ${newAccessToken}`);
      originalConfig.headers = nextHeaders;

      return apiClient.request(originalConfig);
    } catch (refreshError: unknown) {
      authHandlers.onAuthFailure();
      return Promise.reject(refreshError);
    }
  },
);

export class ApiServiceError extends Error implements NormalizedApiError {
  public readonly statusCode: number | null;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly isNetworkError: boolean;

  constructor(params: NormalizedApiError) {
    super(params.message);
    this.name = 'ApiServiceError';
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.details = params.details;
    this.isNetworkError = params.isNetworkError;
  }
}

function isApiErrorEnvelope(payload: unknown): payload is ApiErrorEnvelope {
  if (typeof payload !== 'object' || payload === null) return false;
  if (!('success' in payload) || payload.success !== false) return false;
  if (
    !('error' in payload) ||
    typeof payload.error !== 'object' ||
    payload.error === null
  ) {
    return false;
  }
  const err = payload.error as Record<string, unknown>;
  return typeof err.code === 'string' && typeof err.message === 'string';
}

export function normalizeApiError(error: unknown): ApiServiceError {
  if (error instanceof ApiServiceError) {
    return error;
  }

  if (axios.isAxiosError(error)) {
    const axiosError = error as AxiosError<unknown>;
    const response = axiosError.response;

    if (!response) {
      return new ApiServiceError({
        statusCode: null,
        code: 'NETWORK_ERROR',
        message:
          'Unable to reach the TryTrial server. Check your connection and ensure the backend is running.',
        isNetworkError: true,
      });
    }

    const payload = response.data;
    if (isApiErrorEnvelope(payload)) {
      return new ApiServiceError({
        statusCode: response.status,
        code: payload.error.code,
        message: payload.error.message,
        details: payload.error.details,
        isNetworkError: false,
      });
    }

    return new ApiServiceError({
      statusCode: response.status,
      code: response.status >= 500 ? 'SERVER_ERROR' : 'HTTP_ERROR',
      message:
        response.status >= 500
          ? 'A server error occurred. Please try again in a moment.'
          : 'Request could not be completed. Please review your details and retry.',
      isNetworkError: false,
    });
  }

  return new ApiServiceError({
    statusCode: null,
    code: 'UNKNOWN_ERROR',
    message:
      error instanceof Error ? error.message : 'An unexpected error occurred.',
    isNetworkError: false,
  });
}
