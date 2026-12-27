/**
 * Finding leads in the mailboxes: Calendly bookings and emails to info@.
 *
 *   npx tsx apps/web/scripts/test-lead-scan.mts
 */
import assert from "node:assert/strict";
import { parseCalendly, classifyEnquiry, readDate, parseWebsiteForm, phoneIn, pickLink, outsideFolders, bodyText, type ScanMessage } from "../lib/lead-scan-rules.ts";
import { canSeeLead, readableMailboxes, type LeadAccess } from "../lib/lead-access-rules.ts";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log("  ok   " + name); }
  catch (e) { console.log("  FAIL " + name + "\n       " + (e as Error).message); process.exitCode = 1; }
}
const msg = (from: string, subject: string, content: string, over: Partial<ScanMessage> = {}): ScanMessage =>
  ({ id: "1", from: { emailAddress: { address: from } }, subject, body: { contentType: "text", content }, ...over });
const ctx = { ourDomains: ["gnsassociates.co.uk", "gnsuk.com"], knownEmails: new Set(["client@gmail.com"]), knownDomains: new Set(["bigclient.co.uk"]) };
const verdict = (from: string, s: string, b: string, over = {}) => classifyEnquiry(msg(from, s, b, over), ctx).verdict;

const booking = `Hi Lekh Nath Ghimire,

A new event has been scheduled.

Event Type:
Your Free 30 Minutes Consultation

Invitee:
Jane Sample

Invitee Email:
Jane@Example.com

Event Date/Time:
10:00am - Tuesday, 15 December 2026 (UK, Ireland, Lisbon Time)

Invitee Time Zone:
UK, Ireland, Lisbon Time

Questions:

What do you need help with?
Moving my limited company to a new accountant

View event in Calendly
Pro Tip! Take Calendly anywhere`;

