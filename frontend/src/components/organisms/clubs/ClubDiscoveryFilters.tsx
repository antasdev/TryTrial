import { Filter, RotateCcw, Search, X } from 'lucide-react';
import type { ClubSortField, ClubSortOrder } from '../../../types/club.types';
import { KERALA_DISTRICTS, type KeralaDistrict } from '../../../types/player.types';
import { Button } from '../../atoms/Button';
import { Input } from '../../atoms/Input';
import { Label } from '../../atoms/Label';

const SELECT_CLASSES =
  'h-[var(--height-input)] w-full rounded-input border border-border-subtle bg-bg-input px-3.5 text-sm text-text-primary transition-colors focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--ring-default)]';

export interface ClubDiscoveryFiltersProps {
  searchInput: string;
  onSearchChange: (value: string) => void;
  district: KeralaDistrict | '';
  onDistrictChange: (district: KeralaDistrict | '') => void;
  sortBy: ClubSortField;
  onSortByChange: (sortBy: ClubSortField) => void;
  sortOrder: ClubSortOrder;
  onSortOrderChange: (sortOrder: ClubSortOrder) => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
}

export function ClubDiscoveryFilters({
  searchInput,
  onSearchChange,
  district,
  onDistrictChange,
  sortBy,
  onSortByChange,
  sortOrder,
  onSortOrderChange,
  hasActiveFilters,
  onResetFilters,
}: ClubDiscoveryFiltersProps) {
  return (
    <section
      aria-label="Club discovery filters"
      className="space-y-4 rounded-card border border-border-subtle bg-bg-card/95 p-4 shadow-card sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-accent-bright" aria-hidden="true" />
          <h2 className="font-display text-lg font-extrabold uppercase tracking-wide text-text-primary">
            Search &amp; Filter Clubs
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

      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="space-y-1.5 md:col-span-5">
          <Label htmlFor="discover-clubs-search">Search Club Name or Location</Label>
          <Input
            id="discover-clubs-search"
            type="search"
            value={searchInput}
            maxLength={100}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search by club name or location..."
            leftAdornment={
              <Search className="h-4 w-4 text-text-muted" aria-hidden="true" />
            }
            rightAdornment={
              searchInput.length > 0 ? (
                <button
                  type="button"
                  aria-label="Clear club search query"
                  onClick={() => onSearchChange('')}
                  className="cursor-pointer rounded p-1 text-text-muted hover:text-text-primary"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null
            }
          />
        </div>

        <div className="space-y-1.5 md:col-span-3">
          <Label htmlFor="discover-clubs-district">Kerala District</Label>
          <select
            id="discover-clubs-district"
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

        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor="discover-clubs-sort-by">Sort By</Label>
          <select
            id="discover-clubs-sort-by"
            value={sortBy}
            onChange={(event) =>
              onSortByChange(event.target.value as ClubSortField)
            }
            className={SELECT_CLASSES}
          >
            <option value="createdAt">Newest / Date</option>
            <option value="name">Club Name</option>
          </select>
        </div>

        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor="discover-clubs-sort-order">Order</Label>
          <select
            id="discover-clubs-sort-order"
            value={sortOrder}
            onChange={(event) =>
              onSortOrderChange(event.target.value as ClubSortOrder)
            }
            className={SELECT_CLASSES}
          >
            <option value="desc">Descending</option>
            <option value="asc">Ascending</option>
          </select>
        </div>
      </div>
    </section>
  );
}
