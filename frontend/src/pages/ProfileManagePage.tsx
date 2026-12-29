import { Ban, KeyRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '../components/atoms/Badge';
import { Card } from '../components/atoms/Card';
import { Divider } from '../components/atoms/Divider';
import { AccountControlCard } from '../components/organisms/profile/AccountControlCard';
import { PrivacySettingsCard } from '../components/organisms/profile/PrivacySettingsCard';
import { ProfileEditForm } from '../components/organisms/profile/ProfileEditForm';
import { ProfileImageEditor } from '../components/organisms/profile/ProfileImageEditor';
import { ProfileLoadFallback } from '../components/organisms/profile/ProfileLoadFallback';
import { ProfileManagementLayout } from '../components/organisms/profile/ProfileManagementLayout';
import { AuthenticatedPageTemplate } from '../components/templates/AuthenticatedPageTemplate';
import { useLoginFlow } from '../hooks/useLoginFlow';
import { useOwnProfile, useUpdateOwnProfile } from '../hooks/useOwnProfile';

export function ProfileManagePage() {
  const navigate = useNavigate();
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
  const {
    saveProfile,
    isPending: isSavingProfile,
    reset: resetUpdateMutation,
  } = useUpdateOwnProfile();

  return (
    <AuthenticatedPageTemplate>
      {isLoading || isProfileNotFound || isError || !profile ? (
        <ProfileLoadFallback
          isLoading={isLoading}
          isFetching={isFetching}
          isProfileNotFound={isProfileNotFound}
          errorMessage={error?.message}
          onRetry={() => void refetch()}
        />
      ) : (
        <ProfileManagementLayout account={currentUser}>
          <section id="profile-information" className="space-y-6">
            <ProfileImageEditor
              variant="card"
              currentImageUrl={profile.profileImage}
              displayName={profile.displayName}
            />

            <ProfileEditForm
              profile={profile}
              isSaving={isSavingProfile}
              includeOnlineStatus={false}
              onSave={(diff) => saveProfile(diff)}
              onCancel={() => {
                if (isSavingProfile) return;
                resetUpdateMutation();
                navigate('/profile');
              }}
            />
          </section>

          <section id="privacy-visibility">
            <PrivacySettingsCard
              showOnlineStatus={profile.showOnlineStatus}
              isUpdating={isSavingProfile}
              onToggleOnlineStatus={(nextValue) =>
                saveProfile({ showOnlineStatus: nextValue })
              }
            />
          </section>

          <section id="blocked-users">
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Ban
                    className="h-4 w-4 text-text-muted"
                    aria-hidden="true"
                  />
                  <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
                    Blocked Users
                  </h2>
                </div>
                <Badge tone="neutral">Unavailable</Badge>
              </div>
              <Divider className="my-4" />
              <p className="text-xs leading-relaxed text-text-secondary">
                Managing blocked accounts will become available here once the
                backend user-blocking service is connected.
              </p>
            </Card>
          </section>

          <section id="security-password">
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KeyRound
                    className="h-4 w-4 text-text-muted"
                    aria-hidden="true"
                  />
                  <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
                    Security &amp; Password
                  </h2>
                </div>
                <Badge tone="neutral">Read Only</Badge>
              </div>
              <Divider className="my-4" />
              <div className="space-y-3 text-xs leading-relaxed text-text-secondary">
                <p>
                  Signed-in email:{' '}
                  <span className="font-medium text-text-primary">
                    {currentUser?.email ?? 'Unavailable'}
                  </span>
                </p>
                <p>
                  In-session password updates require an upcoming backend
                  credential endpoint. Password reset recovery remains available
                  from the sign-in screen when signed out.
                </p>
              </div>
            </Card>
          </section>

          <section id="account-control">
            <AccountControlCard />
          </section>
        </ProfileManagementLayout>
      )}
    </AuthenticatedPageTemplate>
  );
}
