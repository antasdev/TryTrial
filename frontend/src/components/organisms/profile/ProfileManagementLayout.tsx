import { useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Ban,
  Eye,
  ShieldAlert,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { AuthSessionUser } from '../../../store/auth.store';
import { Badge } from '../../atoms/Badge';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { ButtonLink } from '../../molecules/ButtonLink';

export type ProfileManagementSectionId =
  | 'profile-information'
  | 'privacy-visibility'
  | 'blocked-users'
  | 'security-password'
  | 'account-control';

export interface ProfileManagementLayoutProps {
  account?: AuthSessionUser | null;
  children: ReactNode;
}

interface SidebarSectionItem {
  id: ProfileManagementSectionId;
  label: string;
  tag?: string;
  icon: typeof User;
}

const SIDEBAR_SECTIONS: readonly SidebarSectionItem[] = [
  {
    id: 'profile-information',
    label: 'Profile Information',
    icon: User,
  },
  {
    id: 'privacy-visibility',
    label: 'Privacy & Visibility',
    icon: Eye,
  },
  {
    id: 'blocked-users',
    label: 'Blocked Users',
    tag: 'Soon',
    icon: Ban,
  },
  {
    id: 'security-password',
    label: 'Security & Password',
    tag: 'Info',
    icon: ShieldCheck,
  },
  {
    id: 'account-control',
    label: 'Account Control',
    icon: ShieldAlert,
  },
];

export function ProfileManagementLayout({
  account,
  children,
}: ProfileManagementLayoutProps) {
  const [activeSection, setActiveSection] =
    useState<ProfileManagementSectionId>('profile-information');

  return (
    <div className="space-y-6">
      {/* Management Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-accent-bright">
            TryTrial • Account &amp; Profile Preferences
          </p>
          <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight text-text-primary sm:text-4xl">
            Profile Management
          </h1>
          <p className="text-sm text-text-secondary">
            Manage your user profile, profile picture, online visibility, and
            account preferences.
          </p>
        </div>

        <ButtonLink
          to="/profile"
          variant="outline"
          size="md"
          fullWidth={false}
          leftIcon={<ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
          className="self-start sm:self-auto"
        >
          Back to Profile
        </ButtonLink>
      </div>

      {/* Responsive Two-Column Settings Shell */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <aside className="space-y-4 lg:sticky lg:top-6 lg:col-span-4 xl:col-span-3">
          <Card className="!p-3">
            <p className="mb-2 hidden px-2.5 text-[10px] font-semibold tracking-[0.12em] uppercase text-text-muted lg:block">
              Settings Menu
            </p>
            <nav
              aria-label="Profile management sections"
              className="flex flex-wrap gap-1.5 lg:flex-col"
            >
              {SIDEBAR_SECTIONS.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={() => setActiveSection(item.id)}
                    aria-current={isActive ? 'location' : undefined}
                    className={`inline-flex items-center justify-between gap-2 rounded-input px-3 py-2.5 text-xs font-semibold transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 lg:w-full ${
                      isActive
                        ? 'bg-gradient-to-r from-accent-start to-accent-end text-text-primary shadow-accent'
                        : 'border border-border-subtle bg-bg-input/60 text-text-secondary hover:border-white/20 hover:text-text-primary lg:border-transparent lg:bg-transparent'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </span>

                    {item.tag ? (
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold tracking-[0.08em] uppercase ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : 'bg-white/[0.06] text-text-muted'
                        }`}
                      >
                        {item.tag}
                      </span>
                    ) : null}
                  </a>
                );
              })}
            </nav>

            <Divider className="my-3 hidden lg:block" />

            <div className="hidden space-y-3 px-1 lg:block">
              <div className="rounded-input border border-border-subtle bg-bg-input p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold tracking-[0.1em] uppercase text-text-muted">
                    Account Status
                  </span>
                  <Badge tone="emerald" showDot>
                    {account?.status ?? 'ACTIVE'}
                  </Badge>
                </div>
                <p className="mt-1.5 truncate text-xs text-text-primary">
                  {account?.email ?? 'Verified User'}
                </p>
              </div>
            </div>
          </Card>
        </aside>

        <div className="min-w-0 space-y-6 lg:col-span-8 xl:col-span-9">
          {children}
        </div>
      </div>
    </div>
  );
}
