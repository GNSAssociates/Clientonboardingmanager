import { refuseUnlessOnboardingStaff } from "@/lib/auth/onboarding-staff";
import { NextRequest, NextResponse } from "next/server";
import { sendPartnerDigest } from "@/lib/partner-digest";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// Emails info@ the weekly onboarding/revenue digest. Run WEEKLY via cPanel cron.
// Authorised by Bearer {CRON_SECRET}, ?key={CRON_SECRET}, or a staff session.
async function run(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  const key = req.nextUrl.searchParams.get("key");
  const isCron = !!cronSecret && (authHeader === `Bearer ${cronSecret}` || key === cronSecret);
  if (!isCron) {
    const refused = await refuseUnlessOnboardingStaff();
    if (refused) return refused;
  }
  const result = await sendPartnerDigest();
  return NextResponse.json(result);
}

export async function GET(req: NextRequest) { return run(req); }
export async function POST(req: NextRequest) { return run(req); }
