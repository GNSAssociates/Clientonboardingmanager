import { refuseUnlessOnboardingStaff } from "@/lib/auth/onboarding-staff";
import { NextResponse } from "next/server";
import { getDb, listAllLinks } from "@gns/db";
import { getSession } from "@/lib/auth/session";
import { engagementServices } from "@/lib/fees";

export const dynamic = "force-dynamic";

// Staff-only: all onboarding links with prev accountant + letter/signing state.
export async function GET() {
  const session = getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const refused = await refuseUnlessOnboardingStaff();
  if (refused) return refused;

  const db = getDb();
  const links = await db.transaction((tx) => listAllLinks(tx));

  return NextResponse.json(links.map((l) => {
    const acc = (l.acceptanceData ?? {}) as Record<string, unknown>;
    const meta = (l.letterMeta ?? {}) as Record<string, unknown>;
    return {
      id: l.id,
      token: l.token,
      companyName: l.companyName,
      // Sole traders, partnerships and individuals have no companyName — their
      // name is typed into the wizard and lives here. Without it the list
      // showed a blank row and there was no way to tell who it was.
      clientName: (meta.clientName as string)
        ?? ((meta.wizardDraft as Record<string, unknown> | undefined)?.clientName as string)
        ?? null,
      clientType: (meta.clientType as string)
        ?? ((meta.wizardDraft as Record<string, unknown> | undefined)?.clientType as string)
        ?? null,
      companyNumber: l.companyNumber,
      directorName: l.directorName,
      clientEmail: l.clientEmail,
      firmSlug: l.firmSlug,
      status: l.status,
      sentAt: l.sentAt,
      acceptedAt: l.acceptedAt,
      expiresAt: l.expiresAt,
      updatedAt: l.updatedAt,
      draftStep: ((meta.wizardDraft as Record<string, unknown> | undefined)?.step as string) ?? null,
      sendMode: (meta.sendMode as string) ?? "engagement",
      partnerName: (meta.partnerName as string) ?? null,
      hasLetter: Boolean(l.letterHtml),
      hasSignedLetter: Boolean(l.signedHtml),
      signatureName: (acc.signatureName as string) ?? null,
      prevAccountantFirmName: l.prevAccountantFirmName,
      prevAccountantEmail: l.prevAccountantEmail,
      prevAccountantPhone: (acc.prevPhone as string) ?? null,
      // With the letter's extra fee lines, so the fee shown is the fee in the engagement.
      services: engagementServices(l.services, l.letterMeta),
      /* Closure, so a disengaged client is not offered for disengagement
         again and still appears on the list rather than vanishing. */
      disengagedAt: (acc.disengagedAt as string) ?? null,
      disengagedCeasedOn: (acc.disengagedCeasedOn as string) ?? null,
    };
  }));
}
