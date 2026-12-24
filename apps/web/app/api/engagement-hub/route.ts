/**
 * Engagement Hub data and actions, partners only.
 *   GET          → every client with their letter details and status
 *   GET ?batch=  → one batch and each letter in it
 *   POST {do}    → save, approve, send (see hubAction in lib/engagement-hub.ts)
 */
import { NextRequest, NextResponse } from "next/server";
import { partnerSession } from "@/lib/firms-overview";
import { HubError, batchDetail, hubAction, loadHub, runHubAction } from "@/lib/engagement-hub";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const failed = (e: unknown) => {
  if (e instanceof HubError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error("engagement hub failed:", e);
  return NextResponse.json({ error: "Something went wrong on the server. Nothing more was changed." }, { status: 500 });
};
const partnersOnly = () => NextResponse.json({ error: "The Engagement Hub is for partners only." }, { status: 403 });

export async function GET(req: NextRequest) {
  if (!partnerSession()) return partnersOnly();
  const batch = req.nextUrl.searchParams.get("batch");
  try {
    if (batch && !/^[0-9a-f-]{36}$/i.test(batch)) throw new HubError("That batch does not exist.", 404);
    return NextResponse.json(batch ? await batchDetail(batch) : await loadHub());
  } catch (e) { return failed(e); }
}

export async function POST(req: NextRequest) {
  const s = partnerSession();
  if (!s) return partnersOnly();
  const a = hubAction.safeParse(await req.json().catch(() => null));
  if (!a.success) {
    const m = a.error.issues[0];
    return NextResponse.json({ error: m && !/^(Invalid|Expected|Required|Unrecognized)/.test(m.message) ? m.message : "Some details were not understood. Please check them and try again." }, { status: 400 });
  }
  try {
    const done = await runHubAction(a.data, s.displayName ?? s.userId);
    // The clients just changed, as they stand now, so the screen need not fetch the whole book again.
    const d = a.data, touched = d.do === "approve" ? d.clients.map((c) => c.key) : "keys" in d && d.do !== "batch" ? d.keys : d.do === "editAdded" ? [d.key] : [];
    if (!touched.length || touched.length > 300) return NextResponse.json(done);
    const now = new Set(touched);
    return NextResponse.json({ ...done, clients: (await loadHub()).clients.filter((c) => now.has(c.key)) });
  } catch (e) { return failed(e); }
}
