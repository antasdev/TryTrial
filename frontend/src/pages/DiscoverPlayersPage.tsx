import { useCallback, useEffect, useState } from 'react';
import { Compass, User } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { ButtonLink } from '../components/molecules/ButtonLink';
import { PlatformFooter } from '../components/organisms/layout/PlatformFooter';
import { PlayerDiscoveryFilters } from '../components/organisms/player/PlayerDiscoveryFilters';
import { PlayerDiscoveryGrid } from '../components/organisms/player/PlayerDiscoveryGrid';
import { AuthenticatedPageTemplate } from '../components/templates/AuthenticatedPageTemplate';
import { useDiscoverClubs } from '../hooks/useClubs';
import {
  DEFAULT_DISCOVER_PLAYERS_PARAMS,
  useDiscoverPlayersQuery,
} from '../hooks/usePlayerDiscovery';
import {
  mapPlayerErrorMessage,
  usePositionsCatalogQuery,
  useSkillsCatalogQuery,
} from '../hooks/usePlayerProfile';
import {
  PLAYER_DEFAULT_PAGE,
  validateDiscoveryExperienceFilter,
} from '../schemas/player.schemas';
import type {
  DiscoverPlayersParams,
  KeralaDistrict,
} from '../types/player.types';

const SEARCH_DEBOUNCE_MS = 300;

