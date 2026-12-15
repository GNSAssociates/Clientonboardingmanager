import "server-only";
import { getDb } from "@gns/db";
import { sql } from "drizzle-orm";
import type { AuthSession } from "@gns/core";
import { getSession } from "@/lib/auth/session";
import { ensureCrmTables } from "@/lib/crm-sync";

/**
 * Firms Overview: the partners' view of every client, by firm.
 *
 * One row per client, joining what the platform knows:
 *   - the GNS CRM copy (crm_companies): firm, Companies House status, accounts
 *     and confirmation-statement due dates;
 *   - onboarding (onboarding_links): engagement letter / e-sign status,
 *     services signed up for (VAT, CIS, PAYE, ...), director, previous accountant;
 *   - professional clearance, outstanding ID documents and checklist items.
 * Matching is by company number. Onboarding clients the CRM does not list are
 * included too, so nothing is missed.
 *
 * Tasks, notes, VAT due dates and staff hours come from the CRM's task system
 * once its API exposes them; the fields are here (empty) so the page is ready.
 */

/** Partners and admins only: this shows every firm's whole client list. */
export function partnerSession(): AuthSession | null {
  const s = getSession();
  if (!s) return null;
  return s.isAdmin || s.roles.some((r) => r === "Partner" || r === "Admin") ? s : null;
}

/** CRM firm text → our slug. Unknown values are kept, under their own name. */
export function firmSlug(crmFirm: string | null): string {
  const f = (crmFirm ?? "").trim().toLowerCase();
  if (!f) return "unassigned";
  if (f.includes("galaxy")) return "galaxy";
  if (f.includes("llp")) return "llp";
  if (f === "gns" || f.startsWith("gns")) return "gns";
  return f;
}

export type ServiceKey = "accounts" | "vat" | "cis" | "paye" | "sa" | "cs" | "bookkeeping" | "mgmt" | "other";

/** What a service line means for a partner, from its id or name. */
export function serviceKey(id: string, name: string): ServiceKey {
  const s = `${id} ${name}`.toLowerCase();
  if (s.includes("vat")) return "vat";
  if (s.includes("cis")) return "cis";
  if (s.includes("paye") || s.includes("payroll") || s.includes("pension")) return "paye";
  if (s.includes("self_assessment") || s.includes("self-assessment") || s.includes("self assessment")) return "sa";
  if (s.includes("confirmation")) return "cs";
  if (s.includes("annual_accounts") || s.includes("annual accounts") || s.includes("corporation tax")) return "accounts";
  if (s.includes("management")) return "mgmt";
  if (s.includes("bookkeeping")) return "bookkeeping";
  return "other";
}

export interface OverviewClient {
  key: string;                     // crm id, or "ob:<token>" for onboarding-only clients
  crmId: string | null;
  companyName: string | null;
  companyNumber: string | null;
  firm: string;
  inCrm: boolean;
  chStatus: string | null;
  incorporated: string | null;
  accountsDue: string | null;
  confirmationDue: string | null;
  // onboarding
  onboardingToken: string | null;
  esign: "none" | "draft" | "sent" | "signed";
  esignSentAt: string | null;
  esignSignedAt: string | null;
  clientChases: number;
  directorName: string | null;
  services: Array<{ key: ServiceKey; name: string; price: number | null; frequency: string | null }>;
  prevAccountant: string | null;
  clearance: { status: string; sentAt: string | null; receivedAt: string | null; prevFirm: string | null } | null;
  docsPending: number;
  checklistPending: Array<{ label: string; category: string; status: string }>;
  // from the CRM task system, when it arrives
  tasks: Array<{ id: string; title: string; status: string; dueDate: string | null; staff: string | null; notes: string | null; updatedAt: string | null }>;
  vatDue: string | null;
}

const d = (v: unknown) => (v ? String(v).slice(0, 10) : null);
const ts = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
const norm = (n: unknown) => String(n ?? "").replace(/\s+/g, "").toUpperCase();

