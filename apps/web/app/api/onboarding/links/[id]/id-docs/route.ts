import { NextRequest, NextResponse } from "next/server";
import { refuseUnlessOnboardingStaff } from "@/lib/auth/onboarding-staff";
import { getSession } from "@/lib/auth/session";
import { setIdDocs } from "@/lib/id-docs";
import { isIdDocsMode } from "@/lib/id-docs-mode";

export const dynamic = "force-dynamic";

/** Staff: ask this client for ID, don't ask, or record that we already have it. Sends no email itself. */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const refused = await refuseUnlessOnboardingStaff();
  if (refused) return refused;
  const b = (await req.json().catch(() => ({}))) as { mode?: unknown; docType?: unknown; received?: unknown };
  const change = isIdDocsMode(b.mode) ? { mode: b.mode }
    : typeof b.docType === "string" && typeof b.received === "boolean" ? { docType: b.docType, received: b.received }
    : null;
  if (!change) return NextResponse.json({ error: "Choose an option." }, { status: 400 });
  try {
    const r = await setIdDocs(params.id, change, getSession()?.displayName || "Staff");
    return NextResponse.json(r, { status: r.ok ? 200 : r.error === "Not found" ? 404 : 400 });
  } catch (e) {
    console.error("ID document choice failed:", e);
    return NextResponse.json({ error: "Could not save that. Please try again." }, { status: 500 });
  }
}
