/** The letter a client would receive, from what the hub holds now. Nothing is saved or sent. Partners only. */
import { NextRequest, NextResponse } from "next/server";
import { partnerSession } from "@/lib/firms-overview";
import { HubError, hubClient, issueInputFor } from "@/lib/engagement-hub";
import { getFirm } from "@/lib/firms";
import { buildLetterHtml } from "@/lib/letter-html";
import { currentDataTerms } from "@/lib/data-transfer";
import { loadEngagementLetterOverrides } from "@/lib/template-overrides.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  if (!partnerSession()) return NextResponse.json({ error: "The Engagement Hub is for partners only." }, { status: 403 });
  try {
    const i = issueInputFor(await hubClient(req.nextUrl.searchParams.get("key") ?? ""));
    const firm = getFirm(i.firmSlug!);
    const html = buildLetterHtml({
      firm, ...(await loadEngagementLetterOverrides(firm.slug)), regBody: firm.regBody, companyName: i.companyName!, companyNumber: i.companyNumber,
      clientAddress: i.businessAddress, directorName: i.directorName, partnerName: i.partnerName, services: i.serviceDetails ?? [], ch: i.ch ?? null,
      dateStr: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
      paymentMethod: i.paymentMethod || "dd", clientType: i.clientType || "limited", clientName: i.clientName, utr: i.utr, dataTerms: await currentDataTerms(firm.slug),
    });
    return new NextResponse(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  } catch (e) {
    if (e instanceof HubError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("hub preview failed:", e);
    return NextResponse.json({ error: "The preview could not be built." }, { status: 500 });
  }
}
