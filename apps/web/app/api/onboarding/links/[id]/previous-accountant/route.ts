import { NextRequest, NextResponse } from "next/server";
import { refuseUnlessOnboardingStaff } from "@/lib/auth/onboarding-staff";
import { getSession } from "@/lib/auth/session";
import { isClearanceMode } from "@/lib/clearance-mode";
import { setPreviousAccountant } from "@/lib/previous-accountant";

export const dynamic = "force-dynamic";

/** Staff: who deals with the previous accountant, and their details. Sends no email itself. */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const refused = await refuseUnlessOnboardingStaff();
  if (refused) return refused;
  const b = (await req.json().catch(() => ({}))) as { mode?: unknown; details?: Record<string, unknown> };
  const mode = isClearanceMode(b.mode) ? b.mode : undefined;
  const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 500) : "");
  const details = b.details && typeof b.details === "object"
    ? { firmName: text(b.details.firmName), email: text(b.details.email), phone: text(b.details.phone), address: text(b.details.address) }
    : undefined;
  if (!mode && !details) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
  if (details?.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email)) {
    return NextResponse.json({ error: "That email address does not look right." }, { status: 400 });
  }
  try {
    const r = await setPreviousAccountant(params.id, { mode, details }, getSession()?.displayName || "Staff");
    return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status });
  } catch (e) {
    console.error("Previous accountant could not be saved:", e);
    return NextResponse.json({ error: "Could not save that. Please try again." }, { status: 500 });
  }
}
