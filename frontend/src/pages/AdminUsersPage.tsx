import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from '../components/atoms/Alert';
import { Badge } from '../components/atoms/Badge';
import { Button } from '../components/atoms/Button';
import { Card } from '../components/atoms/Card';
import { Loader } from '../components/atoms/Loader';
import { AdminPagination } from '../components/molecules/admin/AdminPagination';
import { AdminUserFiltersToolbar } from '../components/molecules/admin/AdminUserFiltersToolbar';
import { AdminHeader } from '../components/organisms/admin/AdminHeader';
import { AdminSidebar } from '../components/organisms/admin/AdminSidebar';
import { AdminUsersTable } from '../components/organisms/admin/AdminUsersTable';
import { ReactivateUserDialog } from '../components/organisms/admin/ReactivateUserDialog';
import { SuspendUserDialog } from '../components/organisms/admin/SuspendUserDialog';
import { AdminPageTemplate } from '../components/templates/AdminPageTemplate';
import {
  DEFAULT_ADMIN_LIST_PARAMS,
  mapAdminUsersErrorMessage,
  useAdminUsersListQuery,
  useReactivateAdminUserMutation,
  useSuspendAdminUserMutation,
} from '../hooks/useAdminUsers';
import { useLoginFlow } from '../hooks/useLoginFlow';
import { ADMIN_DEFAULT_PAGE } from '../schemas/adminUsers.schemas';
import { useAuthStore } from '../store/auth.store';
import type {
  AdminListUsersParams,
  AdminSortOrder,
  AdminUserSortField,
  AdminUserSummaryItem,
} from '../types/adminUsers.types';
import type { AccountStatus, UserRole } from '../types/auth.types';

const SEARCH_DEBOUNCE_MS = 300;

