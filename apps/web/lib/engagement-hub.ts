import "server-only";
import { randomUUID } from "crypto";
import { getDb, getOnboardingLinkByToken } from "@gns/db";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { loadOverview } from "@/lib/firms-overview";
import { loadCompliance, ensureComplianceTable } from "@/lib/data-transfer";
import { issueEngagement, type IssueInput } from "@/lib/issue-engagement";
import { sendTemplatedMail } from "@/lib/send-templated-mail";
import { getFirm } from "@/lib/firms";
import { tidyName } from "@/lib/format";
import {
  BATCH_MAX, CLIENT_TYPES, EMPTY_ROW, HUB_FIRMS, HUB_SERVICES, PAYMENTS, SAFEGUARD_LABEL, STATUS_LABEL, emailOk, letterServices, resolveClient, safeguardsGap,
  type FirmCompliance, type HubClient, type HubEdits, type HubRow, type HubSource,
} from "@/lib/hub-rules";

/**
 * Engagement Hub: every client from the Firms Overview (CRM + onboarding), with
 * what a new engagement letter needs, sent in batches a partner approves.
 *
 * Its own tables hold only what partners typed or decided; CRM fees and contacts
 * (client_engagement_crm) are filled by the nightly refresh when the CRM shares
 * them. Letters go out through issueEngagement(), the same path as the wizard.
 */

export class HubError extends Error { constructor(message: string, readonly status = 400) { super(message); } }

type Row = Record<string, unknown>;
const q = async (s: ReturnType<typeof sql>) => (await getDb().execute(s)) as unknown as Row[];
const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
const obj = <T>(v: unknown, d: T): T => { try { const x = typeof v === "string" ? JSON.parse(v) : v; return (x ?? d) as T; } catch { return d; } };
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

