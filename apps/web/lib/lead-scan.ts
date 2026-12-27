/**
 * Finding new leads in the mailboxes:
 *  - Calendly's booking emails (LEADS_CALENDLY_MAILBOXES, default lg@ and info@);
 *  - the website's form emails to info@ (from LEADS_WEBSITE_SENDERS);
 *  - emails to info@ that read like somebody asking for an accountant.
 *
 * Runs at most every few minutes: when somebody has the Leads page open, and from
 * /api/leads/scan/cron. It picks up from the last successful look, so nothing is missed
 * in between. Only the message id is kept for an email that is not a lead.
 * Needs the same Microsoft Graph Mail.Read permission as the email history.
 */
import "server-only";
import { getDb } from "@gns/db";
import { sql } from "drizzle-orm";
import { getGraphToken } from "./onedrive";
import { addr, domainOf, searchableEmail } from "./lead-mail-match";
import { bodyText, classifyEnquiry, isCalendly, isFreeMail, outsideFolders, parseCalendly, parseWebsiteForm, phoneIn, type CalendlyBooking, type EnquiryContext, type ScanMessage } from "./lead-scan-rules";
import { parseLead } from "./lead-parse";
import { getLead, insertLead, updateLead } from "./lead-store";
import { calendlyMailboxes, logLeadEvent, ourDomains, sharedMailbox, websiteSenders } from "./lead-history";

const FIRST_LOOK_DAYS = 60;
const DAY = 86400_000;