export function AdminUsersPage() {
  const currentUser = useAuthStore((state) => state.currentUser);
  const { logout, isLoggingOut } = useLoginFlow();

  const [searchInput, setSearchInput] = useState('');
  const [listParams, setListParams] = useState<AdminListUsersParams>(
    DEFAULT_ADMIN_LIST_PARAMS,
  );

  const [suspendTarget, setSuspendTarget] =
    useState<AdminUserSummaryItem | null>(null);
  const [suspendError, setSuspendError] = useState<string | null>(null);

  const [reactivateTarget, setReactivateTarget] =
    useState<AdminUserSummaryItem | null>(null);
  const [reactivateError, setReactivateError] = useState<string | null>(null);

  const [actionSuccessMessage, setActionSuccessMessage] = useState<
    string | null
  >(null);

  const suspendInFlightRef = useRef(false);
  const reactivateInFlightRef = useRef(false);

  useEffect(() => {
    const normalizedSearch = searchInput.trim();
    const timer = window.setTimeout(() => {
      setListParams((prev) => {
        if ((prev.q ?? '') === normalizedSearch) {
          return prev;
        }
        return {
          ...prev,
          page: ADMIN_DEFAULT_PAGE,
          q: normalizedSearch,
        };
      });
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const usersQuery = useAdminUsersListQuery(listParams);
  const suspendMutation = useSuspendAdminUserMutation();
  const reactivateMutation = useReactivateAdminUserMutation();

  const handleLogout = useCallback(async () => {
    await logout('/admin/login');
  }, [logout]);

  const handleRoleChange = useCallback((role: UserRole | '') => {
    setListParams((prev) => ({
      ...prev,
      page: ADMIN_DEFAULT_PAGE,
      role,
    }));
  }, []);

  const handleStatusChange = useCallback((status: AccountStatus | '') => {
    setListParams((prev) => ({
      ...prev,
      page: ADMIN_DEFAULT_PAGE,
      status,
    }));
  }, []);

  const handleSortByChange = useCallback((sortBy: AdminUserSortField) => {
    setListParams((prev) => ({
      ...prev,
      page: ADMIN_DEFAULT_PAGE,
      sortBy,
    }));
  }, []);

  const handleSortOrderChange = useCallback((sortOrder: AdminSortOrder) => {
    setListParams((prev) => ({
      ...prev,
      page: ADMIN_DEFAULT_PAGE,
      sortOrder,
    }));
  }, []);

  const handleToggleSortOrder = useCallback(() => {
    setListParams((prev) => ({
      ...prev,
      page: ADMIN_DEFAULT_PAGE,
      sortOrder: prev.sortOrder === 'desc' ? 'asc' : 'desc',
    }));
  }, []);

  const handlePageChange = useCallback((nextPage: number) => {
    setListParams((prev) => ({
      ...prev,
      page: Math.max(1, nextPage),
    }));
  }, []);

  const handleLimitChange = useCallback((nextLimit: number) => {
    setListParams((prev) => ({
      ...prev,
      page: ADMIN_DEFAULT_PAGE,
      limit: nextLimit,
    }));
  }, []);

  const handleResetFilters = useCallback(() => {
    setSearchInput('');
    setListParams(DEFAULT_ADMIN_LIST_PARAMS);
  }, []);

  const hasActiveFilters =
    searchInput.trim().length > 0 ||
    Boolean(listParams.role) ||
    Boolean(listParams.status) ||
    listParams.sortBy !== DEFAULT_ADMIN_LIST_PARAMS.sortBy ||
    listParams.sortOrder !== DEFAULT_ADMIN_LIST_PARAMS.sortOrder;

  const handleOpenSuspend = useCallback((user: AdminUserSummaryItem) => {
    setActionSuccessMessage(null);
    setSuspendError(null);
    setSuspendTarget(user);
  }, []);

  const handleConfirmSuspend = useCallback(
    async (userId: string, reason?: string) => {
      if (suspendInFlightRef.current || suspendMutation.isPending) return;
      suspendInFlightRef.current = true;
      setSuspendError(null);

      try {
        await suspendMutation.mutateAsync({ userId, reason });
        const targetEmail = suspendTarget?.email;
        setSuspendTarget(null);
        setActionSuccessMessage(
          targetEmail
            ? `User ${targetEmail} has been suspended.`
            : 'User account has been suspended.',
        );
      } catch (error: unknown) {
        setSuspendError(
          mapAdminUsersErrorMessage(
            error,
            'Unable to suspend this user right now. Please try again.',
          ),
        );
      } finally {
        suspendInFlightRef.current = false;
      }
    },
    [suspendMutation, suspendTarget],
  );

  const handleOpenReactivate = useCallback((user: AdminUserSummaryItem) => {
    setActionSuccessMessage(null);
    setReactivateError(null);
    setReactivateTarget(user);
  }, []);

  const handleConfirmReactivate = useCallback(
    async (userId: string) => {
      if (reactivateInFlightRef.current || reactivateMutation.isPending) return;
      reactivateInFlightRef.current = true;
      setReactivateError(null);

      try {
        await reactivateMutation.mutateAsync(userId);
        const targetEmail = reactivateTarget?.email;
        setReactivateTarget(null);
        setActionSuccessMessage(
          targetEmail
            ? `User ${targetEmail} has been reactivated.`
            : 'User account has been reactivated.',
        );
      } catch (error: unknown) {
        setReactivateError(
          mapAdminUsersErrorMessage(
            error,
            'Unable to reactivate this user right now. Please try again.',
          ),
        );
      } finally {
        reactivateInFlightRef.current = false;
      }
    },
    [reactivateMutation, reactivateTarget],
  );

  const data = usersQuery.data;
  const listErrorMessage = usersQuery.isError
    ? mapAdminUsersErrorMessage(
        usersQuery.error,
        'Unable to load users right now.',
      )
    : null;

  return (
    <>
      <AdminPageTemplate
        sectionLabel="Access Control & Accounts"
        header={
          <AdminHeader
            currentUser={currentUser}
            isLoggingOut={isLoggingOut}
            onLogout={handleLogout}
          />
        }
        sidebar={<AdminSidebar currentUser={currentUser} />}
      >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <p className="text-[11px] font-medium text-text-secondary">
              <span className="font-semibold text-accent-bright">
                Admin Panel
              </span>{' '}
              <span aria-hidden="true" className="mx-1 text-text-muted">
                /
              </span>{' '}
              <span>Access Control &amp; Accounts</span>
            </p>

            <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight text-text-primary sm:text-4xl">
              User Management
            </h1>

            <p className="max-w-2xl text-xs leading-relaxed text-text-secondary sm:text-sm">
              Inspect registered accounts, filter by role or status, and suspend
              or reactivate eligible USER accounts.
            </p>

            {data ? (
              <div className="pt-1">
                <Badge tone="neutral" showDot>
                  {data.pagination.totalItems.toLocaleString()} TOTAL REGISTERED
                </Badge>
              </div>
            ) : null}
          </div>

          {usersQuery.isFetching && !usersQuery.isPending ? (
            <div className="pb-1">
              <Loader size="sm" label="Refreshing users..." />
            </div>
          ) : null}
        </div>

        <AdminUserFiltersToolbar
          searchInput={searchInput}
          onSearchChange={setSearchInput}
          role={listParams.role ?? ''}
          onRoleChange={handleRoleChange}
          status={listParams.status ?? ''}
          onStatusChange={handleStatusChange}
          sortBy={listParams.sortBy}
          onSortByChange={handleSortByChange}
          sortOrder={listParams.sortOrder}
          onToggleSortOrder={handleToggleSortOrder}
          onSortOrderChange={handleSortOrderChange}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={handleResetFilters}
        />

        {actionSuccessMessage ? (
          <Alert id="admin-users-action-success" variant="success">
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <span>{actionSuccessMessage}</span>
              <button
                type="button"
                onClick={() => setActionSuccessMessage(null)}
                className="cursor-pointer text-xs font-semibold underline hover:no-underline"
              >
                Dismiss
              </button>
            </div>
          </Alert>
        ) : null}

        {listErrorMessage ? (
          <Alert id="admin-users-list-error" variant="error">
            <div className="flex w-full flex-wrap items-center justify-between gap-3">
              <span>{listErrorMessage}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                fullWidth={false}
                onClick={() => void usersQuery.refetch()}
              >
                Retry
              </Button>
            </div>
          </Alert>
        ) : null}

        {usersQuery.isPending && !data ? (
          <Card className="flex min-h-[260px] items-center justify-center p-8">
            <Loader size="lg" label="Loading users..." />
          </Card>
        ) : data && data.items.length === 0 ? (
          <Card className="p-10 text-center">
            <p className="text-base font-semibold text-text-primary">
              No users found.
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              {hasActiveFilters
                ? 'No accounts match the active search or filter criteria.'
                : 'No registered accounts were returned.'}
            </p>
            {hasActiveFilters ? (
              <div className="mt-4 flex justify-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  fullWidth={false}
                  onClick={handleResetFilters}
                >
                  Clear Filters
                </Button>
              </div>
            ) : null}
          </Card>
        ) : data ? (
          <div className="overflow-hidden rounded-card border border-border-subtle bg-bg-card/95 shadow-card">
            <AdminUsersTable
              users={data.items}
              currentAdminId={currentUser?.id}
              onRequestSuspend={handleOpenSuspend}
              onRequestReactivate={handleOpenReactivate}
            />

            <AdminPagination
              pagination={data.pagination}
              currentCount={data.items.length}
              isFetching={usersQuery.isFetching}
              onPageChange={handlePageChange}
              onLimitChange={handleLimitChange}
            />
          </div>
        ) : null}
      </div>
      </AdminPageTemplate>

      <SuspendUserDialog
        user={suspendTarget}
        isSubmitting={suspendMutation.isPending}
        errorMessage={suspendError}
        onClose={() => {
          setSuspendError(null);
          setSuspendTarget(null);
        }}
        onConfirm={handleConfirmSuspend}
      />

      <ReactivateUserDialog
        user={reactivateTarget}
        isSubmitting={reactivateMutation.isPending}
        errorMessage={reactivateError}
        onClose={() => {
          setReactivateError(null);
          setReactivateTarget(null);
        }}
        onConfirm={handleConfirmReactivate}
      />
    </>
  );
}
