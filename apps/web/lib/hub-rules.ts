/**
 * Engagement Hub rules: which fee fills each box, what is still missing for a
 * client, and where their letter has got to. Pure, and used by both the server
 * and the screens, so a number on the dashboard, the list behind it and what
 * the server will actually send can never disagree.
 * Tested by scripts/test-hub-rules.mts.
 */
import { feeTotals, type FeeFrequency } from "./fees";

export interface HubService { id: string; name: string; short: string; frequency: FeeFrequency; chFee?: number }

/** The recurring services a letter can carry: same ids and names as the new-client wizard. */
export const HUB_SERVICES: HubService[] = [
  { id: "annual_accounts", name: "Annual Accounts & Corporation Tax", short: "Accounts", frequency: "annually" },
  { id: "bookkeeping_vat", name: "Bookkeeping & Quarterly VAT Returns", short: "Bookkeeping & VAT", frequency: "quarterly" },
  { id: "paye", name: "PAYE & Pension", short: "PAYE", frequency: "monthly" },
  { id: "cis", name: "CIS Compliance", short: "CIS", frequency: "monthly" },
  { id: "self_assessment", name: "Self-Assessment", short: "Self-Assessment", frequency: "annually" },
  { id: "confirmation_statement", name: "Confirmation Statement", short: "Conf. statement", frequency: "annually", chFee: 50 },
  { id: "management_fees", name: "Management Accounts", short: "Mgmt accounts", frequency: "monthly" },
  { id: "registered_office", name: "Registered Office Address", short: "Reg. office", frequency: "monthly" },
  { id: "software_subscription", name: "Software Subscription", short: "Software", frequency: "monthly" },
];
export const serviceById = (id: string) => HUB_SERVICES.find((s) => s.id === id);

export const CLIENT_TYPES: Record<string, string> = {
  limited: "Limited company", llp: "LLP", sole_trader: "Sole trader", partnership: "Partnership", btl: "Buy to let", individual: "Individual",
};
/** Clients who are taxed as a person: they get a Self-Assessment return, not company accounts. */
export const PERSONAL = ["sole_trader", "individual", "btl"];
/** The way an engagement officer splits the book. */
export type Group = "company" | "self" | "person" | "unknown";
export const GROUP_LABEL: Record<Group, string> = { company: "Companies", self: "Self-employed", person: "Individuals", unknown: "Type not set" };
export const groupOf = (clientType: string): Group =>
  clientType === "limited" || clientType === "llp" ? "company" : clientType === "sole_trader" || clientType === "partnership" ? "self"
  : clientType === "individual" || clientType === "btl" ? "person" : "unknown";
export const PAYMENTS: Record<string, string> = { dd: "Direct Debit", manual: "Invoice" };
export const HUB_FIRMS = ["gns", "llp", "galaxy"];

/* ---------------------------------------------------------------- safeguards */

export interface FirmCompliance {
  firm: string;
  idtaSignedOn: string | null; traDoneOn: string | null; dpaSignedOn: string | null;
  icoNumber: string | null; keptAt: string | null; updatedBy: string | null; updatedAt: string | null;
}
export type Safeguard = "idta" | "tra" | "dpa" | "ico";
export const SAFEGUARD_LABEL: Record<Safeguard, string> = {
  tra: "Transfer risk assessment completed",
  dpa: "Processor contract signed with the Nepal company",
  idta: "International Data Transfer Agreement signed",
  ico: "ICO registration number recorded",
};
/** What a firm still has to do before its letters may go out in bulk. */
export function safeguardsGap(c: FirmCompliance | undefined, today = new Date().toISOString().slice(0, 10)): Safeguard[] {
  const done = (d: string | null | undefined) => !!d && d <= today;
  return ([["tra", done(c?.traDoneOn)], ["dpa", done(c?.dpaSignedOn)], ["idta", done(c?.idtaSignedOn)], ["ico", !!c?.icoNumber?.trim()]] as Array<[Safeguard, boolean]>)
    .filter(([, ok]) => !ok).map(([k]) => k);
}

/* ---------------------------------------------------------------- the client */

/** One service line typed in the hub. */
export interface FeeEdit { on: boolean; price: number | null; frequency: FeeFrequency; chFee?: number }

