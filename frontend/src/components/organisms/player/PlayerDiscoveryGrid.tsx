import { Compass, RefreshCw, RotateCcw } from 'lucide-react';
import { PLAYER_PAGE_SIZE_OPTIONS } from '../../../schemas/player.schemas';
import type {
  PlayerDiscoveryItem,
  PlayerPaginationMeta,
} from '../../../types/player.types';
import { Alert } from '../../atoms/Alert';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Loader } from '../../atoms/Loader';
import { Pagination } from '../../molecules/Pagination';
import { PlayerDiscoveryCard } from '../../molecules/player/PlayerDiscoveryCard';

export interface PlayerDiscoveryGridProps {
  items: PlayerDiscoveryItem[];
  pagination?: PlayerPaginationMeta;
  isLoading: boolean;
  isFetching: boolean;
  isPlaceholderData: boolean;
  isError: boolean;
  errorMessage?: string | null;
  hasActiveFilters: boolean;
  onRetry: () => void;
  onResetFilters: () => void;
  onPageChange: (page: number) => void;
  onLimitChange: (limit: number) => void;
}

export function PlayerDiscoveryGrid({
  items,
  pagination,
  isLoading,
  isFetching,
  isPlaceholderData,
  isError,
  errorMessage,
  hasActiveFilters,
  onRetry,
  onResetFilters,
  onPageChange,
  onLimitChange,
}: PlayerDiscoveryGridProps) {
  if (isLoading) {
    return (
      <Card className="flex min-h-[260px] items-center justify-center">
        <Loader
          size="lg"
          label="Searching discoverable players..."
          className="text-sm [&_svg]:text-accent-bright"
        />
      </Card>
    );
  }

  if (isError) {
    return (
      <Card className="space-y-4">
        <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
          Unable to Load Players
        </h2>
        <Alert variant="error">
          {errorMessage ??
            'Could not load player discovery results right now.'}
        </Alert>
        <Button
          type="button"
          variant="primary"
          size="md"
          isLoading={isFetching}
          loadingText="Retrying..."
          leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={onRetry}
        >
          Retry
        </Button>
      </Card>
    );
  }

  if (items.length === 0) {
    return (
      <Card className="space-y-4 text-center sm:py-10">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border-accent bg-bg-accent-subtle text-accent-bright">
          <Compass className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            No Discoverable Players Found
          </h2>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-text-secondary">
            {hasActiveFilters
              ? 'No players matched your active search query or filters. Try adjusting or resetting your filters.'
              : 'There are no discoverable football player profiles available yet.'}
          </p>
        </div>
        {hasActiveFilters ? (
          <div>
            <Button
              type="button"
              variant="outline"
              size="md"
              leftIcon={
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              }
              onClick={onResetFilters}
            >
              Reset All Filters
            </Button>
          </div>
        ) : null}
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {isPlaceholderData && isFetching ? (
        <Alert variant="info">
          Showing previous page results while loading updated players...
        </Alert>
      ) : null}

      <div
        className={`grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 ${
          isPlaceholderData ? 'opacity-75 transition-opacity' : ''
        }`}
      >
        {items.map((player) => (
          <PlayerDiscoveryCard key={player.userId} player={player} />
        ))}
      </div>

      {pagination ? (
        <Pagination
          pagination={pagination}
          currentCount={items.length}
          itemLabel="players"
          pageSizeOptions={PLAYER_PAGE_SIZE_OPTIONS}
          pageSizeLabel="Players per page"
          isFetching={isFetching}
          onPageChange={onPageChange}
          onLimitChange={onLimitChange}
        />
      ) : null}
    </div>
  );
}
