/**
 * Version 4 letters: only what the law requires a client to be told, said once
 * and calmly, the same in the online letter, PDF and Word versions.
 *
 *   node_modules/.bin/tsx scripts/test-minimum-wording.mts
 */
import { inflateRawSync } from "node:zlib";
import { FIRMS } from "../lib/firms";
import { buildLetterHtml, scopeRowsForServices, type LetterData } from "../lib/letter-html";
import { buildEngagementDocx } from "../lib/engagement-docx";
import { buildEngagementPdf } from "../lib/engagement-pdf";
import { otherPractices, readDataTerms } from "../lib/letter-clauses";
import { HUB_SERVICES } from "../lib/hub-rules";

let pass = 0;
const failures: string[] = [];
const check = (label: string, ok: boolean) => { if (ok) pass++; else failures.push(label); };
const plain = (h: string) => h.replace(/<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ")
  .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ");
const count = (t: string, s: string) => t.split(s).length - 1;

/** word/document.xml out of a .docx, with Node's zlib only. */
function docxText(buf: Buffer): string {
  let i = 0;
  while ((i = buf.indexOf(Buffer.from([0x50, 0x4b, 3, 4]), i)) >= 0) {
    const method = buf.readUInt16LE(i + 8), size = buf.readUInt32LE(i + 18), n = buf.readUInt16LE(i + 26), x = buf.readUInt16LE(i + 28);
    const start = i + 30 + n + x, data = buf.subarray(start, start + size);
    if (buf.subarray(i + 30, i + 30 + n).toString() === "word/document.xml") {
      return (method === 8 ? inflateRawSync(data) : data).toString("utf8").replace(/<\/w:p>/g, " ").replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/\s+/g, " ");
    }
    i = start + size;
  }
  return "";
}

const letter = (firm: string, clientType: string, over: Partial<LetterData> = {}): LetterData => ({
  firm: FIRMS[firm]!, companyName: "Sample", clientType, dateStr: "24 December 2026", customFees: [],
  services: [{ id: "self_assessment", name: "Self-Assessment", price: 50 }] as LetterData["services"],
  dataTerms: { v: 6 }, ...over,
});

for (const firm of ["gns", "llp", "galaxy"]) for (const type of ["limited", "sole_trader", "individual"]) {
  const d = letter(firm, type);
  const f = FIRMS[firm]!;
  for (const [kind, t] of [["online", plain(buildLetterHtml(d))], ["word", docxText(await buildEngagementDocx(d))]] as const) {
    const at = `${firm}/${type}/${kind}`;
    check(`${at}: Nepal company by its right name, never the old one`, t.includes("G.N.S. Associates Pvt. Ltd.") && !t.includes("GNS Associates Private Limited"));
    check(`${at}: both other practices named`, otherPractices(f.legalName).every((n) => t.includes(n)));
    check(`${at}: shared resources and security said once`, count(t, "We share staff, offices, servers, software and other resources") === 1 && count(t, "a secure VPN with multi-factor authentication") === 1);
    check(`${at}: Nepal in two places only (who does the work, transfer); staff controls once`, count(t, "Nepal") === 4 && count(t, "named, trained staff who work only through our secure UK server, so your information is not kept on computers in Nepal") === 1 && !t.includes("cannot download"));
    check(`${at}: signed transfer agreement named once, no date, others not claimed`, count(t, "a signed International Data Transfer Agreement") === 1 && !/transfer risk assessment|covered by a data processing agreement|signed (on|with that company on) \d/.test(t));
    check(`${at}: ACCA named as supervisor once`, count(t, "We carry out these checks in the UK and are supervised for this by the Association of Chartered Certified Accountants (ACCA)") === 1);
    // UK GDPR Article 13
    check(`${at}: controller, contact, why, need`, t.includes("we are the 'data controller'") && t.includes(f.email) && t.includes("legitimate interests") && t.includes("Without it we may not be able to act"));
    check(`${at}: recipients, retention, rights, complaints`, t.includes("HM Revenue & Customs, Companies House") && t.includes("normally 6 years after our engagement ends") && t.includes("Request erasure") && t.includes("Right to withdraw consent") && t.includes("acknowledge your complaint within 30 days") && t.includes("ico.org.uk"));
    check(`${at}: always "UK GDPR", never plain GDPR`, t.includes("the UK General Data Protection Regulation (UK GDPR)") && !/(?<!UK )GDPR|(?<!UK )General Data Protection/.test(t));
    // Money Laundering Regulations 2017, regulation 41
    check(`${at}: identity data used only to prevent money laundering`, t.includes("processed only for the purposes of preventing money laundering"));
    check(`${at}: identity checks, ongoing, report or pause, calmly`, t.includes("review these checks from time to time") && t.includes("report certain matters or to pause our work") && t.includes("before our fees change"));
    check(`${at}: owners checked for businesses, Companies House for companies`, t.includes("owns or controls the business") === (type !== "individual") && t.includes("let Companies House know") === (type === "limited"));
    check(`${at}: nothing alarming`, !/National Crime Agency|tipping off|suspicion|criminal offence|indemnity insurance|authorise access from Nepal/i.test(t));
    check(`${at}: right to cancel for consumers only`, t.includes("You can cancel this agreement within 14 days") === (type === "individual"));
  }
}

