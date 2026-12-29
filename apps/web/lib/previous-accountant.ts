import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@gns/db";
import { type ClearanceMode } from "@/lib/clearance-mode";

export interface PrevDetails { firmName: string; email: string; phone: string; address: string }

/**
 * Staff: choose who deals with the previous accountant, or enter their details
 * by hand. Sends nothing itself, and does not touch the letter.
 *
 * The client's row is locked, so two people saving at once cannot lose each
 * other's change.
 */
export async function setPreviousAccountant(
  token: string,
  change: { mode?: ClearanceMode; details?: PrevDetails },
  by: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  return getDb().transaction(async (tx) => {
    const row = ((await tx.execute(sql`
      SELECT status, letter_meta, acceptance_data, prev_accountant_firm_name AS firm_name, prev_accountant_email AS email
      FROM onboarding_links WHERE token = ${token} FOR UPDATE
    `)) as unknown as Array<{
      status: string; letter_meta: Record<string, unknown> | null; acceptance_data: Record<string, unknown> | null;
      firm_name: string | null; email: string | null;
    }>)[0];
    if (!row) return { ok: false, status: 404, error: "Not found" };

    let meta = row.letter_meta ?? {};
    let acc = row.acceptance_data;
    let firmName = row.firm_name, email = row.email;
    // Before sending, the wizard's copy is the one that ends up in the letter.
    const set = (values: Record<string, unknown>) => {
      meta = row.status === "draft"
        ? { ...meta, wizardDraft: { ...((meta.wizardDraft ?? {}) as Record<string, unknown>), ...values } }
        : { ...meta, ...values };
    };

    if (change.mode) {
      if (row.status !== "draft" && row.status !== "sent") {
        return { ok: false, status: 409, error: "The client has already signed, so they can no longer be asked. Enter the details below instead." };
      }
      set({ clearanceMode: change.mode, includeClearance: change.mode === "client" });
    }

    if (change.details) {
      const d = change.details;
      firmName = d.firmName || null;
      email = d.email || null;
      if (row.status === "draft") set({ prevFirmName: d.firmName, prevFirmEmail: d.email });
      acc = {
        ...(acc ?? {}), prevPhone: d.phone || null, prevFirmAddress: d.address || null,
        // The client may have ticked "none" at signing; staff now know better.
        ...(firmName || email ? { noPrevAccountant: false } : {}),
        prevEnteredBy: { by, at: new Date().toISOString() },
      };
      // Follow-ups already running go to the corrected address from now on.
      if (firmName && email) {
        await tx.execute(sql`
          UPDATE professional_clearance_requests SET prev_firm_name = ${firmName}, prev_firm_email = ${email}
          WHERE link_token = ${token} AND status IN ('sent', 'chased')`);
      }
    }

    await tx.execute(sql`
      UPDATE onboarding_links SET letter_meta = ${JSON.stringify(meta)}::json,
        acceptance_data = ${acc ? JSON.stringify(acc) : null}::json,
        prev_accountant_firm_name = ${firmName}, prev_accountant_email = ${email}, updated_at = now()
      WHERE token = ${token}`);
    return { ok: true };
  });
}
