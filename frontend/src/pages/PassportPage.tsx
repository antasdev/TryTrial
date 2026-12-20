import { BrandingSection } from '../components/organisms/branding/BrandingSection';
import { PassportSummaryCard } from '../components/organisms/passport/PassportSummaryCard';
import { AuthenticationTemplate } from '../components/templates/AuthenticationTemplate';

export function PassportPage() {
  return (
    <AuthenticationTemplate branding={<BrandingSection />}>
      <PassportSummaryCard />
    </AuthenticationTemplate>
  );
}
