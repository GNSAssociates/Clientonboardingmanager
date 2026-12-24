import { refuseUnlessOnboardingStaff } from "@/lib/auth/onboarding-staff";
import { NextRequest, NextResponse } from "next/server";
import { sendRenewalReminders } from "@/lib/renewal-reminders";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// Emails each firm a digest of clients due for annual re-engagement (~11 months
// after signing). Run WEEKLY via a cPanel cron. Authorised by a Bearer
// {CRON_SECRET} header, a ?key={CRON_SECRET} query param, or a staff session.
async function run(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  const key = req.nextUrl.searchParams.get("key");
  const isCron = !!cronSecret && (authHeader === `Bearer ${cronSecret}` || key === cronSecret);
  if (!isCron) {
    const refused = await refuseUnlessOnboardingStaff();
    if (refused) return refused;
  }
  const result = await sendRenewalReminders();
  return NextResponse.json(result);
}

export async function GET(req: NextRequest) { return run(req); }
export async function POST(req: NextRequest) { return run(req); }