export async function loadOverview(): Promise<{ clients: OverviewClient[]; lastSynced: string | null; sources: { tasks: boolean; hours: boolean; vat: boolean } }> {
  await ensureCrmTables();
  const db = getDb();
  const q = async (s: ReturnType<typeof sql>) => (await db.execute(s)) as unknown as Array<Record<string, unknown>>;

  const [crm, links, clearances, docs, checklist] = await Promise.all([
    q(sql`SELECT crm_id, company_name, company_number, client_name, ch_status,
                 accounts_due, confirmation_due, incorporated, synced_at, first_seen_at
          FROM crm_companies WHERE gone_at IS NULL`),
    q(sql`SELECT id, token, company_number, company_name, status, sent_at, accepted_at, created_at, firm_slug,
                 services, director_name, prev_accountant_firm_name, client_follow_up_count, client_id
          FROM onboarding_links WHERE status <> 'archived' ORDER BY created_at`),
    q(sql`SELECT case_id::text AS case_id, client_id::text AS client_id, link_token, status::text AS status, sent_at, received_at, prev_firm_name
          FROM professional_clearance_requests ORDER BY created_at`),
    q(sql`SELECT onboarding_token AS token, count(*)::int AS n FROM document_submissions
          WHERE status NOT IN ('received','verified','approved','uploaded','na') GROUP BY 1`),
    q(sql`SELECT link_token AS token, label, category, status FROM checklist_items
          WHERE deleted_at IS NULL AND status::text = 'pending' AND link_token IS NOT NULL`),
  ]);

  // Latest non-archived engagement per company number (later rows win), and by token.
  const linkByNo = new Map<string, Record<string, unknown>>();
  for (const l of links) if (norm(l.company_number)) linkByNo.set(norm(l.company_number), l);
  const docsBy = new Map(docs.map((r) => [String(r.token), Number(r.n)]));
  const checkBy = new Map<string, OverviewClient["checklistPending"]>();
  for (const c of checklist) {
    const k = String(c.token);
    (checkBy.get(k) ?? checkBy.set(k, []).get(k)!).push({ label: String(c.label), category: String(c.category ?? ""), status: String(c.status) });
  }
  const clearanceFor = (l: Record<string, unknown>) => {
    const ids = new Set([String(l.id), String(l.token), String(l.client_id ?? "")]);
    const r = [...clearances].reverse().find((c) => ids.has(String(c.case_id)) || ids.has(String(c.client_id)) || ids.has(String(c.link_token)));
    return r ? { status: String(r.status), sentAt: ts(r.sent_at), receivedAt: ts(r.received_at), prevFirm: (r.prev_firm_name as string) ?? null } : null;
  };

  const onboardingPart = (l: Record<string, unknown> | undefined) => {
    if (!l) {
      return { onboardingToken: null, esign: "none" as const, esignSentAt: null, esignSignedAt: null, clientChases: 0, directorName: null,
               services: [], prevAccountant: null, clearance: null, docsPending: 0, checklistPending: [] };
    }
    const token = String(l.token);
    const raw = (() => { try { return Array.isArray(l.services) ? l.services : JSON.parse(String(l.services ?? "[]")); } catch { return []; } })() as Array<Record<string, unknown>>;
    const status = String(l.status);
    return {
      onboardingToken: token,
      esign: (status === "accepted" ? "signed" : status === "sent" ? "sent" : "draft") as OverviewClient["esign"],
      esignSentAt: ts(l.sent_at),
      esignSignedAt: ts(l.accepted_at),
      clientChases: Number(l.client_follow_up_count ?? 0),
      directorName: (l.director_name as string) ?? null,
      services: raw.filter((s) => s && (s.name || s.id)).map((s) => ({
        key: serviceKey(String(s.id ?? ""), String(s.name ?? "")),
        name: String(s.name ?? s.id ?? ""),
        price: typeof s.price === "number" ? s.price : null,
        frequency: (s.frequency as string) ?? null,
      })),
      prevAccountant: (l.prev_accountant_firm_name as string) ?? null,
      clearance: clearanceFor(l),
      docsPending: docsBy.get(token) ?? 0,
      checklistPending: checkBy.get(token) ?? [],
    };
  };

  let last: number | null = null;
  const used = new Set<string>();
  const clients: OverviewClient[] = crm.map((r) => {
    const t = Date.parse(String(r.synced_at ?? r.first_seen_at ?? ""));
    if (!Number.isNaN(t) && (last === null || t > last)) last = t;
    const l = linkByNo.get(norm(r.company_number));
    if (l) used.add(String(l.token));
    return {
      key: String(r.crm_id), crmId: String(r.crm_id),
      companyName: (r.company_name as string) ?? null, companyNumber: (r.company_number as string) ?? null,
      firm: firmSlug((r.client_name as string) ?? null), inCrm: true,
      chStatus: (r.ch_status as string) ?? null, incorporated: d(r.incorporated),
      accountsDue: d(r.accounts_due), confirmationDue: d(r.confirmation_due),
      ...onboardingPart(l), tasks: [], vatDue: null,
    };
  });

  // Onboarding clients the CRM does not list: still clients, still a partner's concern.
  const lastByToken = new Map<string, Record<string, unknown>>();
  for (const l of links) lastByToken.set(norm(l.company_number) || `T:${l.token}`, l);
  for (const l of lastByToken.values()) {
    if (used.has(String(l.token))) continue;
    if (norm(l.company_number) && linkByNo.get(norm(l.company_number)) !== l) continue;
    clients.push({
      key: `ob:${l.token}`, crmId: null,
      companyName: (l.company_name as string) ?? null, companyNumber: (l.company_number as string) || null,
      firm: firmSlug((l.firm_slug as string) ?? null), inCrm: false,
      chStatus: null, incorporated: null, accountsDue: null, confirmationDue: null,
      ...onboardingPart(l), tasks: [], vatDue: null,
    });
  }

  clients.sort((a, b) => (a.companyName ?? "").localeCompare(b.companyName ?? ""));
  return {
    clients,
    lastSynced: last === null ? null : new Date(last).toISOString(),
    sources: { tasks: false, hours: false, vat: false },
  };
}
