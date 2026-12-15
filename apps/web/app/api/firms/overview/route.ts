/**
 * Firms Overview data, for partners only.
 *   GET → every CRM client with its firm and deadlines, plus when it was last synced.
 * The page does the counting, so each number can open the exact list behind it.
 */
import { NextResponse } from "next/server";
import { partnerSession, loadOverview } from "@/lib/firms-overview";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  if (!partnerSession()) return NextResponse.json({ error: "partners_only" }, { status: 403 });
  try {
    return NextResponse.json(await loadOverview());
  } catch (e) {
    console.error("firms overview failed:", e);
    return NextResponse.json({ error: "could_not_load" }, { status: 500 });
  }
}
