import { NextRequest, NextResponse } from "next/server";
import { refuseUnlessOnboardingStaff } from "@/lib/auth/onboarding-staff";
import { getSession } from "@/lib/auth/session";
import { issueEngagement } from "@/lib/issue-engagement";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30; // PDF archive render on send

/** The new-client wizard's Send button. The work is in lib/issue-engagement.ts. */
export async function POST(req: NextRequest) {
  const refused = await refuseUnlessOnboardingStaff();
  if (refused) return refused;

  try {
    const r = await issueEngagement(await req.json(), getSession()?.displayName || "Staff");
    return NextResponse.json(r.body, { status: r.status });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error("Error creating onboarding link:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
