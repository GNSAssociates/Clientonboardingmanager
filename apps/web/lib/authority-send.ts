import "server-only";
import { sql } from "drizzle-orm";
import { getDb, getOnboardingLinkByToken, listClearanceRequestsByLinkToken } from "@gns/db";
import { authorisedAccountant } from "@/lib/clearance-mode";
import { buildAuthorityLetterPdf, authorityLetterFilename } from "@/lib/authority-letter-pdf";
import { buildClearancePdf, clearancePdfFilename } from "@/lib/clearance-pdf";
import { getFirm } from "@/lib/firms";
import { sendTemplatedMail } from "@/lib/send-templated-mail";
import { archiveToClientFolder } from "@/lib/storage";

type Result = { ok: true; sentTo: string; pdf: Buffer; filename: string } | { ok: false; status: number; error: string };
const no = (status: number, error: string): Result => ({ ok: false, status, error });
const AUTHORITY = "Client authority letter", CLEARANCE = "Professional clearance letter";

/**
 * Send the client's signed authority to an accountant who was asked for
 * clearance before the client had signed. Goes once, and only for the firm the
 * client authorised (see authorisedAccountant).
 *
 * `auto` is the send at signing. It keeps quiet when staff stopped the
 * follow-ups or everything has already arrived; the button on the client page
 * does not.
 */
export async function sendAuthorityLetter(token: string, opts: { auto: boolean }): Promise<Result> {
  const db = getDb();
  const link = await db.transaction((tx) => getOnboardingLinkByToken(tx, token));
  if (!link) return no(404, "Not found");
  const authorised = authorisedAccountant(link);
  if (!authorised) return no(409, "The client has not signed an authority for this accountant.");

  const request = (await db.transaction((tx) => listClearanceRequestsByLinkToken(tx, token)))[0];
  if (!request) return no(409, "No clearance request has been sent yet.");
  const rd = (request.responseData ?? {}) as { stopChase?: boolean; authorityLetterIncluded?: boolean };
  if (rd.authorityLetterIncluded) return no(409, "The authority letter has already been sent.");
  if (opts.auto && (rd.stopChase || request.receivedAt || !["sent", "chased"].includes(request.status))) {
    return no(409, "Emails to this accountant are stopped or finished.");
  }

  const was = (request.prevFirmEmail ?? "").trim();
  const to = (link.prevAccountantEmail ?? "").trim() || was;
  if (!to) return no(400, "There is no email address for the previous accountant.");
  // The address was corrected since, so that firm never saw our first letter.
  const moved = to.toLowerCase() !== was.toLowerCase();

  const firm = getFirm(link.firmSlug || "gns");
  const meta = (link.letterMeta ?? {}) as { clientAddress?: string; partnerName?: string };
  const acc = (link.acceptanceData ?? {}) as { prevFirmAddress?: string; signedAt?: string };
  const date = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const shared = {
    firm, clientName: link.companyName ?? "", companyNumber: link.companyNumber ?? undefined, directorName: link.directorName ?? undefined,
    prevFirmName: authorised, prevFirmAddress: acc.prevFirmAddress || undefined,
  };
  const pdf = await buildAuthorityLetterPdf({ ...shared, clientAddress: meta.clientAddress, today: date(new Date(acc.signedAt ?? link.acceptedAt ?? Date.now())) });
  const filename = authorityLetterFilename(shared.clientName || "Client");
  const attachments = [{ filename, content: pdf, contentType: "application/pdf" }];
  if (moved) {
    attachments.unshift({
      filename: clearancePdfFilename(shared.clientName || "Client"), contentType: "application/pdf",
      content: await buildClearancePdf({ ...shared, partnerName: meta.partnerName, today: date(new Date()) }),
    });
  }

  // Claimed before sending, so signing and the button can never both send it.
  const claimed = (await db.execute(sql`
    UPDATE professional_clearance_requests
    SET response_data = COALESCE(response_data, '{}'::jsonb) || '{"authorityLetterIncluded": true}'::jsonb, updated_at = now()
    WHERE id = ${request.id} AND (response_data->>'authorityLetterIncluded') IS DISTINCT FROM 'true' RETURNING id
  `)) as unknown as unknown[];
  if (claimed.length === 0) return no(409, "The authority letter has already been sent.");

  let error: string | null = null;
  try {
    const r = await sendTemplatedMail({
      key: "prev_authority_letter", firm, token, to, toName: authorised, replyTo: firm.email, attachments,
      noGlobalCc: true, // professional to professional, as with the request itself
      vars: { companyName: shared.clientName, companyNumber: link.companyNumber ?? "", directorName: link.directorName ?? "", prevFirmName: authorised },
    });
    if (!r.ok) error = r.error ?? "send failed";
  } catch (e) { error = e instanceof Error ? e.message : String(e); }
  if (error) {
    await db.execute(sql`UPDATE professional_clearance_requests SET response_data = response_data || '{"authorityLetterIncluded": false}'::jsonb WHERE id = ${request.id}`);
    console.error("Authority letter not sent:", error);
    return no(502, `The email to ${to} failed: ${error}`);
  }

  const sent = moved ? [CLEARANCE, AUTHORITY] : [AUTHORITY];
  await db.execute(sql`
    UPDATE professional_clearance_requests SET prev_firm_name = ${authorised}, prev_firm_email = ${to},
      response_data = response_data || jsonb_build_object('authorityLetterSentAt', ${new Date().toISOString()}::text,
        'attachmentsSent', (SELECT jsonb_agg(DISTINCT v) FROM jsonb_array_elements_text(
          COALESCE(response_data->'attachmentsSent', '[]'::jsonb) || ${JSON.stringify(sent)}::jsonb) v))
    WHERE id = ${request.id}`).catch((e) => console.error("Authority letter sent, but the record was not updated:", e));
  await archiveToClientFolder({
    companyName: shared.clientName || "client", fileName: `${filename.replace(/\.pdf$/i, "")} - ${date(new Date())}.pdf`, content: pdf, mimeType: "application/pdf",
  }).catch((e) => console.warn("Authority letter archive failed (non-fatal):", e instanceof Error ? e.message : e));
  return { ok: true, sentTo: to, pdf, filename };
}
