/**
 * The Engagement Hub's spreadsheet: what its columns are, and what a filled-in one would
 * change. Pure: the page shows this plan before anything is saved, and the server checks
 * each row again. Blank cells never change anything. Tested by scripts/test-hub-import.mts.
 */
import { CLIENT_TYPES, HUB_FIRMS, HUB_SERVICES, PAYMENTS, STATUS_LABEL, emailOk, isOpen, type FeeEdit, type HubClient, type HubEdits } from "./hub-rules";
import type { FeeFrequency } from "./fees";

export const FIRM_CELL: Record<string, string> = { gns: "GNS Associates Ltd", llp: "GNS Associates UK LLP", galaxy: "Galaxy Accountants" };
const WORD: Record<FeeFrequency, string> = { monthly: "monthly", quarterly: "quarterly", annually: "yearly" };
const YEAR: Record<FeeFrequency, number> = { monthly: 12, quarterly: 4, annually: 1 };

type Field = "name" | "type" | "number" | "utr" | "firm" | "contactName" | "contactEmail" | "address" | "payment";
const FIELDS: Array<[Field, string, number, RegExp]> = [
  ["name", "Client name", 34, /^(client|clientname|companyname|company|businessname|name|fullname)$/],
  ["type", "Type", 16, /^(type|clienttype|kind)$/],
  ["number", "Company number", 16, /^(companynumber|companyno|companyregno|companyregistrationnumber|regno|crn|number)$/],
  ["utr", "UTR", 14, /^(utr|utrnumber|uniquetaxpayerreference|taxreference)$/],
  ["firm", "Firm", 24, /^(firm|ourfirm|entity)$/],
  ["contactName", "Who signs", 24, /^(whosigns|signatory|signatoryname|director|directorname|contact|contactname)$/],
  ["contactEmail", "Email", 32, /^(email|emailaddress|e?mail|contactemail|directoremail)$/],
  ["address", "Address", 44, /^(address|fulladdress|registeredaddress|homeaddress|postaladdress)$/],
  ["payment", "How they pay", 16, /^(howtheypay|payment|paymentmethod|payby)$/],
];
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export const feeHeading = (id: string) => { const s = HUB_SERVICES.find((x) => x.id === id)!; return `${s.short} (${WORD[s.frequency]} £)`; };
export const HEADINGS = [...FIELDS.map((f) => f[1]), ...HUB_SERVICES.map((s) => feeHeading(s.id))];
export const WIDTHS = [...FIELDS.map((f) => f[2]), ...HUB_SERVICES.map(() => 20)];
export const CHOICES: Record<number, string[]> = { 1: Object.values(CLIENT_TYPES), 4: Object.values(FIRM_CELL), 8: Object.values(PAYMENTS) };

/** The spreadsheet row for a client as they stand now, so only the gaps need filling in. */
export const toRow = (c: HubClient): Array<string | number> => [
  c.companyName ?? "", CLIENT_TYPES[c.clientType] ?? "", c.companyNumber ?? "", c.utr ?? "", FIRM_CELL[c.firm] ?? "", c.contactName, c.contactEmail, c.address, PAYMENTS[c.payment] ?? "",
  ...HUB_SERVICES.map((s) => { const f = c.fees.find((x) => x.id === s.id); return !f?.on || f.price === null ? "" : f.frequency === s.frequency ? f.price : `${f.price} ${WORD[f.frequency]}`; }),
];

