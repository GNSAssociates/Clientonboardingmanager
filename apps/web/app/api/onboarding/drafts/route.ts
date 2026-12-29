import { NextRequest, NextResponse } from "next/server";
import { refuseUnlessOnboardingStaff } from "@/lib/auth/onboarding-staff";
import { randomBytes } from "crypto";
import { getDb, upsertDraftLink, getOnboardingLinkByToken } from "@gns/db";
import { mergeWizardDraft } from "@/lib/wizard-draft-merge";

export const dynamic = "force-dynamic";

// Autosave the in-progress onboarding wizard. Upserts a draft onboarding_links
// row keyed by token so staff can close the tab mid-flow (e.g. in the fee
// section) and resume later — with progress visible in the dashboard.
export async function POST(req: NextRequest) {
  const refused = await refuseUnlessOnboardingStaff();
  if (refused) return refused;

  try {
    const body = await req.json();
    const {
      token: incomingToken,
      firmSlug,
      step,
      companyNumber,
      companyName,
      directorName,
      directorEmail,
      services,
      prices,
      selectedOneoff,
      customFees,
      scopeRows,
      partnerName,
      sendMode,
      regBody,
      ch,
      // Fee-selection state that must survive back/forward navigation —
      // previously dropped here, which reset frequency/payment method to
      // their defaults every time the wizard was reloaded from a draft.
      frequencies,
      chFees,
      paymentMethod,
      includeInLetter,
      includeAnnexA,
      includeClearance,
      clearanceMode,
      prevFirmName,
      prevFirmEmail,
      softwareItems,
      clientType,
      clientName,
      businessAddress,
      oneoffScopes,
      utr,
      specialTerms,
      workDescription,
      adviceMode,       // bool — one-off advice letter (lib/letter-advice.ts)
      adviceSummary,    // the instruction: "accept your instruction to …"
      include648,
      taxes648,
      includeDdClause,
      ddClauseNote,
      idDocsMode,
    } = body as {
      token?: string;
      firmSlug?: string;
      step?: string;
      companyNumber?: string;
      companyName?: string;
      directorName?: string;
      directorEmail?: string;
      services?: Array<{ id: string; name: string; price: number }>;
      prices?: Record<string, number>;
      selectedOneoff?: string[];
      customFees?: Array<{ description: string; price: number }>;
      scopeRows?: Array<{ service: string; threshold: string; excess: string }>;
      partnerName?: string;
      sendMode?: string;
      regBody?: string;
      ch?: Record<string, unknown> | null;
      frequencies?: Record<string, string>;
      chFees?: Record<string, number>;
      paymentMethod?: string;
      includeInLetter?: Record<string, boolean>;
      includeAnnexA?: boolean;
      includeClearance?: boolean;
      clearanceMode?: string;
      prevFirmName?: string;
      prevFirmEmail?: string;
      softwareItems?: Array<{ name: string; price: number }>;
      clientType?: string;
      clientName?: string;
      businessAddress?: string;
      oneoffScopes?: Record<string, string>;
      utr?: string;
      specialTerms?: string;
      workDescription?: string;
      adviceMode?: boolean;
      adviceSummary?: string;
      include648?: boolean;
      taxes648?: Record<string, boolean>;
      includeDdClause?: boolean;
      ddClauseNote?: string;
      idDocsMode?: string;
    };

    if (!firmSlug) {
      return NextResponse.json({ error: "firmSlug is required" }, { status: 400 });
    }

    const token = incomingToken && incomingToken.length >= 16 ? incomingToken : randomBytes(32).toString("hex");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const db = getDb();
    const saved = await db.transaction(async (tx) => {
      const existing = await getOnboardingLinkByToken(tx, token);
      /* A letter that has gone out is no longer a draft. Pressing Back after
         sending, or a save still in flight, must not write over it. */
      if (existing && existing.status !== "draft") return null;

      const meta = (existing?.letterMeta ?? {}) as Record<string, unknown>;
      const sameCompany = !companyNumber || !existing?.companyNumber || companyNumber === existing.companyNumber;
      return upsertDraftLink(tx, {
        token,
        firmSlug,
        companyNumber: companyNumber || null,
        // The services step does not know every detail the company step does, so
        // what it leaves out is kept, unless the company itself has changed.
        companyName: companyName || (sameCompany ? existing?.companyName : null) || null,
        directorName: directorName || (sameCompany ? existing?.directorName : null) || null,
        directorEmail: directorEmail || null,
        // clientEmail is NOT NULL; use the director email while known, else empty
        clientEmail: directorEmail || "",
        services: services ?? [],
        sentAt: now,
        expiresAt,
        letterMeta: {
          ...meta,
          wizardDraft: mergeWizardDraft(meta.wizardDraft as Record<string, unknown> | undefined, {
            step, prices, selectedOneoff, customFees, scopeRows, partnerName, sendMode, regBody,
            frequencies, chFees, paymentMethod, includeInLetter, includeAnnexA, includeClearance,
            clearanceMode, prevFirmName, prevFirmEmail, softwareItems, clientType, clientName,
            businessAddress, oneoffScopes, utr, specialTerms, workDescription, adviceMode,
            adviceSummary, include648, taxes648, includeDdClause, ddClauseNote, idDocsMode,
            savedAt: now.toISOString(),
          }),
          ch: ch ?? (sameCompany ? meta.ch : null) ?? null,
        },
      });
    });

    if (!saved) {
      return NextResponse.json({ error: "This engagement has already been sent, so it is no longer a draft." }, { status: 409 });
    }

    return NextResponse.json({ success: true, token: saved.token, savedAt: now.toISOString() });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error("Error saving onboarding draft:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
