import { authorityToShow } from "@/lib/clearance-mode";
import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import {
  getDb,
  getOnboardingLinkByToken,
  updateOnboardingLink,
} from "@gns/db";
import { getFirm } from "@/lib/firms";
import { buildLetterHtml, buildSignedHtml, type LetterService, type CustomFee, type ScopeRow, type ChDetails } from "@/lib/letter-html";
import { readDataTerms } from "@/lib/letter-clauses";
import { loadEngagementLetterOverrides } from "@/lib/template-overrides.server";
import { verifyDirectDebit } from "@/lib/gocardless";
import { clientIp, engageCookieName, readEngageSession } from "@/lib/engage-session";
import { runPostAcceptanceEffects, type PostAcceptanceContext } from "@/lib/post-acceptance";
import { resolve648, read648Taxes, EMPTY_648_TAXES } from "@/lib/form-648-shared";

export const dynamic = "force-dynamic";

interface DocStatus { id: string; label: string; status: string }

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const token = params.id;
  const body = await req.json();

  const {
    prevFirmName,
    prevEmail,
    prevPhone,
    prevAddress,
    noPrevAccountant,
    directorDocs,
    companyDocs,
    signatureName,
    signatureImage,
    contactPrefs,
    authorised,
    taxes648,
    authorityFor,
  } = body as {
    prevFirmName?: string;
    prevEmail?: string;
    prevPhone?: string;
    prevAddress?: string;
    noPrevAccountant?: boolean;
    directorDocs?: DocStatus[];
    companyDocs?: DocStatus[];
    signatureName?: string;
    signatureImage?: string | null;
    contactPrefs?: string[];
    /** The 64-8 tick set as the client left it, with anything they unticked removed. */
    taxes648?: Record<string, boolean>;
    /** The accountant the signing page named, when staff had already written to them. */
    authorityFor?: string | null;
    directDebitConfirmed?: boolean | null;
    authorised?: boolean;
    confirmEmail?: string;
  };
  const { confirmEmail } = body as { confirmEmail?: string };

  try {
    const db = getDb();

    const link = await db.transaction((tx) =>
      getOnboardingLinkByToken(tx, token)
    );

    if (!link) {
      return NextResponse.json({ error: "Link not found" }, { status: 404 });
    }
    if (new Date(link.expiresAt) < new Date()) {
      return NextResponse.json({ error: "Link has expired" }, { status: 410 });
    }
    if (link.status === "accepted") {
      return NextResponse.json({ error: "Already accepted" }, { status: 409 });
    }
    if (link.status === "pending_dd") {
      return NextResponse.json({ error: "Your Direct Debit mandate is already being confirmed — please wait." }, { status: 409 });
    }

    const meta = (link.letterMeta ?? {}) as {
      sendMode?: string; partnerName?: string; customFees?: CustomFee[];
      scopeRows?: ScopeRow[]; clientAddress?: string; ch?: ChDetails | null; regBody?: string;
      paymentMethod?: string; includeAnnexA?: boolean; clientType?: string;
      clientName?: string; utr?: string; softwareItems?: Array<{ name: string; price: number }>;
      includeClearance?: boolean;
      specialTerms?: string;
      workDescription?: string;
      adviceMode?: boolean;
      adviceSummary?: string;
    };
    const before = (link.acceptanceData ?? {}) as Record<string, unknown>;
    /* Who the client authorises by signing. Asked: the firm they gave. Not
       asked: only the firm their page named, and only if that is still the one
       on file, so nobody signs for an accountant they were not shown. */
    const shown = authorityToShow(link);
    const authorises = (meta.sendMode ?? "engagement") === "proposal_only" ? null
      : meta.includeClearance !== false ? (noPrevAccountant ? null : prevFirmName?.trim() || null)
      : shown && authorityFor === shown ? shown : null;
    const isManualPayment = meta.paymentMethod === "manual";
    /* Staff can exclude professional clearance for a client whose handover they
       are arranging by email themselves. The signing page then never asks for
       the previous accountant, so this must not be validated as missing here —
       and nothing downstream (clearance record, email to the outgoing firm,
       client authority letter) should fire. Absent = included, so letters
       issued before this flag existed behave exactly as they do today. */
    const includeClearance = meta.includeClearance !== false;
    // details_only  → collects prev-accountant details only
    // proposal_only → client approves the proposal (light: no DD/clearance/docs)
    // engagement/proposal → full signable contract
    const rawMode = meta.sendMode ?? "engagement";
    const mode = rawMode === "details_only" ? "details_only"
      : rawMode === "proposal_only" ? "proposal_only"
      : "engagement";
    const firm = getFirm(link.firmSlug || "gns");
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const now = new Date();
    const today = now.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

    // ── Validation ────────────────────────────────────────────────────────────
    // Proposal-only doesn't collect previous-accountant details.
    if (mode !== "proposal_only" && includeClearance && !noPrevAccountant
        && (!prevFirmName?.trim() || !prevEmail?.trim() || !prevAddress?.trim())) {
      return NextResponse.json(
        { error: "Your previous accountant's firm name, email and postal address are all required — or tick that you do not have one." },
        { status: 400 },
      );
    }

    // Only the person the link was emailed to may sign — the signer must
    // confirm the email address the signing link was issued to.
    /* Two ways to prove it: the signed 2FA session cookie this browser was
       issued when the client entered the emailed code, or the confirmed email
       address. The cookie is the stronger of the two AND the one that survives
       a refresh or the trip to GoCardless — which is exactly what used to fail
       here, rejecting clients whose mandate was perfectly fine. */
    const normalise = (s: string | undefined | null) => (s ?? "").trim().toLowerCase();
    const engageSession = readEngageSession(
      req.cookies.get(engageCookieName(token))?.value,
      token,
      clientIp(req),
    );
    /* THE EMAILED CODE IS THE GATE, AND NOW IT IS THE ONLY GATE.
       This also accepted a matching email address instead — but the public link
       endpoint returned that very address to anyone holding the token, so the
       two cancelled out and the code protected nothing: a forwarded link was
       enough to sign an engagement, a 64-8 and an authority letter in the
       client's name. A client whose proof has expired requests a new code,
       which is what the message below already told them to do. */
    if (!engageSession.valid) {
      return NextResponse.json(
        {
          error: engageSession.reason === "expired"
            ? "Your verification has expired — please request a new code and sign again. Nothing you entered has been lost."
            : "Email verification failed — please enter the email address this letter was sent to",
        },
        { status: 403 }
      );
    }

    // Both modes are signed: engagement signs the contract, details-only signs
    // the authorisation to approach the previous accountant.
    if (!authorised) {
      return NextResponse.json({ error: "Declaration not accepted" }, { status: 400 });
    }
    /* A drawn or uploaded signature arrives as a data URL. It is written
       straight into the signed letter, so accept ONLY a PNG data URL of a
       sensible size — never an arbitrary string, which would otherwise be an
       HTML injection into a legal document, and never a remote URL, which
       would leave the letter depending on someone else's server. */
    const signatureImageOk =
      typeof signatureImage === "string" &&
      /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(signatureImage) &&
      signatureImage.length <= 1_500_000;
    const safeSignatureImage = signatureImageOk ? signatureImage : null;

    /* SAY SO, RATHER THAN SIGNING SOMETHING ELSE.
       A client who draws or photographs their signature sees it in the preview.
       If it failed validation here — a phone photo can exceed the size cap
       easily — it was silently replaced by the typed name in script, and the
       response still said success. They would only discover that the executed
       contract carries a different signature by opening it. Refuse instead, and
       tell them what to do about it. */
    if (typeof signatureImage === "string" && signatureImage.trim() && !signatureImageOk) {
      return NextResponse.json(
        {
          error: "Your signature image could not be accepted — it may be too large. "
            + "Please draw it again, upload a smaller image, or switch to Type and enter your name.",
        },
        { status: 400 },
      );
    }

    if (!signatureName || signatureName.trim().length < 2) {
      return NextResponse.json({ error: "Signature (typed full name) is required" }, { status: 400 });
    }
    // ── Direct Debit gate (server-authoritative) ─────────────────────────────
    // The client sets up the mandate on GoCardless's hosted page (Billing
    // Requests) BEFORE signing. We never see bank details — we verify with
    // GoCardless that the billing request is fulfilled (a mandate exists), and
    // refuse to record the signature otherwise. This enforces the firm's rule:
    // "if DD is not succeeded, the engagement cannot be signed."
    const acc = (link.acceptanceData ?? {}) as Record<string, unknown>;
    const storedGc = (acc.gocardless ?? {}) as Record<string, unknown>;
    let ddMandateId = (storedGc.mandateId as string | undefined) ?? undefined;
    let ddConfirmed = Boolean(storedGc.ddConfirmed);
    let ddMandateStatus = (storedGc.mandateStatus as string | undefined) ?? undefined;
    if (mode === "engagement" && !isManualPayment) {
      const billingRequestId = storedGc.billingRequestId as string | undefined;
      /* Re-verify on EVERY signature, including when the stored flag already
         says confirmed. It used to re-check only when the flag was false, so a
         mandate cancelled after confirmation still let the client sign — the
         firm's rule ("if DD is not succeeded, the engagement cannot be signed")
         inverted, because a billing request stays `fulfilled` for ever no
         matter what becomes of the mandate it produced.

         A mandate GoCardless positively reports as dead blocks the signature.
         An unreachable API falls back to the stored flag rather than blocking
         every client for the length of a GoCardless outage. */
      if (billingRequestId || ddMandateId) {
        const v = await verifyDirectDebit(link.firmSlug || "gns", {
          billingRequestId,
          mandateId: ddMandateId,
        });
        if (v.reachable) {
          ddConfirmed = v.ok;
          ddMandateId = v.mandateId ?? ddMandateId;
          ddMandateStatus = v.mandateStatus ?? ddMandateStatus;
        }
      }
      if (!ddConfirmed) {
        return NextResponse.json(
          {
            error: ddMandateStatus && ddMandateStatus !== "not_found"
              ? `Your Direct Debit mandate is "${ddMandateStatus}" and cannot be used. Please set it up again before signing.`
              : "Please set up your Direct Debit with GoCardless before signing — it has not been confirmed yet.",
          },
          { status: 400 }
        );
      }
    }

    // ── E-signature audit trail (UK eIDAS / ECA 2000) ─────────────────────────
    const ipAddress = (req.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim()
      || req.headers.get("x-real-ip") || "unknown";
    const userAgent = req.headers.get("user-agent") ?? "unknown";

    // The letter as presented — hash forms the tamper-evidence fingerprint
    let letterHtml = link.letterHtml ?? null;
    if (!letterHtml && mode === "engagement") {
      const overrides = await loadEngagementLetterOverrides(firm.slug);
      letterHtml = buildLetterHtml({
        firm,
        ...overrides,
        regBody: meta.regBody ?? firm.regBody,
        companyName: link.companyName ?? "",
        companyNumber: link.companyNumber ?? undefined,
        clientAddress: meta.clientAddress,
        directorName: link.directorName ?? undefined,
        partnerName: meta.partnerName,
        services: (link.services ?? []) as LetterService[],
        customFees: meta.customFees ?? [],
        scopeRows: meta.scopeRows ?? undefined,
        ch: meta.ch ?? null,
        dateStr: new Date(link.sentAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
        appUrl,
        paymentMethod: meta.paymentMethod,
        includeAnnexA: meta.includeAnnexA,
        specialTerms: meta.specialTerms,
        workDescription: meta.workDescription,
        adviceMode: (meta.adviceMode) === true,
        adviceSummary: meta.adviceSummary,
        dataTerms: readDataTerms(link.letterMeta),
        clientType: meta.clientType,
        clientName: meta.clientName,
        softwareItems: meta.softwareItems,
        utr: meta.utr,
      });
    }
    const documentSha256 = letterHtml ? createHash("sha256").update(letterHtml).digest("hex") : undefined;

    // ── GoCardless Direct Debit — the mandate was already created and confirmed
    //    on GoCardless's hosted page (verified above), so there is nothing to
    //    submit here. We simply carry the confirmed mandate/billing-request ids
    //    forward into the acceptance record. No "pending_dd" wait is needed. ──
    const gcResult: Record<string, unknown> | null =
      (mode === "engagement" && !isManualPayment)
        ? { ...storedGc, configured: true, success: true, ddConfirmed, mandateId: ddMandateId }
        : null;
    const pendingDd = false;

    // ── Signed copy with audit certificate ────────────────────────────────────
    // Built BEFORE the status write: it's pure CPU work, and the status write
    // must not land without the mandate id beside it (see the single write below).
    const ddSummary = ddMandateId
      ? `GoCardless Direct Debit mandate ${ddMandateId} (confirmed)`
      : null;
    let signedHtml: string | null = null;
    if (mode === "engagement" && letterHtml) {
      const metaAll = (link.letterMeta ?? {}) as Record<string, unknown>;
      signedHtml = buildSignedHtml(letterHtml, {
        signatureName: signatureName!.trim(),
        signatureImage: safeSignatureImage,
        signedAtIso: now.toISOString(),
        signerEmail: link.clientEmail,
        companyName: link.companyName ?? "",
        companyNumber: link.companyNumber ?? undefined,
        ipAddress,
        userAgent,
        documentSha256,
        contactPrefs: contactPrefs ?? [],
        ddSummary,
        token,
        // Agreement history for the audit report
        firmName: firm.legalName,
        firmEmail: firm.email,
        createdAtIso: link.sentAt ? new Date(link.sentAt).toISOString() : null,
        emailedAtIso: link.sentAt ? new Date(link.sentAt).toISOString() : null,
        firstViewedAtIso: (metaAll.firstViewedAt as string) ?? null,
        firstViewIp: (metaAll.firstViewIp as string) ?? null,
      });
    }

    // ── Mark accepted (or "pending_dd" when a mandate is gating this), and
    //    persist the acceptance record — in ONE write.
    //
    //    These must be atomic: the GoCardless webhook locates a client by the
    //    mandate id inside acceptanceData, so if the status landed first and
    //    the mandate id only afterwards, an "active" webhook arriving in that
    //    window would match nothing, be skipped, and strand the client in
    //    pending_dd forever. Sandbox mandates activate in seconds, so that
    //    window is realistically hit. Splitting it also risked the webhook's
    //    masking of the bank details being clobbered by the second write.
    await db.transaction((tx) =>
      updateOnboardingLink(tx, link.id, {
        status: pendingDd ? "pending_dd" : "accepted",
        acceptedAt: pendingDd ? null : now,
        /* A client who was not asked said nothing about their accountant, so
           what staff entered by hand stays as it is. */
        ...(includeClearance ? {
          prevAccountantEmail: noPrevAccountant ? null : (prevEmail || null),
          prevAccountantFirmName: noPrevAccountant ? null : (prevFirmName || null),
        } : {}),
        signedHtml,
        acceptanceData: {
          mode,
          signatureName: signatureName || link.directorName || null,
          signatureImage: safeSignatureImage,
          signedAt: now.toISOString(),
          contactPrefs: contactPrefs ?? [],
          gocardless: gcResult,
          directorDocs: directorDocs ?? [],
          companyDocs: companyDocs ?? [],
          ...(includeClearance ? {
            prevPhone: noPrevAccountant ? null : (prevPhone || null),
            prevFirmAddress: noPrevAccountant ? null : (prevAddress || null),
          } : { prevPhone: before.prevPhone ?? null, prevFirmAddress: before.prevFirmAddress ?? null, prevEnteredBy: before.prevEnteredBy }),
          // Kept, so the same accountant is never sent a second request.
          clearanceSentAt: before.clearanceSentAt,
          clearanceSentBy: before.clearanceSentBy,
          authorityFor: authorises,
          clearanceSentWithoutClientAuthority: before.clearanceSentWithoutClientAuthority,
          /* What the client actually authorised on the 64-8, frozen here.
             The signed contract is re-rendered from this, not from the
             engagement's current settings, so nothing changed afterwards can
             add an authorisation they did not give or remove one they did.
             The client's own unticking is respected: their submitted set is
             intersected with what the engagement offered, so they can narrow
             the authorisation but never widen it beyond what was on the form
             they were shown. */
          form648: (() => {
            const offered = resolve648({ letterMeta: link.letterMeta as Record<string, unknown> | null, signed: false });
            if (!offered.included) return undefined;
            const chosen = read648Taxes(taxes648);
            const agreed = { ...EMPTY_648_TAXES };
            for (const key of Object.keys(agreed) as Array<keyof typeof agreed>) {
              agreed[key] = offered.taxes[key] && chosen[key];
            }
            return { included: true, taxes: agreed };
          })(),
          audit: { ipAddress, userAgent, documentSha256 },
        },
      })
    );

    const postCtx: PostAcceptanceContext = {
      link: { ...link, letterMeta: (link.letterMeta ?? {}) as Record<string, unknown> },
      token, mode, firm, meta, appUrl, today, now,
      signatureName: signatureName!.trim(),
      signatureImage: safeSignatureImage,
      contactPrefs: contactPrefs ?? [],
      directorDocs: directorDocs ?? [],
      companyDocs: companyDocs ?? [],
      prevFirmName, prevEmail, prevPhone, prevFirmAddress: prevAddress, noPrevAccountant,
      includeClearance,
      // Staff may have raised clearance already; do not email the outgoing firm twice.
      clearanceAlreadySent: Boolean(before.clearanceSentAt),
      ipAddress, userAgent, documentSha256, ddSummary, signedHtml,
    };
    const postResult = await runPostAcceptanceEffects(postCtx);

    return NextResponse.json({
      success: true,
      mode,
      signedLetterUrl: postResult.signedLetterUrl,
      uploadUrl: postResult.uploadUrl,
      gocardless: gcResult ? { success: true } : null,
      message: postResult.message,
    });
  } catch (error) {
    console.error("Error accepting engagement:", error);
    return NextResponse.json({ error: "Failed to accept engagement" }, { status: 500 });
  }
}