// Once all three agreements are recorded, the safeguard is named and a copy offered.
{
  const d = letter("gns", "limited", { dataTerms: { v: 5, idtaSignedOn: "2026-12-30" } });
  for (const t of [plain(buildLetterHtml(d)), docxText(await buildEngagementDocx(d))]) {
    check("signed agreements named once, copy on request", count(t, "International Data Transfer Agreement") === 1 && t.includes("data processing agreement") && t.includes("transfer risk assessment") && t.includes("a copy of the safeguards"));
  }
  check("stored version 5 terms read back", readDataTerms({ dataTerms: d.dataTerms })?.v === 5);
  check("a version 4 letter keeps the sentence it was sent with", plain(buildLetterHtml(letter("gns", "limited", { dataTerms: { v: 4 } }))).includes("cannot download or copy your information"));
}

// Data processing terms: UK GDPR Article 28(3), point by point, once, for every business client.
{
  const need: Array<[string, RegExp]> = [
    ["subject, duration, data", /for as long as we do that work.*absence and transaction details/], ["written instructions", /only on your written instructions/],
    ["confidentiality", /bound to keep it confidential/], ["security", /keep it secure/], ["breach", /without undue delay if there is a personal data breach/],
    ["requests and duties", /answer requests from the people concerned and to meet your own/], ["audits", /allow reasonable audits/], ["return or delete", /return or delete the data, as you choose/],
    ["authorised helpers, notice and objection", /before adding or replacing one so that you can object/], ["same duties", /bound by the same duties, and we remain responsible/], ["unlawful instruction", /breaks data protection law/],
    ["entitled, sensitive details", /entitled to give us this data.*trade union membership/],
  ];
  const head = "These terms apply whenever we handle personal data on your behalf";
  for (const type of ["limited", "llp", "sole_trader", "partnership", "individual", "btl"]) for (const payroll of [false, true]) {
    const d = letter("gns", type, payroll ? { services: [{ id: "paye", name: "Payroll", price: 50 }] as LetterData["services"] } : {});
    const expected = (type !== "individual" && type !== "btl") || payroll;
    for (const [kind, t] of [["online", plain(buildLetterHtml(d))], ["word", docxText(await buildEngagementDocx(d))]] as const) {
      const at = `${type}/${payroll ? "payroll" : "no payroll"}/${kind}`;
      check(`data processing terms, once: ${at}`, count(t, head) === (expected ? 1 : 0) && (!expected || need.every(([, r]) => r.test(t))));
      check(`payroll service only when bought: ${at}`, t.includes("Payroll Services and Auto-Enrolment") === payroll);
    }
  }
}

// Landlords are treated as consumers; the model form is there. Every version builds as a PDF.
check("landlord: right to cancel with the form", /I give notice that I cancel my contract/.test(plain(buildLetterHtml(letter("llp", "btl")))));
for (const type of ["limited", "individual"]) check(`PDF builds: ${type}`, (await buildEngagementPdf(letter("llp", type))).length > 10_000);

