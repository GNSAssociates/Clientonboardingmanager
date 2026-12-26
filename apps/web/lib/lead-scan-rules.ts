/**
 * The pure half of finding leads in the mailboxes: which emails are Calendly
 * bookings, and which emails to info@ read like somebody asking for an
 * accountant. No network, no database. Tested by scripts/test-lead-scan.mts.
 *
 * info@ also receives HMRC, Companies House, software notices, sales pitches
 * and existing clients. The rule is to stay quiet unless the wording says
 * "enquiry": clear ones become leads, unclear ones are marked for a person to
 * check, the rest are left alone.
 */
import { addr, domainOf, isOurs, type GraphMessage } from "./lead-mail-match";

export interface ScanMessage extends GraphMessage {
  body?: { contentType?: string; content?: string };
  internetMessageHeaders?: Array<{ name?: string; value?: string }>;
}

/* ---------------------------------------------------------------- Calendly */

export interface CalendlyBooking {
  kind: "booked" | "cancelled";
  name: string | null;
  email: string;
  phone: string | null;
  eventType: string | null;
  /** As Calendly wrote it, e.g. "10:00am - Tuesday, 15 December 2026 (UK, Ireland, Lisbon Time)". */
  whenText: string | null;
  /** YYYY-MM-DD, when it could be read. */
  whenDate: string | null;
  /** The questions Calendly asked and the answers given. */
  answers: string | null;
}

