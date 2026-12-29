import { NextRequest, NextResponse } from "next/server";
import { refuseUnlessOnboardingStaff } from "@/lib/auth/onboarding-staff";
import { getDb, getOnboardingLinkByToken } from "@gns/db";

export const dynamic = "force-dynamic";

// Load a saved wizard draft so the Services/Company steps can rehydrate on resume.
export async function GET(
  _req: NextRequest,
  { params }: { params: { token: string } }
) {
  const refused = await refuseUnlessOnboardingStaff();
  if (refused) return refused;

  try {
    const db = getDb();
    const link = await db.transaction((tx) => getOnboardingLinkByToken(tx, params.token));
    if (!link) return NextResponse.json({ error: "Draft not found" }, { status: 404 });

    const meta = (link.letterMeta ?? {}) as {
      wizardDraft?: Record<string, unknown>;
      ch?: Record<string, unknown> | null;
    };
    const draft = meta.wizardDraft ?? {};

    return NextResponse.json({
      token: link.token,
      status: link.status,
      firmSlug: link.firmSlug,
      companyNumber: link.companyNumber,
      companyName: link.companyName,
      directorName: link.directorName,
      directorEmail: link.directorEmail,
      services: link.services ?? [],
      step: draft.step ?? "services",
      prices: draft.prices ?? {},
      selectedOneoff: draft.selectedOneoff ?? [],
      customFees: draft.customFees ?? [],
      scopeRows: draft.scopeRows ?? null,
      partnerName: draft.partnerName ?? null,
      sendMode: draft.sendMode ?? null,
      regBody: draft.regBody ?? null,
      frequencies: draft.frequencies ?? {},
      chFees: draft.chFees ?? {},
      paymentMethod: draft.paymentMethod ?? "dd",
      includeInLetter: draft.includeInLetter ?? {},
      includeAnnexA: draft.includeAnnexA ?? true,
      includeClearance: draft.includeClearance ?? true,
      clearanceMode: draft.clearanceMode ?? "client",
      prevFirmName: draft.prevFirmName ?? link.prevAccountantFirmName ?? null,
      prevFirmEmail: draft.prevFirmEmail ?? link.prevAccountantEmail ?? null,
      softwareItems: draft.softwareItems ?? [],
      clientType: draft.clientType ?? "limited",
      /* Terms agreed with this client only — on the intake form this is
         "anything sensitive we must know". It is saved with the draft and was
         not being handed back, so reopening a draft silently dropped it and
         the letter went out without a term somebody had agreed. */
      specialTerms: draft.specialTerms ?? null,
      workDescription: draft.workDescription ?? null,
      adviceMode: (draft.adviceMode) === true,
      adviceSummary: draft.adviceSummary ?? null,
      // Left out when never chosen, so the wizard keeps its own defaults.
      include648: draft.include648,
      taxes648: draft.taxes648,
      includeDdClause: draft.includeDdClause,
      ddClauseNote: draft.ddClauseNote,
      idDocsMode: draft.idDocsMode,
      clientName: draft.clientName ?? null,
      businessAddress: draft.businessAddress ?? null,
      oneoffScopes: draft.oneoffScopes ?? {},
      utr: draft.utr ?? null,
      ch: meta.ch ?? null,
      savedAt: draft.savedAt ?? null,
      /* Clearance may already have been raised for this client from the wizard
         itself or from their profile. The wizard needs to know, or it carries
         on offering to send clearance on signature for an outgoing accountant
         who has already had it. Read from the link, not the draft blob, because
         it is the clearance routes that set it. */
      clearanceSentAt:
        ((link.acceptanceData ?? {}) as Record<string, unknown>).clearanceSentAt as string | undefined ?? null,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error("Error loading onboarding draft:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
