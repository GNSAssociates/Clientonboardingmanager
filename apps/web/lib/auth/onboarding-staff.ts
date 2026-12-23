import "server-only";
import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import { getSession } from "./session";
import { resolveModuleAccess } from "./module-access";

/**
 * Staff-only door for the new-client wizard and the addresses behind it: the
 * same people the staff area lets in. A client's signing link, ID upload link
 * and Direct Debit steps do not come through here and need no login.
 */
export async function refuseUnlessOnboardingStaff(): Promise<NextResponse | null> {
  const session = getSession();
  if (!session) {
    return NextResponse.json({ error: "Please sign in again to continue." }, { status: 401 });
  }
  const access = await resolveModuleAccess(session);
  return access.onboarding
    ? null
    : NextResponse.json({ error: "Your account does not have access to client onboarding." }, { status: 403 });
}

/** The same rule for a page: sign in first, or go to the app you do have. */
export async function requireOnboardingPage(): Promise<void> {
  const session = getSession();
  if (!session) redirect("/login");
  const access = await resolveModuleAccess(session);
  if (!access.onboarding) redirect("/invoices");
}
