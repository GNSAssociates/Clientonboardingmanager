import "server-only";
import { getDb } from "@gns/db";
import { sql } from "drizzle-orm";
import type { AuthSession } from "@gns/core";
import { getSession } from "@/lib/auth/session";
import { ensureCrmTables } from "@/lib/crm-sync";
import { ensureHandoverColumns } from "@/lib/handover-store";
import { engagementServices, feeTotals } from "@/lib/fees";

/**
 * Firms Overview: the partners' view of every client, by firm.
 *
 * One row per client, joining what the platform knows:
 *   - the GNS CRM copy (crm_companies): firm, Companies House status, accounts
 *     and confirmation-statement due dates;
 *   - onboarding (onboarding_links): engagement letter / e-sign status,
 *     services signed up for (VAT, CIS, PAYE, ...), fees, director, previous accountant;
 *   - professional clearance, outstanding ID documents and checklist items.
 * Matching is by company number. Onboarding clients the CRM does not list are
 * included too, so nothing is missed.
 *
 * Tasks, notes, VAT due dates and staff hours come from the CRM's task system
 * once its API exposes them; the fields are here (empty) so the page is ready.
 */

let bookReady: Promise<void> | null = null;
/**
 * What the book needs beyond Companies House data, one row per CRM company.
 * Both tables are filled by the nightly refresh: client_portfolio from the CRM (once it
 * shares the owner, VAT quarter and fee), client_volume from the paperwork read in the invoice app.
 */
function ensureBookTables(): Promise<void> {
  bookReady ??= (async () => {
    const db = getDb();
    await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS client_portfolio (
      crm_id text PRIMARY KEY, owner text, vat_month int CHECK (vat_month BETWEEN 1 AND 12), annual_fee numeric, updated_at timestamptz NOT NULL DEFAULT now())`));
    await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS client_volume (
      crm_id text NOT NULL, month date NOT NULL, files int NOT NULL, invoices int NOT NULL, bank_lines int NOT NULL, PRIMARY KEY (crm_id, month))`));
  })().catch((e) => { bookReady = null; throw e; });
  return bookReady;
}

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

/** What a service line means for a partner, from its id or name. Whole words only:
 *  "private client tax" is not VAT and "decision" is not CIS. */
export function serviceKey(id: string, name: string): ServiceKey {
  return serviceKeys(id, name)[0] ?? "other";
}

/** Every kind a service line covers: "Bookkeeping & Quarterly VAT Returns" is both. */
export function serviceKeys(id: string, name: string): ServiceKey[] {
  const s = `${id} ${name}`.toLowerCase().replace(/[_-]+/g, " ");
  const out: ServiceKey[] = [];
  const add = (k: ServiceKey) => { if (!out.includes(k)) out.push(k); };
  if (/\bvat\b|making tax digital|\bmtd\b/.test(s)) add("vat");
  if (/\bcis\b|construction industry/.test(s)) add("cis");
  if (/\bpaye\b|payroll|pension|auto ?enrol|\brti\b|\bp11d\b/.test(s)) add("paye");
  if (/self ?assessment|personal tax|(?<!corporation )tax return|\bsa100\b|\bsa\b/.test(s)) add("sa");
  if (/confirmation statement|\bcs01\b/.test(s)) add("cs");
  if (/management/.test(s)) add("mgmt");
  if (/annual accounts|year ?end|statutory accounts|corporation tax|\bct600\b/.test(s) || /\baccounts\b/.test(s.replace(/management accounts/g, ""))) add("accounts");
  if (/book ?keeping/.test(s)) add("bookkeeping");
  return out.length ? out : ["other"];
}

export type Esign = "none" | "draft" | "sent" | "signed" | "expired";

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
  esign: Esign;
  letterCreatedAt: string | null;
  esignSentAt: string | null;
  esignSignedAt: string | null;
  clientChases: number;
  directorName: string | null;
  onboardingFirm: string | null;   // firm on the engagement letter, to compare with the CRM
  onboardingName: string | null;   // company name on the letter
  services: Array<{ key: ServiceKey; keys: ServiceKey[]; name: string; price: number | null; frequency: string | null; oneOff: boolean }>;
  annualFee: number | null;        // services on the letter, annualised (£)
  prevAccountant: string | null;
  clearance: { status: string; sentAt: string | null; receivedAt: string | null; prevFirm: string | null } | null;
  docsPending: number;
  checklistPending: Array<{ label: string; category: string; status: string }>;
  // from the CRM task system, when it arrives
  tasks: Array<{ id: string; title: string; status: string; dueDate: string | null; staff: string | null; notes: string | null; updatedAt: string | null }>;
  vatDue: string | null;
  // the book: from the CRM once it shares them, and the invoice app's own records
  owner: string | null;            // portfolio owner (PFO)
  vatMonth: number | null;         // a month (1-12) a VAT quarter ends in
  crmFee: number | null;           // £ a year, from the CRM
  volume: Array<{ month: string; files: number; invoices: number; bankLines: number }>; // oldest first
}