let ready: Promise<void> | null = null;
function ensureHubTables(): Promise<void> {
  ready ??= (async () => {
    const run = (s: string) => getDb().execute(sql.raw(s));
    await ensureComplianceTable();
    await run(`CREATE TABLE IF NOT EXISTS client_engagement_crm (
      crm_id text PRIMARY KEY, fees jsonb NOT NULL DEFAULT '{}'::jsonb, contact_name text, contact_email text, updated_at timestamptz NOT NULL DEFAULT now())`);
    await run(`CREATE TABLE IF NOT EXISTS engagement_hub_clients (
      client_key text PRIMARY KEY, edits jsonb NOT NULL DEFAULT '{}'::jsonb, approved_print text, approved_by text, approved_at timestamptz,
      excluded_reason text, updated_by text, updated_at timestamptz NOT NULL DEFAULT now())`);
    await run(`CREATE TABLE IF NOT EXISTS engagement_batches (
      id uuid PRIMARY KEY, created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), clients int NOT NULL, annual numeric NOT NULL)`);
    await run(`CREATE TABLE IF NOT EXISTS engagement_batch_items (
      id uuid PRIMARY KEY, batch_id uuid NOT NULL REFERENCES engagement_batches(id), client_key text NOT NULL, client_name text, firm text NOT NULL,
      email text NOT NULL, annual numeric NOT NULL, print text NOT NULL,
      state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sending','sent','failed','cancelled')),
      token text, error text, started_at timestamptz, sent_at timestamptz, closed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now())`);
    // One live letter per client: a second batch cannot pick up someone already in one.
    await run(`CREATE UNIQUE INDEX IF NOT EXISTS engagement_batch_items_live ON engagement_batch_items (client_key) WHERE closed_at IS NULL AND state <> 'cancelled'`);
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

export interface BatchSummary { id: string; createdBy: string; createdAt: string; clients: number; annual: number; queued: number; sending: number; sent: number; failed: number; cancelled: number; signed: number }
export interface BatchItem { id: string; clientKey: string; clientName: string | null; firm: string; email: string; annual: number; state: string; error: string | null; token: string | null; sentAt: string | null; signedAt: string | null }
export interface HubData {
  clients: HubClient[]; compliance: FirmCompliance[]; batches: BatchSummary[]; lastSynced: string | null;
  sources: { fees: boolean; contacts: boolean; owners: boolean };
}

async function loadBatches(): Promise<BatchSummary[]> {
  const rows = await q(sql`SELECT b.id::text, b.created_by, b.created_at, b.clients, b.annual,
      count(*) FILTER (WHERE i.state = 'queued')::int AS queued, count(*) FILTER (WHERE i.state = 'sending')::int AS sending,
      count(*) FILTER (WHERE i.state = 'sent')::int AS sent, count(*) FILTER (WHERE i.state = 'failed')::int AS failed,
      count(*) FILTER (WHERE i.state = 'cancelled')::int AS cancelled, count(*) FILTER (WHERE l.status = 'accepted')::int AS signed
    FROM engagement_batches b JOIN engagement_batch_items i ON i.batch_id = b.id LEFT JOIN onboarding_links l ON l.token = i.token
    GROUP BY b.id ORDER BY b.created_at DESC`);
  return rows.map((r) => ({ id: String(r.id), createdBy: String(r.created_by), createdAt: iso(r.created_at)!, clients: Number(r.clients), annual: Number(r.annual),
    queued: Number(r.queued), sending: Number(r.sending), sent: Number(r.sent), failed: Number(r.failed), cancelled: Number(r.cancelled), signed: Number(r.signed) }));
}

export async function loadHub(): Promise<HubData> {
  await ensureHubTables();
  const [overview, compliance, batches, links, crm, hub, sends, made] = await Promise.all([
    loadOverview(), loadCompliance(), loadBatches(),
    // Letters this hub sent are read through their batch, so "last letter" is always the one before.
    q(sql`SELECT l.token, l.status, l.sent_at, l.accepted_at, l.services, l.director_name, l.client_email, l.letter_meta
          FROM onboarding_links l WHERE l.status <> 'archived'`),
    q(sql`SELECT crm_id, fees, contact_name, contact_email FROM client_engagement_crm`),
    q(sql`SELECT client_key, edits, approved_print, approved_by, approved_at, excluded_reason, updated_by, updated_at FROM engagement_hub_clients`),
    q(sql`SELECT i.client_key, i.batch_id::text, i.state, i.error, i.token, i.sent_at, l.status AS link_status, l.accepted_at, l.expires_at
          FROM engagement_batch_items i LEFT JOIN onboarding_links l ON l.token = i.token WHERE i.closed_at IS NULL AND i.state <> 'cancelled'`),
    q(sql`SELECT token, client_key FROM engagement_batch_items WHERE token IS NOT NULL`),
  ]);
  const linkBy = new Map(links.map((l) => [String(l.token), l]));
  const crmBy = new Map(crm.map((r) => [String(r.crm_id), r]));
  const hubBy = new Map(hub.map((r) => [String(r.client_key), r]));
  const sendBy = new Map(sends.map((r) => [String(r.client_key), r]));

  /*
   * A client's key must not change when a new letter goes out. The overview knows
   * clients outside the CRM only by their latest letter, so here they are known by
   * company number, or by the letter they had when the hub first sent to them.
   */
  const madeFor = new Map(made.map((r) => [String(r.token), String(r.client_key)]));
  const held = (k: string) => hubBy.has(k) || sendBy.has(k);
  const keyOf = (c: (typeof overview.clients)[number]): string => {
    const no = (c.companyNumber ?? "").replace(/\s+/g, "").toUpperCase();
    if (c.crmId) return no && held(`co:${no}`) && !held(c.key) ? `co:${no}` : c.key; // joined the CRM since
    return no ? `co:${no}` : madeFor.get(c.onboardingToken ?? "") ?? c.key;
  };
  const taken = new Set<string>();
  const list = overview.clients.map((c) => ({ ...c, listed: c.key, key: keyOf(c) }))
    // The original letter first, so a client with no company number is one row, not two.
    .sort((a, b) => Number(a.key !== a.listed) - Number(b.key !== b.listed))
    .flatMap((c) => {
      if (!taken.has(c.key)) { taken.add(c.key); return [c]; }
      return c.crmId && c.key !== c.listed ? [{ ...c, key: c.listed }] : [];
    });

  const clients = list.map((c) => {
    const l = c.onboardingToken ? linkBy.get(c.onboardingToken) : undefined;
    const m = obj<Row>(l?.letter_meta, {});
    const k = c.crmId ? crmBy.get(c.crmId) : undefined;
    const src: HubSource = {
      key: c.key, crmId: c.crmId, companyName: c.companyName, companyNumber: c.companyNumber, firm: c.firm, owner: c.owner,
      chStatus: c.chStatus, accountsDue: c.accountsDue, confirmationDue: c.confirmationDue, vatMonth: c.vatMonth,
      crmFees: obj<Record<string, number>>(k?.fees, {}), crmName: str(k?.contact_name), crmEmail: str(k?.contact_email),
      last: l ? {
        token: String(l.token), status: String(l.status), sentAt: l.status === "draft" ? null : iso(l.sent_at), signedAt: iso(l.accepted_at),
        services: obj(l.services, []), customFees: obj(m.customFees, []),
        directorName: str(l.director_name), email: str(l.client_email), address: str(m.clientAddress), clientType: str(m.clientType),
        partner: str(m.partnerName), payment: str(m.paymentMethod), utr: str(m.utr), specialTerms: str(m.specialTerms),
      } : null,
    };
    const h = hubBy.get(c.key), s = sendBy.get(c.key);
    const row: HubRow = {
      ...EMPTY_ROW,
      ...(h ? { edits: obj<HubEdits>(h.edits, {}), approvedPrint: str(h.approved_print), approvedBy: str(h.approved_by), approvedAt: iso(h.approved_at),
        excludedReason: str(h.excluded_reason), updatedBy: str(h.updated_by), updatedAt: iso(h.updated_at) } : {}),
      send: s ? { batchId: String(s.batch_id), state: s.state as "queued", error: str(s.error), token: str(s.token), linkStatus: str(s.link_status),
        sentAt: iso(s.sent_at), signedAt: iso(s.accepted_at), expiresAt: iso(s.expires_at) } : null,
    };
    return resolveClient(src, row);
  }).sort((a, b) => (a.companyName ?? "").localeCompare(b.companyName ?? ""));
  return {
    clients, compliance, batches, lastSynced: overview.lastSynced,
    sources: { fees: crm.some((r) => Object.keys(obj<Row>(r.fees, {})).length > 0), contacts: crm.some((r) => r.contact_email), owners: overview.sources.owners },
  };
}

/* ------------------------------------------------------------------- edits */

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(d)) && d <= new Date().toISOString().slice(0, 10), "The date cannot be in the future.").nullable();
const keys = z.array(z.string().min(1).max(200)).min(1).max(1000);
const money = z.number().min(0).max(1_000_000).transform((n) => Math.round(n * 100) / 100);
const fee = z.object({ on: z.boolean(), price: money.nullable(), frequency: z.enum(["monthly", "quarterly", "annually"]), chFee: money.optional() });
const text = (max: number) => z.string().trim().max(max);
const setSchema = z.object({
  // null puts a box back to automatic (CRM, then last letter).
  fees: z.record(z.string().refine((id) => HUB_SERVICES.some((s) => s.id === id)), fee.nullable()).optional(),
  contactName: text(120).optional(), contactEmail: text(200).refine((e) => !e || emailOk(e), "That email address does not look right.").optional(),
  address: text(400).optional(), note: text(2000).optional(), partner: text(120).optional(),
  clientType: z.string().refine((t) => t === "" || t in CLIENT_TYPES).optional(), payment: z.string().refine((p) => p === "" || p in PAYMENTS).optional(),
}).strict();

export const hubAction = z.discriminatedUnion("do", [
  z.object({ do: z.literal("save"), keys, set: setSchema }),
  z.object({ do: z.literal("approve"), clients: z.array(z.object({ key: z.string(), print: z.string() })).min(1).max(1000) }),
  z.object({ do: z.literal("unapprove"), keys }),
  z.object({ do: z.literal("exclude"), keys, reason: text(300).min(1, "Please say why.") }),
  z.object({ do: z.literal("include"), keys }),
  z.object({ do: z.literal("lookup"), keys: keys.max(10) }),
  z.object({ do: z.literal("newRound"), keys }),
  z.object({ do: z.literal("compliance"), firm: z.string().refine((f) => HUB_FIRMS.includes(f)), idtaSignedOn: date, traDoneOn: date, dpaSignedOn: date, icoNumber: text(20).nullable(), keptAt: text(300).nullable() }),
  z.object({ do: z.literal("batch"), keys: keys.max(BATCH_MAX), clients: z.number().int(), annual: z.number() }),
  z.object({ do: z.literal("sendNext"), batchId: z.string().uuid() }),
  z.object({ do: z.literal("cancelBatch"), batchId: z.string().uuid() }),
  z.object({ do: z.literal("retry"), itemId: z.string().uuid() }),
]);
export type HubAction = z.infer<typeof hubAction>;

/** Change one client's typed details under a row lock, so two partners never overwrite each other's boxes. */
async function editClient(key: string, by: string, change: (e: HubEdits) => HubEdits) {
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`INSERT INTO engagement_hub_clients (client_key) VALUES (${key}) ON CONFLICT DO NOTHING`);
    const [r] = (await tx.execute(sql`SELECT edits FROM engagement_hub_clients WHERE client_key = ${key} FOR UPDATE`)) as unknown as Row[];
    const next = change(obj<HubEdits>(r?.edits, {}));
    await tx.execute(sql`UPDATE engagement_hub_clients SET edits = ${JSON.stringify(next)}::jsonb, updated_by = ${by}, updated_at = now() WHERE client_key = ${key}`);
  });
}

