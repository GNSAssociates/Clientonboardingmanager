import "server-only";
import { getDb } from "@gns/db";
import { sql } from "drizzle-orm";
import type { AuthSession } from "@gns/core";
import { getSession } from "@/lib/auth/session";
import { ensureCrmTables } from "@/lib/crm-sync";

/**
 * Firms Overview: the partners' view of every client, by firm.
 *
 * Reads the platform's copy of the GNS CRM (crm_companies). The CRM's
 * `client_name` field is the firm the client is allocated to (GNS, LLP,
 * Galaxy). Tasks, staff and hours will join this when the CRM exposes them.
 */

/** Partners and admins only: this shows every firm's whole client list. */
export function partnerSession(): AuthSession | null {
  const s = getSession();
  if (!s) return null;
  return s.isAdmin || s.roles.some((r) => r === "Partner" || r === "Admin") ? s : null;
}

export const FIRM_OF: Record<string, { slug: string; label: string; color: string }> = {
  gns: { slug: "gns", label: "GNS Associates Ltd", color: "#cc2229" },
  llp: { slug: "llp", label: "GNS Associates UK LLP", color: "#1e3a8a" },
  galaxy: { slug: "galaxy", label: "Galaxy Accountants", color: "#7c3aed" },
};

/** CRM firm text → our slug. Unknown values are kept, under their own name. */
export function firmSlug(crmFirm: string | null): string {
  const f = (crmFirm ?? "").trim().toLowerCase();
  if (!f) return "unassigned";
  if (f.includes("galaxy")) return "galaxy";
  if (f.includes("llp")) return "llp";
  if (f === "gns" || f.startsWith("gns")) return "gns";
  return f;
}

export interface OverviewCompany {
  crmId: string;
  companyName: string | null;
  companyNumber: string | null;
  firm: string;
  chStatus: string | null;
  accountsDue: string | null;
  confirmationDue: string | null;
  matched: boolean;
  gone: boolean;
}

export async function loadOverview(): Promise<{ companies: OverviewCompany[]; lastSynced: string | null }> {
  await ensureCrmTables();
  const rows = (await getDb().execute(sql`
    SELECT crm_id, company_name, company_number, client_name, ch_status,
           to_char(accounts_due, 'YYYY-MM-DD') AS accounts_due,
           to_char(confirmation_due, 'YYYY-MM-DD') AS confirmation_due,
           cardinality(matched_tokens) > 0 AS matched,
           gone_at IS NOT NULL AS gone, synced_at, first_seen_at
    FROM crm_companies
    ORDER BY company_name NULLS LAST
  `)) as unknown as Array<Record<string, unknown>>;
  let last: number | null = null;
  const companies = rows.map((r) => {
    const t = Date.parse(String(r.synced_at ?? r.first_seen_at ?? ""));
    if (!Number.isNaN(t) && (last === null || t > last)) last = t;
    return {
      crmId: String(r.crm_id),
      companyName: (r.company_name as string) ?? null,
      companyNumber: (r.company_number as string) ?? null,
      firm: firmSlug((r.client_name as string) ?? null),
      chStatus: (r.ch_status as string) ?? null,
      accountsDue: (r.accounts_due as string) ?? null,
      confirmationDue: (r.confirmation_due as string) ?? null,
      matched: Boolean(r.matched),
      gone: Boolean(r.gone),
    };
  });
  return { companies, lastSynced: last === null ? null : new Date(last).toISOString() };
}