// Earlier letters keep their sections.
// Every service that can be ticked prints its own section, in all three copies; letters already sent do not change.
const SECTIONS: Record<string, string> = {
  annual_accounts: "Preparation of Statutory Financial Statements", bookkeeping_vat: "Bookkeeping and VAT Returns", paye: "Payroll Services",
  cis: "Construction Industry Scheme (CIS)", self_assessment: "Personal Self-Assessment Tax Returns", confirmation_statement: "Company Secretarial",
  management_fees: "— Management Accounts", registered_office: "Registered Office Address Service", software_subscription: "— Software Subscription",
};
check("the section list covers every service on offer", HUB_SERVICES.every((s) => s.id in SECTIONS));
for (const firm of ["gns", "llp", "galaxy"]) for (const [id, title] of Object.entries(SECTIONS)) {
  const services = [{ id, name: "x", price: 5 }] as LetterData["services"];
  const now = letter(firm, "limited", { services }), sent = letter(firm, "limited", { services, dataTerms: { v: 5 } });
  const html = plain(buildLetterHtml(now)), word = docxText(await buildEngagementDocx(now));
  const pdf = await buildEngagementPdf(now), pdfSent = await buildEngagementPdf(sent);
  for (const [copy, text] of [["online", html], ["Word", word]] as const) {
    check(`${firm} ${copy}: ${id} prints its section`, text.includes(title));
    check(`${firm} ${copy}: ${id} alone prints no other service's section`, Object.entries(SECTIONS).every(([o, t]) => o === id || !text.includes(`Schedule A ${t}`) && !text.includes("Schedule B —")) && !text.includes("Ad-hoc, Catch-up and One-off Services"));
  }
  const added = ["management_fees", "software_subscription"].includes(id);
  check(`${firm}: ${id} on a letter already sent ${added ? "keeps its old section" : "is unchanged"}`, plain(buildLetterHtml(sent)).includes("Schedule A — Ad-hoc") === added);
  check(`${firm} PDF: ${id} ${added ? "changes" : "same length"} from version 5`, (Math.abs(pdf.length - pdfSent.length) > 50) === added);
}

{
  const services = [{ id: "management_fees", name: "Management Accounts", price: 5 }] as LetterData["services"];
  const oldRow = { service: "Management / Advisory Support", threshold: "Ongoing management and advisory support as agreed", excess: "Additional project work to be agreed separately" };
  const blank = { service: "-", threshold: "-", excess: "-" }, saved = [...Array(6).fill(blank), oldRow], typed = [...Array(6).fill(blank), { ...oldRow, threshold: "Quarterly pack" }];
  const text = (over: Partial<LetterData>) => plain(buildLetterHtml(letter("gns", "limited", { services, ...over })));
  const scope = (t: string) => t.slice(0, t.indexOf("Schedule A"));
  check("management accounts letter never offers advisory support", !/advisory support/i.test(text({})) && text({}).includes("Prepared at the intervals agreed"));
  check("an older draft gets the new row", !/advisory support/i.test(text({ scopeRows: saved })));
  check("coverage typed by staff is kept", scope(text({ scopeRows: typed })).includes("Quarterly pack"));
  check("a letter already sent keeps its old row", text({ dataTerms: { v: 5 } }).includes(oldRow.threshold) && text({ dataTerms: { v: 5 }, scopeRows: saved }).includes(oldRow.threshold));
}

{
  const services = [{ id: "annual_accounts", name: "Annual Accounts", price: 5 }] as LetterData["services"];
  const typed = [{ service: "Accounts", threshold: "Turnover ≤ £500,000", excess: "≥ £1" }, ...Array(6).fill({ service: "-", threshold: "-", excess: "-" })];
  for (const firm of ["gns", "llp", "galaxy"]) {
    const rows = scopeRowsForServices(["annual_accounts"], null, { v: 6 });
    check(`${firm}: turnover limit in words`, plain(buildLetterHtml(letter(firm, "limited", { services }))).includes("Yearly Turnover up to £200,000") && rows[0]!.threshold === "Yearly Turnover up to £200,000");
  }
  const t = scopeRowsForServices(["annual_accounts"], typed, { v: 6 })[0]!;
  check("a limit typed by staff is put in words too", t.threshold === "Turnover up to £500,000" && t.excess === "at least £1");
  check("a letter already sent keeps its limit as printed", scopeRowsForServices(["annual_accounts"], null, { v: 5 })[0]!.threshold === "Yearly Turnover ≤ £200,000");
}

const old = plain(buildLetterHtml(letter("gns", "individual", { dataTerms: undefined })));
check("older letter keeps its clauses", old.includes("How we look after your information") && old.includes("Like all UK accountancy firms") && !old.includes("You can cancel this agreement"));

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((x) => console.log("  FAIL  " + x)); process.exit(1); }
