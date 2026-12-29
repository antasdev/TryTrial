import { PlatformFooter } from '../components/organisms/layout/PlatformFooter';
import { ClubMembershipSidebarCard } from '../components/organisms/profile/ClubMembershipSidebarCard';
import { ProfileCoverHeader } from '../components/organisms/profile/ProfileCoverHeader';
import { ProfileLoadFallback } from '../components/organisms/profile/ProfileLoadFallback';
import { ProfileNavigationTabs } from '../components/organisms/profile/ProfileNavigationTabs';
import { AuthenticatedPageTemplate } from '../components/templates/AuthenticatedPageTemplate';
import { useLoginFlow } from '../hooks/useLoginFlow';
import { useOwnProfile } from '../hooks/useOwnProfile';

export function ProfilePage() {
  const { currentUser } = useLoginFlow();
  const {
    profile,
    isLoading,
    isFetching,
    isError,
    isProfileNotFound,
    error,
    refetch,
  } = useOwnProfile();

  return (
    <AuthenticatedPageTemplate footer={<PlatformFooter />}>
      {isLoading || isProfileNotFound || isError || !profile ? (
        <ProfileLoadFallback
          isLoading={isLoading}
          isFetching={isFetching}
          isProfileNotFound={isProfileNotFound}
          errorMessage={error?.message}
          onRetry={() => void refetch()}
        />
      ) : (
        <div className="space-y-6">
          <ProfileCoverHeader
            profile={profile}
            account={currentUser}
            enablePhotoUpload
            editTo="/profile/manage"
            isRefreshing={isFetching}
            onRefresh={() => void refetch()}
          />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
            <div className="min-w-0 lg:col-span-8">
              <ProfileNavigationTabs
                profile={profile}
                hasPlayerProfile={currentUser?.hasPlayerProfile ?? false}
              />
            </div>

            <aside
              aria-label="Club and account sidebar"
              className="min-w-0 space-y-6 lg:col-span-4"
            >
              <ClubMembershipSidebarCard
                activeClubMembership={currentUser?.activeClubMembership ?? null}
              />
            </aside>
          </div>
        </div>
      )}
    </AuthenticatedPageTemplate>
  );
}
