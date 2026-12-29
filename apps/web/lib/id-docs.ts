import "server-only";
import { sql } from "drizzle-orm";
import { getDb, getDocumentCompletionStatus, setDocumentReceived } from "@gns/db";
import { DOCUMENT_TYPES, REQUIRED_DOC_IDS } from "@/lib/document-types";
import { moveClientFolderToStage } from "@/lib/onedrive";
import { readIdDocsLog, readIdDocsMode, type IdDocsMode } from "@/lib/id-docs-mode";

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * Change whether a client is asked for ID, or mark one document as received.
 *
 * The client's row is locked while this runs, so two people clicking at once
 * cannot lose each other's change. An uploaded file is never altered here.
 */
export async function setIdDocs(
  token: string,
  change: { mode: IdDocsMode } | { docType: string; received: boolean },
  by: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDb();
  const done = await db.transaction(async (tx) => {
    const row = ((await tx.execute(sql`
      SELECT status, letter_meta, acceptance_data, company_name FROM onboarding_links WHERE token = ${token} FOR UPDATE
    `)) as unknown as Array<{ status: string; letter_meta: Record<string, unknown> | null; acceptance_data: Record<string, unknown> | null; company_name: string | null }>)[0];
    if (!row) return { error: "Not found" };

    if (row.status === "draft") {
      if (!("mode" in change)) return { error: "Send the letter first, then mark single documents." };
      const m = row.letter_meta ?? {};
      const next = { ...m, wizardDraft: { ...((m.wizardDraft ?? {}) as Record<string, unknown>), idDocsMode: change.mode } };
      await tx.execute(sql`UPDATE onboarding_links SET letter_meta = ${JSON.stringify(next)}::json, updated_at = now() WHERE token = ${token}`);
      return { complete: false, company: "" };
    }

    const meta = row.letter_meta ?? {}, acc = row.acceptance_data ?? {};
    const was = readIdDocsMode(meta, acc), log = { ...readIdDocsLog(meta) };
    const at = new Date().toISOString();
    const mark = async (id: string, received: boolean) => {
      const label = DOCUMENT_TYPES.find((d) => d.id === id)!.label;
      if (!(await setDocumentReceived(tx as Tx, token, id, label, received))) return;
      if (received) log[id] = { by, at }; else delete log[id];
    };

    let mode = was;
    if ("mode" in change) {
      mode = change.mode;
      if (mode === "received") for (const id of REQUIRED_DOC_IDS) await mark(id, true);
      // Leaving "already received" takes back what it marked. Single documents ticked by hand stay.
      else if (was === "received") for (const id of REQUIRED_DOC_IDS) await mark(id, false);
    } else {
      if (!REQUIRED_DOC_IDS.includes(change.docType)) return { error: "Unknown document type" };
      await mark(change.docType, change.received);
      // Undoing one must never start emailing the client by itself.
      if (!change.received && was === "received") mode = "none";
    }

    const nextMeta = { ...meta, idDocsMode: mode, idDocsLog: log };
    // The older pause button is replaced by this choice, so the two can never disagree.
    const { stopClientChase: _old, ...nextAcc } = acc;
    await tx.execute(sql`
      UPDATE onboarding_links SET letter_meta = ${JSON.stringify(nextMeta)}::json,
        acceptance_data = ${row.acceptance_data ? JSON.stringify(nextAcc) : null}::json, updated_at = now()
      WHERE token = ${token}`);
    if ("mode" in change && mode === "ask" && was !== "ask") {
      // Asked afresh: the reminder count starts again, or a client who had reached the limit would never hear from us.
      await tx.execute(sql`UPDATE document_submissions SET follow_up_count = 0, last_follow_up_at = NULL WHERE onboarding_token = ${token} AND status = 'pending'`);
    }
    const c = await getDocumentCompletionStatus(tx as Tx, token, REQUIRED_DOC_IDS);
    return { complete: c.isComplete, company: row.company_name ?? "" };
  });
  if ("error" in done) return { ok: false, error: done.error };

  if (done.complete) {
    try { await moveClientFolderToStage(done.company, "info_received"); }
    catch (e) { console.error("Stage move failed (ID status still saved):", e); }
  }
  return { ok: true };
}