console.log("lead-scan");
test("a Calendly booking gives name, email, type, date and answers", () => {
  const b = parseCalendly(msg("notifications@calendly.com", "New Event: Jane Sample - 10:00am Tue, 15 Dec 2026", booking))!;
  assert.deepEqual([b.kind, b.name, b.email, b.eventType, b.whenDate], ["booked", "Jane Sample", "jane@example.com", "Your Free 30 Minutes Consultation", "2026-12-15"]);
  assert.match(b.answers!, /new accountant$/);
});
test("the same booking as HTML, with labels on one line", () => {
  const html = "<html><head><style>p{}</style></head><body><p><b>Invitee:</b> Jane Sample</p><p><b>Invitee Email:</b> <a href='mailto:x'>jane@example.com</a></p><p>Event Date/Time: 9:30am - December 5, 2026</p></body></html>";
  const b = parseCalendly(msg("no-reply@calendly.com", "New Event: Jane", "", { body: { contentType: "html", content: html } }))!;
  assert.deepEqual([b.name, b.email, b.whenDate, b.answers], ["Jane Sample", "jane@example.com", "2026-12-05", null]);
});
test("junk and deleted mail is left out", () => {
  const f = (id: string, parentFolderId?: string) => ({ id, parentFolderId });
  assert.deepEqual(outsideFolders([f("a", "inbox"), f("b", "junk"), f("c", "bin"), f("d")], ["junk", "bin"]).map((m) => m.id), ["a", "d"]);
});
test("a cancellation is recognised; other Calendly mail and look-alikes are not", () => {
  assert.equal(parseCalendly(msg("notifications@calendly.com", "Canceled: Jane Sample", booking))!.kind, "cancelled");
  assert.equal(parseCalendly(msg("team@calendly.com", "Upgrade your plan", booking)), null);
  assert.equal(parseCalendly(msg("x@notcalendly.com", "New Event: Jane", booking)), null);
});
test("clear enquiries become leads", () => {
  for (const [s, b] of [
    ["Accountant needed", "Hi, I am looking for an accountant for my limited company."],
    ["Quote", "Could you please send me a quote for bookkeeping and VAT returns?"],
    ["Self assessment", "How much would you charge? How much is a tax return for a landlord?"],
    ["Switching", "We are switching accountants and would like a call about payroll. Do you offer this?"],
  ] as const) assert.equal(verdict("jane@gmail.com", s, b), "lead", s);
});
test("unclear ones wait for a person", () => {
  assert.equal(verdict("jane@gmail.com", "Hello", "Could you help me please? Call me back."), "check");
  assert.equal(verdict("jane@gmail.com", "Re: accounts", "Can you help with my VAT?"), "check");
});
test("clients, HMRC, robots, lists, colleagues, sellers and job hunters are left alone", () => {
  const ask = "I am looking for an accountant, could you help with my tax return?";
  assert.equal(verdict("client@gmail.com", "Help", ask), "no");
  assert.equal(verdict("someone@bigclient.co.uk", "Help", ask), "no");
  assert.equal(verdict("x@hmrc.gov.uk", "VAT", ask), "no");
  assert.equal(verdict("no-reply@bank.com", "Tax", ask), "no");
  assert.equal(verdict("mahesh@gnsassociates.co.uk", "Fwd", ask), "no");
  assert.equal(verdict("a@b.com", "News", ask, { internetMessageHeaders: [{ name: "List-Unsubscribe", value: "<x>" }] }), "no");
  assert.equal(verdict("a@b.com", "Outsourcing", "We offer outsourced bookkeeping. Are you interested in working with us?"), "no");
  assert.equal(verdict("a@b.com", "Vacancy", "I am looking for a job as an accountant, my CV is attached"), "no");
  assert.equal(verdict("a@b.com", "Invoice 22", "Please find attached invoice for November."), "no");
});
test("our own quoted words below a reply do not make a lead", () => {
  assert.equal(verdict("jane@gmail.com", "Thanks", "All fine.\nOn Tue, 1 Dec 2026 GNS wrote:\nAre you looking for an accountant?"), "no");
});
test("dates and phone numbers", () => {
  assert.equal(readDate("Tue, 5 Jan 2027"), "2027-01-05");
  assert.equal(readDate("tomorrow"), null);
  assert.equal(phoneIn("call me on 07700 900123 today"), "07700 900123");
  assert.equal(phoneIn("ref 123"), null);
  assert.equal(bodyText(msg("a@b.com", "", "a  b\r\n\r\n\r\n\r\nc")), "a b\n\nc");
});
const html = (rows: Array<[string, string]>) => `<html><head><style>td{x:y}</style></head><body><table>${rows.map(([l, v]) => `<tr><td><strong>${l}</strong></td></tr>\n<tr><td>${v}</td></tr>`).join("")}</table><p>Sent from <a href="https://x">GNS Associates</a></p></body></html>`;
const site = (subject: string, content: string, over: Partial<ScanMessage> = {}) =>
  parseWebsiteForm(msg("info@gnsuk.com", subject, content, { toRecipients: [{ emailAddress: { address: "info@gnsassociates.co.uk" } }], ...over }), ctx.ourDomains);
test("website: Contact Form, as HTML and as text", () => {
  const f = site("Contact Form", html([["Name", "Jane &amp; Co"], ["Email", '<a href="mailto:Jane@example.com">Jane@example.com</a>'], ["Message", "I need an accountant.<br>My name:<br>Name<br>is above"]]), { body: undefined });
  assert.equal(f, null); // no body at all: nobody to answer
  const h = parseWebsiteForm({ id: "1", subject: "Contact Form", body: { contentType: "html", content: html([["Name", "Jane &amp; Co"], ["Email", '<a href="mailto:Jane@example.com">Jane@example.com</a>'], ["Message", "I need an accountant.<br>Name<br>is above"]]) } }, ctx.ourDomains)!;
  assert.deepEqual([h.name, h.email, h.message, h.check, h.formName], ["Jane & Co", "jane@example.com", "I need an accountant.\nName\nis above", null, "Contact Form"]);
  const t = site("Contact Form", "Name\nJo\n\nEmail\njo@example.com<mailto:jo@example.com>\n\nPhone Number\n07700 900123\n\nTurnover\n50k\n\nMessage\nHello\n\nSent from GNS Associates")!;
  assert.deepEqual([t.email, t.phone, t.message], ["jo@example.com", "07700 900123", "Hello\nTurnover\n50k"]);
});
test("website: a sales message comes in to check, not dropped", () =>
  assert.match(site("Contact Form", "Name\nX\nEmail\nx@example.com\nMessage\nThis is not a request for accounting services")!.check!, /selling/));