const d = (v: unknown) => (v ? String(v).slice(0, 10) : null);
const ts = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
const norm = (n: unknown) => String(n ?? "").replace(/\s+/g, "").toUpperCase();

/** Which engagement wins when a company has several: signed beats sent beats
 *  draft, so a re-quote in draft never hides a letter the client has signed. */
const rank = (status: unknown) => ({ accepted: 3, sent: 2, draft: 1 } as Record<string, number>)[String(status)] ?? 0;
const better = (a: Record<string, unknown>, b: Record<string, unknown> | undefined) =>
  !b || rank(a.status) > rank(b.status) || (rank(a.status) === rank(b.status) && String(a.created_at) >= String(b.created_at));

export async function loadOverview(): Promise<{ clients: OverviewClient[]; lastSynced: string | null; sources: { tasks: boolean; hours: boolean; vat: boolean; owners: boolean } }> {
  await Promise.all([ensureCrmTables(), ensureHandoverColumns(), ensureBookTables()]);
  const db = getDb();
  const q = async (s: ReturnType<typeof sql>) => (await db.execute(s)) as unknown as Array<Record<string, unknown>>;

  const [crm, links, clearances, docs, checklist, portfolio, volume] = await Promise.all([
    q(sql`SELECT crm_id, company_name, company_number, client_name, ch_status,
                 accounts_due, confirmation_due, incorporated, synced_at, first_seen_at
          FROM crm_companies WHERE gone_at IS NULL`),
    q(sql`SELECT id, token, company_number, company_name, status, sent_at, accepted_at, created_at, firm_slug,
                 services, letter_meta->'customFees' AS custom_fees, director_name, prev_accountant_firm_name, client_follow_up_count, client_id
          FROM onboarding_links WHERE status <> 'archived' ORDER BY created_at`),
    q(sql`SELECT case_id::text AS case_id, client_id::text AS client_id, link_token, status::text AS status,
                 sent_at, received_at, prev_firm_name
          FROM professional_clearance_requests ORDER BY created_at`),
    q(sql`SELECT onboarding_token AS token, count(*)::int AS n FROM document_submissions
          WHERE status NOT IN ('received','verified','approved','uploaded','na')
            AND onboarding_token NOT IN (SELECT token FROM onboarding_links WHERE letter_meta->>'idDocsMode' IN ('none','received'))
          GROUP BY 1`),
    q(sql`SELECT link_token AS token, label, category, status::text AS status FROM checklist_items
          WHERE deleted_at IS NULL AND status::text = 'pending' AND link_token IS NOT NULL`),
    q(sql`SELECT crm_id, owner, vat_month, annual_fee FROM client_portfolio`),
    q(sql`SELECT crm_id, to_char(month, 'YYYY-MM') AS month, files, invoices, bank_lines FROM client_volume ORDER BY month`),
  ]);
  const bookBy = new Map(portfolio.map((r) => [String(r.crm_id), r]));
  const volBy = new Map<string, OverviewClient["volume"]>();
  for (const v of volume) {
    const k = String(v.crm_id);
    (volBy.get(k) ?? volBy.set(k, []).get(k)!).push({ month: String(v.month), files: Number(v.files), invoices: Number(v.invoices), bankLines: Number(v.bank_lines) });
  }

  // The engagement that counts per company number.
  const linkByNo = new Map<string, Record<string, unknown>>();
  for (const l of links) {
    const k = norm(l.company_number);
    if (k && better(l, linkByNo.get(k))) linkByNo.set(k, l);
  }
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
      return { onboardingToken: null, esign: "none" as const, letterCreatedAt: null, esignSentAt: null, esignSignedAt: null, clientChases: 0,
               directorName: null, onboardingFirm: null, onboardingName: null, services: [], annualFee: null, prevAccountant: null,
               clearance: null, docsPending: 0, checklistPending: [] };
    }
    const token = String(l.token);
    const list = (v: unknown) => { try { const x = typeof v === "string" ? JSON.parse(v) : v; return Array.isArray(x) ? x : []; } catch { return []; } };
    const raw = engagementServices(list(l.services), { customFees: list(l.custom_fees) }) as unknown as Array<Record<string, unknown>>;
    const services = raw.filter((s) => s && (s.name || s.id)).map((s) => {
      const p = typeof s.price === "number" ? s.price
        : typeof s.price === "string" && s.price.trim() && !Number.isNaN(Number(s.price)) ? Number(s.price) : null;
      return {
        key: serviceKey(String(s.id ?? ""), String(s.name ?? "")),
        chFee: typeof s.chFee === "number" && s.chFee > 0 ? s.chFee : null,
        keys: serviceKeys(String(s.id ?? ""), String(s.name ?? "")),
        oneOff: s.oneoff === true || /one.?off/i.test(String(s.frequency ?? "")),
        name: String(s.name ?? s.id ?? ""),
        price: p,
        // No frequency means monthly, as the engagement letter charges it.
        frequency: (s.frequency as string) || (s.oneoff === true ? null : "monthly"),
      };
    });
    // The same sum the engagement letter prints.
    const annual = Math.round(feeTotals(services.map((s) => ({ price: s.price ?? 0, frequency: s.frequency ?? undefined, oneoff: s.oneOff }))).annual);
    const status = String(l.status);
    const esign: Esign = status === "accepted" ? "signed" : status === "sent" ? "sent" : status === "expired" ? "expired" : "draft";
    return {
      onboardingToken: token,
      esign,
      letterCreatedAt: ts(l.created_at),
      esignSentAt: ts(l.sent_at),
      esignSignedAt: ts(l.accepted_at),
      clientChases: Number(l.client_follow_up_count ?? 0),
      directorName: (l.director_name as string) ?? null,
      onboardingFirm: l.firm_slug ? firmSlug(String(l.firm_slug)) : null,
      onboardingName: (l.company_name as string) ?? null,
      services,
      annualFee: services.some((s) => !s.oneOff && s.price !== null) ? annual : null,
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
    const b = bookBy.get(String(r.crm_id));
    if (l) used.add(String(l.token));
    return {
      key: String(r.crm_id), crmId: String(r.crm_id),
      companyName: (r.company_name as string) ?? null, companyNumber: (r.company_number as string) ?? null,
      firm: firmSlug((r.client_name as string) ?? null), inCrm: true,
      chStatus: (r.ch_status as string) ?? null, incorporated: d(r.incorporated),
      accountsDue: d(r.accounts_due), confirmationDue: d(r.confirmation_due),
      ...onboardingPart(l), tasks: [], vatDue: null,
      owner: (b?.owner as string | null)?.trim() || null, vatMonth: b?.vat_month ? Number(b.vat_month) : null,
      crmFee: b?.annual_fee ? Number(b.annual_fee) : null, volume: volBy.get(String(r.crm_id)) ?? [],
    };
  });

  // Onboarding clients the CRM does not list: still clients, still a partner's concern.
  // One row per company number (the engagement chosen above), or per link without one.
  for (const l of links) {
    const k = norm(l.company_number);
    if (used.has(String(l.token))) continue;
    if (k && linkByNo.get(k) !== l) continue;
    used.add(String(l.token));
    clients.push({
      key: `ob:${l.token}`, crmId: null,
      companyName: (l.company_name as string) ?? null, companyNumber: (l.company_number as string) || null,
      firm: firmSlug((l.firm_slug as string) ?? null), inCrm: false,
      chStatus: null, incorporated: null, accountsDue: null, confirmationDue: null,
      ...onboardingPart(l), tasks: [], vatDue: null, owner: null, vatMonth: null, crmFee: null, volume: [],
    });
  }

  clients.sort((a, b) => (a.companyName ?? "").localeCompare(b.companyName ?? ""));
  return {
    clients,
    lastSynced: last === null ? null : new Date(last).toISOString(),
    sources: { tasks: false, hours: false, vat: clients.some((c) => c.vatMonth !== null), owners: clients.some((c) => c.owner !== null) },
  };
}
