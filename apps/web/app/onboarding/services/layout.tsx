import { requireOnboardingPage } from "@/lib/auth/onboarding-staff";

export const dynamic = "force-dynamic";

export default async function WizardStepLayout({ children }: { children: React.ReactNode }) {
  await requireOnboardingPage();
  return children;
}
