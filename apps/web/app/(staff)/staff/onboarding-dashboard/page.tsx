import { redirect } from "next/navigation";

// An older dashboard that nothing links to and whose figures never loaded. Old bookmarks go to the real one.
export default function OldOnboardingDashboard() {
  redirect("/staff/dashboard");
}
