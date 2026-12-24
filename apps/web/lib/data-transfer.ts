import "server-only";
import { getDb } from "@gns/db";
import { sql } from "drizzle-orm";
import { getFirm } from "@/lib/firms";
import type { DataTerms } from "@/lib/letter-clauses";
import { safeguardsGap, type FirmCompliance } from "@/lib/hub-rules";

/**
 * Each firm's paperwork for letting the Nepal company work on client records,
 * recorded in the Engagement Hub. It decides two things: what a new letter may
 * say about Nepal, and whether that firm may send letters in bulk.
 */
let ready: Promise<void> | null = null;
export function ensureComplianceTable(): Promise<void> {
  ready ??= getDb().execute(sql.raw(`CREATE TABLE IF NOT EXISTS engagement_compliance (
      firm text PRIMARY KEY, idta_signed_on date, tra_done_on date, dpa_signed_on date,
      ico_number text, kept_at text, updated_by text, updated_at timestamptz NOT NULL DEFAULT now())`))
    .then(() => undefined).catch((e) => { ready = null; throw e; });
  return ready;
}

export async function loadCompliance(): Promise<FirmCompliance[]> {
  await ensureComplianceTable();
  const rows = (await getDb().execute(sql`SELECT firm, idta_signed_on::text, tra_done_on::text, dpa_signed_on::text,
    ico_number, kept_at, updated_by, updated_at FROM engagement_compliance`)) as unknown as Array<Record<string, string | null>>;
  return ["gns", "llp", "galaxy"].map((firm) => {
    const r = rows.find((x) => x.firm === firm);
    return {
      firm, idtaSignedOn: r?.idta_signed_on ?? null, traDoneOn: r?.tra_done_on ?? null, dpaSignedOn: r?.dpa_signed_on ?? null,
      icoNumber: r?.ico_number ?? getFirm(firm).icoNumber ?? null, keptAt: r?.kept_at ?? null,
      updatedBy: r?.updated_by ?? null, updatedAt: r?.updated_at ? new Date(r.updated_at).toISOString() : null,
    };
  });
}

/**
 * The data protection wording for a letter issued now. Every letter says the
 * transfer agreement is signed (confirmed by the partners, 24 Dec 2026). The risk
 * assessment and processor contract are named only when all three are recorded.
 */
export async function currentDataTerms(firmSlug: string): Promise<DataTerms> {
  try {
    const c = (await loadCompliance()).find((x) => x.firm === getFirm(firmSlug).slug);
    if (!c) return { v: 5 };
    const paperwork = safeguardsGap(c).filter((g) => g !== "ico").length === 0;
    return { v: 5, ...(paperwork && c.idtaSignedOn ? { idtaSignedOn: c.idtaSignedOn } : {}), ...(c.icoNumber ? { icoNumber: c.icoNumber } : {}) };
  } catch (e) {
    console.error("data transfer record not read; the letter names the transfer agreement only:", e);
    return { v: 5 };
  }
}
