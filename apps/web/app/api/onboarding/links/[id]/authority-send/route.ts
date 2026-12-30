import { NextRequest, NextResponse } from "next/server";
import { refuseUnlessOnboardingStaff } from "@/lib/auth/onboarding-staff";
import { sendAuthorityLetter } from "@/lib/authority-send";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Staff: send the client's signed authority to the previous accountant by hand. */
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const refused = await refuseUnlessOnboardingStaff();
  if (refused) return refused;
  try {
    const r = await sendAuthorityLetter(params.id, { auto: false });
    return r.ok
      ? NextResponse.json({ success: true, message: `Authority letter sent to ${r.sentTo}.` })
      : NextResponse.json({ error: r.error }, { status: r.status });
  } catch (e) {
    console.error("Authority letter failed:", e);
    return NextResponse.json({ error: "Could not send it. Please try again." }, { status: 500 });
  }
}
