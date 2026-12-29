import { useRef, useState, type KeyboardEvent } from 'react';
import {
  Compass,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  UserCheck,
} from 'lucide-react';
import {
  mapPlayerErrorMessage,
  useOwnPlayerProfile,
} from '../../../hooks/usePlayerProfile';
import type { OwnUserProfile } from '../../../types/profile.types';
import { Alert } from '../../atoms/Alert';
import { Badge } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { Loader } from '../../atoms/Loader';
import { ButtonLink } from '../../molecules/ButtonLink';
import { PositionBadgeList } from '../../molecules/player/PositionBadgeList';
import { SkillChipList } from '../../molecules/player/SkillChipList';
import { PlayerAboutCard } from './PlayerAboutCard';

export type ProfileTabKey = 'about' | 'football';

export interface ProfileNavigationTabsProps {
  profile: OwnUserProfile;
}

interface TabDefinition {
  id: ProfileTabKey;
  label: string;
  icon: typeof UserCheck;
  statusTag?: string;
}

const PROFILE_TABS: readonly TabDefinition[] = [
  { id: 'about', label: 'About', icon: UserCheck },
  {
    id: 'football',
    label: 'Football Profile',
    icon: Shield,
    statusTag: 'Optional',
  },
];

function FootballProfileTabPanel() {
  const {
    playerProfile,
    isPlayerProfileNotFound,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useOwnPlayerProfile();

  if (isLoading) {
    return (
      <Card className="flex min-h-[180px] items-center justify-center">
        <Loader
          size="md"
          label="Loading your football profile..."
          className="text-xs [&_svg]:text-accent-bright"
        />
      </Card>
    );
  }

  if (isError) {
    return (
      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            Football Profile (Optional)
          </h2>
          <Badge tone="neutral">Error</Badge>
        </div>
        <Alert variant="error">
          {mapPlayerErrorMessage(
            error,
            'Unable to load your football profile right now.',
          )}
        </Alert>
        <div className="flex flex-wrap gap-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            isLoading={isFetching}
            loadingText="Retrying..."
            leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => void refetch()}
          >
            Retry
          </Button>
          <ButtonLink
            to="/players/profile"
            variant="outline"
            size="sm"
            fullWidth={false}
          >
            Open Football Profile
          </ButtonLink>
        </div>
      </Card>
    );
  }

  if (isPlayerProfileNotFound || !playerProfile) {
    return (
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            Football Profile (Optional)
          </h2>
          <Badge tone="neutral">Optional</Badge>
        </div>
        <Divider className="my-4" />
        <p className="text-sm leading-relaxed text-text-secondary">
          A Football Profile is optional on TryTrial and is not required to use
          your account. You do not currently have a Football Profile. Create one
          to showcase your experience years, Kerala district, playing positions,
          skills, and discovery visibility.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <ButtonLink
            to="/players/profile/create"
            variant="primary"
            size="md"
            fullWidth={false}
            leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
          >
            Create Football Profile
          </ButtonLink>
          <ButtonLink
            to="/players/discover"
            variant="outline"
            size="md"
            fullWidth={false}
            leftIcon={<Compass className="h-4 w-4" aria-hidden="true" />}
          >
            Discover Players
          </ButtonLink>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            Football Profile
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            Your dedicated football profile summary and discovery status.
          </p>
        </div>
        <Badge
          tone={playerProfile.isDiscoverable ? 'emerald' : 'neutral'}
          showDot
        >
          {playerProfile.isDiscoverable ? 'Discoverable' : 'Hidden'}
        </Badge>
      </div>

      <Divider className="my-4" />

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
          <dt className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
            Experience
          </dt>
          <dd className="mt-1 text-sm font-semibold text-text-primary">
            {playerProfile.experienceYears !== null
              ? `${playerProfile.experienceYears} years`
              : 'Not specified'}
          </dd>
        </div>

        <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
          <dt className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
            District
          </dt>
          <dd className="mt-1 text-sm font-semibold text-text-primary">
            {playerProfile.district ?? 'Not specified'}
          </dd>
        </div>
      </dl>

      <div className="mt-4 space-y-4">
        <div className="space-y-1.5">
          <h3 className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-muted">
            Positions
          </h3>
          <PositionBadgeList positions={playerProfile.positions} />
        </div>

        <div className="space-y-1.5">
          <h3 className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-muted">
            Skills
          </h3>
          <SkillChipList skills={playerProfile.skills} />
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-3 border-t border-border-subtle pt-4">
        <ButtonLink
          to="/players/profile"
          variant="primary"
          size="md"
          fullWidth={false}
          leftIcon={<Shield className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Manage Football Profile
        </ButtonLink>
        <ButtonLink
          to="/players/profile/edit"
          variant="outline"
          size="md"
          fullWidth={false}
          leftIcon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Edit Details
        </ButtonLink>
      </div>
    </Card>
  );
}

export function ProfileNavigationTabs({
  profile,
}: ProfileNavigationTabsProps) {
  const [activeTab, setActiveTab] = useState<ProfileTabKey>('about');
  const tabButtonRefs = useRef<Partial<Record<ProfileTabKey, HTMLButtonElement>>>(
    {},
  );

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ): void => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % PROFILE_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + PROFILE_TABS.length) % PROFILE_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = PROFILE_TABS.length - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = PROFILE_TABS[nextIndex];
    setActiveTab(nextTab.id);
    tabButtonRefs.current[nextTab.id]?.focus();
  };

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="User profile sections"
        className="flex flex-wrap gap-2 rounded-card border border-border-subtle bg-bg-card/80 p-2"
      >
        {PROFILE_TABS.map((tab, index) => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                if (el) {
                  tabButtonRefs.current[tab.id] = el;
                }
              }}
              id={`profile-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`profile-tabpanel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-input px-3.5 py-2 text-xs font-semibold transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 ${
                isSelected
                  ? 'bg-gradient-to-r from-accent-start to-accent-end text-text-primary shadow-accent'
                  : 'text-text-secondary hover:bg-white/[0.04] hover:text-text-primary'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.statusTag ? (
                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] font-bold tracking-[0.08em] uppercase ${
                    isSelected
                      ? 'bg-white/20 text-white'
                      : 'bg-white/[0.06] text-text-muted'
                  }`}
                >
                  {tab.statusTag}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div
        id={`profile-tabpanel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`profile-tab-${activeTab}`}
      >
        {activeTab === 'about' ? (
          <PlayerAboutCard profile={profile} />
        ) : (
          <FootballProfileTabPanel />
        )}
      </div>
    </div>
  );
}
