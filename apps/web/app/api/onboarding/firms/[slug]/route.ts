import { refuseUnlessOnboardingStaff } from "@/lib/auth/onboarding-staff";
import { NextRequest, NextResponse } from "next/server";
import { getDb, getStatsByFirmSlug } from "@gns/db";
import { getFirm } from "@/lib/firms";
import { engagementServices, feeTotals } from "@/lib/fees";

export async function GET(
  _req: NextRequest,
  { params }: { params: { slug: string } }
) {
  // Client names, emails and signing links: staff only.
  const refused = await refuseUnlessOnboardingStaff();
  if (refused) return refused;
  try {
    const firm = getFirm(params.slug);
    const db = getDb();
    const stats = await db.transaction((tx) => getStatsByFirmSlug(tx, params.slug, (l) => feeTotals(engagementServices(l.services, l.letterMeta)).monthly));

    const recentLinks = stats.links.map((l) => ({
      id: l.id,
      token: l.token,
      companyName: l.companyName,
      companyNumber: l.companyNumber,
      clientEmail: l.clientEmail,
      directorName: l.directorName,
      status: l.status,
      expiresAt: l.expiresAt,
      acceptedAt: l.acceptedAt,
      createdAt: l.createdAt,
      annualFee: feeTotals(engagementServices(l.services, l.letterMeta)).annual,
      prevAccountantEmail: l.prevAccountantEmail,
      prevAccountantFirmName: l.prevAccountantFirmName,
      clientFollowUpCount: l.clientFollowUpCount,
      prevAccountantFollowUpCount: l.prevAccountantFollowUpCount,
      clientFollowUpSentAt: l.clientFollowUpSentAt,
      prevAccountantFollowUpSentAt: l.prevAccountantFollowUpSentAt,
      resendCount: l.resendCount,
    }));

    return NextResponse.json({
      firm: {
        slug: firm.slug,
        name: firm.legalName,
        accentColor: firm.accentColor,
        email: firm.email,
        phone: firm.phone,
        partnerName: firm.partnerName,
      },
      stats: {
        total: stats.total,
        sent: stats.sent,
        accepted: stats.accepted,
        expired: stats.expired,
        expiringWithin7Days: stats.expiringWithin7Days,
        monthlyRevenue: stats.monthlyRevenue,
        annualRevenue: stats.monthlyRevenue * 12,
        pendingClearance: stats.pendingClearance,
      },
      links: recentLinks,
    });
  } catch (err) {
    console.error("Firm stats error:", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
