import { requireOnboardingPage } from "@/lib/auth/onboarding-staff";
import OnboardingStart from "./_start";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  await requireOnboardingPage();
  return <OnboardingStart />;
}
