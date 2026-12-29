import { QueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { ApiServiceError } from '../services/api';

const DEFAULT_STALE_TIME_MS = 60_000;
const DEFAULT_GC_TIME_MS = 5 * 60_000;
const MAX_TRANSIENT_QUERY_RETRIES = 2;

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_TRANSIENT_QUERY_RETRIES) {
    return false;
  }

  if (error instanceof ApiServiceError) {
    if (error.statusCode !== null) {
      return error.statusCode >= 500;
    }

    return error.isNetworkError;
  }

  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === undefined) {
      return true;
    }

    return status >= 500;
  }

  return false;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_TIME_MS,
        gcTime: DEFAULT_GC_TIME_MS,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        retry: shouldRetryQuery,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

export const queryClient = createQueryClient();