/** What partners have changed for a client. Anything absent follows the CRM or the last letter. */
export interface HubEdits {
  fees?: Record<string, FeeEdit>;
  contactName?: string; contactEmail?: string; address?: string;
  clientType?: string; partner?: string; payment?: string; note?: string;
  /** Unique Taxpayer Reference, for clients with no company number. */
  utr?: string;
  /** Filled by the Companies House lookup. */
  ch?: { number?: string; status?: string; address?: string; incorporationDate?: string | null; aaDue?: string | null; csDue?: string | null; natureOfBusiness?: string | null; directors?: string[]; primaryDirector?: string } | null;
}

export type FeeSource = "typed" | "crm" | "letter" | "none";
export interface FeeBox { id: string; on: boolean; price: number | null; frequency: FeeFrequency; chFee: number; source: FeeSource; crmAnnual: number | null }

/** Where a client's facts come from, before the hub's own edits. */
export interface HubSource {
  key: string; crmId: string | null; companyName: string | null; companyNumber: string | null;
  /** Added in the hub by a partner, because the CRM lists companies only. */
  added?: boolean;
  firm: string; owner: string | null; chStatus: string | null; accountsDue: string | null; confirmationDue: string | null; vatMonth: number | null;
  crmFees: Record<string, number>; crmName: string | null; crmEmail: string | null;
  last: null | {
    token: string; status: string; sentAt: string | null; signedAt: string | null;
    services: Array<{ id?: string; name?: string; price?: number; frequency?: string; oneoff?: boolean; chFee?: number }>;
    customFees: Array<{ title?: string; description?: string; price?: number; frequency?: string }>;
    directorName: string | null; email: string | null; address: string | null; clientType: string | null;
    partner: string | null; payment: string | null; utr: string | null; specialTerms: string | null;
  };
}

/** This client's row in the hub's own table. */
export interface HubRow {
  edits: HubEdits; approvedPrint: string | null; approvedBy: string | null; approvedAt: string | null;
  excludedReason: string | null; updatedBy: string | null; updatedAt: string | null;
  /** The latest letter this hub sent or tried to send. */
  send: null | { batchId: string; state: "queued" | "sending" | "sent" | "failed"; error: string | null; token: string | null; linkStatus: string | null; sentAt: string | null; signedAt: string | null; expiresAt: string | null; reminders?: number; remindedAt?: string | null };
}

export type Missing = "firm" | "closed" | "services" | "fee" | "name" | "email" | "type" | "address" | "payment";
export const MISSING_LABEL: Record<Missing, string> = {
  firm: "No firm", closed: "Company closed", services: "No services", fee: "Fee missing", name: "Signatory name missing",
  email: "Email missing", type: "Client type missing", address: "Address missing", payment: "How they pay not chosen",
};

export type HubStatus = "missing" | "check" | "ready" | "queued" | "failed" | "sent" | "expired" | "signed" | "excluded";
export const STATUS_LABEL: Record<HubStatus, string> = {
  missing: "Details missing", check: "To approve", ready: "Approved to send", queued: "In a batch", failed: "Not delivered",
  sent: "Sent, not signed", expired: "Link expired", signed: "Signed", excluded: "Left out",
};
/** What each status means, for the list page. */
export const STATUS_HELP: Record<HubStatus, string> = {
  missing: "Something the letter needs is not known yet.",
  check: "Everything is filled in. A partner needs to check the fees and approve.",
  ready: "Checked and approved. Tick clients here to send them in a batch.",
  queued: "Waiting to go out, or being sent now.",
  failed: "The letter could not be created or the email did not go.",
  sent: "The client has the letter and has not signed it yet.",
  expired: "The 30-day signing link ran out before they signed.",
  signed: "Signed by the client.",
  excluded: "A partner chose not to send this client a new letter.",
};

export interface HubClient {
  key: string; crmId: string | null; companyName: string | null; companyNumber: string | null; firm: string; owner: string | null;
  accountsDue: string | null; confirmationDue: string | null; vatMonth: number | null;
  fees: FeeBox[]; annual: number; chAnnual: number;
  contactName: string; nameFrom: FeeSource | "ch" | "client"; contactEmail: string; emailFrom: FeeSource;
  address: string; clientType: string; partner: string; payment: string; note: string; utr: string | null;
  ch: HubEdits["ch"]; missing: Missing[]; warnings: string[]; status: HubStatus; added: boolean; print: string; approvalLapsed: boolean;
  approvedBy: string | null; approvedAt: string | null; excludedReason: string | null; send: HubRow["send"];
  lastLetter: { token: string; status: string; sentAt: string | null; signedAt: string | null } | null;
  updatedBy: string | null; updatedAt: string | null;
}

