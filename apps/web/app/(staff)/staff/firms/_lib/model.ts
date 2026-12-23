/**
 * Firms Overview: the shared model. Every page (dashboard, list, client, task, staff)
 * counts with these same rules, so a number on the dashboard always equals its list.
 */
import { Building2, CalendarClock, FileSignature, Layers, ShieldAlert, GitCompare } from 'lucide-react';

export type ServiceKey = 'accounts' | 'vat' | 'cis' | 'paye' | 'sa' | 'cs' | 'bookkeeping' | 'mgmt' | 'other';
export type Esign = 'none' | 'draft' | 'sent' | 'signed' | 'expired';
export interface Client {
  key: string; crmId: string | null; companyName: string | null; companyNumber: string | null; firm: string; inCrm: boolean;
  chStatus: string | null; incorporated: string | null; accountsDue: string | null; confirmationDue: string | null;
  onboardingToken: string | null; esign: Esign; letterCreatedAt: string | null; esignSentAt: string | null; esignSignedAt: string | null;
  clientChases: number; directorName: string | null; onboardingFirm: string | null; onboardingName: string | null;
  services: Array<{ key: ServiceKey; keys?: ServiceKey[]; name: string; price: number | null; frequency: string | null; oneOff?: boolean; chFee?: number | null }>; annualFee: number | null;
  prevAccountant: string | null;
  clearance: { status: string; sentAt: string | null; receivedAt: string | null; prevFirm: string | null } | null;
  docsPending: number; checklistPending: Array<{ label: string; category: string; status: string }>;
  tasks: Array<{ id: string; title: string; status: string; dueDate: string | null; staff: string | null; notes: string | null; updatedAt: string | null }>;
  vatDue: string | null;
  owner: string | null; vatMonth: number | null; crmFee: number | null;
  volume: Array<{ month: string; files: number; invoices: number; bankLines: number }>;
}
export interface Data { clients: Client[]; lastSynced: string | null; sources: { tasks: boolean; hours: boolean; vat: boolean; owners: boolean } }

export const FIRMS: Record<string, { label: string; short: string; color: string }> = {
  gns: { label: 'GNS Associates Ltd', short: 'GNS', color: '#cc2229' },
  llp: { label: 'GNS Associates UK LLP', short: 'LLP', color: '#1e3a8a' },
  galaxy: { label: 'Galaxy Accountants', short: 'Galaxy', color: '#7c3aed' },
};
export const firmInfo = (s: string) => FIRMS[s] ?? { label: s === 'unassigned' ? 'No firm in CRM' : s, short: s === 'unassigned' ? 'None' : s, color: '#6b7280' };

export const SERVICE_LABEL: Record<ServiceKey, string> = {
  accounts: 'Accounts & CT', vat: 'VAT', cis: 'CIS', paye: 'PAYE', sa: 'Self-Assessment', cs: 'Confirmation statement',
  bookkeeping: 'Bookkeeping', mgmt: 'Management accounts', other: 'Other',
};

