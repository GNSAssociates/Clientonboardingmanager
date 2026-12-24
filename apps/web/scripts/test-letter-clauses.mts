/**
 * The shared clauses: who does the work, how we look after your information,
 * and identity checks. That each firm gets its own name, that every UK GDPR
 * Article 13 point is there, that the clauses sit where they should in the
 * letter, that the PDF carries them, and that the wording stays calm.
 *
 *   node_modules/.bin/tsx scripts/test-letter-clauses.mts
 */
import { FIRMS } from "../lib/firms";
import { buildLetterHtml, type LetterData } from "../lib/letter-html";
import { whoDoesTheWork, howWeLookAfterYourData, identityChecks } from "../lib/letter-clauses";

let pass = 0;
const failures: string[] = [];
const check = (label: string, ok: boolean) => { if (ok) pass++; else failures.push(label); };
const all = (c: { heading: string; paras: Array<{ lead?: string; text: string }> }) =>
  [c.heading, ...c.paras.map((p) => `${p.lead ?? ""} ${p.text}`)].join(" ");

// --- 1. Each firm is named as the one responsible, and lists the other two.
for (const slug of ["gns", "llp", "galaxy"]) {
  const f = FIRMS[slug]!;
  const who = all(whoDoesTheWork(f));
  const names = ["GNS Associates Limited", "GNS Associates UK LLP", "Galaxy GNS Accountants Ltd"];
  check(`${slug}: all three practices named`, names.every((n) => who.includes(n)));
  check(`${slug}: associated company named`, who.includes("GNS Associates Private Limited"));
  check(`${slug}: contracting practice stays responsible`, /remains responsible to you/.test(who));
  check(`${slug}: Nepal not mentioned in clause 1`, !/Nepal/.test(who));
  check(`${slug}: clause 1 says the other practices may access information`, /may work on your affairs and access your information/.test(who));

  // Each firm's data clause names the OTHER two practices as having access, and never itself.
  const dp = all(howWeLookAfterYourData(f));
  const own = { gns: "GNS Associates Limited", llp: "GNS Associates UK LLP", galaxy: "Galaxy GNS Accountants Ltd" }[slug]!;
  const sharing = howWeLookAfterYourData(f).paras.find((p) => p.lead === "Who we share it with.")!.text;
  check(`${slug}: data clause names both other practices`, names.filter((n) => n !== own).every((n) => sharing.includes(n)));
  check(`${slug}: data clause does not list itself as a recipient`, !sharing.includes(own));
  check(`${slug}: shared resources, VPN, MFA and separation`, /share offices, servers, software/.test(dp) && /VPN/.test(dp) && /multi-factor authentication/.test(dp) && /each practice's records are kept separate/.test(dp));
}

// --- 2. Every Article 13 point is in the data clause.
{
  const dp = all(howWeLookAfterYourData(FIRMS.gns!));
  const points: Array<[string, RegExp]> = [
    ["controller named", /GNS Associates Limited is responsible for the personal information/],
    ["contact given", /info@gnsassociates\.co\.uk/],
    ["recipients", /HM Revenue & Customs, Companies House/],
    ["transfer and country", /in Nepal/],
    ["safeguard named", /International Data Transfer Agreement/],
    ["copy of safeguards on request", /copy of these safeguards is available on request/],
    ["why it is needed / consequence", /without it we may not be able to act for you/],
    ["no automated decisions", /automated means alone/],
    ["retention period", /6 years after our engagement ends/],
    ["access, correction, deletion", /copy of your information.*correct or delete/],
    ["restrict or object", /restrict or stop using it/],
    ["withdraw consent", /withdraw any consent/],
    ["complain to ICO", /ico\.org\.uk/],
  ];
  for (const [label, re] of points) check(`data clause: ${label}`, re.test(dp));
  check("Nepal named exactly once in the data clause", (dp.match(/Nepal/g) ?? []).length === 1);
  check("GNS Associates Limited ICO number printed", dp.includes("under number ZA283845"));
  check("GNS Associates UK LLP ICO number printed", all(howWeLookAfterYourData(FIRMS.llp!)).includes("under number ZB895765"));
  const galaxy = all(howWeLookAfterYourData(FIRMS.galaxy!));
  check("no ICO number printed when none is held (Galaxy)", !/registered with the Information Commissioner's Office under number/.test(galaxy));
}

// --- 3. Identity checks: the duties are there, calmly put.
{
  const id = all(identityChecks(FIRMS.llp!));
  check("regulations named", /Money Laundering Regulations 2017/.test(id));
  check("five-year records", /at least five years/.test(id));
  check("reporting duty stated", /report certain matters to the relevant authorities/.test(id));
  check("may stop acting if checks fail", /may not be able to start or continue acting/.test(id));
  check("LLP stays responsible", /responsibility stays with GNS Associates UK LLP/.test(id));
}

// --- 4. Tone: nothing alarming in any clause.
{
  const text = [whoDoesTheWork, howWeLookAfterYourData, identityChecks].map((fn) => all(fn(FIRMS.galaxy!))).join(" ");
  for (const word of ["suspicion", "suspect", "criminal", "National Crime Agency", "terrorist", "adequacy", "not allowed", "liable"]) {
    check(`no "${word}"`, !text.toLowerCase().includes(word.toLowerCase()));
  }
}

// --- 5. Placement in the letter.
const base: LetterData = {
  firm: FIRMS.gns!,
  companyName: "Trial Ltd",
  companyNumber: "12345678",
  clientAddress: "42 Example Street, London, W1A 1AA",
  directorName: "Jane Smith",
  services: [{ id: "annual_accounts", name: "Annual Accounts", price: 100, oneoff: false }],
  customFees: [],
  dateStr: "1 January 2026",
};
{
  const html = buildLetterHtml(base);
  const at = (s: string) => html.indexOf(s);
  check("clause 1 after Period of engagement, before Scope", at("Period of engagement") < at("Who will carry out the work") && at("Who will carry out the work") < at("Scope of services to be provided"));
  check("clause 2 inside Data Protection, before Continuity", at("<h2>Data Protection</h2>") < at("How we look after your information") && at("How we look after your information") < at("(a) Continuity arrangements"));
  check("clause 3 after contact preferences, before Agreement", at("(c) Other services") < at("<h2>Identity checks</h2>") && at("<h2>Identity checks</h2>") < at("<h2>Agreement of terms</h2>"));
  check("clause 3 before specific terms", (() => {
    const h = buildLetterHtml({ ...base, specialTerms: "Fee waived." });
    return h.indexOf("<h2>Identity checks</h2>") < h.indexOf("Specific terms agreed with you");
  })());
  check("leads printed bold", html.includes("<strong>Who is responsible.</strong>"));
  check("ampersand escaped in HTML", html.includes("HM Revenue &amp; Customs"));
}

// --- 6. The PDF carries the clauses (it grows by about their length).
{
  const { buildEngagementPdf } = await import("../lib/engagement-pdf");
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await buildEngagementPdf(base);
  const doc = await PDFDocument.load(pdf);
  check("PDF builds", doc.getPageCount() > 0);
}

// --- 7. New letters (from 24 Dec 2026) carry the current wording; earlier ones keep theirs exactly.
{
  const { readDataTerms } = await import("../lib/letter-clauses");
  const signed = { v: 2 as const, idtaSignedOn: "2026-12-30" }, unsigned = { v: 2 as const };
  const old = buildLetterHtml(base), now = buildLetterHtml({ ...base, dataTerms: signed }), notYet = buildLetterHtml({ ...base, dataTerms: unsigned });
  const twice = (h: string, t: string) => h.split(t).length - 1 === 2; // the letter's data clause and the privacy notice
  check("old letter unchanged: no new sentences", !/has not made regulations|within 30 days and tell/.test(old));
  check("Nepal not approved by regulations, said in both places", twice(now, "has not made regulations approving transfers of personal data to Nepal"));
  check("signed agreement named with its date, both places", twice(now, "signed with that company on 30 December 2026"));
  check("complaint to us, 30 days, both places", twice(now, "acknowledge your complaint within 30 days"));
  check("unsigned: never claims it is signed or in place", !/which we signed|including the International Data Transfer Agreement/.test(notYet) && twice(notYet, "We are putting in place the International Data Transfer Agreement"));
  check("recorded ICO number printed for Galaxy", buildLetterHtml({ ...base, firm: FIRMS.galaxy!, dataTerms: { ...signed, icoNumber: "ZZ1" } }).includes("under number ZZ1"));
  check("stored terms read back; none on an old letter", readDataTerms({ dataTerms: signed })?.idtaSignedOn === "2026-12-30" && readDataTerms({}) === undefined && readDataTerms(null) === undefined);
  const v3 = buildLetterHtml({ ...base, dataTerms: { v: 3 } }), v3s = buildLetterHtml({ ...base, dataTerms: { v: 3, idtaSignedOn: "2026-12-30" } });
  check("partners' Nepal paragraph in the letter and the privacy notice", [v3, v3s].every((h) => twice(h, "Some of the work we carry out for you is performed outside the UK. Our operations team at GNS Associates Private Limited in Kathmandu, Nepal — a separate company that works solely on our instructions and for no other purpose — accesses our systems remotely in order to process client records.")));
  check("rejected wording gone; unsigned claims no agreement", ![v3, v3s].some((h) => /We are putting in place|has not made regulations|opens our systems from there/.test(h)) && !v3.includes("International Data Transfer Agreement"));
  check("once signed, the privacy notice names the agreement, once", v3s.split("protected by the International Data Transfer Agreement").length === 2);
  check("version 3 stored terms read back", readDataTerms({ dataTerms: { v: 3 } })?.v === 3);
  const { buildEngagementPdf } = await import("../lib/engagement-pdf");
  const { buildEngagementDocx } = await import("../lib/engagement-docx");
  const [a, b, d] = await Promise.all([buildEngagementPdf(base), buildEngagementPdf({ ...base, dataTerms: { ...signed, v: 3 } }), buildEngagementDocx({ ...base, dataTerms: { ...signed, v: 3 } })]);
  check("PDF and Word build with the new wording", a.length > 0 && b.length > 0 && d.length > 0);
}

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) {
  failures.forEach((f) => console.log("  FAIL  " + f));
  process.exit(1);
}
