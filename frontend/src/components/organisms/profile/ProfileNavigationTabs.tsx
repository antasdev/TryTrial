import { useRef, useState, type KeyboardEvent } from 'react';
import { Shield, UserCheck } from 'lucide-react';
import type { OwnUserProfile } from '../../../types/profile.types';
import { Badge } from '../../atoms/Badge';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { PlayerAboutCard } from './PlayerAboutCard';

export type ProfileTabKey = 'about' | 'football';

export interface ProfileNavigationTabsProps {
  profile: OwnUserProfile;
  hasPlayerProfile?: boolean;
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

function OptionalPlayerProfileCard({
  hasPlayerProfile,
}: {
  hasPlayerProfile: boolean;
}) {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
          Football Profile (Optional)
        </h2>
        <Badge tone="neutral">
          {hasPlayerProfile ? 'Unavailable' : 'Optional'}
        </Badge>
      </div>
      <Divider className="my-4" />
      <p className="text-sm leading-relaxed text-text-secondary">
        {hasPlayerProfile
          ? 'A separate Football Profile exists for this account, but player profile details cannot be viewed here until the backend Player Profile APIs are connected.'
          : 'A Football Profile is optional on TryTrial and is not required to use your account. You do not currently have a Football Profile. When Player Profile backend APIs are enabled, users who choose to play will be able to add experience years, district, playing positions, skills, and discovery visibility here.'}
      </p>
    </Card>
  );
}

export function ProfileNavigationTabs({
  profile,
  hasPlayerProfile = false,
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
          <OptionalPlayerProfileCard hasPlayerProfile={hasPlayerProfile} />
        )}
      </div>
    </div>
  );
}
