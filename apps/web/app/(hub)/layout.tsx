import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";

/** The Engagement Hub is an app of its own: signed-in staff only, without the onboarding staff portal around it. */
export default function HubGroupLayout({ children }: { children: React.ReactNode }) {
  if (!getSession()) redirect("/login");
  return children;
}
