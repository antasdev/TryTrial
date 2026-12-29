import { ADMIN_PAGE_SIZE_OPTIONS } from '../../../schemas/adminUsers.schemas';
import type { AdminPaginationMeta } from '../../../types/adminUsers.types';

export interface AdminPaginationProps {
  pagination: AdminPaginationMeta;
  currentCount: number;
  isFetching?: boolean;
  onPageChange: (nextPage: number) => void;
  onLimitChange: (nextLimit: number) => void;
}

function buildVisiblePages(
  currentPage: number,
  totalPages: number,
): Array<number | 'ellipsis'> {
  if (totalPages <= 0) {
    return [];
  }
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const pages = new Set<number>([1, totalPages, currentPage]);
  if (currentPage - 1 >= 1) pages.add(currentPage - 1);
  if (currentPage + 1 <= totalPages) pages.add(currentPage + 1);

  const sorted = Array.from(pages).sort((a, b) => a - b);
  const result: Array<number | 'ellipsis'> = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const value = sorted[i];
    const previous = sorted[i - 1];
    if (previous !== undefined && value - previous > 1) {
      result.push('ellipsis');
    }
    result.push(value);
  }

  return result;
}

export function AdminPagination({
  pagination,
  currentCount,
  isFetching = false,
  onPageChange,
  onLimitChange,
}: AdminPaginationProps) {
  const { page, limit, totalItems, totalPages, hasNextPage, hasPreviousPage } =
    pagination;

  const startItem = totalItems === 0 || currentCount === 0 ? 0 : (page - 1) * limit + 1;
  const endItem =
    totalItems === 0 || currentCount === 0
      ? 0
      : Math.min(startItem + currentCount - 1, totalItems);
  const visiblePages = buildVisiblePages(page, totalPages);

  return (
    <div className="flex flex-col gap-3 border-t border-border-subtle px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
        <span>
          {totalItems === 0 ? (
            <>
              Showing <strong className="font-semibold text-text-primary">0</strong> of{' '}
              <strong className="font-semibold text-text-primary">0</strong> users
            </>
          ) : (
            <>
              Showing{' '}
              <strong className="font-semibold text-text-primary">
                {startItem}–{endItem}
              </strong>{' '}
              of{' '}
              <strong className="font-semibold text-text-primary">
                {totalItems.toLocaleString()}
              </strong>{' '}
              users
            </>
          )}
        </span>

        <span aria-hidden="true" className="text-border-strong">
          •
        </span>

        <label className="flex items-center gap-2 text-xs text-text-secondary">
          <span>Rows</span>
          <select
            aria-label="Users per page"
            value={limit}
            disabled={isFetching}
            onChange={(event) => onLimitChange(Number(event.target.value))}
            className="rounded-lg border border-border-subtle bg-bg-primary px-2 py-1 text-xs font-medium text-text-primary focus:border-white/30 focus:outline-none disabled:opacity-60"
          >
            {ADMIN_PAGE_SIZE_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-label="Previous"
          disabled={!hasPreviousPage || isFetching}
          onClick={() => onPageChange(page - 1)}
          className="cursor-pointer rounded-full border border-border-subtle bg-bg-primary px-3.5 py-1.5 text-[10px] font-semibold tracking-[0.08em] uppercase text-text-secondary transition-colors hover:border-white/25 hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
        >
          PREV
        </button>

        {visiblePages.map((entry, index) =>
          entry === 'ellipsis' ? (
            <span
              key={`ellipsis-${index}`}
              className="px-1.5 text-xs text-text-muted"
              aria-hidden="true"
            >
              ...
            </span>
          ) : (
            <button
              key={entry}
              type="button"
              aria-label={`Page ${entry}`}
              aria-current={entry === page ? 'page' : undefined}
              disabled={isFetching}
              onClick={() => onPageChange(entry)}
              className={`h-8 min-w-8 cursor-pointer rounded-full border px-2.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                entry === page
                  ? 'border-accent bg-accent text-white shadow-sm'
                  : 'border-border-subtle bg-bg-primary text-text-secondary hover:border-white/25 hover:text-text-primary'
              }`}
            >
              {entry}
            </button>
          ),
        )}

        <button
          type="button"
          aria-label="Next"
          disabled={!hasNextPage || isFetching}
          onClick={() => onPageChange(page + 1)}
          className="cursor-pointer rounded-full border border-border-subtle bg-bg-primary px-3.5 py-1.5 text-[10px] font-semibold tracking-[0.08em] uppercase text-text-secondary transition-colors hover:border-white/25 hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
        >
          NEXT
        </button>
      </div>
    </div>
  );
}
