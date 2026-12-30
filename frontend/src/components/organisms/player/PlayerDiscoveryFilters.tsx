import { Check, Filter, RotateCcw, Search, X } from 'lucide-react';
import { PLAYER_SEARCH_MAX_LENGTH } from '../../../schemas/player.schemas';
import {
  KERALA_DISTRICTS,
  type KeralaDistrict,
  type PositionCatalogItem,
  type SkillCatalogItem,
} from '../../../types/player.types';
import { Button } from '../../atoms/Button';
import { FormError } from '../../atoms/FormError';
import { Input } from '../../atoms/Input';
import { Label } from '../../atoms/Label';
import { Loader } from '../../atoms/Loader';

export interface PlayerDiscoveryFiltersProps {
  searchInput: string;
  onSearchChange: (value: string) => void;
  district: KeralaDistrict | '';
  onDistrictChange: (district: KeralaDistrict | '') => void;
  clubId?: string;
  onClubIdChange?: (clubId: string) => void;
  clubsOptions?: Array<{ id: string; name: string; district: KeralaDistrict }>;
  minExperienceInput: string;
  onMinExperienceChange: (value: string) => void;
  maxExperienceInput: string;
  onMaxExperienceChange: (value: string) => void;
  experienceError: string | null;
  selectedPositionIds: string[];
  onTogglePosition: (positionId: string) => void;
  selectedSkillIds: string[];
  onToggleSkill: (skillId: string) => void;
  positionsCatalog: PositionCatalogItem[];
  skillsCatalog: SkillCatalogItem[];
  isLoadingCatalogs: boolean;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
}

const SELECT_CLASSES =
  'h-[var(--height-input)] w-full rounded-input border border-border-subtle bg-bg-input px-3.5 text-sm text-text-primary transition-colors focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--ring-default)]';

export function PlayerDiscoveryFilters({
  searchInput,
  onSearchChange,
  district,
  onDistrictChange,
  clubId = '',
  onClubIdChange,
  clubsOptions = [],
  minExperienceInput,
  onMinExperienceChange,
  maxExperienceInput,
  onMaxExperienceChange,
  experienceError,
  selectedPositionIds,
  onTogglePosition,
  selectedSkillIds,
  onToggleSkill,
  positionsCatalog,
  skillsCatalog,
  isLoadingCatalogs,
  hasActiveFilters,
  onResetFilters,
}: PlayerDiscoveryFiltersProps) {
  return (
    <section
      aria-label="Player discovery filters"
      className="space-y-4 rounded-card border border-border-subtle bg-bg-card/95 p-4 shadow-card sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Filter
            className="h-4 w-4 text-accent-bright"
            aria-hidden="true"
          />
          <h2 className="font-display text-lg font-extrabold uppercase tracking-wide text-text-primary">
            Search &amp; Filter Players
          </h2>
        </div>

        {hasActiveFilters ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={onResetFilters}
          >
            Reset Filters
          </Button>
        ) : null}
      </div>

      {/* Primary search + district + club + experience */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="space-y-1.5 md:col-span-4">
          <Label htmlFor="discover-players-search">
            Search Name or Username
          </Label>
          <Input
            id="discover-players-search"
            type="search"
            value={searchInput}
            maxLength={PLAYER_SEARCH_MAX_LENGTH}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search by display name or @username..."
            leftAdornment={
              <Search className="h-4 w-4 text-text-muted" aria-hidden="true" />
            }
            rightAdornment={
              searchInput.length > 0 ? (
                <button
                  type="button"
                  aria-label="Clear search query"
                  onClick={() => onSearchChange('')}
                  className="cursor-pointer rounded p-1 text-text-muted hover:text-text-primary"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null
            }
          />
        </div>

        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor="discover-players-district">Kerala District</Label>
          <select
            id="discover-players-district"
            value={district}
            onChange={(event) =>
              onDistrictChange(event.target.value as KeralaDistrict | '')
            }
            className={SELECT_CLASSES}
          >
            <option value="">All Districts</option>
            {KERALA_DISTRICTS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>

        {onClubIdChange ? (
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="discover-players-club">Club</Label>
            <select
              id="discover-players-club"
              value={clubId}
              onChange={(event) => onClubIdChange(event.target.value)}
              className={SELECT_CLASSES}
            >
              <option value="">All Clubs</option>
              {clubsOptions.map((club) => (
                <option key={club.id} value={club.id}>
                  {club.name} ({club.district})
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="space-y-1.5 md:col-span-2">
          <Label
            htmlFor="discover-min-experience"
            showErrorStatus={Boolean(experienceError)}
          >
            Min Exp (Yrs)
          </Label>
          <Input
            id="discover-min-experience"
            type="text"
            inputMode="numeric"
            value={minExperienceInput}
            hasError={Boolean(experienceError)}
            placeholder="0"
            onChange={(event) => onMinExperienceChange(event.target.value)}
          />
        </div>

        <div className="space-y-1.5 md:col-span-2">
          <Label
            htmlFor="discover-max-experience"
            showErrorStatus={Boolean(experienceError)}
          >
            Max Exp (Yrs)
          </Label>
          <Input
            id="discover-max-experience"
            type="text"
            inputMode="numeric"
            value={maxExperienceInput}
            hasError={Boolean(experienceError)}
            placeholder="Any"
            onChange={(event) => onMaxExperienceChange(event.target.value)}
          />
        </div>
      </div>

      {experienceError ? (
        <FormError id="discover-experience-error" message={experienceError} />
      ) : null}

      {/* Positions & Skills multi-filter */}
      {isLoadingCatalogs ? (
        <Loader
          size="sm"
          label="Loading position and skill filters..."
          className="py-1 text-xs [&_svg]:text-accent-bright"
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 border-t border-border-subtle pt-4 lg:grid-cols-2">
          <div className="space-y-2">
            <p className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-muted">
              Positions (Matches any selected)
            </p>
            {positionsCatalog.length === 0 ? (
              <p className="text-xs text-text-muted">
                No position filters available.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {positionsCatalog.map((position) => {
                  const isSelected = selectedPositionIds.includes(position.id);
                  return (
                    <button
                      key={position.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => onTogglePosition(position.id)}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 ${
                        isSelected
                          ? 'border-accent bg-bg-accent-subtle text-text-primary'
                          : 'border-border-subtle bg-bg-input text-text-secondary hover:border-white/25 hover:text-text-primary'
                      }`}
                    >
                      {isSelected ? (
                        <Check
                          className="h-3 w-3 text-accent-bright"
                          aria-hidden="true"
                        />
                      ) : null}
                      <span>
                        {position.name} ({position.code})
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-muted">
              Skills (Matches any selected)
            </p>
            {skillsCatalog.length === 0 ? (
              <p className="text-xs text-text-muted">
                No skill filters available.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {skillsCatalog.map((skill) => {
                  const isSelected = selectedSkillIds.includes(skill.id);
                  return (
                    <button
                      key={skill.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => onToggleSkill(skill.id)}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 ${
                        isSelected
                          ? 'border-accent bg-bg-accent-subtle text-text-primary'
                          : 'border-border-subtle bg-bg-input text-text-secondary hover:border-white/25 hover:text-text-primary'
                      }`}
                    >
                      {isSelected ? (
                        <Check
                          className="h-3 w-3 text-accent-bright"
                          aria-hidden="true"
                        />
                      ) : null}
                      <span>{skill.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
