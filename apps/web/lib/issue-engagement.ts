import { readClearanceMode, type ClearanceMode } from "@/lib/clearance-mode";
import "server-only";
import { getDb, createOnboardingLink, getOnboardingLinkByToken, updateOnboardingLink } from "@gns/db";
import { tidyName } from "@/lib/format";
import { randomBytes } from "crypto";
import { getFirm } from "@/lib/firms";
import { ensureClientFolder } from "@/lib/onedrive";
import { sendTemplatedMail } from "@/lib/send-templated-mail";
import { buildLetterHtml, type LetterService, type CustomFee, type ScopeRow, type ChDetails } from "@/lib/letter-html";
import { loadEngagementLetterOverrides } from "@/lib/template-overrides.server";
import { archiveToClientFolder } from "@/lib/storage";
import { FIRMS_WITH_648, read648Taxes, type Form648Taxes } from "@/lib/form-648-shared";
import { currentDataTerms } from "@/lib/data-transfer";
import { isIdDocsMode, type IdDocsMode } from "@/lib/id-docs-mode";
import { setIdDocs } from "@/lib/id-docs";
import type { DataTerms } from "@/lib/letter-clauses";

export interface IssueInput {
  firmSlug?: string; entityId?: string; companyName?: string; companyNumber?: string;
  companyAddress?: string; directorName?: string; directorEmail?: string;
  serviceDetails?: LetterService[];
  partnerName?: string; sendMode?: string; regBody?: string;
  customFees?: CustomFee[]; scopeRows?: ScopeRow[]; ch?: ChDetails | null;
  draftToken?: string; scheduledSendAt?: string;
  paymentMethod?: string; includeAnnexA?: boolean; includeClearance?: boolean; clientType?: string;
  include648?: boolean; taxes648?: Record<string, boolean>;
  specialTerms?: string;
  workDescription?: string;
  adviceMode?: boolean;
  adviceSummary?: string;
  prevFirmName?: string; prevFirmEmail?: string;
  softwareItems?: Array<{ name: string; price: number }>;
  includeDdClause?: boolean; ddClauseNote?: string;
  clientName?: string; businessAddress?: string; utr?: string;
  oneoffScopes?: Record<string, string>;
  clientAddressStructured?: { line1?: string; line2?: string; city?: string; region?: string; postcode?: string; country?: string };
  /** An existing client signing an updated letter: they get the "updated letter" email, not the "new appointment" one. */
  renewal?: boolean;
  /** Ask the client for ID, not ask, or we already have it. Left out = ask. */
  idDocsMode?: string;
}

/**
 * Create an engagement and email the client: the one way a letter goes out,
 * used by the new-client wizard and by the Engagement Hub's batches, so both
 * send exactly the same letter. The caller checks who is asking.
 */