let ready: Promise<void> | null = null;
function ensureTables(): Promise<void> {
  ready ??= (async () => {
    const db = getDb();
    await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS lead_scan_state (
      source text PRIMARY KEY, started_at timestamptz, ok_at timestamptz, error text)`));
    await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS lead_mail_seen (
      key text PRIMARY KEY, outcome text NOT NULL, lead_id uuid, at timestamptz NOT NULL DEFAULT now())`));
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

class GraphError extends Error { constructor(public status: number, m: string) { super(m); } }

async function pages(url: string, token: string, max: number, format: "text" | "html" = "text"): Promise<ScanMessage[]> {
  const out: ScanMessage[] = [];
  for (let next: string | undefined = url, n = 0; next && n < max; n++) {
    const res: Response = await fetch(next, { headers: { Authorization: `Bearer ${token}`, Prefer: `outlook.body-content-type="${format}"` }, signal: AbortSignal.timeout(30000) });
    const j = (await res.json().catch(() => ({}))) as { value?: ScanMessage[]; "@odata.nextLink"?: string; error?: { message?: string } };
    if (!res.ok) throw new GraphError(res.status, j.error?.message ?? `Graph ${res.status}`);
    out.push(...(j.value ?? []));
    next = j["@odata.nextLink"];
  }
  return out;
}

const keyOf = (m: ScanMessage) => (m.internetMessageId?.trim() || m.id).slice(0, 500);
/** Form emails are remembered apart: the look for enquiries sees the same emails and passes over them. */
const formKey = (m: ScanMessage) => `form:${keyOf(m)}`;
const at = (m: ScanMessage) => m.receivedDateTime ?? m.sentDateTime ?? new Date().toISOString();

async function unseen(messages: ScanMessage[], key = keyOf): Promise<ScanMessage[]> {
  const seen = new Set<string>();
  for (let i = 0; i < messages.length; i += 200) {
    const keys = messages.slice(i, i + 200).map(key);
    const rows = (await getDb().execute(sql`SELECT key FROM lead_mail_seen WHERE key IN (${sql.join(keys.map((k) => sql`${k}`), sql`, `)})`)) as unknown as Array<{ key: string }>;
    rows.forEach((r) => seen.add(r.key));
  }
  // Oldest first, so a booking comes before its cancellation.
  return messages.filter((m) => !seen.has(key(m))).sort((a, b) => at(a).localeCompare(at(b)));
}
const markSeen = (m: ScanMessage, outcome: string, leadId: string | null = null, key = keyOf) =>
  getDb().execute(sql`INSERT INTO lead_mail_seen (key, outcome, lead_id) VALUES (${key(m)}, ${outcome}, ${leadId}::uuid) ON CONFLICT (key) DO NOTHING`);

/** A lead already open for this address, or one from the last 90 days. */
async function existingLead(email: string): Promise<string | null> {
  const rows = (await getDb().execute(sql`
    SELECT id FROM leads WHERE deleted_at IS NULL AND lower(email) = ${email} AND status <> 'spam'
      AND (status IN ('new','contacted','meeting','proposal') OR received_at > now() - interval '90 days')
    ORDER BY received_at DESC LIMIT 1`)) as unknown as Array<{ id: string }>;
  return rows[0] ? String(rows[0].id) : null;
}

async function onBooking(m: ScanMessage, b: CalendlyBooking): Promise<string | null> {
  const today = new Date().toISOString().slice(0, 10);
  const what = `${b.eventType ?? "Meeting"}${b.whenText ? `, ${b.whenText}` : ""}`;
  let id = await existingLead(b.email);
  if (b.kind === "cancelled") {
    if (!id) return null;
    await logLeadEvent({ leadId: id, kind: "contact", channel: "meeting", direction: "in", at: at(m), text: `Calendly booking cancelled: ${what}` });
    // The meeting we were waiting for is off: follow up today. A new time sends its own booking email, which moves it back.
    const lead = await getLead(id);
    if (lead?.status === "meeting" && b.whenDate && lead.nextActionOn === b.whenDate) await updateLead(id, { status: "contacted", nextActionOn: today });
    return id;
  }
  if (!id) {
    const p = parseLead({ name: b.name ?? "", email: b.email, phone: b.phone ?? "", message: b.answers ?? "", submitted_at: at(m) });
    p.email = b.email; p.looksLikeSpam = false; p.spamReason = null;
    p.extra = b.whenText ? [{ label: "Booked for", value: b.whenText }] : [];
    p.formName = b.eventType;
    const r = await insertLead(p, { source: "calendly", dedupeKey: `mail:${keyOf(m)}`, status: "meeting" });
    id = r.id;
    if (r.created) await logLeadEvent({ leadId: id, kind: "created", at: at(m), text: "Lead created from a Calendly booking." });
  } else {
    const lead = await getLead(id);
    if (lead && (lead.status === "new" || lead.status === "contacted")) await updateLead(id, { status: "meeting" });
  }
  await logLeadEvent({ leadId: id, kind: "contact", channel: "meeting", direction: "in", at: at(m), text: `Booked through Calendly: ${what}` });
  if (b.whenDate && b.whenDate >= today) await updateLead(id, { nextActionOn: b.whenDate });
  return id;
}

async function clientContext(): Promise<EnquiryContext> {
  const emails = new Set<string>();
  // Each list is optional: a missing table must not stop the scan, only make it a little less certain.
  for (const q of [sql`SELECT DISTINCT lower(email) AS e FROM client_contacts WHERE email IS NOT NULL AND deleted_at IS NULL`,
    sql`SELECT DISTINCT lower(director_email) AS e FROM onboarding_links WHERE director_email IS NOT NULL`]) {
    try { for (const r of (await getDb().execute(q)) as unknown as Array<{ e: string }>) emails.add(r.e.trim()); }
    catch (e) { console.error("lead scan: client emails not read:", e); }
  }
  const domains = new Set([...emails].map(domainOf).filter((d) => d && !isFreeMail(d)));
  return { ourDomains: ourDomains(), knownEmails: emails, knownDomains: domains };
}

/** Have we been writing to each other since long before this email? Then it may be a client we do not have on file. */
async function knownForLong(email: string, m: ScanMessage, token: string): Promise<boolean> {
  const q = searchableEmail(email);
  if (!q) return true;
  const before = new Date(Date.parse(at(m)) - 30 * DAY).toISOString().slice(0, 10);
  const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sharedMailbox())}/messages?$search=${encodeURIComponent(`"participants:${q} AND received<${before}"`)}&$top=1&$select=id`;
  return (await pages(url, token, 1)).length > 0;
}

async function onEnquiry(m: ScanMessage, ctx: EnquiryContext, token: string, inJunk: boolean): Promise<{ outcome: string; id: string | null }> {
  const v = classifyEnquiry(m, ctx);
  if (v.verdict === "no") return { outcome: "no", id: null };
  const from = addr(m.from)!;
  const had = await existingLead(from);
  if (had) return { outcome: "existing", id: had };
  const old = await knownForLong(from, m, token);
  const text = bodyText(m), sender = m.from?.emailAddress?.name?.trim();
  const p = parseLead({ name: sender && !sender.includes("@") ? sender : "", email: from, phone: phoneIn(text) ?? "", message: `${(m.subject ?? "").trim()}\n\n${text}`.trim().slice(0, 4000), submitted_at: at(m) });
  p.email = from; p.looksLikeSpam = false; p.spamReason = null;
  const check = [inJunk && "it was in the Junk folder", old ? "we have emailed this address before" : v.verdict === "check" && v.reason].filter(Boolean).join("; ") || null;
  const r = await insertLead(p, { source: "email", dedupeKey: `mail:${keyOf(m)}`, checkReason: check });
  if (r.created) await logLeadEvent({ leadId: r.id, kind: "created", at: at(m), text: `Lead found in ${sharedMailbox()}${check ? ` (to check: ${check})` : ""}.` });
  return { outcome: check ? "check" : "lead", id: r.id };
}

async function onWebsiteForm(m: ScanMessage, ctx: EnquiryContext, inJunk: boolean): Promise<{ outcome: string; id: string | null }> {
  const f = parseWebsiteForm(m, ctx.ourDomains);
  if (!f) return { outcome: "no", id: null };
  const p = parseLead({ name: f.name ?? "", email: f.email ?? "", phone: f.phone ?? "", company: f.company ?? "", message: f.message, form_name: f.formName, submitted_at: at(m) });
  const had = p.email ? await existingLead(p.email) : null;
  if (had) {
    // Not when WordPress already sent this same enquiry directly.
    const lead = await getLead(had);
    if (!lead || lead.source !== "website" || Math.abs(Date.parse(lead.receivedAt) - Date.parse(at(m))) > DAY)
      await logLeadEvent({ leadId: had, kind: "contact", channel: "email", direction: "in", at: at(m), text: `Filled in the website form (${f.formName}): ${f.message}` });
    return { outcome: "existing", id: had };
  }
  const client = !!p.email && (ctx.knownEmails.has(p.email) || ctx.knownDomains.has(domainOf(p.email)));
  const check = [inJunk && "it was in the Junk folder", client && "already a client", f.check].filter(Boolean).join("; ") || null;
  const r = await insertLead(p, { source: "website", firmSlug: "gns", dedupeKey: `mail:${keyOf(m)}`, checkReason: check });
  if (r.created) await logLeadEvent({ leadId: r.id, kind: "created", at: at(m), text: `Enquiry received from the website (${f.formName})${check ? `, to check: ${check}` : ""}.` });
  return { outcome: check ? "check" : "lead", id: r.id };
}

/** One mailbox: look from the last good look, and remember this one only if it all worked. */
async function look(source: string, fn: (since: string) => Promise<void>): Promise<void> {
  const db = getDb();
  const rows = (await db.execute(sql`SELECT ok_at FROM lead_scan_state WHERE source = ${source}`)) as unknown as Array<{ ok_at: string | null }>;
  const last = rows[0]?.ok_at ? new Date(rows[0].ok_at).getTime() : null;
  const started = new Date().toISOString();
  let error: string | null = null;
  try { await fn(new Date(last ? last - DAY : Date.now() - FIRST_LOOK_DAYS * DAY).toISOString()); }
  catch (e) {
    error = e instanceof GraphError && (e.status === 401 || e.status === 403) ? "not_granted" : e instanceof GraphError && e.status === 404 ? "no_mailbox" : (e as Error).message.slice(0, 300);
    if (error !== "not_granted") console.error(`lead scan of ${source} failed:`, e);
  }
  await db.execute(sql`INSERT INTO lead_scan_state (source, ok_at, error) VALUES (${source}, ${error ? null : started}::timestamptz, ${error})
    ON CONFLICT (source) DO UPDATE SET ok_at = COALESCE(EXCLUDED.ok_at, lead_scan_state.ok_at), error = EXCLUDED.error`);
}

const websiteSource = () => `website:${sharedMailbox()}`;
const FIELDS = "id,internetMessageId,subject,from,receivedDateTime,sentDateTime,isDraft,parentFolderId,body,internetMessageHeaders";

/** The ids of a mailbox's Junk Email and Deleted Items folders, in that order. */
async function specialFolders(mailbox: string, token: string): Promise<string[]> {
  return Promise.all(["junkemail", "deleteditems"].map(async (name) => {
    const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mailbox)}/mailFolders/${name}?$select=id`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
    const j = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
    if (!res.ok || !j.id) throw new GraphError(res.status, j.error?.message ?? `Graph ${res.status}`);
    return j.id;
  }));
}

