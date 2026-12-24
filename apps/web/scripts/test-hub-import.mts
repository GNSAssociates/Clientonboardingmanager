/**
 * The Engagement Hub's Excel round trip: reading and writing sheets, matching rows to
 * clients, and what a filled-in sheet would change.
 *
 *   node_modules/.bin/tsx scripts/test-hub-import.mts
 */
import { EMPTY_ROW, groupOf, resolveClient, type HubClient, type HubEdits, type HubSource } from "../lib/hub-rules";
import { HEADINGS, companyNo, feeCell, planImport, toRow } from "../lib/hub-import";
import { parseDelimited, readXlsx, writeXlsx } from "../lib/sheet-lite";

let pass = 0; const failures: string[] = [];
const is = (label: string, got: unknown, want: unknown) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else failures.push(`${label}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); };
const mk = (key: string, o: Partial<HubSource>, edits: HubEdits = {}, send: HubClient["send"] = null) => resolveClient({ key, crmId: null, companyName: null, companyNumber: null, firm: "gns", owner: null, chStatus: null, accountsDue: null, confirmationDue: null, vatMonth: null, crmFees: {}, crmName: null, crmEmail: null, last: null, ...o }, { ...EMPTY_ROW, edits, send });
const none = { firm: "", type: "" };

// --- People, not companies.
const jo = mk("hub:1", { companyName: "Jo Example", added: true }, { clientType: "individual", utr: "0123456789" });
is("an individual signs for themselves", [jo.contactName, jo.nameFrom, groupOf(jo.clientType), jo.utr], ["Jo Example", "client", "person", "0123456789"]);
is("and waits for a tax return fee, not company accounts", jo.fees.filter((f) => f.on).map((f) => f.id), ["self_assessment"]);
is("a sole trader's signatory is not guessed from the business", mk("a", { companyName: "Demo Cafe" }, { clientType: "sole_trader" }).missing, ["fee", "name", "email", "address", "payment"]);
is("UTR is part of what is approved", mk("a", {}, { utr: "0123456789" }).print !== mk("a", {}).print, true);

// --- Cells.
is("fees", ["1200", "£1,200.50", "95 monthly", "90 a month", "0", "no", "lots", "12 weekly"].map((v) => { const f = feeCell(v, "annually"); return f && [f.on, f.price, f.frequency]; }),
  [[true, 1200, "annually"], [true, 1200.5, "annually"], [true, 95, "monthly"], [true, 90, "monthly"], [true, 0, "annually"], [false, null, "annually"], null, null]);
is("leading zeros come back", [companyNo("7654321"), companyNo("oc 123456")], ["07654321", "OC123456"]);
is("quoted CSV", parseDelimited('Name,Address\r\n"Smith, J","1 ""The"" St\nLeeds"\r\n'), [["Name", "Address"], ["Smith, J", '1 "The" St\nLeeds']]);
is("pasted from Excel", parseDelimited("Name\tEmail\nJo\tjo@example.com"), [["Name", "Email"], ["Jo", "jo@example.com"]]);

// --- The sheet, out and back.
const co = mk("7", { crmId: "7", companyName: "Trial & Sons Limited", companyNumber: "07654321", crmFees: { annual_accounts: 1200 }, last: { token: "t", status: "accepted", sentAt: null, signedAt: null, services: [{ id: "paye", name: "PAYE", price: 75, frequency: "quarterly" }], customFees: [], directorName: "Jane <Smith>", email: "jane@example.com", address: "1 High St", clientType: "limited", partner: null, payment: "dd", utr: null, specialTerms: null } });
const sent = mk("9", { companyName: "Gone Ltd", companyNumber: "09999999" }, {}, { batchId: "b", state: "sent", error: null, token: "x", linkStatus: "sent", sentAt: "2026-12-01", signedAt: null, expiresAt: "2099-01-01" });
const book = [co, jo, sent];
const back = await readXlsx(writeXlsx({ rows: [HEADINGS, ...book.map(toRow)], choices: { 1: ["A & B"] } }).buffer as ArrayBuffer);
is("text survives Excel", [back[1]![0], back[1]![2], back[1]![5], back[2]![3]], ["Trial & Sons Limited", "07654321", "Jane <Smith>", "0123456789"]);
is("an untouched sheet changes nothing", planImport(back, book, none).rows.map((r) => r.action), ["same", "same", "same"]);
const col = (h: string) => HEADINGS.indexOf(h);
const edited = back.map((r) => [...r]); edited[2]![col("Email")] = "jo@example.com"; edited[2]![col("Self-Assessment (yearly £)")] = "180"; edited[1]![col("PAYE (monthly £)")] = "25";
const p = planImport(edited, book, none);
is("only the filled cells change; 75 a quarter is 25 a month", p.rows.map((r) => [r.action, r.changes]), [["same", []], ["update", ["email", "Self-Assessment fee"]], ["same", ["Skipped: sent, not signed"]]]);
is("what is saved", p.rows[1]!.send, { key: "hub:1", name: "Jo Example", companyNumber: null, firm: "gns", set: { contactEmail: "jo@example.com", fees: { self_assessment: { on: true, price: 180, frequency: "annually" } } } });

// --- New clients and matching.
const plan = (rows: string[][], d = none) => planImport([["Name", "Type", "Company number", "UTR", "Firm", "Email", "Colour"], ...rows], book, d).rows.map((r) => [r.action, r.problem ?? r.send?.key ?? r.send?.set.clientType ?? ""]);
is("new person", plan([["Sam New", "Self employed", "", "", "Galaxy", "", ""]]), [["new", "sole_trader"]]);
is("firm and type from the page", plan([["Sam New", "", "", "", "", "", ""]], { firm: "llp", type: "individual" }), [["new", "individual"]]);
is("firm is never guessed", plan([["Sam New", "Individual", "", "", "", "", ""]]), [["problem", "New client: choose which firm they belong to."]]);
is("matched by number without its zero", plan([["Renamed", "", "7654321", "", "", "x@example.com", ""]]), [["update", "7"]]);
is("matched by name, Limited or Ltd", plan([["Trial and Sons Ltd", "", "", "", "", "x@example.com", ""]]), [["update", "7"]]);
is("same name, other UTR, is another person", plan([["Jo Example", "Individual", "", "1111111111", "GNS", "", ""]]), [["new", "individual"]]);
is("same client twice", plan([["Sam New", "Individual", "", "", "GNS", "", ""], ["sam new", "Individual", "", "", "GNS", "", ""]]).map((x) => x[0]), ["new", "problem"]);
is("bad cells are refused", plan([["A", "Individual", "", "", "GNS", "a@", ""], ["B", "Robot", "", "", "GNS", "", ""], ["C", "Limited company", "", "", "GNS", "", ""], ["D", "Individual", "", "12", "GNS", "", ""]]).map((x) => x[0]), ["problem", "problem", "problem", "problem"]);
is("the CRM decides a CRM client's firm", planImport([["Name", "Firm"], ["Trial & Sons Ltd", "Galaxy"]], book, none).rows[0]!.action, "problem");
is("unknown columns are named", planImport([["Name", "Colour"], ["x", "y"]], book, none).ignored, ["Colour"]);
is("no headings", !!planImport([["Jo", "jo@example.com"]], book, none).error, true);

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log("  FAIL  " + f)); process.exit(1); }