/** Only clients that exist, by key. */
async function known(wanted: string[]): Promise<{ hub: HubData; list: HubClient[] }> {
  const hub = await loadHub();
  const by = new Map(hub.clients.map((c) => [c.key, c]));
  const list = [...new Set(wanted)].map((k) => by.get(k)).filter((c): c is HubClient => !!c);
  if (!list.length) throw new HubError("Those clients are no longer in the list. Please refresh.", 404);
  return { hub, list };
}
const upsertEach = async (list: HubClient[], by: string, set: (c: HubClient) => ReturnType<typeof sql>) => {
  await getDb().transaction(async (tx) => {
    for (const c of list) {
      await tx.execute(sql`INSERT INTO engagement_hub_clients (client_key) VALUES (${c.key}) ON CONFLICT DO NOTHING`);
      await tx.execute(sql`UPDATE engagement_hub_clients SET ${set(c)}, updated_by = ${by}, updated_at = now() WHERE client_key = ${c.key}`);
    }
  });
};

export async function runHubAction(a: HubAction, by: string): Promise<Record<string, unknown>> {
  await ensureHubTables();
  switch (a.do) {
    case "save": {
      const { list } = await known(a.keys);
      const { fees, ...rest } = a.set;
      if (list.length > 1 && (rest.contactEmail || rest.contactName || rest.address || fees)) throw new HubError("Fees and contact details are set one client at a time.");
      for (const c of list) await editClient(c.key, by, (e) => {
        const f = { ...(e.fees ?? {}) };
        for (const [id, v] of Object.entries(fees ?? {})) { if (v) f[id] = v; else delete f[id]; }
        return { ...e, ...rest, fees: f };
      });
      return { saved: list.length };
    }
    case "approve": {
      const { list } = await known(a.clients.map((c) => c.key));
      const seen = new Map(a.clients.map((c) => [c.key, c.print]));
      // Approve only what the partner actually had on screen.
      const ok = list.filter((c) => c.status === "check" && seen.get(c.key) === c.print);
      if (ok.length) await upsertEach(ok, by, (c) => sql`approved_print = ${c.print}, approved_by = ${by}, approved_at = now()`);
      return { approved: ok.length, skipped: a.clients.length - ok.length };
    }
    case "unapprove": { const { list } = await known(a.keys); await upsertEach(list, by, () => sql`approved_print = NULL, approved_by = NULL, approved_at = NULL`); return { changed: list.length }; }
    case "exclude": { const { list } = await known(a.keys); await upsertEach(list, by, () => sql`excluded_reason = ${a.reason}`); return { changed: list.length }; }
    case "include": { const { list } = await known(a.keys); await upsertEach(list, by, () => sql`excluded_reason = NULL`); return { changed: list.length }; }
    case "newRound": {
      // Signed, expired or undelivered letters step aside so a new one can be prepared. The old letter itself is untouched.
      const { list } = await known(a.keys);
      const ok = list.filter((c) => c.status === "signed" || c.status === "expired" || (c.status === "failed" && !c.send?.token));
      for (const c of ok) await q(sql`UPDATE engagement_batch_items SET closed_at = now() WHERE client_key = ${c.key} AND closed_at IS NULL AND state IN ('sent','failed')`);
      if (ok.length) await upsertEach(ok, by, () => sql`approved_print = NULL, approved_by = NULL, approved_at = NULL`);
      return { changed: ok.length };
    }
    case "lookup": return lookup(a.keys, by);
    case "compliance":
      await q(sql`INSERT INTO engagement_compliance (firm, idta_signed_on, tra_done_on, dpa_signed_on, ico_number, kept_at, updated_by, updated_at)
        VALUES (${a.firm}, ${a.idtaSignedOn}, ${a.traDoneOn}, ${a.dpaSignedOn}, ${a.icoNumber || null}, ${a.keptAt || null}, ${by}, now())
        ON CONFLICT (firm) DO UPDATE SET idta_signed_on = EXCLUDED.idta_signed_on, tra_done_on = EXCLUDED.tra_done_on, dpa_signed_on = EXCLUDED.dpa_signed_on,
          ico_number = EXCLUDED.ico_number, kept_at = EXCLUDED.kept_at, updated_by = EXCLUDED.updated_by, updated_at = now()`);
      return { saved: true };
    case "batch": return createBatch(a.keys, a.clients, a.annual, by);
    case "sendNext": return sendNext(a.batchId);
    case "cancelBatch": {
      const r = await q(sql`UPDATE engagement_batch_items SET state = 'cancelled' WHERE batch_id = ${a.batchId}::uuid AND state = 'queued' RETURNING 1 AS x`);
      return { cancelled: r.length };
    }
    case "retry": {
      // Only a failed one. A letter that exists already is emailed again, never created twice (see sendOne).
      const r = await q(sql`UPDATE engagement_batch_items SET state = 'queued', error = NULL WHERE id = ${a.itemId}::uuid AND state = 'failed' AND closed_at IS NULL RETURNING batch_id::text`);
      if (!r.length) throw new HubError("That letter is not waiting to be tried again.", 409);
      return { batchId: r[0]!.batch_id };
    }
  }
}

