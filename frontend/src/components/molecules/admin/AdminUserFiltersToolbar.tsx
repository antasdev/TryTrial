import { ArrowUpDown, RotateCcw, Search, X } from 'lucide-react';
import { ADMIN_SEARCH_MAX_LENGTH } from '../../../schemas/adminUsers.schemas';
import type {
  AdminSortOrder,
  AdminUserSortField,
} from '../../../types/adminUsers.types';
import {
  ACCOUNT_STATUS,
  USER_ROLE,
  type AccountStatus,
  type UserRole,
} from '../../../types/auth.types';
import { Button } from '../../atoms/Button';
import { Input } from '../../atoms/Input';

export interface AdminUserFiltersToolbarProps {
  searchInput: string;
  onSearchChange: (value: string) => void;
  role: UserRole | '';
  onRoleChange: (role: UserRole | '') => void;
  status: AccountStatus | '';
  onStatusChange: (status: AccountStatus | '') => void;
  sortBy: AdminUserSortField;
  onSortByChange: (sortBy: AdminUserSortField) => void;
  sortOrder: AdminSortOrder;
  onToggleSortOrder: () => void;
  onSortOrderChange: (sortOrder: AdminSortOrder) => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
}

const STATUS_FILTER_OPTIONS: ReadonlyArray<{
  value: AccountStatus | '';
  label: string;
}> = [
  { value: '', label: 'ALL' },
  { value: ACCOUNT_STATUS.ACTIVE, label: 'ACTIVE' },
  { value: ACCOUNT_STATUS.INACTIVE, label: 'INACTIVE' },
  { value: ACCOUNT_STATUS.BLOCKED, label: 'BLOCKED' },
  { value: ACCOUNT_STATUS.PENDING_VERIFICATION, label: 'PENDING_VERIFICATION' },
];

const PILL_SELECT_CLASSES =
  'min-h-[var(--height-input)] rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs font-semibold tracking-[0.04em] text-text-primary transition-colors hover:border-white/25 focus:border-white/35 focus:outline-none focus:ring-1 focus:ring-white/10';

export function AdminUserFiltersToolbar({
  searchInput,
  onSearchChange,
  role,
  onRoleChange,
  status,
  onStatusChange,
  sortBy,
  onSortByChange,
  sortOrder,
  onToggleSortOrder,
  onSortOrderChange,
  hasActiveFilters,
  onResetFilters,
}: AdminUserFiltersToolbarProps) {
  return (
    <div className="rounded-card border border-border-subtle bg-bg-card/95 p-3.5 shadow-card sm:p-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <div className="min-w-0 flex-1">
          <Input
            id="admin-users-search"
            aria-label="Search Users"
            type="search"
            value={searchInput}
            maxLength={ADMIN_SEARCH_MAX_LENGTH}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search by name, @username, or email..."
            containerClassName="rounded-xl bg-bg-primary/80"
            leftAdornment={
              <Search className="h-4 w-4 text-text-muted" aria-hidden="true" />
            }
            rightAdornment={
              searchInput.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="cursor-pointer rounded p-1 text-text-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent-bright"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null
            }
          />
        </div>

        <div
          role="group"
          aria-label="Status filter"
          className="flex flex-wrap items-center gap-1 rounded-2xl border border-border-subtle bg-bg-primary/90 p-1 xl:rounded-full"
        >
          <span className="px-2.5 text-[10px] font-semibold tracking-[0.12em] uppercase text-text-muted">
            STATUS:
          </span>
          {STATUS_FILTER_OPTIONS.map((option) => {
            const isSelected = status === option.value;
            return (
              <button
                key={option.label}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onStatusChange(option.value)}
                className={`cursor-pointer rounded-full px-3 py-1.5 text-[10px] font-bold tracking-[0.08em] uppercase transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 ${
                  isSelected
                    ? 'bg-accent text-white shadow-sm'
                    : 'text-text-secondary hover:bg-white/[0.04] hover:text-text-primary'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <div className="shrink-0">
          <select
            id="admin-users-role-filter"
            aria-label="Role filter"
            value={role}
            onChange={(event) =>
              onRoleChange(event.target.value as UserRole | '')
            }
            className={`w-full xl:w-44 ${PILL_SELECT_CLASSES}`}
          >
            <option value="">ROLE: ALL ROLES</option>
            <option value={USER_ROLE.USER}>ROLE: USER</option>
            <option value={USER_ROLE.ADMIN}>ROLE: ADMIN</option>
          </select>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle/80 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold tracking-[0.12em] uppercase text-text-muted">
            SORT:
          </span>

          <select
            id="admin-users-sort-by"
            aria-label="Sort field"
            value={sortBy}
            onChange={(event) =>
              onSortByChange(event.target.value as AdminUserSortField)
            }
            className="rounded-lg border border-border-subtle bg-bg-primary px-2.5 py-1.5 text-xs font-medium text-text-primary focus:border-white/30 focus:outline-none"
          >
            <option value="createdAt">Joined date</option>
            <option value="status">Account status</option>
            <option value="role">Role</option>
          </select>

          <select
            id="admin-users-sort-order"
            aria-label="Sort direction"
            value={sortOrder}
            onChange={(event) =>
              onSortOrderChange(event.target.value as AdminSortOrder)
            }
            className="rounded-lg border border-border-subtle bg-bg-primary px-2.5 py-1.5 text-xs font-semibold uppercase text-text-primary focus:border-white/30 focus:outline-none"
          >
            <option value="desc">DESC</option>
            <option value="asc">ASC</option>
          </select>

          <button
            type="button"
            onClick={onToggleSortOrder}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-primary px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:border-white/25 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60"
          >
            <ArrowUpDown
              className="h-3.5 w-3.5 text-accent-bright"
              aria-hidden="true"
            />
            <span>
              {sortOrder === 'desc'
                ? 'Descending (Newest / Z–A)'
                : 'Ascending (Oldest / A–Z)'}
            </span>
          </button>
        </div>

        {hasActiveFilters ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            fullWidth={false}
            onClick={onResetFilters}
            leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Reset Filters
          </Button>
        ) : null}
      </div>
    </div>
  );
}
