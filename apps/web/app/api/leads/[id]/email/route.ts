/** The full text of one email in a lead's history, for people whose own Outlook does not hold a copy. */
import { NextRequest, NextResponse } from "next/server";
import { staffEmail, visibleLead } from "@/lib/lead-access";
import { readableMailboxes } from "@/lib/lead-access-rules";
import { leadEmailText, sharedMailbox } from "@/lib/lead-history";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const v = await visibleLead(params.id);
  if ("status" in v) return NextResponse.json({ error: "Not found" }, { status: v.status });
  const only = readableMailboxes(v.viewer, v.lead, await staffEmail(v.viewer.userId), sharedMailbox());
  const text = await leadEmailText(v.lead.email, req.nextUrl.searchParams.get("key") ?? "", only).catch((e) => { console.error("lead email not read:", e); return null; });
  return text === null ? NextResponse.json({ error: "Could not open this email." }, { status: 404 }) : NextResponse.json({ text });
}
