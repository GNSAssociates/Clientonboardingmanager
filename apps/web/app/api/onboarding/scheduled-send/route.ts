import { NextRequest, NextResponse } from "next/server";
import { refuseUnlessOnboardingStaff } from "@/lib/auth/onboarding-staff";
import { dispatchDueScheduledSends } from "@/lib/scheduled-send";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// Sends any scheduled onboarding emails that are now due.
// Authorised by the Vercel cron bearer token OR a logged-in staff session
// (so staff can also flush the queue on demand).
async function run(req: NextRequest) {
  // Authorised by a Bearer {CRON_SECRET} header, a ?key={CRON_SECRET} query param
  // (so a plain cPanel cron `curl` / UptimeRobot works), OR a logged-in staff
  // session (so staff can flush the queue on demand).
  const authHeader = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  const key = req.nextUrl.searchParams.get("key");
  const isCron = !!cronSecret && (authHeader === `Bearer ${cronSecret}` || key === cronSecret);
  if (!isCron) {
    const refused = await refuseUnlessOnboardingStaff();
    if (refused) return refused;
  }
  const result = await dispatchDueScheduledSends();
  return NextResponse.json(result);
}

export async function GET(req: NextRequest) { return run(req); }
export async function POST(req: NextRequest) { return run(req); }
