import { refuseUnlessOnboardingStaff } from "@/lib/auth/onboarding-staff";
import { NextRequest, NextResponse } from "next/server";
import { getDb, getOnboardingLinkByToken, getDocumentSubmissions, listClearanceRequestsByLinkToken } from "@gns/db";
import { isDocHeld, readIdDocsLog, readIdDocsMode } from "@/lib/id-docs-mode";
import { authorisedAccountant, readClearanceMode, readableMeta } from "@/lib/clearance-mode";
import { DOCUMENT_TYPES, REQUIRED_DOC_IDS } from "@/lib/document-types";
import { getSession } from "@/lib/auth/session";
import { engagementEditState } from "@/lib/engagement-edit-gate";

export const dynamic = "force-dynamic";

// Staff-only: full client record export (JSON) — bank details masked.
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const refused = await refuseUnlessOnboardingStaff();
  if (refused) return refused;

  const db = getDb();
  const link = await db.transaction((tx) => getOnboardingLinkByToken(tx, params.id));
  if (!link) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Real upload state from the document portal — not the client's INTENTION at
  // signing ("I'll send it later"), which is all acceptanceData holds. Staff need
  // to see what has actually arrived and what is genuinely outstanding.
  const submissions = await db
    .transaction((tx) => getDocumentSubmissions(tx, params.id))
    .catch(() => [] as Awaited<ReturnType<typeof getDocumentSubmissions>>);

  // Non-fatal: a client with no clearance simply has none to show.
  const clearanceRequests = await db
    .transaction((tx) => listClearanceRequestsByLinkToken(tx, params.id))
    .catch(() => [] as Awaited<ReturnType<typeof listClearanceRequestsByLinkToken>>);

  const acc = (link.acceptanceData ?? {}) as Record<string, unknown>;
  const lm = readableMeta(link.status, link.letterMeta);
  const dd = acc.directDebit as { accountName?: string; accountNumber?: string; sortCode?: string; bankAddress?: string } | null;
  // What was actually sent to the client — drives the granular status view so a
  // "details only" authority signature isn't shown as a signed engagement.
  const sendMode = (lm.sendMode as string) ?? "engagement";
  const paymentMethod = (lm.paymentMethod as string) ?? "dd";

  const details = {
    company: {
      name: link.companyName,
      number: link.companyNumber,
      // Needed so a repeat engagement can be pre-filled rather than re-keyed.
      address: (lm.clientAddress as string) ?? null,
      clientType: (lm.clientType as string) ?? null,
    },
    director: {
      name: link.directorName,
      email: link.clientEmail,
    },
    firm: link.firmSlug,
    sendMode,
    paymentMethod,
    // Needed by the client screen so the clearance toggle shows its real state.
    includeClearance: (lm.includeClearance as boolean | undefined) !== false,
    clearanceMode: readClearanceMode(lm, Boolean(link.prevAccountantFirmName || link.prevAccountantEmail)),
    authorisedAccountant: authorisedAccountant(link),
    draftStep: link.status === "draft" ? ((lm.step as string) ?? "services") : null,
    // Shown and edited on the client screen, so it has to come back.
    specialTerms: (lm.specialTerms as string) ?? null,
    workDescription: (lm.workDescription as string) ?? null,
    adviceMode: ((lm.adviceMode)) === true,
    adviceSummary: (lm.adviceSummary as string) ?? null,
    /* Whether fees and services can still be changed, and if not, why.
       Decided from what the CLIENT has done, so the screen can say so rather
       than offering an edit that the API would then refuse. */
    editState: engagementEditState(link),
    engagement: {
      status: link.status,
      sentAt: link.sentAt,
      acceptedAt: link.acceptedAt,
      expiresAt: link.expiresAt,
      // The wizard keeps how often each fee is charged beside a draft's services.
      services: link.status === "draft"
        ? ((link.services ?? []) as Array<{ id?: string; frequency?: string }>).map((s) => ({
            ...s, frequency: s.frequency ?? ((lm.frequencies ?? {}) as Record<string, string>)[s.id ?? ""],
          }))
        : link.services,
      signatureName: acc.signatureName ?? null,
      signedAt: acc.signedAt ?? null,
      contactPreferences: acc.contactPrefs ?? [],
    },
    /* What clearance has actually gone out for this client, and what went
       with it. Clearance can be raised from three places now, so without this
       the client area gave no sign it had happened at all — the fee-earner
       would have had to go hunting in the clearance tracker. */
    clearance: clearanceRequests.map((c) => {
      const rd = (c.responseData ?? {}) as Record<string, unknown>;
      return {
        id: c.id,
        prevFirmName: c.prevFirmName,
        prevFirmEmail: c.prevFirmEmail,
        status: c.status,
        sentAt: c.sentAt,
        receivedAt: c.receivedAt,
        nextChaseAt: c.nextChaseAt,
        stopChase: rd.stopChase === true,
        attachmentsSent: (rd.attachmentsSent as string[]) ?? null,
        authorityLetterIncluded: rd.authorityLetterIncluded as boolean | undefined ?? null,
        raisedByStaff: (rd.raisedByStaff as string) ?? null,
        href: c.caseId ? `/staff/cases/${c.caseId}/clearance` : `/staff/clearance/${c.id}`,
      };
    }),
    previousAccountant: {
      firmName: link.prevAccountantFirmName,
      email: link.prevAccountantEmail,
      enteredBy: (acc.prevEnteredBy as { by?: string } | undefined)?.by ?? null,
      phone: acc.prevPhone ?? null,
      address: (acc.prevFirmAddress as string) ?? null,
      // The client can declare they have none — that is "complete", not "missing".
      noPreviousAccountant: acc.noPrevAccountant === true,
      missing: acc.noPrevAccountant === true
        ? []
        : ([
            ["Firm name", link.prevAccountantFirmName],
            ["Email", link.prevAccountantEmail],
            ["Phone", acc.prevPhone],
            ["Address", acc.prevFirmAddress],
          ] as Array<[string, unknown]>)
            .filter(([, v]) => !v || String(v).trim() === "")
            .map(([label]) => label),
    },
    // Direct Debit is set up on GoCardless's hosted page, so we never receive or
    // store bank details. Only the mandate outcome is reportable. `directDebit`
    // stays for older records captured before that change.
    directDebit: dd ? {
      accountName: dd.accountName ?? null,
      accountNumber: dd.accountNumber ?? null,
      sortCode: dd.sortCode ?? null,
      bankAddress: dd.bankAddress ?? null,
      gocardless: acc.gocardless ?? null,
    } : null,
    gocardless: acc.gocardless ?? null,
    documents: {
      director: acc.directorDocs ?? [],
      company: acc.companyDocs ?? [],
    },
    // What was asked for vs what has actually arrived.
    uploadedDocs: {
      required: REQUIRED_DOC_IDS.length,
      receivedRequired: REQUIRED_DOC_IDS.filter((id) =>
        submissions.some((r) => r.docType === id && isDocHeld(r.status)),
      ).length,
      items: DOCUMENT_TYPES.map((dt) => {
        const row = submissions.find((r) => r.docType === dt.id);
        return {
          id: dt.id,
          label: dt.label,
          required: dt.required,
          received: isDocHeld(row?.status),
          // Set when staff recorded it rather than the client uploading it.
          receivedBy: row?.status === "received" ? readIdDocsLog(lm)[dt.id]?.by ?? "Staff" : null,
          fileName: row?.fileName ?? null,
          uploadedAt: row?.uploadedAt ?? null,
        };
      }),
    },
    idDocsMode: readIdDocsMode(lm, acc),
    idReminders: {
      sent: Math.max(0, ...submissions.map((r) => r.followUpCount ?? 0)),
      lastAt: submissions.map((r) => r.lastFollowUpAt).filter(Boolean).sort((a, b) => +new Date(b!) - +new Date(a!))[0] ?? null,
    },
    audit: acc.audit ?? null,
  };

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (req.nextUrl.searchParams.get("download") === "1") {
    const name = `Client Details - ${(link.companyName ?? "client").replace(/[\\/:*?"<>|]/g, "-")}.json`;
    headers["Content-Disposition"] = `attachment; filename="${name}"`;
  }
  return new NextResponse(JSON.stringify(details, null, 2), { headers });
}