const FREQ: FeeFrequency[] = ["monthly", "quarterly", "annually"];
const freq = (f: string | undefined, d: FeeFrequency): FeeFrequency => (FREQ.includes(f as FeeFrequency) ? (f as FeeFrequency) : d);
const CLOSED = /dissolv|liquidat|struck|removed|closed|receiver|administration|insolv|converted/i;
export const emailOk = (e: string) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>.]{2,}$/.test(e);

/** The fee box for one service: typed here, else the CRM, else the last letter. */
export function feeBox(svc: HubService, src: HubSource, edits: HubEdits): FeeBox {
  const crm = src.crmFees[svc.id];
  const crmAnnual = typeof crm === "number" && crm > 0 ? crm : null;
  const prev = src.last?.services.find((s) => s.id === svc.id && !s.oneoff);
  const base = { id: svc.id, crmAnnual, chFee: prev?.chFee ?? svc.chFee ?? 0 };
  const e = edits.fees?.[svc.id];
  if (e) return { ...base, on: e.on, price: e.price, frequency: e.frequency, chFee: e.chFee ?? base.chFee, source: "typed" };
  if (crmAnnual !== null) return { ...base, on: true, price: crmAnnual, frequency: "annually", source: "crm" };
  if (prev && typeof prev.price === "number") return { ...base, on: true, price: prev.price, frequency: freq(prev.frequency, "monthly"), source: "letter" };
  // Every company has annual accounts, and a self-employed person or individual a tax
  // return, so that box is shown waiting for its fee (unless their last letter says otherwise).
  const company = !!src.companyNumber;
  const taxReturn = !company && !src.last?.services.length && PERSONAL.includes(edits.clientType || src.last?.clientType || "");
  return { ...base, on: (svc.id === "annual_accounts" && company) || (svc.id === "self_assessment" && taxReturn), price: null, frequency: svc.frequency, source: "none" };
}

/** The service lines exactly as the letter carries them. */
export const letterServices = (fees: FeeBox[]) => fees.filter((f) => f.on && f.price !== null).map((f) => ({
  id: f.id, name: serviceById(f.id)!.name, price: f.price!, frequency: f.frequency, oneoff: false, ...(f.chFee > 0 ? { chFee: f.chFee } : {}),
}));