// ── Dates (all in the browser's own day, so BST never shifts a day) ────────
export const DAY = 86_400_000;
export const midnight = (t: number) => { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime(); };
export const TODAY = () => midnight(Date.now());
export const dateOnly = (d: string) => { const [y = 1970, m = 1, dd = 1] = d.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, dd).getTime(); };
/** Days until a due date (negative = late). */
export const days = (d: string | null) => (d ? Math.round((dateOnly(d) - TODAY()) / DAY) : null);
/** Whole days since a timestamp. */
export const ageDays = (t: string | null) => (t ? Math.round((TODAY() - midnight(Date.parse(t))) / DAY) : null);
export const fmt = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const uk = (d: string | null) => (d ? fmt(d.length <= 10 ? dateOnly(d) : Date.parse(d)) : '—');
export const plural = (n: number, w: string) => `${n.toLocaleString('en-GB')} ${w}${n === 1 ? '' : 's'}`;
export const gbp = (n: number) => n.toLocaleString('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });
export const left = (n: number) => (n < 0 ? `${plural(-n, 'day')} late` : n === 0 ? 'due today' : `${plural(n, 'day')} left`);

/** The next 31 January: the self-assessment return and balancing payment. */
export const nextJan31 = () => { const t = new Date(TODAY()); const y = t.getMonth() === 0 && t.getDate() <= 31 ? t.getFullYear() : t.getFullYear() + 1; return `${y}-01-31`; };

// ── What a partner reads into a client ─────────────────────────────────────
export const has = (c: Client, k: ServiceKey) => (k === 'vat' && c.vatMonth !== null) || c.services.some((s) => !s.oneOff && (s.keys ?? [s.key]).includes(k));
/** Dissolved, liquidated, struck off...: nothing left to file, so not a deadline.
 *  Dormant companies still file dormant accounts and a CS, so they stay in. */
export const closed = (c: Client) => !!c.chStatus && /dissolv|liquidat|struck|removed|closed|receiver|administration|insolv|converted/i.test(c.chStatus);
export const files = (c: Client) => !closed(c);
export const strikeOff = (c: Client) => !!c.chStatus && /strike|proposal/i.test(c.chStatus);
export const accDays = (c: Client) => (files(c) ? days(c.accountsDue) : null);
export const csDays = (c: Client) => (files(c) ? days(c.confirmationDue) : null);
export const inWin = (n: number | null, w: number) => n !== null && n >= 0 && n <= w;
export const late = (n: number | null) => n !== null && n < 0;
/** Companies House late-filing penalty for private company accounts, by how late they are. */
export const penalty = (c: Client): number | null => {
  const n = accDays(c);
  if (n === null || n >= 0) return null;
  // Calendar months after the due date: up to 1 → £150, 1–3 → £375, 3–6 → £750, over 6 → £1,500.
  const t = TODAY();
  const plus = (m: number) => dateOnly(addMonths(c.accountsDue!, m));
  return t <= plus(1) ? 150 : t <= plus(3) ? 375 : t <= plus(6) ? 750 : 1500;
};
/** A date some calendar months on, kept inside the month: 31 Jan + 1 month is 28 (or 29) Feb. */
export const addMonths = (iso: string, m: number) => {
  const [y = 1970, mo = 1, d = 1] = iso.slice(0, 10).split('-').map(Number);
  const last = new Date(y, mo - 1 + m + 1, 0).getDate();
  const x = new Date(y, mo - 1 + m, Math.min(d, last));
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
/** When the accounts penalty goes up next, and to what (null once it is £1,500). */
export const penaltyNext = (c: Client): { amount: number; from: string } | null => {
  const p = penalty(c);
  if (p === null || p === 1500) return null;
  const m = p === 150 ? 1 : p === 375 ? 3 : 6;
  const from = addMonths(c.accountsDue!, m);
  return { amount: p === 150 ? 375 : p === 375 ? 750 : 1500, from: fmtIso(dateOnly(from) + DAY) };
};
const fmtIso = (ms: number) => { const x = new Date(ms); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
/** First accounts: due 21 months after incorporation. The commonest miss on new clients. */
export const firstAccounts = (c: Client) => {
  if (!c.incorporated || !c.accountsDue) return false;
  const gap = (dateOnly(c.accountsDue) - dateOnly(c.incorporated)) / DAY;
  return gap > 600 && gap < 680;
};
export const cleanName = (s: string | null) => (s ?? '').toLowerCase().replace(/\b(limited|ltd|llp|plc|the|uk)\b|[^a-z0-9]/g, '');
export const unsignedLetter = (c: Client) => c.esign === 'sent' || c.esign === 'draft' || c.esign === 'expired';
export const dueInWin = (c: Client, w: number) => inWin(accDays(c), w) || inWin(csDays(c), w);
export const overdue = (c: Client) => late(accDays(c)) || late(csDays(c));
export const matches = (c: Client, needle: string) =>
  !needle || [c.companyName, c.companyNumber, c.directorName, c.crmId].some((v) => (v ?? '').toLowerCase().includes(needle));
export const saDue = (c: Client, w: number) => has(c, 'sa') && inWin(days(nextJan31()), w);
/** Self-Assessment season: from 1 October to 31 January the 31 January deadline always shows, whatever the window. */
export const saSeason = () => (days(nextJan31()) ?? 999) <= 123;
/**
 * Corporation Tax, estimated from the accounts due date (private company, 12-month period):
 * period end = accounts due − 9 months; tax payable 9 months + 1 day after it (the day after
 * accounts are due); CT600 due 12 months after it (accounts due + 3 months). First accounts
 * are left out: a first period over 12 months splits into two CT periods.
 */
const ctApplies = (c: Client) => files(c) && !!c.accountsDue && has(c, 'accounts') && !firstAccounts(c);
export const ctPayDue = (c: Client) => (ctApplies(c) ? fmtIso(dateOnly(c.accountsDue!) + DAY) : null);
export const ct600Due = (c: Client) => (ctApplies(c) ? addMonths(c.accountsDue!, 3) : null);
/** Strike-off risk: a proposal at Companies House, or a confirmation statement 28+ days late. */
export const strikeRisk = (c: Client) => strikeOff(c) || (csDays(c) ?? 0) < -28;

// ── The book: portfolio owner, last VAT quarter, fees and past volume ──────
/** The address word for clients the CRM names no owner for. */
export const NO_OWNER = 'none';
export const ownerKey = (c: Client) => c.owner ?? NO_OWNER;
export const ownerLabel = (o: string) => (o === NO_OWNER ? 'No owner yet' : o);
export const inView = (c: Client, v: View) => (v.firm === 'all' || c.firm === v.firm) && (!v.owner || ownerKey(c) === v.owner);
/**
 * The VAT quarter that ended most recently, and when its return is due (one month and
 * 7 days after). Null when we do not know which months the client's quarters end in.
 */
export const lastVat = (c: Client): { end: string; due: string } | null => {
  if (c.vatMonth === null) return null;
  const t = new Date(TODAY());
  for (let back = 1; back <= 3; back++) {
    const m = new Date(t.getFullYear(), t.getMonth() - back, 1);
    if ((m.getMonth() + 1 - c.vatMonth + 12) % 3 === 0) {
      return { end: fmtIso(new Date(m.getFullYear(), m.getMonth() + 1, 0).getTime()), due: fmtIso(new Date(m.getFullYear(), m.getMonth() + 2, 7).getTime()) };
    }
  }
  return null;
};
/** £ a year: the letter's fees, else the CRM's. */
export const feeOf = (c: Client) => c.annualFee ?? c.crmFee ?? 0;
type Vol = Client['volume'][number];
export const volItems = (v: Vol) => v.invoices + v.bankLines;
const thisMonth = () => fmtIso(TODAY()).slice(0, 7);
/** Invoice and bank lines read for a client over the last three calendar months, this one included. */
export const recentVolume = (c: Client) => { const from = addMonths(`${thisMonth()}-01`, -2).slice(0, 7); return c.volume.filter((v) => v.month >= from).reduce((a, v) => a + volItems(v), 0); };
/** A client's usual month: the middle one of their own finished months that had work. Null before the first is finished. */
export const usualMonth = (c: Client): number | null => {
  const done = c.volume.filter((v) => v.month < thisMonth()).map(volItems).filter((n) => n > 0).sort((a, b) => a - b);
  if (!done.length) return null;
  const mid = done.length >> 1;
  return done.length % 2 ? done[mid]! : Math.round((done[mid - 1]! + done[mid]!) / 2);
};

export type Tone = 'plain' | 'red' | 'amber' | 'green' | 'grey';
export interface Metric {
  id: string; label: string; tone: Tone;
  test?: (c: Client, w: number) => boolean;
  why?: (c: Client, w: number) => string;   // shown in the client drawer
  pending?: string;
  info?: boolean;                           // worth knowing, not counted in "Needs attention"
  fixed?: boolean;                          // ignores the look-ahead window
}
export interface Group { id: string; title: string; Icon: typeof Building2; metrics: Metric[] }

/** Every number on the page. `w` is the look-ahead window in days from the slider. */
export const GROUPS: Group[] = [
  { id: 'deadlines', title: 'Deadlines', Icon: CalendarClock, metrics: [
    { id: 'dl_over', label: 'Overdue at Companies House (accounts or CS)', tone: 'red', test: (c) => overdue(c) },
    { id: 'acc_over', label: 'Accounts overdue', tone: 'red', test: (c) => late(accDays(c)) },
    { id: 'pen_up', label: 'Accounts penalty goes up within 14 days', tone: 'red', test: (c) => { const n = penaltyNext(c); return !!n && inWin(days(n.from), 14); } },
    { id: 'cs_over', label: 'Confirmation statement overdue', tone: 'red', test: (c) => late(csDays(c)) },
    { id: 'dl_7', label: 'Accounts or CS due in the next 7 days', tone: 'red', fixed: true, test: (c) => dueInWin(c, 7) },
    { id: 'dl_win', label: 'Accounts or CS due in window', tone: 'amber', test: (c, w) => dueInWin(c, w) },
    { id: 'acc_win', label: 'Accounts due in window', tone: 'amber', test: (c, w) => inWin(accDays(c), w) },
    { id: 'cs_win', label: 'Confirmation statement due in window', tone: 'amber', test: (c, w) => inWin(csDays(c), w) },
    { id: 'first_acc', label: 'First accounts due or overdue', tone: 'amber', test: (c, w) => firstAccounts(c) && (late(accDays(c)) || inWin(accDays(c), w)) },
    { id: 'ct_win', label: 'Corporation Tax payment or CT600 due in window (estimated)', tone: 'amber', test: (c, w) => inWin(days(ctPayDue(c)), w) || inWin(days(ct600Due(c)), w) },
    { id: 'ct_over', label: 'CT600 overdue (estimated)', tone: 'red', test: (c) => late(days(ct600Due(c))) },
    { id: 'sa_win', label: 'Self-Assessment clients, 31 January', tone: 'amber', fixed: true, test: (c, w) => has(c, 'sa') && (saSeason() || saDue(c, w)) },
    { id: 'vat_win', label: 'VAT returns due in window', tone: 'amber', pending: 'with CRM tasks' },
  ]},
  { id: 'engagement', title: 'Engagement & e-sign', Icon: FileSignature, metrics: [
    { id: 'eng_signed', label: 'Signed', tone: 'green', test: (c) => c.esign === 'signed' },
    { id: 'eng_sent', label: 'E-sign sent, awaiting signature', tone: 'amber', test: (c) => c.esign === 'sent' },
    { id: 'eng_draft', label: 'Letter in draft', tone: 'grey', test: (c) => c.esign === 'draft' },
    { id: 'eng_expired', label: 'Letter expired unsigned', tone: 'red', test: (c) => c.esign === 'expired' },
    { id: 'new_30', label: 'Signed in the last 30 days (new business)', tone: 'green', fixed: true, test: (c) => c.esign === 'signed' && (ageDays(c.esignSignedAt) ?? 999) <= 30 },
    { id: 'eng_none', label: 'No e-signed letter here (check paper letter)', tone: 'grey', test: (c) => c.esign === 'none' },
  ]},
  { id: 'services', title: 'Services we provide', Icon: Layers, metrics: [
    { id: 'svc_vat', label: 'VAT', tone: 'plain', test: (c) => has(c, 'vat') },
    { id: 'svc_cis', label: 'CIS', tone: 'plain', test: (c) => has(c, 'cis') },
    { id: 'svc_paye', label: 'PAYE & pension', tone: 'plain', test: (c) => has(c, 'paye') },
    { id: 'svc_sa', label: 'Self-Assessment', tone: 'plain', test: (c) => has(c, 'sa') },
    { id: 'svc_accounts', label: 'Accounts & CT', tone: 'plain', test: (c) => has(c, 'accounts') },
    { id: 'svc_cs', label: 'Confirmation statement', tone: 'plain', test: (c) => has(c, 'cs') },
    { id: 'svc_book', label: 'Bookkeeping / management accounts', tone: 'plain', test: (c) => has(c, 'bookkeeping') || has(c, 'mgmt') },
    { id: 'svc_unknown', label: 'Services not recorded (no letter)', tone: 'grey', test: (c) => !c.services.length },
    { id: 'fee', label: 'Recurring fees on signed letters', tone: 'green', test: (c) => c.esign === 'signed' && (c.annualFee ?? 0) > 0 },
    { id: 'fee_pipe', label: 'Fees awaiting signature (letter sent or in draft)', tone: 'amber', test: (c) => (c.esign === 'sent' || c.esign === 'draft') && (c.annualFee ?? 0) > 0 },
  ]},
];

/** The four kinds of anomaly. Each counts clients; a client can sit in several. */
export const ATTENTION: Group[] = [
  { id: 'att_deadline', title: 'Deadline risk', Icon: CalendarClock, metrics: [
    { id: 'att_overdue', label: 'Overdue at Companies House', tone: 'red', test: (c) => overdue(c),
      why: (c) => [late(accDays(c)) ? `Accounts ${left(accDays(c)!)}${penalty(c) ? `, ${gbp(penalty(c)!)} penalty` : ''}` : '',
                   late(csDays(c)) ? `CS ${left(csDays(c)!)}: an offence for the directors, and Companies House may strike the company off` : ''].filter(Boolean).join('; ') },
    { id: 'att_dl_unsigned', label: 'Due or overdue, letter not signed', tone: 'red',
      test: (c, w) => unsignedLetter(c) && (dueInWin(c, w) || overdue(c)),
      why: (c) => `Letter is ${c.esign}; accounts ${c.accountsDue ? left(days(c.accountsDue)!) : '—'}, CS ${c.confirmationDue ? left(days(c.confirmationDue)!) : '—'}` },
    { id: 'att_strike', label: 'Strike-off risk (proposal, or CS 28+ days late)', tone: 'red', test: (c) => strikeRisk(c),
      why: (c) => (strikeOff(c) ? `Companies House status: ${c.chStatus}` : `Confirmation statement ${left(csDays(c)!)}: Companies House may start striking the company off.`) },
    { id: 'att_dl_noletter', label: 'Due or overdue, no e-signed letter here', tone: 'amber', info: true,
      test: (c, w) => c.esign === 'none' && (dueInWin(c, w) || overdue(c)), why: () => 'Engaged before the platform? Check the paper letter covers this work.' },
  ]},
  { id: 'att_engagement', title: 'Stuck engagements', Icon: FileSignature, metrics: [
    { id: 'att_esign_old', label: 'E-sign unsigned 7+ days', tone: 'red', test: (c) => c.esign === 'sent' && (ageDays(c.esignSentAt) ?? 0) >= 7,
      why: (c) => `Sent ${uk(c.esignSentAt)} (${plural(ageDays(c.esignSentAt) ?? 0, 'day')} ago), ${plural(c.clientChases, 'reminder')}` },
    { id: 'att_chased', label: '3+ reminders, still unsigned', tone: 'red', test: (c) => c.esign === 'sent' && c.clientChases >= 3, why: (c) => `${plural(c.clientChases, 'reminder')} sent` },
    { id: 'att_expired', label: 'Letter expired unsigned', tone: 'red', test: (c) => c.esign === 'expired', why: () => 'Send a fresh letter or close the file.' },
    { id: 'att_draft_old', label: 'Letter in draft 14+ days', tone: 'amber', test: (c) => c.esign === 'draft' && (ageDays(c.letterCreatedAt) ?? 0) >= 14,
      why: (c) => `Drafted ${uk(c.letterCreatedAt)}` },
  ]},
  { id: 'att_aml', title: 'Onboarding & AML', Icon: ShieldAlert, metrics: [
    { id: 'att_cant_start', label: "Can't start yet: deadline near, ID or clearance missing", tone: 'red',
      test: (c, w) => c.esign === 'signed' && (dueInWin(c, w) || overdue(c)) && (c.docsPending > 0 || (!!c.clearance && !c.clearance.receivedAt)),
      why: (c) => [c.docsPending > 0 ? `${plural(c.docsPending, 'ID document')} outstanding (CDD must be done before work starts)` : '', c.clearance && !c.clearance.receivedAt ? 'professional clearance not received' : ''].filter(Boolean).join('; ') },
    { id: 'att_aml_id', label: 'Signed 14+ days, ID still missing (AML)', tone: 'red',
      test: (c) => c.esign === 'signed' && c.docsPending > 0 && (ageDays(c.esignSignedAt) ?? 0) >= 14,
      why: (c) => `Signed ${uk(c.esignSignedAt)}; ${plural(c.docsPending, 'ID document')} outstanding. Money Laundering Regulations: CDD before work starts.` },
    { id: 'att_clearance', label: 'Clearance waiting 21+ days', tone: 'red',
      test: (c) => !!c.clearance && ['sent', 'chased'].includes(c.clearance.status) && !c.clearance.receivedAt && (ageDays(c.clearance.sentAt) ?? 0) >= 21,
      why: (c) => `Requested ${uk(c.clearance?.sentAt ?? null)} from ${c.clearance?.prevFirm ?? c.prevAccountant ?? 'previous accountant'}` },
    { id: 'att_clearance_none', label: 'Signed, previous accountant named, no clearance asked', tone: 'amber',
      test: (c) => c.esign === 'signed' && !!c.prevAccountant && !c.clearance, why: (c) => `Previous accountant: ${c.prevAccountant}` },
    { id: 'att_docs', label: 'ID documents outstanding', tone: 'amber', test: (c) => c.docsPending > 0, why: (c) => plural(c.docsPending, 'document') },
    { id: 'att_checklist', label: 'Onboarding checklist items outstanding', tone: 'amber', test: (c) => c.checklistPending.length > 0,
      why: (c) => c.checklistPending.slice(0, 3).map((i) => i.label).join(', ') + (c.checklistPending.length > 3 ? '…' : '') },
  ]},
  { id: 'att_mismatch', title: 'Records that disagree', Icon: GitCompare, metrics: [
    { id: 'att_firm', label: 'Letter signed under a different firm than the CRM', tone: 'red',
      test: (c) => c.inCrm && !!c.onboardingFirm && c.firm !== 'unassigned' && c.onboardingFirm !== c.firm,
      why: (c) => `CRM: ${firmInfo(c.firm).short}; letter: ${firmInfo(c.onboardingFirm!).short}. Fees and PI cover sit with the letter's firm.` },
    { id: 'att_closed', label: 'Closed at Companies House, still on our books', tone: 'red', test: (c) => closed(c), why: (c) => `Status: ${c.chStatus}. Disengage or archive.` },
    { id: 'att_svc_gap', label: 'Signed company with no accounts service', tone: 'amber',
      test: (c) => c.esign === 'signed' && !!c.companyNumber && c.services.length > 0 && !has(c, 'accounts'),
      why: (c) => `Services: ${c.services.map((s) => s.name).join(', ')}` },
    { id: 'att_no_price', label: 'Signed letter with no fees agreed', tone: 'amber',
      test: (c) => c.esign === 'signed' && c.services.length > 0 && !c.services.some((s) => (s.price ?? 0) > 0), why: (c) => `Services: ${c.services.map((s) => s.name).join(', ')}, all at £0` },
    { id: 'att_name', label: 'Company name differs from the letter', tone: 'amber',
      test: (c) => c.inCrm && !!c.onboardingName && !!c.companyName && cleanName(c.onboardingName) !== cleanName(c.companyName),
      why: (c) => `Letter: ${c.onboardingName}` },
    { id: 'att_not_in_crm', label: 'Onboarded but not in the CRM', tone: 'amber', test: (c) => !c.inCrm, why: () => 'Add to the CRM so deadlines and tasks are tracked.' },
  ]},
];
export const ATT_METRICS = ATTENTION.flatMap((g) => g.metrics);
/** A client's issues, the red ones first. */
export const flagsFor = (c: Client, w: number) => ATT_METRICS.filter((m) => m.test!(c, w)).sort((a, b) => Number(b.tone === 'red') - Number(a.tone === 'red'));
/** "Needs attention" leaves out information-only rows (most of the book predates the
 *  platform, so "no letter on the platform" would drown the real problems). */
export const ANY: Metric = { id: 'att_any', label: 'Needs attention (any)', tone: 'red', test: (c, w) => flagsFor(c, w).some((m) => !m.info) };
/** Red issues only: the ones to act on today. */
export const URGENT: Metric = { id: 'att_urgent', label: 'Urgent (red issues)', tone: 'red', test: (c, w) => flagsFor(c, w).some((m) => !m.info && m.tone === 'red') };
export const ALL: Metric[] = [...GROUPS.flatMap((g) => g.metrics), ...ATT_METRICS, ANY, URGENT];
/** A metric's name with the window spelled out ("…in the next 30 days"). */
export const labelFor = (m: Metric, w: number) => m.label.replace(/ in window/, ` in the next ${w} days`);
export const byId = (id: string | null) => (id ? ALL.find((m) => m.id === id) ?? null : null);
export const PENDING = [
  'VAT returns due', 'Deadline near, no task created', 'Stalled work (no update 14+ days)', 'Work status: not started / in progress / waiting on client / ready for review / done',
  'Tasks and notes per client', 'Staff hours from timesheets, over / under',
];
export const toneText: Record<Tone, string> = { plain: 'text-gray-900', red: 'text-red-700', amber: 'text-amber-700', green: 'text-green-700', grey: 'text-gray-600' };
export const dueTone = (n: number | null, w: number) => (n === null ? 'text-gray-500' : n < 0 ? 'text-red-700 font-semibold' : n <= 7 ? 'text-red-600 font-semibold' : n <= w ? 'text-amber-700 font-semibold' : 'text-gray-700');

// ── Beyond the client metrics: the whole book, tasks and staff ─────────────
/** "Clients": every client, the list behind the headline count. */
export const EVERY: Metric = { id: 'all', label: 'All clients', tone: 'plain', test: () => true };
export const metricById = (id: string | null) => (id === 'all' ? EVERY : byId(id));

export type Task = Client['tasks'][number] & { clientKey: string; clientName: string; firm: string };
const DONE = /^(done|complete|completed|closed|filed|cancel+ed)$/i;
export const isOpen = (t: { status: string }) => !DONE.test(t.status.trim());
/** Every task from every client, with the client it belongs to. */
export const allTasks = (clients: Client[]): Task[] =>
  clients.flatMap((c) => c.tasks.map((t) => ({ ...t, clientKey: c.key, clientName: c.companyName ?? `CRM ${c.crmId}`, firm: c.firm })));
export const taskLate = (t: Task) => isOpen(t) && late(days(t.dueDate));

export interface StaffRow { name: string; open: Task[]; late: number; clients: number }
/** Staff are whoever the CRM tasks are assigned to. */
export const staffFrom = (tasks: Task[]): StaffRow[] => {
  const by = new Map<string, Task[]>();
  for (const t of tasks) { const s = t.staff?.trim(); if (s) (by.get(s) ?? by.set(s, []).get(s)!).push(t); }
  return [...by].map(([name, ts]) => {
    const open = ts.filter(isOpen);
    return { name, open, late: open.filter(taskLate).length, clients: new Set(open.map((t) => t.clientKey)).size };
  }).filter((s) => s.open.length > 0).sort((a, b) => b.open.length - a.open.length || a.name.localeCompare(b.name));
};
export const clientName = (c: Client) => c.companyName ?? `CRM ${c.crmId}`;

// ── Addresses and the breadcrumb trail ─────────────────────────────────────
/** Firm and look-ahead window travel with every link, so each page shows the same view. */
export interface View { firm: string; w: number; from: string[]; owner?: string | null }
export const readView = (p: URLSearchParams | null): View => {
  const raw = p?.get('w');
  const w = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
  return {
    firm: p?.get('firm') || 'all',
    w: Number.isFinite(w) ? Math.min(365, Math.max(7, Math.round(w))) : 30,
    owner: p?.get('owner') || null,
    from: (p?.get('from') ?? '').split('~').filter(Boolean).map(safeDecode),
  };
};
/** decodeURIComponent that never throws (a hand-edited address must not break the page). */
export const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
/**
 * A link from the page `here` (a trail step such as "client:123") to the page `target`.
 * Going to a page already in the trail cuts the trail back to it, so hopping
 * client → task → client never piles up "Acme › Task › Acme › Task…".
 */
export const go = (target: string, v: View, here: string) => {
  const i = v.from.indexOf(target);
  return href(stepPath(target), v, i >= 0 ? v.from.slice(0, i) : here === target ? v.from : [...v.from, here]);
};
/** Tasks are named by client and task id together: CRM task ids may only be unique within a client. */
export const taskRef = (t: { clientKey: string; id: string }) => `${t.clientKey}|${t.id}`;
export const findTask = (clients: Client[], ref: string) => {
  const i = ref.indexOf('|');
  const key = i < 0 ? null : ref.slice(0, i), id = i < 0 ? ref : ref.slice(i + 1);
  return allTasks(key ? clients.filter((c) => c.key === key) : clients).find((t) => t.id === id) ?? null;
};
/** A link to `path`, keeping the view; `trail` is the pages before it (for the breadcrumb). */
export const href = (path: string, v: View, trail: string[] = []) => {
  const p = new URLSearchParams();
  if (v.firm !== 'all') p.set('firm', v.firm);
  if (v.w !== 30) p.set('w', String(v.w));
  // An owner's lists stay theirs; the overview and the owners page cover everyone.
  if (v.owner && path.startsWith('/staff/firms/list/')) p.set('owner', v.owner);
  if (trail.length) p.set('from', trail.map((s) => encodeURIComponent(s).replace(/~/g, '%7E')).join('~'));
  const s = p.toString();
  return s ? `${path}?${s}` : path;
};
/** One step of a trail, e.g. "list:dl_win", "client:123", "staff", "person:Anita Rai". */
export const stepPath = (step: string) => {
  const i = step.indexOf(':');
  const kind = i < 0 ? step : step.slice(0, i), id = i < 0 ? '' : step.slice(i + 1);
  const e = encodeURIComponent(id);
  switch (kind) {
    case 'list': return `/staff/firms/list/${e}`;
    case 'client': return `/staff/firms/client/${e}`;
    case 'task': return `/staff/firms/task/${e}`;
    case 'tasks': return '/staff/firms/tasks';
    case 'owners': return '/staff/firms/owners';
    case 'owner': return `/staff/firms/owners/${e}`;
    case 'staff': return '/staff/firms/staff';
    case 'person': return `/staff/firms/staff/${e}`;
    default: return '/staff/firms';
  }
};
