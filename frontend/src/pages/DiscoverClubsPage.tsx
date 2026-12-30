import { useCallback, useEffect, useState } from 'react';
import { Building2, FilePlus2, RefreshCw, Users } from 'lucide-react';
import { Alert } from '../components/atoms/Alert';
import { Button } from '../components/atoms/Button';
import { Card } from '../components/atoms/Card';
import { Loader } from '../components/atoms/Loader';
import { ButtonLink } from '../components/molecules/ButtonLink';
import { ClubCard } from '../components/organisms/clubs/ClubCard';
import { ClubDiscoveryFilters } from '../components/organisms/clubs/ClubDiscoveryFilters';
import { PlatformFooter } from '../components/organisms/layout/PlatformFooter';
import { AuthenticatedPageTemplate } from '../components/templates/AuthenticatedPageTemplate';
import { mapClubErrorMessage, useDiscoverClubs } from '../hooks/useClubs';
import type {
  ClubSortField,
  ClubSortOrder,
  DiscoverClubsParams,
} from '../types/club.types';
import type { KeralaDistrict } from '../types/player.types';

const DEFAULT_LIMIT = 12;

export function DiscoverClubsPage() {
  const [searchInput, setSearchInput] = useState('');
  const [queryParams, setQueryParams] = useState<DiscoverClubsParams>({
    page: 1,
    limit: DEFAULT_LIMIT,
    sortBy: 'createdAt',
    sortOrder: 'desc',
  });

  useEffect(() => {
    const trimmed = searchInput.trim();
    const timer = window.setTimeout(() => {
      setQueryParams((prev) => {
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

  const clubsQuery = useDiscoverClubs(queryParams);

  const handleDistrictChange = useCallback((district: KeralaDistrict | '') => {
    setQueryParams((prev) => ({
      ...prev,
      page: 1,
      district: district || undefined,
    }));
  }, []);

  const handleSortByChange = useCallback((sortBy: ClubSortField) => {
    setQueryParams((prev) => ({
      ...prev,
      page: 1,
      sortBy,
    }));
  }, []);

  const handleSortOrderChange = useCallback((sortOrder: ClubSortOrder) => {
    setQueryParams((prev) => ({
      ...prev,
      page: 1,
      sortOrder,
    }));
  }, []);

  const handleResetFilters = useCallback(() => {
    setSearchInput('');
    setQueryParams({
      page: 1,
      limit: DEFAULT_LIMIT,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });
  }, []);

  const hasActiveFilters = Boolean(
    searchInput.trim() ||
      queryParams.q ||
      queryParams.district ||
      queryParams.sortBy !== 'createdAt' ||
      queryParams.sortOrder !== 'desc',
  );

  const items = clubsQuery.data?.items ?? [];
  const pagination = clubsQuery.data?.pagination;

  return (
    <AuthenticatedPageTemplate footer={<PlatformFooter />}>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.14em] uppercase text-accent-bright">
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>TryTrial • Kerala Football Clubs</span>
            </p>
            <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight text-text-primary sm:text-4xl">
              Discover Clubs
            </h1>
            <p className="text-sm text-text-secondary">
              Browse active football clubs across Kerala, inspect rosters, and
              submit join requests.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <ButtonLink
              to="/clubs/my"
              variant="outline"
              size="md"
              fullWidth={false}
              leftIcon={<Users className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              My Club Hub
            </ButtonLink>
            <ButtonLink
              to="/clubs/apply"
              variant="primary"
              size="md"
              fullWidth={false}
              leftIcon={<FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Apply as Manager
            </ButtonLink>
          </div>
        </div>

        <ClubDiscoveryFilters
          searchInput={searchInput}
          onSearchChange={setSearchInput}
          district={queryParams.district ?? ''}
          onDistrictChange={handleDistrictChange}
          sortBy={queryParams.sortBy ?? 'createdAt'}
          onSortByChange={handleSortByChange}
          sortOrder={queryParams.sortOrder ?? 'desc'}
          onSortOrderChange={handleSortOrderChange}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={handleResetFilters}
        />

        {clubsQuery.isLoading ? (
          <Card className="flex min-h-[240px] items-center justify-center">
            <Loader
              size="lg"
              label="Loading active clubs..."
              className="text-sm [&_svg]:text-accent-bright"
            />
          </Card>
        ) : clubsQuery.isError ? (
          <Card className="space-y-4">
            <Alert variant="error">
              {mapClubErrorMessage(
                clubsQuery.error,
                'Could not load clubs right now.',
              )}
            </Alert>
            <Button
              type="button"
              variant="primary"
              size="md"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void clubsQuery.refetch()}
            >
              Retry
            </Button>
          </Card>
        ) : items.length === 0 ? (
          <Card className="py-10 text-center">
            <p className="text-sm text-text-secondary">
              No active clubs matched your search criteria.
            </p>
          </Card>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
              {items.map((club) => (
                <ClubCard key={club.id} club={club} />
              ))}
            </div>

            {pagination ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border-subtle bg-bg-card px-4 py-3 text-xs text-text-secondary">
                <span>
                  Page {pagination.page} of {Math.max(1, pagination.totalPages)}{' '}
                  • {pagination.totalItems} active clubs
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!pagination.hasPreviousPage || clubsQuery.isFetching}
                    onClick={() =>
                      setQueryParams((prev) => ({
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
                    disabled={!pagination.hasNextPage || clubsQuery.isFetching}
                    onClick={() =>
                      setQueryParams((prev) => ({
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
          </div>
        )}
      </div>
    </AuthenticatedPageTemplate>
  );
}
