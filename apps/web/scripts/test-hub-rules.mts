/**
 * Engagement Hub rules: which fee fills a box, what counts as missing, when approval
 * lapses, where a letter has got to, and when a firm may send.
 *
 *   node_modules/.bin/tsx scripts/test-hub-rules.mts
 */
import { EMPTY_ROW, letterServices, resolveClient, safeguardsGap, type FirmCompliance, type HubRow, type HubSource } from "../lib/hub-rules";

let pass = 0; const failures: string[] = [];
const is = (label: string, got: unknown, want: unknown) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else failures.push(`${label}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); };

const src = (o: Partial<HubSource> = {}): HubSource => ({ key: "1", crmId: "1", companyName: "Trial Ltd", companyNumber: "12345678", firm: "gns", owner: null, chStatus: "active", accountsDue: null, confirmationDue: null, vatMonth: null, crmFees: {}, crmName: null, crmEmail: null, last: null, ...o });
const row = (o: Partial<HubRow> = {}): HubRow => ({ ...EMPTY_ROW, ...o });
const last = (o = {}) => ({ token: "t0", status: "accepted", sentAt: null, signedAt: null, services: [], customFees: [], directorName: null, email: null, address: null, clientType: null, partner: null, payment: null, utr: null, specialTerms: null, ...o });
const full = { contactName: "Jane Smith", contactEmail: "jane@example.com", address: "1 High St", payment: "dd" };
const box = (c: ReturnType<typeof resolveClient>, id: string) => { const f = c.fees.find((x) => x.id === id)!; return [f.on, f.price, f.frequency, f.source]; };

// --- Fee boxes: typed, then CRM, then the last letter.
const crm = src({ crmFees: { annual_accounts: 1200 }, last: last({ services: [{ id: "annual_accounts", name: "x", price: 90, frequency: "monthly" }, { id: "paye", name: "PAYE", price: 75, frequency: "monthly" }] }) });
is("CRM beats the last letter", box(resolveClient(crm, row()), "annual_accounts"), [true, 1200, "annually", "crm"]);
is("last letter fills the rest", box(resolveClient(crm, row()), "paye"), [true, 75, "monthly", "letter"]);
is("typed beats the CRM", box(resolveClient(crm, row({ edits: { fees: { annual_accounts: { on: true, price: 1500, frequency: "annually" } } } })), "annual_accounts"), [true, 1500, "annually", "typed"]);
is("difference from the CRM is flagged", resolveClient(crm, row({ edits: { fees: { annual_accounts: { on: true, price: 1500, frequency: "annually" } } } })).warnings.some((w) => /£1500.00 a year here, £1200.00 in the CRM/.test(w)), true);
is("same yearly fee typed monthly is not flagged", resolveClient(crm, row({ edits: { fees: { annual_accounts: { on: true, price: 100, frequency: "monthly" } } } })).warnings, []);
is("unticked stays off though the CRM has a fee", box(resolveClient(crm, row({ edits: { fees: { annual_accounts: { on: false, price: null, frequency: "annually" } } } })), "annual_accounts"), [false, null, "annually", "typed"]);
is("a company with nothing known waits for its accounts fee", [box(resolveClient(src(), row()), "annual_accounts"), resolveClient(src(), row()).missing], [[true, null, "annually", "none"], ["fee", "name", "email", "address", "payment"]]);
is("yearly total", resolveClient(crm, row()).annual, 1200 + 900);
is("a CRM fee of 0 is no fee", box(resolveClient(src({ crmFees: { paye: 0 } }), row()), "paye")[0], false);
is("a typed 0 is a real, free service", resolveClient(src(), row({ edits: { ...full, fees: { annual_accounts: { on: true, price: 0, frequency: "annually" } } } })).missing, []);
is("CH fee goes on the letter line", letterServices(resolveClient(src(), row({ edits: { fees: { confirmation_statement: { on: true, price: 50, frequency: "annually", chFee: 50 } } } })).fees)[0], { id: "confirmation_statement", name: "Confirmation Statement", price: 50, frequency: "annually", oneoff: false, chFee: 50 });

// --- Missing details.
const ok = src({ crmFees: { annual_accounts: 1200 } });
is("complete client needs approval", [resolveClient(ok, row({ edits: full })).missing, resolveClient(ok, row({ edits: full })).status], [[], "check"]);
is("bad email", resolveClient(ok, row({ edits: { ...full, contactEmail: "jane@" } })).missing, ["email"]);
is("two emails in one box", resolveClient(ok, row({ edits: { ...full, contactEmail: "a@b.com;c@d.com" } })).missing, ["email"]);
is("closed company", resolveClient(src({ ...ok, chStatus: "dissolved" }), row({ edits: full })).missing, ["closed"]);
is("no firm", resolveClient(src({ ...ok, firm: "unassigned" }), row({ edits: full })).missing, ["firm"]);
is("LLP from its number", resolveClient(src({ companyNumber: "OC428532" }), row()).clientType, "llp");
is("no number, type must be chosen", resolveClient(src({ companyNumber: null }), row()).missing.includes("type"), true);
is("Companies House fills address and only director", (() => { const c = resolveClient(ok, row({ edits: { contactEmail: "j@e.com", payment: "dd", ch: { address: "2 Low St", primaryDirector: "Al Bo" } } })); return [c.address, c.contactName, c.nameFrom, c.missing]; })(), ["2 Low St", "Al Bo", "ch", []]);

// --- Approval covers exactly what was approved.
const print = resolveClient(ok, row({ edits: full })).print;
is("approved", resolveClient(ok, row({ edits: full, approvedPrint: print })).status, "ready");
for (const [what, s, e] of [["CRM fee", src({ crmFees: { annual_accounts: 1300 } }), full], ["email", ok, { ...full, contactEmail: "x@y.com" }], ["payment", ok, { ...full, payment: "manual" }], ["firm", src({ ...ok, firm: "llp" }), full]] as const) {
  const c = resolveClient(s as HubSource, row({ edits: e, approvedPrint: print }));
  is(`approval lapses when the ${what} changes`, [c.status, c.approvalLapsed, c.approvedBy], ["check", true, null]);
}
is("a note does not undo approval", resolveClient(ok, row({ edits: { ...full, note: "call first" }, approvedPrint: print })).status, "ready");

// --- Where the letter is.
const send = (o = {}) => ({ batchId: "b", state: "sent" as const, error: null, token: "t1", linkStatus: "sent", sentAt: null, signedAt: null, expiresAt: "2999-01-01", ...o });
const st = (o: Partial<HubRow>) => resolveClient(ok, row({ edits: full, approvedPrint: print, ...o })).status;
is("statuses", [st({ send: send() }), st({ send: send({ linkStatus: "accepted" }) }), st({ send: send({ expiresAt: "2020-01-01" }) }), st({ send: send({ state: "queued" }) }), st({ send: send({ state: "sending" }) }), st({ send: send({ state: "failed" }) }), st({ excludedReason: "leaving" })],
  ["sent", "signed", "expired", "queued", "queued", "failed", "excluded"]);
is("signed after expiry date is still signed", st({ send: send({ linkStatus: "accepted", expiresAt: "2020-01-01" }) }), "signed");

// --- Nothing on the last letter is dropped quietly.
const w = resolveClient(src({ last: last({ status: "sent", customFees: [{ description: "Dormant co", price: 40, frequency: "monthly" }], services: [{ id: "odd", name: "Odd job", price: 5 }], specialTerms: "x" }) }), row()).warnings.join("|");
is("warnings", [/Dormant co \(£40 monthly\)/.test(w), /Odd job/.test(w), /special terms/.test(w), /still waiting/.test(w)], [true, true, true, true]);

// --- Safeguards.
const fc = (o: Partial<FirmCompliance> = {}): FirmCompliance => ({ firm: "gns", idtaSignedOn: "2026-12-20", traDoneOn: "2026-12-19", dpaSignedOn: "2026-12-20", icoNumber: "ZA1", keptAt: null, updatedBy: null, updatedAt: null, ...o });
is("complete", safeguardsGap(fc(), "2026-12-24"), []);
is("nothing recorded", safeguardsGap(undefined, "2026-12-24"), ["tra", "dpa", "idta", "ico"]);
is("a future date is not signed", safeguardsGap(fc({ idtaSignedOn: "2027-01-01" }), "2026-12-24"), ["idta"]);
is("blank ICO number", safeguardsGap(fc({ icoNumber: "  " }), "2026-12-24"), ["ico"]);

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log("  FAIL  " + f)); process.exit(1); }
