/**
 * Version 4 letters: only what the law requires a client to be told, said once
 * and calmly, the same in the online letter, PDF and Word versions.
 *
 *   node_modules/.bin/tsx scripts/test-minimum-wording.mts
 */
import { inflateRawSync } from "node:zlib";
import { FIRMS } from "../lib/firms";
import { buildLetterHtml, type LetterData } from "../lib/letter-html";
import { buildEngagementDocx } from "../lib/engagement-docx";
import { buildEngagementPdf } from "../lib/engagement-pdf";
import { otherPractices, readDataTerms } from "../lib/letter-clauses";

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
  dataTerms: { v: 4 }, ...over,
});

for (const firm of ["gns", "llp", "galaxy"]) for (const type of ["limited", "sole_trader", "individual"]) {
  const d = letter(firm, type);
  const f = FIRMS[firm]!;
  for (const [kind, t] of [["online", plain(buildLetterHtml(d))], ["word", docxText(await buildEngagementDocx(d))]] as const) {
    const at = `${firm}/${type}/${kind}`;
    check(`${at}: Nepal company by its right name, never the old one`, t.includes("G.N.S. Associates Pvt. Ltd.") && !t.includes("GNS Associates Private Limited"));
    check(`${at}: both other practices named`, otherPractices(f.legalName).every((n) => t.includes(n)));
    check(`${at}: shared resources and security said once`, count(t, "We share staff, offices, servers, software and other resources") === 1 && count(t, "a secure VPN with multi-factor authentication") === 1);
    check(`${at}: Nepal said twice only (who does the work, transfer)`, count(t, "Nepal") === 2);
    check(`${at}: unsigned agreement never claimed`, !t.includes("International Data Transfer Agreement"));
    // UK GDPR Article 13
    check(`${at}: controller, contact, why, need`, t.includes("we are the 'data controller'") && t.includes(f.email) && t.includes("legitimate interests") && t.includes("Without it we may not be able to act"));
    check(`${at}: recipients, retention, rights, complaints`, t.includes("HM Revenue & Customs, Companies House") && t.includes("normally 6 years after our engagement ends") && t.includes("Request erasure") && t.includes("Right to withdraw consent") && t.includes("acknowledge your complaint within 30 days") && t.includes("ico.org.uk"));
    check(`${at}: always "UK GDPR", never plain GDPR`, t.includes("the UK General Data Protection Regulation (UK GDPR)") && !/(?<!UK )GDPR|(?<!UK )General Data Protection/.test(t));
    // Money Laundering Regulations 2017, regulation 41
    check(`${at}: identity data used only to prevent money laundering`, t.includes("processed only for the purposes of preventing money laundering"));
    check(`${at}: nothing optional or alarming`, !/National Crime Agency|tipping off|suspicion|criminal offence|indemnity insurance|authorise access from Nepal/i.test(t));
    check(`${at}: right to cancel for consumers only`, t.includes("You can cancel this agreement within 14 days") === (type === "individual"));
  }
}

// Once all three agreements are recorded, the safeguard is named and a copy offered.
{
  const d = letter("gns", "limited", { dataTerms: { v: 4, idtaSignedOn: "2026-12-30" } });
  for (const t of [plain(buildLetterHtml(d)), docxText(await buildEngagementDocx(d))]) {
    check("signed agreement named once, copy on request", count(t, "International Data Transfer Agreement") === 1 && t.includes("You can ask us for a copy at"));
  }
  check("stored version 4 terms read back", readDataTerms({ dataTerms: d.dataTerms })?.v === 4);
}

// Payroll: UK GDPR Article 28(3), point by point, and only where payroll is bought.
{
  const paye = letter("gns", "limited", { services: [{ id: "paye", name: "Payroll", price: 50 }] as LetterData["services"] });
  const need: Array<[string, RegExp]> = [
    ["subject, duration, data", /for as long as we run your payroll.*bank and absence details/], ["written instructions", /only on your written instructions/],
    ["confidentiality", /bound to keep it confidential/], ["security", /keep it secure/], ["breach", /without undue delay if there is a personal data breach/],
    ["requests and duties", /answer requests from your employees and to meet your own/], ["audits", /allow reasonable audits/], ["return or delete", /return or delete the data, as you choose/],
    ["authorised helpers, notice and objection", /before adding or replacing one so that you can object/], ["same duties", /bound by the same duties, and we remain responsible/], ["unlawful instruction", /breaks data protection law/],
  ];
  for (const t of [plain(buildLetterHtml(paye)), docxText(await buildEngagementDocx(paye))]) need.forEach(([l, r]) => check(`payroll terms: ${l}`, r.test(t)));
  // By default for every client who may have staff, once, and only as "if we run your payroll".
  const terms = "For payroll, you are the data controller", onlyIf = "These terms apply only if we agree with you to run your payroll";
  for (const type of ["limited", "llp", "sole_trader", "partnership", "individual", "btl"]) {
    const business = type !== "individual" && type !== "btl";
    const d = letter("gns", type);
    for (const [kind, t] of [["online", plain(buildLetterHtml(d))], ["word", docxText(await buildEngagementDocx(d))]] as const) {
      check(`payroll data terms by default: ${type}/${kind}`, count(t, terms) === (business ? 1 : 0) && count(t, onlyIf) === (business ? 1 : 0));
      check(`payroll service itself not promised: ${type}/${kind}`, !t.includes("Payroll Services and Auto-Enrolment"));
    }
  }
  const bought = plain(buildLetterHtml(paye));
  check("with payroll bought: terms once, in its schedule", count(bought, terms) === 1 && !bought.includes(onlyIf));
}

// Landlords are treated as consumers; the model form is there. Every version builds as a PDF.
check("landlord: right to cancel with the form", /I give notice that I cancel my contract/.test(plain(buildLetterHtml(letter("llp", "btl")))));
for (const type of ["limited", "individual"]) check(`PDF builds: ${type}`, (await buildEngagementPdf(letter("llp", type))).length > 10_000);

// Earlier letters keep their sections.
const old = plain(buildLetterHtml(letter("gns", "individual", { dataTerms: undefined })));
check("older letter keeps its clauses", old.includes("How we look after your information") && old.includes("Like all UK accountancy firms") && !old.includes("You can cancel this agreement"));

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((x) => console.log("  FAIL  " + x)); process.exit(1); }