export const isCalendly = (from: string | null) => !!from && /(^|\.)calendly\.com$/.test(domainOf(from));

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "15 December 2026", "December 15, 2026" or "15 Dec 2026" to 2026-12-15. */
export function readDate(s: string): string | null {
  const uk = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/);
  const us = s.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  const [d, m, y] = uk ? [uk[1], uk[2], uk[3]] : us ? [us[2], us[1], us[3]] : [];
  const month = m ? MONTHS.indexOf(m.slice(0, 3).toLowerCase()) : -1;
  const day = Number(d);
  if (month < 0 || !(day >= 1 && day <= 31)) return null;
  return `${y}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Email body as plain lines, whether Outlook gave text or HTML. */
export function bodyText(m: ScanMessage): string {
  const raw = m.body?.content ?? m.bodyPreview ?? "";
  const text = (m.body?.contentType ?? "").toLowerCase() === "html"
    ? raw.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, " ").replace(/<(br|\/p|\/div|\/tr|\/td|\/h\d|\/li)[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ")
    : raw;
  return text.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/\r/g, "").split("\n").map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const EMAIL = /[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

/** The value after a label: on the same line, or on the next line with anything on it. */
function after(lines: string[], label: RegExp): string | null {
  const i = lines.findIndex((l) => label.test(l));
  if (i < 0) return null;
  const same = lines[i]!.replace(label, "").trim();
  if (same) return same;
  return lines.slice(i + 1).find((l) => l) ?? null;
}

/** Calendly's "New Event" and "Canceled" notices. Anything else from Calendly is not a booking. */
export function parseCalendly(m: ScanMessage): CalendlyBooking | null {
  if (!isCalendly(addr(m.from))) return null;
  const subject = (m.subject ?? "").trim();
  const kind = /^cancell?ed\b/i.test(subject) ? "cancelled" : /^(new event|updated|new booking)\b/i.test(subject) ? "booked" : null;
  if (!kind) return null;
  const lines = bodyText(m).split("\n");
  const email = after(lines, /^\W*invitee email\W*:?\W*/i)?.match(EMAIL)?.[0]?.toLowerCase() ?? null;
  if (!email) return null;

  const whenText = after(lines, /^\W*event date\/?(and )?time\W*:?\W*/i);
  const phoneLine = after(lines, /^\W*(phone( number)?|text reminder number|mobile( number)?)\W*:\W*/i);
  const q = lines.findIndex((l) => /^\W*questions?\W*:?\W*$/i.test(l));
  const rest = q < 0 ? [] : lines.slice(q + 1);
  const end = rest.findIndex((l) => /^(view event|your confirmation|pro tip|sent from calendly|cancel|reschedule|report this)/i.test(l));
  const answers = (end < 0 ? rest : rest.slice(0, end)).join("\n").trim().slice(0, 3000) || null;
  return {
    kind,
    name: after(lines, /^\W*invitee(?! (email|time))\W*:?\W*/i)?.slice(0, 200) ?? null,
    email,
    phone: phoneLine && /^[\d\s+()-]{7,20}$/.test(phoneLine) ? phoneLine : null,
    eventType: after(lines, /^\W*event type\W*:?\W*/i)?.slice(0, 200) ?? null,
    whenText: whenText?.slice(0, 200) ?? null,
    whenDate: (whenText && readDate(whenText)) || readDate(subject),
    answers,
  };
}

/* --------------------------------------------------------- Emails to info@ */

export interface EnquiryVerdict {
  verdict: "lead" | "check" | "no";
  reason: string;
}

const FREE_MAIL = new Set(["gmail.com", "googlemail.com", "hotmail.com", "hotmail.co.uk", "outlook.com", "live.com", "live.co.uk", "msn.com", "yahoo.com",
  "yahoo.co.uk", "ymail.com", "icloud.com", "me.com", "mac.com", "aol.com", "btinternet.com", "sky.com", "talktalk.net", "virginmedia.com", "ntlworld.com",
  "protonmail.com", "proton.me", "gmx.com", "mail.com"]);
export const isFreeMail = (domain: string) => FREE_MAIL.has(domain);

const ROBOT = /^(no-?reply|do-?not-?reply|donotreply|notifications?|alerts?|mailer-daemon|postmaster|bounces?|newsletters?|marketing|updates?|billing|invoices?|receipts?|statements?|security|automated|system|wordpress)([._+-]|@)/i;
const NOT_LEAD_DOMAIN = /(^|\.)(gov\.uk|hmrc\.gov\.uk|calendly\.com|accaglobal\.com|icaew\.com|tax\.org\.uk|microsoft\.com|google\.com|intuit\.com|xero\.com|dext\.com|gocardless\.com|linkedin\.com|facebookmail\.com|paypal\.com|stripe\.com|taxcalc\.com|mailchimp\.com|wordpress\.(com|org)|nestpensions\.org\.uk|thepeoplespension\.co\.uk)$/i;

/** They want something from an accountant. */
const ASKING = /\b(look(ing)? for (an?|a new|some|your|help|advice)|(need|want|require|after|seeking) (an?|a new|some|your|help|advice)|interested in (your|using|becoming|working|getting)|(can|could|would) you (please )?(help|provide|give|send|advise|quote|tell|let me know|assist|take)|how much (would|do|is|will|are)|(get|have|request|provide|send|give me|like) (me )?an? (free )?(quote|quotation|consultation|estimate)|what (are|is|would) your (fees?|charges?|prices?|rates?)|(switch|chang|mov)(e|ing) (from (my|our) )?(accountants?|to (you|gns))|do you (offer|provide|help|deal|do|take)|new client|become a client|recommended (you|by|to)|referred (to you|by)|enquir(e|y|ing)|inquir(e|y|ing)|book (an?|a free) (call|appointment|meeting|consultation)|arrange (an?) (call|appointment|meeting))\b/i;
/** ...and it is accountancy work. */
const WORK = /\b(account(s|ant|ants|ancy|ing)|book-?keep(ing|er)|vat|payroll|paye|tax( return| advice)?|self[- ]assessment|corporation tax|hmrc|companies house|sole trader|self[- ]employed|limited company|ltd company|start-?up|register(ing)? (a|my|the) (company|business)|landlord|rental income|buy[- ]to[- ]let|cis|capital gains|dividends?|quickbooks|xero|year[- ]end|utr|making tax digital|mtd)\b/i;
/** Somebody selling to us, or looking for a job. */
const SELLING = /\b(seo|backlinks?|rank(ing)? (on|in) google|web ?(design|site redesign)|lead generation|guest post|we (offer|provide|supply|specialise|specialize|help (accountants|firms|practices|businesses))|our (platform|software|solution|product|team of|offshore|outsourc\w+)|outsourc(e|ing)|white[- ]label|book a demo|free trial|webinar|unsubscribe|curriculum vitae|\bcv\b|my resume|job (application|vacancy|opening)|vacanc(y|ies)|apply(ing)? for|internship|work placement|candidates?|recruit(ment|er|ing)|sponsorship|advertis(e|ing) (with|in)|business (loan|funding)|crypto)\b/i;

const header = (m: ScanMessage, name: string) =>
  (m.internetMessageHeaders ?? []).find((h) => (h.name ?? "").toLowerCase() === name)?.value ?? null;

export interface EnquiryContext {
  ourDomains: string[];
  /** Addresses of existing clients. */
  knownEmails: Set<string>;
  /** Business domains of existing clients (never free-mail ones). */
  knownDomains: Set<string>;
}

export function classifyEnquiry(m: ScanMessage, ctx: EnquiryContext): EnquiryVerdict {
  const no = (reason: string): EnquiryVerdict => ({ verdict: "no", reason });
  const from = addr(m.from);
  if (!from || m.isDraft) return no("no sender");
  const domain = domainOf(from);
  if (isOurs(from, ctx.ourDomains)) return no("sent by GNS");
  if (ROBOT.test(from)) return no("automatic sender");
  if (NOT_LEAD_DOMAIN.test(domain)) return no("official or software sender");
  if (header(m, "list-unsubscribe") || /bulk|list|junk/i.test(header(m, "precedence") ?? "") ||
    /^auto-/i.test(header(m, "auto-submitted") ?? "")) return no("mailing list or automatic reply");
  if (ctx.knownEmails.has(from) || (!isFreeMail(domain) && ctx.knownDomains.has(domain))) return no("existing client");

  const subject = (m.subject ?? "").trim();
  // Only what they wrote themselves: a quoted reply below it may be our own words.
  const text = bodyText(m).split(/\n(?:From:|-{3,} ?Original Message|On .{5,120} wrote:|_{10,})/)[0]!.slice(0, 4000);
  const all = `${subject}\n${text}`;
  if (SELLING.test(all)) return no("selling or job enquiry");
  const asks = ASKING.test(all), work = WORK.test(all);
  const reply = /^(re|fw|fwd)\s*:/i.test(subject);
  if (asks && work) return reply ? { verdict: "check", reason: "a reply or forward that asks about our services" } : { verdict: "lead", reason: "asks about accountancy work" };
  if (reply) return no("part of another conversation");
  if (asks) return { verdict: "check", reason: "asks for something, but does not say what" };
  return no("does not read like an enquiry");
}

/** Leaves out what sits in the given folders (Junk Email, Deleted Items). */
export const outsideFolders = <T extends { parentFolderId?: string }>(messages: T[], folderIds: string[]): T[] =>
  messages.filter((m) => !m.parentFolderId || !folderIds.includes(m.parentFolderId));

/** The first UK phone number in what they wrote. */
export function phoneIn(text: string): string | null {
  return text.match(/(?:\+44\s?\(?0?\)?|\b0)(?:[\s-]?\d){9,10}\b/)?.[0]?.trim() ?? null;
}

/** Which copy of an email to open: the reader's own, then info@, then whichever there is. */
export function pickLink(links: Record<string, string>, viewer: string | null, shared: string): { url: string; mailbox: string; own: boolean } | null {
  const v = viewer?.toLowerCase() ?? "";
  const mailbox = links[v] ? v : links[shared] ? shared : Object.keys(links)[0];
  return mailbox ? { url: links[mailbox]!, mailbox, own: mailbox === v } : null;
}