/** Look now, unless somebody else started within the last few minutes. */
export async function scanLeads(minGapMinutes = 5): Promise<"done" | "recent" | "not_configured"> {
  await ensureTables();
  const claimed = (await getDb().execute(sql`
    INSERT INTO lead_scan_state (source, started_at) VALUES ('all', now())
    ON CONFLICT (source) DO UPDATE SET started_at = now()
      WHERE lead_scan_state.started_at IS NULL OR lead_scan_state.started_at < now() - make_interval(mins => ${minGapMinutes}::int)
    RETURNING source`)) as unknown as unknown[];
  if (!claimed.length) return "recent";
  const token = await getGraphToken();
  if (!token) return "not_configured";
  const box = (mb: string) => `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mb)}/messages`;

  const bookings = async (found: ScanMessage[]) => {
    for (const m of await unseen(found.filter((x) => isCalendly(addr(x.from))))) {
      const b = parseCalendly(m);
      await markSeen(m, b ? "booking" : "no", b ? await onBooking(m, b) : null);
    }
  };
  for (const mb of calendlyMailboxes()) {
    await look(`calendly:${mb}`, async (since) => {
      await bookings(await pages(`${box(mb)}?$search=${encodeURIComponent(`"from:calendly.com AND received>=${since.slice(0, 10)}"`)}&$top=50&$select=${FIELDS.replace(",internetMessageHeaders", "")}`, token, 10));
    });
    // The search above leaves out junk, and a booking caught there must not be lost.
    await look(`calendly_junk:${mb}`, async (since) => {
      await bookings(await pages(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mb)}/mailFolders/junkemail/messages?$filter=${encodeURIComponent(`receivedDateTime ge ${since}`)}&$orderby=receivedDateTime desc&$top=50&$select=${FIELDS.replace(",internetMessageHeaders", "")}`, token, 40));
    });
  }
  const info = sharedMailbox();
  // Before the look for enquiries, so a form comes in as a website enquiry and later emails join that lead.
  await look(websiteSource(), async (since) => {
    const [junk, deleted] = await specialFolders(info, token);
    const found: ScanMessage[] = [];
    for (const sender of websiteSenders())
      found.push(...await pages(`${box(info)}?$filter=${encodeURIComponent(`receivedDateTime ge ${since} and from/emailAddress/address eq '${sender}'`)}&$top=50&$select=${FIELDS.replace("internetMessageHeaders", "replyTo,toRecipients,ccRecipients")}`, token, 40, "html"));
    const fresh = await unseen(outsideFolders(found, [deleted!]), formKey);
    if (!fresh.length) return;
    const ctx = await clientContext();
    for (const m of fresh) { const r = await onWebsiteForm(m, ctx, m.parentFolderId === junk); await markSeen(m, r.outcome, r.id, formKey); }
  });
  await look(`inbox:${info}`, async (since) => {
    const [junk, deleted] = await specialFolders(info, token);
    const found = await pages(`${box(info)}?$filter=${encodeURIComponent(`receivedDateTime ge ${since}`)}&$orderby=receivedDateTime desc&$top=50&$select=${FIELDS}`, token, 40);
    // Junk is included, marked for a person to check: a real enquiry can land there. Deleted mail is left out, and
    // not marked as seen, so one moved back to the inbox can still be picked up.
    const fresh = await unseen(outsideFolders(found, [deleted!]).filter((m) => !isCalendly(addr(m.from))));
    if (!fresh.length) return;
    const ctx = await clientContext();
    for (const m of fresh) { const r = await onEnquiry(m, ctx, token, m.parentFolderId === junk); await markSeen(m, r.outcome, r.id); }
  });
  return "done";
}

export interface ScanStatus { okAt: string | null; /** Which Microsoft app registration needs the permission (an id, not a secret). */ appId: string | null; /** The website's form emails are being read. */ websiteOk: boolean; problems: Array<{ source: string; error: string }> }
export async function scanStatus(): Promise<ScanStatus> {
  await ensureTables();
  const rows = (await getDb().execute(sql`SELECT source, ok_at, error FROM lead_scan_state WHERE source <> 'all'`)) as unknown as Array<{ source: string; ok_at: string | null; error: string | null }>;
  const oks = rows.filter((r) => r.ok_at).map((r) => new Date(r.ok_at!).toISOString()).sort();
  return { okAt: oks.at(-1) ?? null, appId: (process.env.ENTRA_CLIENT_ID ?? process.env.MS_GRAPH_CLIENT_ID)?.trim() || null, websiteOk: rows.some((r) => r.source === websiteSource() && r.ok_at && !r.error), problems: rows.filter((r) => r.error).map((r) => ({ source: r.source, error: r.error! })) };
}