export function resolveClient(src: HubSource, row: HubRow, now = Date.now()): HubClient {
  const e = row.edits;
  const fees = HUB_SERVICES.map((s) => feeBox(s, src, e));
  const totals = feeTotals(letterServices(fees));
  const pick = (typed: string | undefined, crm: string | null, last: string | null | undefined): [string, FeeSource] =>
    typed?.trim() ? [typed.trim(), "typed"] : crm?.trim() ? [crm.trim(), "crm"] : last?.trim() ? [last.trim(), "letter"] : ["", "none"];
  const [name0, nf] = pick(e.contactName, src.crmName, src.last?.directorName);
  const chName = e.ch?.primaryDirector?.trim() ?? "";
  const [contactEmail, emailFrom] = pick(e.contactEmail, src.crmEmail, src.last?.email);
  const address = e.address?.trim() || e.ch?.address?.trim() || src.last?.address?.trim() || "";
  const no = (src.companyNumber ?? "").toUpperCase();
  const clientType = e.clientType || src.last?.clientType || (/^(OC|SO|NC)/.test(no) ? "llp" : no ? "limited" : "");
  const payment = e.payment || src.last?.payment || "";
  // An individual signs for themselves.
  const selfName = clientType === "individual" || clientType === "btl" ? src.companyName?.trim() ?? "" : "";
  const contactName = name0 || chName || selfName;

  const missing: Missing[] = [];
  if (!HUB_FIRMS.includes(src.firm)) missing.push("firm");
  if (src.chStatus && CLOSED.test(src.chStatus)) missing.push("closed");
  if (!fees.some((f) => f.on)) missing.push("services");
  if (fees.some((f) => f.on && f.price === null)) missing.push("fee");
  if (contactName.length < 2) missing.push("name");
  if (!emailOk(contactEmail)) missing.push("email");
  if (!CLIENT_TYPES[clientType]) missing.push("type");
  if (!address) missing.push("address");
  if (!PAYMENTS[payment]) missing.push("payment");

  // Things on the last letter that a new one would silently drop.
  const warnings: string[] = [];
  const extras = (src.last?.customFees ?? []).filter((c) => (c.description ?? "").trim() && Number(c.price));
  if (extras.length) warnings.push(`The last letter had extra fees that are not carried over: ${extras.map((c) => `${(c.title || c.description || "").trim()} (£${Number(c.price)}${c.frequency ? ` ${c.frequency}` : ""})`).join(", ")}.`);
  const unknown = (src.last?.services ?? []).filter((s) => !s.oneoff && !serviceById(String(s.id ?? "")) && s.name);
  if (unknown.length) warnings.push(`The last letter had services this hub does not list: ${unknown.map((s) => s.name).join(", ")}.`);
  if (src.last?.specialTerms) warnings.push("The last letter had special terms agreed with this client. They are not carried over.");
  if (src.last?.status === "sent" && src.last.token !== row.send?.token) warnings.push("An earlier letter is still waiting for this client's signature. Sending a new one leaves them with two.");
  for (const f of fees) if (f.source === "typed" && f.on && f.price !== null && f.crmAnnual !== null) {
    const yr = feeTotals([{ price: f.price, frequency: f.frequency }]).annual;
    if (Math.abs(yr - f.crmAnnual) >= 0.01) warnings.push(`${serviceById(f.id)!.short}: £${yr.toFixed(2)} a year here, £${f.crmAnnual.toFixed(2)} in the CRM.`);
  }

  const partner = e.partner || src.last?.partner || "";
  // Everything the client would read or pay. Approval covers exactly this: change any of it and approval lapses.
  const print = JSON.stringify([src.firm, src.companyName, src.companyNumber, letterServices(fees), contactName, contactEmail.toLowerCase(), address, clientType, partner, payment, ...(e.utr ? [e.utr] : [])]);
  const approved = !!row.approvedPrint && row.approvedPrint === print;

  const s = row.send;
  const status: HubStatus =
    s && s.state === "sent" && s.linkStatus === "accepted" ? "signed"
    : row.excludedReason !== null ? "excluded"
    : s && (s.state === "queued" || s.state === "sending") ? "queued"
    : s && s.state === "failed" ? "failed"
    : s && s.state === "sent" ? (s.linkStatus === "expired" || (s.expiresAt && Date.parse(s.expiresAt) < now) ? "expired" : "sent")
    : missing.length ? "missing" : approved ? "ready" : "check";

  return {
    key: src.key, crmId: src.crmId, companyName: src.companyName, companyNumber: src.companyNumber, firm: src.firm, owner: src.owner,
    accountsDue: src.accountsDue, confirmationDue: src.confirmationDue, vatMonth: src.vatMonth,
    fees, annual: totals.annual, chAnnual: totals.chAnnual,
    contactName, nameFrom: name0 ? nf : chName ? "ch" : selfName ? "client" : "none", contactEmail, emailFrom, address, clientType, partner, payment, note: e.note ?? "", utr: e.utr || src.last?.utr || null, added: !!src.added,
    ch: e.ch ?? null, missing, warnings, status, print, approvalLapsed: !!row.approvedPrint && !approved && (status === "check" || status === "missing"),
    approvedBy: approved ? row.approvedBy : null, approvedAt: approved ? row.approvedAt : null, excludedReason: row.excludedReason, send: s,
    lastLetter: src.last ? { token: src.last.token, status: src.last.status, sentAt: src.last.sentAt, signedAt: src.last.signedAt } : null,
    updatedBy: row.updatedBy, updatedAt: row.updatedAt,
  };
}

export const EMPTY_ROW: HubRow = { edits: {}, approvedPrint: null, approvedBy: null, approvedAt: null, excludedReason: null, updatedBy: null, updatedAt: null, send: null };

/** Details can be changed until a letter is on its way. */
export const isOpen = (s: HubStatus) => s === "missing" || s === "check" || s === "ready" || s === "excluded";
/** Letters one approval may send. The mailbox allows far more a day; this keeps a mistake small. */
export const BATCH_MAX = 250;
/** Days between two reminders to the same client. */
export const REMIND_EVERY = 3;
export const canRemind = (c: HubClient, now = Date.now()) => c.status === "sent" && now - Date.parse(c.send?.remindedAt ?? c.send?.sentAt ?? "") >= REMIND_EVERY * 86_400_000;
