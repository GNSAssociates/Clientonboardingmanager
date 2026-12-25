/**
 * Looks for new leads in the mailboxes when nobody has the Leads page open:
 *   every 10 minutes: curl -s -H "Authorization: Bearer $CRON_SECRET" https://practiceagents.co.uk/api/leads/scan/cron
 * Refuses to run at all when CRON_SECRET is not set.
 */
import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { scanLeads } from "@/lib/lead-scan";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  const auth = req.headers.get("authorization") ?? "";
  const a = Buffer.from(auth.startsWith("Bearer ") ? auth.slice(7) : ""), b = Buffer.from(secret);
  if (secret.length < 16 || a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try { return NextResponse.json({ result: await scanLeads() }); }
  catch (e) { console.error("lead scan failed:", e); return NextResponse.json({ error: "could_not_scan" }, { status: 500 }); }
}
