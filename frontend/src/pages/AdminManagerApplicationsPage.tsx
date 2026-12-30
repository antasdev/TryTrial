import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Alert } from '../components/atoms/Alert';
import { Button } from '../components/atoms/Button';
import { Card } from '../components/atoms/Card';
import { Input } from '../components/atoms/Input';
import { Label } from '../components/atoms/Label';
import { AdminHeader } from '../components/organisms/admin/AdminHeader';
import { AdminManagerApplicationDetailModal } from '../components/organisms/admin/AdminManagerApplicationDetailModal';
import { AdminManagerApplicationsTable } from '../components/organisms/admin/AdminManagerApplicationsTable';
import { AdminSidebar } from '../components/organisms/admin/AdminSidebar';
import { AdminPageTemplate } from '../components/templates/AdminPageTemplate';
import { useAdminManagerApplicationsList } from '../hooks/useAdminManagerApplications';
import { mapClubErrorMessage } from '../hooks/useClubs';
import { useLoginFlow } from '../hooks/useLoginFlow';
import { useAuthStore } from '../store/auth.store';
import type {
  AdminListManagerApplicationsParams,
  ManagerApplicationStatus,
} from '../types/club.types';

const SELECT_CLASSES =
  'h-[var(--height-input)] w-full rounded-input border border-border-subtle bg-bg-input px-3.5 text-sm text-text-primary transition-colors focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--ring-default)]';

export function AdminManagerApplicationsPage() {
  const currentUser = useAuthStore((state) => state.currentUser);
  const { logout, isLoggingOut } = useLoginFlow();

  const [searchInput, setSearchInput] = useState('');
  const [params, setParams] = useState<AdminListManagerApplicationsParams>({
    page: 1,
    limit: 20,
    sortOrder: 'desc',
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = searchInput.trim();
    const timer = window.setTimeout(() => {
      setParams((prev) => {
        if ((prev.q ?? '') === trimmed) return prev;
        return {
          ...prev,
          page: 1,
          q: trimmed || undefined,
        };
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const listQuery = useAdminManagerApplicationsList(params);
  const items = listQuery.data?.items ?? [];
  const pagination = listQuery.data?.pagination;

  return (
    <AdminPageTemplate
      sectionLabel="Club Governance"
      header={
        <AdminHeader
          currentUser={currentUser}
          isLoggingOut={isLoggingOut}
          onLogout={logout}
        />
      }
      sidebar={<AdminSidebar currentUser={currentUser} />}
    >
      <div className="space-y-5">
        <div className="space-y-1">
          <p className="text-[11px] font-medium text-text-secondary">
            <span className="font-semibold text-accent-bright">
              Admin Panel
            </span>{' '}
            <span aria-hidden="true" className="mx-1 text-text-muted">
              /
            </span>{' '}
            <span>Club Governance</span>
          </p>
          <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight text-text-primary sm:text-4xl">
            Manager Applications
          </h1>
          <p className="text-xs text-text-secondary sm:text-sm">
            Review club manager applications, inspect supporting proof
            documents, and approve or reject requests.
          </p>
        </div>

        <Card className="p-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="space-y-1.5 md:col-span-6">
              <Label htmlFor="admin-apps-search">Search Applicant or Club</Label>
              <Input
                id="admin-apps-search"
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search by applicant email, name, or club..."
                leftAdornment={
                  <Search
                    className="h-4 w-4 text-text-muted"
                    aria-hidden="true"
                  />
                }
              />
            </div>

            <div className="space-y-1.5 md:col-span-3">
              <Label htmlFor="admin-apps-status">Status</Label>
              <select
                id="admin-apps-status"
                value={params.status ?? ''}
                onChange={(event) =>
                  setParams((prev) => ({
                    ...prev,
                    page: 1,
                    status: (event.target.value || undefined) as
                      | ManagerApplicationStatus
                      | undefined,
                  }))
                }
                className={SELECT_CLASSES}
              >
                <option value="">All Statuses</option>
                <option value="PENDING">PENDING</option>
                <option value="APPROVED">APPROVED</option>
                <option value="REJECTED">REJECTED</option>
              </select>
            </div>

            <div className="space-y-1.5 md:col-span-3">
              <Label htmlFor="admin-apps-sort">Order</Label>
              <select
                id="admin-apps-sort"
                value={params.sortOrder ?? 'desc'}
                onChange={(event) =>
                  setParams((prev) => ({
                    ...prev,
                    page: 1,
                    sortOrder: event.target.value as 'asc' | 'desc',
                  }))
                }
                className={SELECT_CLASSES}
              >
                <option value="desc">Newest First</option>
                <option value="asc">Oldest First</option>
              </select>
            </div>
          </div>
        </Card>

        {listQuery.isError ? (
          <Alert variant="error">
            {mapClubErrorMessage(
              listQuery.error,
              'Could not load manager applications.',
            )}
          </Alert>
        ) : (
          <AdminManagerApplicationsTable
            items={items}
            isLoading={listQuery.isLoading}
            onInspect={setSelectedId}
          />
        )}

        {pagination ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border-subtle bg-bg-card px-4 py-3 text-xs text-text-secondary">
            <span>
              Page {pagination.page} of {Math.max(1, pagination.totalPages)} •{' '}
              {pagination.totalItems} applications
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!pagination.hasPreviousPage || listQuery.isFetching}
                onClick={() =>
                  setParams((prev) => ({
                    ...prev,
                    page: Math.max(1, (prev.page ?? 1) - 1),
                  }))
                }
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!pagination.hasNextPage || listQuery.isFetching}
                onClick={() =>
                  setParams((prev) => ({
                    ...prev,
                    page: (prev.page ?? 1) + 1,
                  }))
                }
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}

        <AdminManagerApplicationDetailModal
          applicationId={selectedId}
          onClose={() => setSelectedId(null)}
        />
      </div>
    </AdminPageTemplate>
  );
}