/** Address, directors and company details from Companies House, for the letter. */
async function lookup(wanted: string[], by: string) {
  const { list } = await known(wanted);
  const key = process.env.COMPANIES_HOUSE_API_KEY?.trim();
  if (!key) throw new HubError("The Companies House key is not set on this server.", 503);
  const get = (path: string) => fetch(`https://api.companieshouse.gov.uk/company/${path}`, {
    headers: { Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}` }, signal: AbortSignal.timeout(15000), cache: "no-store",
  });
  let filled = 0; const failed: string[] = [];
  for (const c of list) {
    const no = (c.companyNumber ?? "").replace(/\s/g, "").toUpperCase();
    if (!no) { failed.push(`${c.companyName}: no company number`); continue; }
    try {
      const [r, o] = await Promise.all([get(encodeURIComponent(no)), get(`${encodeURIComponent(no)}/officers`)]);
      if (r.status === 429) throw new Error("Companies House asks us to slow down. Wait five minutes and try again");
      if (!r.ok) throw new Error(r.status === 404 ? "not found at Companies House" : `Companies House error ${r.status}`);
      const d = (await r.json()) as {
        company_number?: string; company_status?: string; date_of_creation?: string; sic_codes?: string[];
        registered_office_address?: { address_line_1?: string; address_line_2?: string; locality?: string; region?: string; postal_code?: string };
        accounts?: { next_due?: string; next_accounts?: { due_on?: string } }; confirmation_statement?: { next_due?: string };
      };
      const a = d.registered_office_address ?? {};
      const directors = o.ok ? (((await o.json()) as { items?: Array<{ name: string; officer_role: string; resigned_on?: string }> }).items ?? [])
        .filter((x) => !x.resigned_on && /director|llp-(designated-)?member/.test(x.officer_role) && !x.officer_role.startsWith("corporate"))
        .map((x) => tidyName(x.name.split(",").reverse().map((p) => p.trim()).filter(Boolean).join(" "))) : [];
      const ch: HubEdits["ch"] = {
        number: String(d.company_number ?? no), status: d.company_status, address: [a.address_line_1, a.address_line_2, a.locality, a.region, a.postal_code].filter(Boolean).join(", "),
        incorporationDate: d.date_of_creation ?? null, aaDue: d.accounts?.next_due ?? d.accounts?.next_accounts?.due_on ?? null, csDue: d.confirmation_statement?.next_due ?? null,
        natureOfBusiness: d.sic_codes?.length ? d.sic_codes.join(", ") : null, directors,
        // With several directors a partner chooses who signs; it is never guessed.
        ...(directors.length === 1 ? { primaryDirector: directors[0] } : {}),
      };
      await editClient(c.key, by, (e) => ({ ...e, ch }));
      filled++;
    } catch (e) { failed.push(`${c.companyName ?? no}: ${e instanceof Error ? e.message : "failed"}`); }
  }
  return { filled, failed };
}

/* ----------------------------------------------------------------- letters */

/** The letter for a client as it stands in the hub. */
export function issueInputFor(c: HubClient): IssueInput {
  const firm = getFirm(c.firm);
  const company = c.clientType === "limited" || c.clientType === "llp";
  return {
    firmSlug: firm.slug, companyName: c.companyName ?? "", companyNumber: c.companyNumber ?? undefined, businessAddress: c.address,
    directorName: c.contactName, directorEmail: c.contactEmail, serviceDetails: letterServices(c.fees), sendMode: "engagement",
    // A partner who no longer signs for the firm falls back to the firm's usual signatory.
    partnerName: firm.partners?.includes(c.partner) ? c.partner : firm.partnerName,
    paymentMethod: c.payment, clientType: c.clientType, ch: c.ch ?? null, utr: c.utr ?? undefined,
    ...(company ? {} : { clientName: c.companyName ?? undefined }),
    // Existing clients: nobody writes to a "previous accountant", and the email says "updated letter".
    includeClearance: false, renewal: true,
  };
}

export async function hubClient(key: string): Promise<HubClient> { return (await known([key])).list[0]!; }

async function createBatch(wanted: string[], expectClients: number, expectAnnual: number, by: string) {
  const { hub, list } = await known(wanted);
  const notReady = list.filter((c) => c.status !== "ready");
  if (notReady.length || list.length !== new Set(wanted).size) {
    throw new HubError(`Not sent: ${notReady.slice(0, 3).map((c) => `${c.companyName} is now "${STATUS_LABEL[c.status]}"`).join("; ") || "some clients are no longer listed"}. Please refresh and choose again.`, 409);
  }
  for (const f of new Set(list.map((c) => c.firm))) {
    const gap = safeguardsGap(hub.compliance.find((x) => x.firm === f));
    if (gap.length) throw new HubError(`${getFirm(f).name} cannot send yet. Still to do: ${gap.map((g) => SAFEGUARD_LABEL[g]).join("; ")}.`, 409);
  }
  const annual = list.reduce((t, c) => t + c.annual, 0);
  if (list.length !== expectClients || Math.abs(annual - expectAnnual) > 0.01) throw new HubError("The figures changed since you opened this. Please check them again.", 409);
  const id = randomUUID();
  try {
    await getDb().transaction(async (tx) => {
      await tx.execute(sql`INSERT INTO engagement_batches (id, created_by, clients, annual) VALUES (${id}::uuid, ${by}, ${list.length}, ${annual})`);
      for (const c of list) await tx.execute(sql`INSERT INTO engagement_batch_items (id, batch_id, client_key, client_name, firm, email, annual, print)
        VALUES (${randomUUID()}::uuid, ${id}::uuid, ${c.key}, ${c.companyName}, ${c.firm}, ${c.contactEmail}, ${c.annual}, ${c.print})`);
    });
  } catch (e) {
    if (/engagement_batch_items_live|duplicate key/.test(String(e))) throw new HubError("One of these clients has just been put in another batch. Please refresh.", 409);
    throw e;
  }
  return { batchId: id };
}

/**
 * Send the next few letters of a batch. The page calls this again until none are
 * left, so a closed laptop only pauses a batch. Each letter is claimed before
 * work starts; one interrupted midway stays "sending" for a person to look at,
 * because sending it again could give the client two letters.
 */
async function sendNext(batchId: string) {
  const claimed = await q(sql`UPDATE engagement_batch_items SET state = 'sending', started_at = now() WHERE id IN (
      SELECT id FROM engagement_batch_items WHERE batch_id = ${batchId}::uuid AND state = 'queued' ORDER BY client_name, id LIMIT 2 FOR UPDATE SKIP LOCKED)
    RETURNING id::text, client_key, print, token`);
  if (claimed.length) {
    const hub = await loadHub();
    for (const it of claimed) {
      let token = str(it.token), error: string | null = null;
      try {
        const r = await sendOne(hub, String(it.client_key), String(it.print), token, async (t) => {
          token = t; await q(sql`UPDATE engagement_batch_items SET token = ${t} WHERE id = ${String(it.id)}::uuid`);
        });
        error = r;
      } catch (e) { error = e instanceof Error ? e.message : String(e); }
      await q(error === null
        ? sql`UPDATE engagement_batch_items SET state = 'sent', sent_at = now(), error = NULL WHERE id = ${String(it.id)}::uuid`
        : sql`UPDATE engagement_batch_items SET state = 'failed', error = ${error.slice(0, 500)} WHERE id = ${String(it.id)}::uuid`);
    }
  }
  return (await batchDetail(batchId)) as unknown as Record<string, unknown>;
}

/** Returns null when the client has been emailed, otherwise the reason. */
async function sendOne(hub: HubData, key: string, print: string, token: string | null, created: (t: string) => Promise<void>): Promise<string | null> {
  if (token) return emailAgain(token);
  const c = hub.clients.find((x) => x.key === key);
  if (!c) return "This client is no longer in the list.";
  if (c.status === "excluded") return "This client has been left out since the batch was approved.";
  if (c.print !== print) return "Details changed after approval, so the letter was not sent. Start again and approve the new figures.";
  const gap = safeguardsGap(hub.compliance.find((x) => x.firm === c.firm));
  if (gap.length) return `${getFirm(c.firm).name}: ${SAFEGUARD_LABEL[gap[0]!]} is no longer recorded.`;
  const r = await issueEngagement(issueInputFor(c));
  if (r.status !== 200) return String(r.body.error ?? "The letter could not be created.");
  await created(String(r.body.token));
  return r.body.emailSent ? null : "The letter was created but the email did not go. Try again to send the email.";
}

async function emailAgain(token: string): Promise<string | null> {
  const link = await getDb().transaction((tx) => getOnboardingLinkByToken(tx, token));
  if (!link) return "The letter could not be found.";
  if (link.status !== "sent" || new Date(link.expiresAt) < new Date()) return "This letter is no longer open for signing.";
  const firm = getFirm(link.firmSlug || "gns");
  const r = await sendTemplatedMail({
    key: "client_engagement_renewal", firm, token, to: link.clientEmail, toName: link.directorName || undefined, replyTo: firm.email,
    actionUrl: `${process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"}/onboarding/engage/${token}`,
    vars: { directorName: link.directorName || "Director", companyName: link.companyName ?? "", companyNumber: link.companyNumber ?? "",
      expiresAt: new Date(link.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) },
  });
  return r.ok ? null : `The email did not go: ${r.error ?? "unknown reason"}`;
}

export async function batchDetail(id: string): Promise<{ batch: BatchSummary; items: BatchItem[] }> {
  await ensureHubTables();
  const batch = (await loadBatches()).find((b) => b.id === id);
  if (!batch) throw new HubError("That batch does not exist.", 404);
  const rows = await q(sql`SELECT i.id::text, i.client_key, i.client_name, i.firm, i.email, i.annual, i.state, i.error, i.token, i.sent_at, l.accepted_at
    FROM engagement_batch_items i LEFT JOIN onboarding_links l ON l.token = i.token WHERE i.batch_id = ${id}::uuid ORDER BY i.client_name, i.id`);
  return { batch, items: rows.map((r) => ({ id: String(r.id), clientKey: String(r.client_key), clientName: str(r.client_name), firm: String(r.firm), email: String(r.email),
    annual: Number(r.annual), state: String(r.state), error: str(r.error), token: str(r.token), sentAt: iso(r.sent_at), signedAt: iso(r.accepted_at) })) };
}