export function DiscoverPlayersPage() {
  const [searchParams] = useSearchParams();
  const initialClubId = searchParams.get('clubId')?.trim() || undefined;
  const [searchInput, setSearchInput] = useState('');
  const [minExperienceInput, setMinExperienceInput] = useState('');
  const [maxExperienceInput, setMaxExperienceInput] = useState('');
  const [queryParams, setQueryParams] = useState<DiscoverPlayersParams>({
    ...DEFAULT_DISCOVER_PLAYERS_PARAMS,
    clubId: initialClubId,
  });

  const positionsQuery = usePositionsCatalogQuery();
  const skillsQuery = useSkillsCatalogQuery();
  const clubsQuery = useDiscoverClubs({
    page: 1,
    limit: 50,
    sortBy: 'name',
    sortOrder: 'asc',
  });

  const experienceValidation = validateDiscoveryExperienceFilter(
    minExperienceInput,
    maxExperienceInput,
  );

  useEffect(() => {
    const trimmed = searchInput.trim();
    const timer = window.setTimeout(() => {
      setQueryParams((prev) => {
        if ((prev.q ?? '') === trimmed) {
          return prev;
        }
        return {
          ...prev,
          page: PLAYER_DEFAULT_PAGE,
          q: trimmed || undefined,
        };
      });
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const syncExperienceQuery = useCallback(
    (nextMinInput: string, nextMaxInput: string) => {
      const validation = validateDiscoveryExperienceFilter(
        nextMinInput,
        nextMaxInput,
      );
      if (validation.error) {
        return;
      }
      setQueryParams((prev) => {
        if (
          prev.minExperience === validation.minExperience &&
          prev.maxExperience === validation.maxExperience
        ) {
          return prev;
        }
        return {
          ...prev,
          page: PLAYER_DEFAULT_PAGE,
          minExperience: validation.minExperience,
          maxExperience: validation.maxExperience,
        };
      });
    },
    [],
  );

  const handleMinExperienceChange = useCallback(
    (value: string) => {
      setMinExperienceInput(value);
      syncExperienceQuery(value, maxExperienceInput);
    },
    [maxExperienceInput, syncExperienceQuery],
  );

  const handleMaxExperienceChange = useCallback(
    (value: string) => {
      setMaxExperienceInput(value);
      syncExperienceQuery(minExperienceInput, value);
    },
    [minExperienceInput, syncExperienceQuery],
  );

  const discoveryQuery = useDiscoverPlayersQuery(
    queryParams,
    experienceValidation.error === null,
  );

  const handleDistrictChange = useCallback((district: KeralaDistrict | '') => {
    setQueryParams((prev) => ({
      ...prev,
      page: PLAYER_DEFAULT_PAGE,
      district: district || undefined,
    }));
  }, []);

  const handleClubIdChange = useCallback((clubId: string) => {
    setQueryParams((prev) => ({
      ...prev,
      page: PLAYER_DEFAULT_PAGE,
      clubId: clubId.trim() || undefined,
    }));
  }, []);

  const handleTogglePosition = useCallback((positionId: string) => {
    setQueryParams((prev) => {
      const current = prev.positions ?? [];
      const exists = current.includes(positionId);
      const next = exists
        ? current.filter((id) => id !== positionId)
        : [...current, positionId];

      return {
        ...prev,
        page: PLAYER_DEFAULT_PAGE,
        positions: next.length > 0 ? next : undefined,
      };
    });
  }, []);

  const handleToggleSkill = useCallback((skillId: string) => {
    setQueryParams((prev) => {
      const current = prev.skills ?? [];
      const exists = current.includes(skillId);
      const next = exists
        ? current.filter((id) => id !== skillId)
        : [...current, skillId];

      return {
        ...prev,
        page: PLAYER_DEFAULT_PAGE,
        skills: next.length > 0 ? next : undefined,
      };
    });
  }, []);

  const handlePageChange = useCallback((page: number) => {
    setQueryParams((prev) => ({
      ...prev,
      page,
    }));
  }, []);

  const handleLimitChange = useCallback((limit: number) => {
    setQueryParams((prev) => ({
      ...prev,
      page: PLAYER_DEFAULT_PAGE,
      limit,
    }));
  }, []);

  const handleResetFilters = useCallback(() => {
    setSearchInput('');
    setMinExperienceInput('');
    setMaxExperienceInput('');
    setQueryParams((prev) => ({
      page: PLAYER_DEFAULT_PAGE,
      limit: prev.limit,
    }));
  }, []);

  const hasActiveFilters = Boolean(
    searchInput.trim() ||
      queryParams.q ||
      queryParams.district ||
      queryParams.clubId ||
      minExperienceInput.trim() ||
      maxExperienceInput.trim() ||
      (queryParams.positions && queryParams.positions.length > 0) ||
      (queryParams.skills && queryParams.skills.length > 0),
  );

  return (
    <AuthenticatedPageTemplate footer={<PlatformFooter />}>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.14em] uppercase text-accent-bright">
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>TryTrial • Kerala Football Network</span>
            </p>
            <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight text-text-primary sm:text-4xl">
              Discover Players
            </h1>
            <p className="text-sm text-text-secondary">
              Search discoverable football players across Kerala by name,
              district, experience, playing positions, and skills.
            </p>
          </div>

          <ButtonLink
            to="/players/profile"
            variant="outline"
            size="md"
            fullWidth={false}
            leftIcon={<User className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            My Football Profile
          </ButtonLink>
        </div>

        <PlayerDiscoveryFilters
          searchInput={searchInput}
          onSearchChange={setSearchInput}
          district={queryParams.district ?? ''}
          onDistrictChange={handleDistrictChange}
          clubId={queryParams.clubId ?? ''}
          onClubIdChange={handleClubIdChange}
          clubsOptions={clubsQuery.data?.items ?? []}
          minExperienceInput={minExperienceInput}
          onMinExperienceChange={handleMinExperienceChange}
          maxExperienceInput={maxExperienceInput}
          onMaxExperienceChange={handleMaxExperienceChange}
          experienceError={experienceValidation.error}
          selectedPositionIds={queryParams.positions ?? []}
          onTogglePosition={handleTogglePosition}
          selectedSkillIds={queryParams.skills ?? []}
          onToggleSkill={handleToggleSkill}
          positionsCatalog={positionsQuery.data ?? []}
          skillsCatalog={skillsQuery.data ?? []}
          isLoadingCatalogs={
            positionsQuery.isLoading || skillsQuery.isLoading
          }
          hasActiveFilters={hasActiveFilters}
          onResetFilters={handleResetFilters}
        />

        <PlayerDiscoveryGrid
          items={discoveryQuery.data?.items ?? []}
          pagination={discoveryQuery.data?.pagination}
          isLoading={discoveryQuery.isLoading}
          isFetching={discoveryQuery.isFetching}
          isPlaceholderData={discoveryQuery.isPlaceholderData}
          isError={discoveryQuery.isError}
          errorMessage={
            discoveryQuery.isError
              ? mapPlayerErrorMessage(
                  discoveryQuery.error,
                  'Could not load player discovery results right now.',
                )
              : null
          }
          hasActiveFilters={hasActiveFilters}
          onRetry={() => void discoveryQuery.refetch()}
          onResetFilters={handleResetFilters}
          onPageChange={handlePageChange}
          onLimitChange={handleLimitChange}
        />
      </div>
    </AuthenticatedPageTemplate>
  );
}