test("website: the older 'New email from' form", () => {
  const f = site("New email from: Ann Lee", "From: Ann Lee <ann@example.com>\nContact Number: 07700900123\nSubject: Self Assessment\n\nNew Inquiry\nMessage Body:\nPlease quote.\n\nRegards,\nGNS Associates")!;
  assert.deepEqual([f.name, f.email, f.phone, f.message, f.check], ["Ann Lee", "ann@example.com", "07700900123", "Please quote.", null]);
});
test("website: tax return request; our own tests are left out", () => {
  const body = (e: string) => `GNS Associates\nYour 2025/26 tax return request\n\nHi Sam Ray,\n\nThanks, we have your request.\n\nSTATUS: Ready Email: ${e} Phone: 07700900123 Income: Employment\n\nWhat happens next\n\nWe check`;
  const f = site("Your 2025/26 tax return request: Sam Ray", body("sam@example.com"))!;
  assert.deepEqual([f.name, f.email, f.phone, f.formName, f.check], ["Sam Ray", "sam@example.com", "07700900123", "Tax return request", null]);
  assert.match(f.message, /Income: Employment$/);
  assert.equal(site("Your 2025/26 tax return request: Website Test", body("info@gnsassociates.co.uk")), null);
});
test("website: a quote needs somebody to answer", () => {
  const q = "Hi Sam,\n\nThanks for using our calculator.\nVAT returns £260\n\nThis is a tentative estimate only.";
  assert.equal(site("Your GNS Associates Tentative Quote", q), null);
  assert.equal(site("Your GNS Associates Tentative Quote", q, { toRecipients: [{ emailAddress: { address: "Real@example.com" } }] })!.email, "real@example.com");
});
test("website: an unknown layout is kept to check; WordPress notices are not", () => {
  assert.match(site("Referral", "Please call kim@example.com about VAT")!.check!, /layout/);
  for (const s of ["Your Weekly WPForms Summary for x", "[GNS Associates] New User Registration", "Newsletter Signup Form", "Re: Contact Form"]) assert.equal(site(s, "Email\nz@example.com\nName\nZ"), null, s);
});
test("a click opens your own copy first, then info@, then any other", () => {
  const l = { "info@g": "I", "lg@g": "L", "m@g": "M" };
  assert.deepEqual(pickLink(l, "M@g", "info@g"), { url: "M", mailbox: "m@g", own: true });
  assert.deepEqual(pickLink(l, "z@g", "info@g"), { url: "I", mailbox: "info@g", own: false });
  assert.equal(pickLink({}, "m@g", "info@g"), null);
});
test("who sees which lead", () => {
  const a = (level: LeadAccess["level"], manage = false): LeadAccess => ({ userId: "u1", level, manage });
  assert.equal(canSeeLead(a("all"), { ownerId: null }), true);
  assert.equal(canSeeLead(a("assigned"), { ownerId: "u1" }), true);
  assert.equal(canSeeLead(a("assigned"), { ownerId: "u2" }), false);
  assert.equal(canSeeLead(a("assigned"), { ownerId: null }), false);
  assert.equal(canSeeLead(a("none"), { ownerId: "u1" }), false);
});
test("a lead you typed in yourself does not open colleagues' mailboxes", () => {
  const a: LeadAccess = { userId: "u1", level: "assigned", manage: false };
  assert.deepEqual(readableMailboxes(a, { createdBy: "u1" }, "Me@g", "info@g"), ["info@g", "me@g"]);
  assert.equal(readableMailboxes(a, { createdBy: null }, "me@g", "info@g"), null);
  assert.equal(readableMailboxes({ ...a, level: "all" }, { createdBy: "u1" }, "me@g", "info@g"), null);
});
console.log(`\n${passed} passed${process.exitCode ? ", some FAILED" : ""}`);