export async function issueEngagement(input: IssueInput, by = "Staff"): Promise<{ status: number; body: Record<string, unknown> }> {
  const {
    firmSlug,
    entityId,
    companyName,
    companyNumber,
    companyAddress,
    directorName,
    directorEmail,
    serviceDetails,
    // Letter engine options
    partnerName,
    sendMode, // 'engagement' | 'details_only' | 'proposal'
    regBody,  // 'ACCA' | 'ICAEW' — chosen letter body
    customFees,
    scopeRows,
    ch,
    draftToken, // when present, promote this in-progress draft instead of inserting a new row
    scheduledSendAt, // ISO datetime — when set to the future, hold the email until then
    // Wizard toggles + client-type data — must flow into letterMeta so the
    // letter and the engage page honour them.
    paymentMethod,   // 'dd' | 'manual'
    includeAnnexA,   // bool — include the SSC annex
    specialTerms,     // free text — terms agreed with THIS client only
    workDescription,  // free text — what was discussed about the work (no precedence)
    adviceMode,       // bool — one-off advice letter (lib/letter-advice.ts)
    adviceSummary,    // the instruction: "accept your instruction to …"
    include648,       // bool — append HMRC form 64-8 to the contract
    taxes648,         // which taxes that 64-8 authorises
    includeClearance, // bool — run professional clearance (ask for prev accountant, email them)
    prevFirmName,     // outgoing accountant, when staff already know it
    prevFirmEmail,
    renewal,
    idDocsMode,
    softwareItems,   // the individual packages behind the software line
    includeDdClause, // bool — opt-in Direct Debit clause in the letter
    ddClauseNote,    // optional note printed in that clause
    clientType,      // limited | sole_trader | btl | partnership | llp | individual
    clientName,      // business / trading / client name (non-company types)
    businessAddress, // registered/correspondence address (non-company types)
    utr,             // Unique Taxpayer Reference
    oneoffScopes,    // { [oneoffId]: scope-of-work text }
    clientAddressStructured, // structured billing address (GoCardless field shape)
  } = input;

  if (!firmSlug || !companyName || !directorEmail) {
    return { status: 400, body: { error: "Missing required fields: firmSlug, companyName, directorEmail" } };
  }

  const db = getDb();
  // Modes:
  //  engagement    — signable engagement letter
  //  proposal      — same signable letter, framed with a proposal covering note
  //  proposal_only — proposal document for review & light approval (no Direct
  //                  Debit, no e-signature, no clearance); engagement sent later
  //  details_only  — collects previous-accountant details, no contract
  const VALID = ["engagement", "proposal", "proposal_only", "details_only"];
  const mode = VALID.includes(sendMode ?? "") ? (sendMode as string) : "engagement";
  const showsLetter = mode === "engagement" || mode === "proposal" || mode === "proposal_only";
  const isProposalMode = mode === "proposal" || mode === "proposal_only";
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const resolvedEntityId = entityId && /^[0-9a-f-]{36}$/i.test(entityId) ? entityId : null;

  // If this send is promoting a saved wizard draft, reuse its row + token so
  // progress is not duplicated and the dashboard entry transitions in-place.
  const existingDraft = draftToken
    ? await db.transaction((tx) => getOnboardingLinkByToken(tx, draftToken))
    : null;
  const promoteDraft = !!existingDraft && existingDraft.status === "draft";
  if (existingDraft && !promoteDraft) {
    return { status: 409, body: { error: "This engagement letter has already been sent. Open the client from the Clients page to resend or change it." } };
  }
  const token = promoteDraft ? existingDraft!.token : randomBytes(32).toString("hex");

  const firm = getFirm(firmSlug);
  const letterRegBody = regBody === "ICAEW" || regBody === "ACCA" ? regBody : firm.regBody;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

  // Scheduling: if a valid future time is given, hold the email and let the
  // scheduled-send dispatcher deliver it when due (details_only has no letter
  // but can still be scheduled).
  const schedDate = scheduledSendAt ? new Date(scheduledSendAt) : null;
  const isScheduled = !!schedDate && !isNaN(schedDate.getTime()) && schedDate.getTime() > Date.now() + 60_000;

  const letterMeta: {
    sendMode: string; regBody: string; partnerName: string;
    customFees: CustomFee[]; scopeRows: ScopeRow[] | null;
    clientAddress: string; ch: ChDetails | null;
    clientAddressStructured?: { line1?: string; line2?: string; city?: string; region?: string; postcode?: string; country?: string };
    paymentMethod: string; includeAnnexA: boolean; includeClearance: boolean; clearanceMode: ClearanceMode; clientType: string;
    include648: boolean; taxes648?: Form648Taxes;
    specialTerms?: string;
    workDescription?: string;
    adviceMode?: boolean;
    adviceSummary?: string;
    includeDdClause: boolean; ddClauseNote: string;
    clientName?: string; utr?: string; oneoffScopes?: Record<string, string>;
    softwareItems?: Array<{ name: string; price: number }>;
    scheduledSendAt?: string; emailPending?: boolean;
    dataTerms: DataTerms; renewal?: true; idDocsMode: IdDocsMode;
  } = {
    // The Nepal and complaints wording as it stands today, kept with this letter.
    dataTerms: await currentDataTerms(firm.slug),
    ...(renewal ? { renewal: true as const } : {}),
    idDocsMode: isIdDocsMode(idDocsMode) ? idDocsMode : "ask",
    sendMode: mode,
    regBody: letterRegBody,
    partnerName: partnerName || firm.partnerName,
    customFees: customFees ?? [],
    scopeRows: scopeRows ?? null,
    clientAddress: businessAddress || companyAddress || ch?.address || "",
    clientAddressStructured: clientAddressStructured ?? undefined,
    ch: ch ?? null,
    paymentMethod: paymentMethod === "manual" ? "manual" : "dd",
    includeAnnexA: includeAnnexA !== false,
    // Stored trimmed; empty means there are none, not an empty clause.
    specialTerms: (specialTerms ?? "").toString().trim() || undefined,
    workDescription: (workDescription ?? "").toString().trim() || undefined,
    adviceMode: adviceMode === true || undefined,
    adviceSummary: (adviceSummary ?? "").toString().trim() || undefined,
    /* Opt-IN, and deliberately not `!== false` like the flags around it.
       Engagement PDFs are rebuilt from letterMeta on every request, so if a
       missing flag meant "include", every engagement already sent — and
       every one already signed — would start producing a contract with an
       HMRC authorisation the client never agreed to. It must be explicit.
       A 64-8 is also refused for a firm whose agent codes we do not hold,
       since it would authorise nothing and have to be signed again. */
    include648: include648 === true && FIRMS_WITH_648.has(firm.slug),
    taxes648:
      include648 === true && FIRMS_WITH_648.has(firm.slug)
        ? read648Taxes(taxes648)
        : undefined,
    // Default ON: excluding clearance is the deliberate exception, so an older
    // caller that never sends this field keeps the existing behaviour.
    includeClearance: includeClearance !== false,
    clearanceMode: readClearanceMode(
      { ...((existingDraft?.letterMeta as { wizardDraft?: object } | null)?.wizardDraft ?? {}), includeClearance: includeClearance !== false },
      Boolean(prevFirmName?.trim() || existingDraft?.prevAccountantEmail),
    ),
    includeDdClause: includeDdClause === true,
    ddClauseNote: (ddClauseNote ?? '').toString().trim(),
    clientType: clientType || "limited",
    ...(clientName ? { clientName } : {}),
    ...(utr ? { utr } : {}),
    // The software subscription is one line on the letter but several
    // products underneath it. Staff price each one; the client was shown only
    // the total and had no way to see what they were paying for.
    ...(Array.isArray(softwareItems) && softwareItems.length ? { softwareItems } : {}),
    ...(oneoffScopes && Object.keys(oneoffScopes).length ? { oneoffScopes } : {}),
    ...(isScheduled ? { scheduledSendAt: schedDate!.toISOString(), emailPending: true } : {}),
  };

  // Snapshot the letter exactly as issued (letter-bearing modes)
  let letterHtml: string | null = null;
  if (showsLetter) {
    const overrides = await loadEngagementLetterOverrides(firm.slug);
    letterHtml = buildLetterHtml({
      firm,
      ...overrides,
      regBody: letterRegBody,
      companyName,
      companyNumber,
      clientAddress: letterMeta.clientAddress,
      directorName,
      partnerName: letterMeta.partnerName,
      services: serviceDetails ?? [],
      customFees: customFees ?? [],
      scopeRows: scopeRows ?? undefined,
      ch: ch ?? null,
      dateStr: today,
      appUrl,
      paymentMethod: letterMeta.paymentMethod,
      includeAnnexA: letterMeta.includeAnnexA,
      specialTerms: letterMeta.specialTerms,
      workDescription: letterMeta.workDescription,
      adviceMode: (letterMeta.adviceMode) === true,
      adviceSummary: letterMeta.adviceSummary,
      dataTerms: letterMeta.dataTerms,
      includeDdClause: letterMeta.includeDdClause,
      ddClauseNote: letterMeta.ddClauseNote,
      clientType: letterMeta.clientType,
      clientName: letterMeta.clientName,
      softwareItems: letterMeta.softwareItems,
      utr: letterMeta.utr,
    });
  }

  const linkValues = {
    entityId: resolvedEntityId,
    token,
    companyNumber,
    // Tidied so a stray double space does not follow the client onto the
    // contract, the clearance letter and every generated filename.
    companyName: tidyName(companyName),
    clientEmail: directorEmail,
    directorName: tidyName(directorName) || null,
    directorEmail,
    firmSlug,
    services: (serviceDetails || []).map((s) => ({ ...s, id: s.id ?? s.name })),
    status: "sent" as const,
    sentAt: new Date(),
    expiresAt,
    resendCount: "0",
    letterMeta,
    letterHtml,
    /* Outgoing accountant, when staff already knew it at letter-writing time.
       The signing page reads these and shows them back for confirmation, so
       the client checks a detail instead of hunting for it. */
    ...(prevFirmName?.trim() ? { prevAccountantFirmName: prevFirmName.trim() } : {}),
    ...(prevFirmEmail?.trim() ? { prevAccountantEmail: prevFirmEmail.trim() } : {}),
  };

  const link = promoteDraft
    ? (await db.transaction((tx) => updateOnboardingLink(tx, existingDraft!.id, linkValues)))!
    : await db.transaction((tx) => createOnboardingLink(tx, linkValues));

  if (letterMeta.idDocsMode === "received") {
    const r = await setIdDocs(token, { mode: "received" }, by).catch((e) => ({ ok: false, error: String(e) }));
    if (!r.ok) console.error("ID documents were not marked as received (set it on the client page):", r.error);
  }

  // Archive the SENT letter to OneDrive (folder = client name) as a proper PDF
  // — non-fatal, no-op until storage is configured. Proposal-only saves as a
  // "Proposal"; engagement/proposal save as "Engagement Letter".
  let archivePath: string | null = null;
  if (showsLetter) {
    try {
      // pdf-lib (buildEngagementPdf) — the engine that runs on cPanel. The old
      // renderLetterPdf uses @react-pdf/renderer, which throws on the host, so
      // the sent letter was never archived to the client's OneDrive folder.
      const { buildEngagementPdf } = await import("@/lib/engagement-pdf");
      const pdf = await buildEngagementPdf({
        firm, regBody: letterRegBody, companyName, companyNumber,
        clientAddress: letterMeta.clientAddress, directorName,
        partnerName: letterMeta.partnerName, services: serviceDetails ?? [],
        customFees: customFees ?? [], scopeRows: scopeRows ?? undefined,
        ch: ch ?? null, dateStr: today,
        paymentMethod: letterMeta.paymentMethod,
        includeAnnexA: letterMeta.includeAnnexA,
      specialTerms: letterMeta.specialTerms,
      workDescription: letterMeta.workDescription,
      adviceMode: (letterMeta.adviceMode) === true,
      adviceSummary: letterMeta.adviceSummary,
      dataTerms: letterMeta.dataTerms,
        includeDdClause: letterMeta.includeDdClause,
        ddClauseNote: letterMeta.ddClauseNote,
        clientType: letterMeta.clientType,
        clientName: letterMeta.clientName,
        softwareItems: letterMeta.softwareItems,
        utr: letterMeta.utr,
      });
      const docLabel = mode === "proposal_only" ? "Proposal" : "Engagement Letter";
      const archived = await archiveToClientFolder({
        companyName,
        fileName: `${docLabel} - ${companyName} - ${today}.pdf`,
        content: pdf,
        mimeType: "application/pdf",
      });
      archivePath = archived ? `${archived.provider}:${archived.path}` : null;
    } catch (e) {
      console.error("Archive PDF render failed (non-fatal):", e instanceof Error ? e.message : e);
    }
  }

  const engagementUrl = `${appUrl}/onboarding/engage/${token}`;
  const expiryStr = expiresAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

  // Send the client email using the (editable) template for this mode.
  // Failure is non-fatal — the link is still created. When scheduled, the
  // email is held and the scheduled-send dispatcher delivers it when due.
  const templateKey =
    mode === "details_only" ? "client_details_request"
    : isProposalMode ? "client_proposal"
    : renewal ? "client_engagement_renewal"
    : "client_engagement";
  let emailSent = false;
  if (!isScheduled) {
    try {
      const r = await sendTemplatedMail({
        key: templateKey,
        firm,
        token,
        to: directorEmail,
        toName: directorName || undefined,
        replyTo: firm.email,
        actionUrl: engagementUrl,
        vars: {
          directorName: directorName || "Director",
          companyName,
          companyNumber: companyNumber ?? "",
          expiresAt: expiryStr,
          today,
        },
      });
      emailSent = r.ok;
      if (!r.ok) console.error("Templated email not sent:", r.error);
    } catch (emailErr) {
      console.error("Email send failed (link still created):", emailErr instanceof Error ? emailErr.message : emailErr);
    }
  }

  // Create the client's OneDrive folder NOW, at client creation — previously it
  // only appeared the first time somebody opened the OneDrive link, so a brand
  // new client had nowhere for staff to file anything. Best-effort and
  // non-blocking: the client is created whether or not OneDrive is reachable.
  void ensureClientFolder(companyName ?? "", undefined, "active")
    .then((url) => {
      if (url) console.log(`✓ OneDrive folder ready for ${companyName}`);
    })
    .catch((e) => console.error("OneDrive folder creation failed (link still created):", e));

  console.log(`✓ Onboarding link created (${mode}): ${engagementUrl} | email sent: ${emailSent} | archive: ${archivePath ?? "off"}`);

  return { status: 200, body: {
    success: true,
    token,
    linkId: link.id,
    mode,
    engagementUrl: `/onboarding/engage/${token}`,
    expiresAt: expiresAt.toISOString(),
    emailSent,
    scheduledSendAt: isScheduled ? schedDate!.toISOString() : null,
    archivePath,
  } };
}