const typeOf = (v: string): string | null => {
  const s = squash(v);
  if (/^(limited|ltd|limitedcompany|company|ltdcompany)$/.test(s)) return "limited";
  if (/^(llp|limitedliabilitypartnership)$/.test(s)) return "llp";
  if (/^(soletrader|selfemployed|sole|trader)$/.test(s)) return "sole_trader";
  if (s === "partnership") return "partnership";
  if (/^(buytolet|btl|landlord|property)$/.test(s)) return "btl";
  if (/^(individual|personal|person|privateclient|private)$/.test(s)) return "individual";
  return null;
};
const firmOf = (v: string): string | null => { const s = squash(v); return s.includes("galaxy") ? "galaxy" : s.includes("llp") ? "llp" : s.startsWith("gns") ? "gns" : null; };
const payOf = (v: string): string | null => { const s = squash(v); return /^(dd|directdebit|gocardless)$/.test(s) ? "dd" : /^(invoice|manual|banktransfer|bacs|byinvoice)$/.test(s) ? "manual" : null; };
const freqOf = (v: string): FeeFrequency | null => (/month|\bpm\b|\/m\b/i.test(v) ? "monthly" : /quarter|\bpq\b|\/q\b/i.test(v) ? "quarterly" : /year|annual|\bpa\b|\/y/i.test(v) ? "annually" : null);
/** "1,200", "£95.50 monthly", "no". null = not understood. */
export function feeCell(v: string, usual: FeeFrequency): FeeEdit | null {
  const s = v.trim();
  if (/^(no|none|n\/a|na|not needed|-)$/i.test(s)) return { on: false, price: null, frequency: usual };
  const m = /^£?\s*(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(.*)$/.exec(s);
  if (!m) return null;
  const f = m[2]!.trim() ? freqOf(m[2]!) : usual, n = Math.round(Number(m[1]!.replace(/,/g, "")) * 100) / 100;
  return f && Number.isFinite(n) && n <= 1_000_000 ? { on: true, price: n, frequency: f } : null;
}
/** Excel drops leading zeros: 7654321 is 07654321. */
export const companyNo = (v: string) => { const s = v.replace(/\s/g, "").toUpperCase(); return /^\d{1,8}$/.test(s) ? s.padStart(8, "0") : s; };
const nameKey = (s: string) => squash(s.replace(/&/g, "and").replace(/\blimited\b/gi, "ltd"));

export interface PlanRow {
  line: number; name: string; action: "new" | "update" | "same" | "problem"; problem?: string; changes: string[];
  /** Exactly what the server is asked to save. */
  send?: { key: string | null; name: string; companyNumber: string | null; firm: string; set: HubEdits };
}
export interface Plan { rows: PlanRow[]; used: string[]; ignored: string[]; error?: string }

export function planImport(table: string[][], clients: HubClient[], defaults: { firm: string; type: string }): Plan {
  const at = table.findIndex((r) => r.some((c) => FIELDS[0]![3].test(squash(c ?? ""))) && r.filter((c) => (c ?? "").trim()).length > 1);
  if (at < 0) return { rows: [], used: [], ignored: [], error: 'No heading row was found. The first row needs "Client name" and at least one more heading, such as "Email".' };
  const col = new Map<Field, number>(), fees: Array<{ i: number; id: string; usual: FeeFrequency }> = [], used: string[] = [], ignored: string[] = [];
  table[at]!.forEach((raw, i) => {
    const h = (raw ?? "").trim(); if (!h) return;
    const f = FIELDS.find(([k, , , re]) => re.test(squash(h)) && !col.has(k));
    if (f) { col.set(f[0], i); used.push(h); return; }
    const bare = squash(h.replace(/\(.*?\)/g, "")), s = HUB_SERVICES.find((x) => (squash(x.short) === bare || squash(x.name) === bare) && !fees.some((y) => y.id === x.id));
    if (s) { fees.push({ i, id: s.id, usual: freqOf(h) ?? s.frequency }); used.push(h); } else ignored.push(h);
  });

  const byNo = new Map(clients.filter((c) => c.companyNumber).map((c) => [companyNo(c.companyNumber!), c]));
  const byUtr = new Map(clients.filter((c) => c.utr).map((c) => [c.utr!.replace(/\D/g, ""), c]));
  const byName = new Map<string, HubClient[]>();
  for (const c of clients) if (c.companyName) { const k = nameKey(c.companyName); byName.set(k, [...(byName.get(k) ?? []), c]); }
  const seen = new Map<string, number>(), rows: PlanRow[] = [];

  table.slice(at + 1).forEach((r, n) => {
    if (!r.some((c) => (c ?? "").trim())) return;
    const line = at + n + 2, cell = (f: Field) => (r[col.get(f) ?? -1] ?? "").trim().replace(/\s+/g, " ");
    const name = cell("name"), bad = (problem: string) => { rows.push({ line, name: name || "(no name)", action: "problem", problem, changes: [] }); };
    if (!name) return bad("No client name.");
    const no = cell("number") ? companyNo(cell("number")) : "", utr = cell("utr").replace(/\s/g, "").replace(/K$/i, "");
    if (no && !/^[A-Z0-9]{8}$/.test(no)) return bad(`"${cell("number")}" is not a company number.`);
    if (utr && !/^\d{9,10}$/.test(utr)) return bad("A UTR has 10 digits.");
    const utr10 = utr && utr.padStart(10, "0");
    const type = cell("type") ? typeOf(cell("type")) : "", firm = cell("firm") ? firmOf(cell("firm")) : "", pay = cell("payment") ? payOf(cell("payment")) : "";
    if (type === null) return bad(`Type "${cell("type")}" was not understood. Use ${Object.values(CLIENT_TYPES).join(", ")}.`);
    if (firm === null) return bad(`Firm "${cell("firm")}" was not understood.`);
    if (pay === null) return bad(`How they pay "${cell("payment")}" was not understood. Use Direct Debit or Invoice.`);
    const email = cell("contactEmail").replace(/\s/g, "");
    if (email && !emailOk(email)) return bad(`"${email}" is not a valid email address.`);

    let c: HubClient | undefined = no ? byNo.get(no) : undefined;
    if (!c && utr10) c = byUtr.get(utr10);
    if (!c) {
      // By name only when nothing contradicts it: never put one client's details on another.
      const same = (byName.get(nameKey(name)) ?? []).filter((x) => (!no || !x.companyNumber) && (!utr10 || !x.utr));
      const mine = firm ? same.filter((x) => x.firm === firm) : same;
      if (mine.length > 1) return bad("More than one client has this name. Add their company number or UTR.");
      c = mine[0];
    }
    const id = c?.key ?? (no ? `no:${no}` : utr10 ? `utr:${utr10}` : `${nameKey(name)}|${firm || defaults.firm}`);
    if (seen.has(id)) return bad(`Same client as row ${seen.get(id)}.`);
    seen.set(id, line);
    if (c && !isOpen(c.status)) {
      return void rows.push({ line, name, action: "same", changes: [`Skipped: ${STATUS_LABEL[c.status].toLowerCase()}`] });
    }

    const set: HubEdits = {}, changes: string[] = [];
    const put = (k: "contactName" | "contactEmail" | "address" | "payment" | "clientType" | "utr", v: string, was: string, label: string) => { if (v && v.toLowerCase() !== was.toLowerCase()) { set[k] = v; changes.push(label); } };
    const want = type || (c ? "" : /^(OC|SO|NC)/.test(no) ? "llp" : no ? "limited" : defaults.type);
    put("clientType", want, c?.clientType ?? "", "type");
    put("contactName", cell("contactName"), c?.contactName ?? "", "who signs");
    put("contactEmail", email, c?.contactEmail ?? "", "email");
    put("address", cell("address"), c?.address ?? "", "address");
    put("payment", pay, c?.payment ?? "", "how they pay");
    put("utr", utr10, c?.utr ?? "", "UTR");
    for (const f of fees) {
      const v = (r[f.i] ?? "").trim(); if (!v) continue;
      const e = feeCell(v, f.usual), s = HUB_SERVICES.find((x) => x.id === f.id)!;
      if (!e) return bad(`${s.short} fee "${v}" was not understood. Use a number, such as 1200 or 95.50 monthly.`);
      const now = c?.fees.find((x) => x.id === f.id);
      const equal = now && now.on === e.on && (!e.on || (now.price !== null && Math.abs(now.price * YEAR[now.frequency] - e.price! * YEAR[e.frequency]) < 0.01));
      if (!equal && (e.on || now?.on)) { (set.fees ??= {})[f.id] = { ...e, ...(now?.chFee || s.chFee ? { chFee: now?.chFee || s.chFee } : {}) }; changes.push(`${s.short} fee`); }
    }
    if (c) {
      if (firm && firm !== c.firm) changes.push(c.added ? "firm" : "");
      const real = changes.filter(Boolean);
      if (firm && firm !== c.firm && !c.added) return bad(`The firm is ${FIRM_CELL[c.firm] ?? "not set"} in the CRM. Change it there.`);
      return void rows.push(real.length ? { line, name, action: "update", changes: real, send: { key: c.key, name: c.companyName ?? name, companyNumber: c.companyNumber, firm: firm || c.firm, set } } : { line, name, action: "same", changes: [] });
    }
    const f = firm || defaults.firm;
    if (!HUB_FIRMS.includes(f)) return bad("New client: choose which firm they belong to.");
    if (!want) return bad("New client: choose their type, such as Sole trader or Individual.");
    if ((want === "limited" || want === "llp") && !no) return bad("New company: add its company number.");
    if (want !== "limited" && want !== "llp" && no) return bad("Only a company or LLP has a company number.");
    rows.push({ line, name, action: "new", changes, send: { key: null, name, companyNumber: no || null, firm: f, set } });
  });
  return { rows, used, ignored, error: rows.length ? undefined : "There are no clients under the headings." };
}
