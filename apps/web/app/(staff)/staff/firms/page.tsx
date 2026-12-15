'use client';

/**
 * Firms Overview: the partners' view of every client, firm by firm.
 *
 * Built for a partner with five minutes: pick a firm, drag the time window,
 * and every number is a button that lists exactly the clients behind it (each
 * number counts clients, never flags, so the number and the list always agree).
 * Pressing a client opens everything known about them. "Needs attention" is the
 * anomalies a partner would otherwise find too late, in four kinds: deadline
 * risk, stuck engagements, onboarding & AML gaps, and records that disagree.
 */

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2, CalendarClock, AlertTriangle, Search, ExternalLink, ClipboardList, Users, X, FileSignature, Layers,
  Clock, ChevronRight, Hourglass, CheckCircle2, Plug, Download, RefreshCw, ShieldAlert, GitCompare,
  FileWarning, ArrowUpDown, Printer,
} from 'lucide-react';

type ServiceKey = 'accounts' | 'vat' | 'cis' | 'paye' | 'sa' | 'cs' | 'bookkeeping' | 'mgmt' | 'other';
type Esign = 'none' | 'draft' | 'sent' | 'signed' | 'expired';
interface Client {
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
}
interface Data { clients: Client[]; lastSynced: string | null; sources: { tasks: boolean; hours: boolean; vat: boolean } }

const FIRMS: Record<string, { label: string; short: string; color: string }> = {
  gns: { label: 'GNS Associates Ltd', short: 'GNS', color: '#cc2229' },
  llp: { label: 'GNS Associates UK LLP', short: 'LLP', color: '#1e3a8a' },
  galaxy: { label: 'Galaxy Accountants', short: 'Galaxy', color: '#7c3aed' },
};
const firmInfo = (s: string) => FIRMS[s] ?? { label: s === 'unassigned' ? 'No firm in CRM' : s, short: s === 'unassigned' ? 'None' : s, color: '#6b7280' };

const SERVICE_LABEL: Record<ServiceKey, string> = {
  accounts: 'Accounts & CT', vat: 'VAT', cis: 'CIS', paye: 'PAYE', sa: 'Self-Assessment', cs: 'Confirmation statement',
  bookkeeping: 'Bookkeeping', mgmt: 'Management accounts', other: 'Other',
};

// ── Dates (all in the browser's own day, so BST never shifts a day) ────────
const DAY = 86_400_000;
const midnight = (t: number) => { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime(); };
const TODAY = () => midnight(Date.now());
const dateOnly = (d: string) => { const [y = 1970, m = 1, dd = 1] = d.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, dd).getTime(); };
/** Days until a due date (negative = late). */
const days = (d: string | null) => (d ? Math.round((dateOnly(d) - TODAY()) / DAY) : null);
/** Whole days since a timestamp. */
const ageDays = (t: string | null) => (t ? Math.round((TODAY() - midnight(Date.parse(t))) / DAY) : null);
const fmt = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const uk = (d: string | null) => (d ? fmt(d.length <= 10 ? dateOnly(d) : Date.parse(d)) : '—');
const plural = (n: number, w: string) => `${n.toLocaleString('en-GB')} ${w}${n === 1 ? '' : 's'}`;
const gbp = (n: number) => n.toLocaleString('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });
const left = (n: number) => (n < 0 ? `${plural(-n, 'day')} late` : n === 0 ? 'due today' : `${plural(n, 'day')} left`);

/** The next 31 January: the self-assessment return and balancing payment. */
const nextJan31 = () => { const t = new Date(TODAY()); const y = t.getMonth() === 0 && t.getDate() <= 31 ? t.getFullYear() : t.getFullYear() + 1; return `${y}-01-31`; };

// ── What a partner reads into a client ─────────────────────────────────────
const has = (c: Client, k: ServiceKey) => c.services.some((s) => !s.oneOff && (s.keys ?? [s.key]).includes(k));
/** Dissolved, liquidated, struck off...: nothing left to file, so not a deadline.
 *  Dormant companies still file dormant accounts and a CS, so they stay in. */
const closed = (c: Client) => !!c.chStatus && /dissolv|liquidat|struck|removed|closed|receiver|administration|insolv|converted/i.test(c.chStatus);
const files = (c: Client) => !closed(c);
const strikeOff = (c: Client) => !!c.chStatus && /strike|proposal/i.test(c.chStatus);
const accDays = (c: Client) => (files(c) ? days(c.accountsDue) : null);
const csDays = (c: Client) => (files(c) ? days(c.confirmationDue) : null);
const inWin = (n: number | null, w: number) => n !== null && n >= 0 && n <= w;
const late = (n: number | null) => n !== null && n < 0;
/** Companies House late-filing penalty for private company accounts, by how late they are. */
const penalty = (c: Client): number | null => {
  const n = accDays(c);
  if (n === null || n >= 0) return null;
  // Calendar months after the due date: up to 1 → £150, 1–3 → £375, 3–6 → £750, over 6 → £1,500.
  const due = new Date(dateOnly(c.accountsDue!));
  const plus = (m: number) => new Date(due.getFullYear(), due.getMonth() + m, due.getDate()).getTime();
  const t = TODAY();
  return t <= plus(1) ? 150 : t <= plus(3) ? 375 : t <= plus(6) ? 750 : 1500;
};
/** First accounts: due 21 months after incorporation. The commonest miss on new clients. */
const firstAccounts = (c: Client) => {
  if (!c.incorporated || !c.accountsDue) return false;
  const gap = (dateOnly(c.accountsDue) - dateOnly(c.incorporated)) / DAY;
  return gap > 600 && gap < 680;
};
const cleanName = (s: string | null) => (s ?? '').toLowerCase().replace(/\b(limited|ltd|llp|plc|the|uk)\b|[^a-z0-9]/g, '');
const unsignedLetter = (c: Client) => c.esign === 'sent' || c.esign === 'draft' || c.esign === 'expired';
const dueInWin = (c: Client, w: number) => inWin(accDays(c), w) || inWin(csDays(c), w);
const overdue = (c: Client) => late(accDays(c)) || late(csDays(c));
const matches = (c: Client, needle: string) =>
  !needle || [c.companyName, c.companyNumber, c.directorName, c.crmId].some((v) => (v ?? '').toLowerCase().includes(needle));
const saDue = (c: Client, w: number) => has(c, 'sa') && inWin(days(nextJan31()), w);

type Tone = 'plain' | 'red' | 'amber' | 'green' | 'grey';
interface Metric {
  id: string; label: string; tone: Tone;
  test?: (c: Client, w: number) => boolean;
  why?: (c: Client, w: number) => string;   // shown in the client drawer
  pending?: string;
  info?: boolean;                           // worth knowing, not counted in "Needs attention"
}
interface Group { id: string; title: string; Icon: typeof Building2; metrics: Metric[] }

/** Every number on the page. `w` is the look-ahead window in days from the slider. */
const GROUPS: Group[] = [
  { id: 'deadlines', title: 'Deadlines', Icon: CalendarClock, metrics: [
    { id: 'dl_over', label: 'Overdue at Companies House (accounts or CS)', tone: 'red', test: (c) => overdue(c) },
    { id: 'acc_over', label: 'Accounts overdue', tone: 'red', test: (c) => late(accDays(c)) },
    { id: 'penalty', label: 'Accounts late: penalty already running', tone: 'red', test: (c) => penalty(c) !== null },
    { id: 'cs_over', label: 'Confirmation statement overdue', tone: 'red', test: (c) => late(csDays(c)) },
    { id: 'dl_win', label: 'Accounts or CS due in window', tone: 'amber', test: (c, w) => dueInWin(c, w) },
    { id: 'acc_win', label: 'Accounts due in window', tone: 'amber', test: (c, w) => inWin(accDays(c), w) },
    { id: 'cs_win', label: 'Confirmation statement due in window', tone: 'amber', test: (c, w) => inWin(csDays(c), w) },
    { id: 'first_acc', label: 'First accounts (21 months from incorporation)', tone: 'amber', test: (c, w) => firstAccounts(c) && (late(accDays(c)) || inWin(accDays(c), w)) },
    { id: 'sa_win', label: 'Self-Assessment 31 January in window', tone: 'amber', test: (c, w) => saDue(c, w) },
    { id: 'vat_win', label: 'VAT returns due in window', tone: 'amber', pending: 'with CRM tasks' },
  ]},
  { id: 'engagement', title: 'Engagement & e-sign', Icon: FileSignature, metrics: [
    { id: 'eng_signed', label: 'Signed', tone: 'green', test: (c) => c.esign === 'signed' },
    { id: 'eng_sent', label: 'E-sign sent, awaiting signature', tone: 'amber', test: (c) => c.esign === 'sent' },
    { id: 'eng_draft', label: 'Letter in draft', tone: 'grey', test: (c) => c.esign === 'draft' },
    { id: 'eng_expired', label: 'Letter expired unsigned', tone: 'red', test: (c) => c.esign === 'expired' },
    { id: 'eng_none', label: 'No letter on the platform', tone: 'grey', test: (c) => c.esign === 'none' },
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
    { id: 'fee', label: 'Clients with agreed fees', tone: 'plain', test: (c) => (c.annualFee ?? 0) > 0 },
  ]},
];

/** The four kinds of anomaly. Each counts clients; a client can sit in several. */
const ATTENTION: Group[] = [
  { id: 'att_deadline', title: 'Deadline risk', Icon: CalendarClock, metrics: [
    { id: 'att_overdue', label: 'Overdue at Companies House', tone: 'red', test: (c) => overdue(c),
      why: (c) => [late(accDays(c)) ? `Accounts ${left(accDays(c)!)}${penalty(c) ? `, ${gbp(penalty(c)!)} penalty` : ''}` : '',
                   late(csDays(c)) ? `CS ${left(csDays(c)!)}: strike-off risk` : ''].filter(Boolean).join('; ') },
    { id: 'att_dl_unsigned', label: 'Deadline in window, letter not signed', tone: 'red',
      test: (c, w) => unsignedLetter(c) && (dueInWin(c, w) || overdue(c)),
      why: (c) => `Letter is ${c.esign}; accounts ${c.accountsDue ? left(days(c.accountsDue)!) : '—'}, CS ${c.confirmationDue ? left(days(c.confirmationDue)!) : '—'}` },
    { id: 'att_strike', label: 'Strike-off proposed at Companies House', tone: 'red', test: (c) => strikeOff(c), why: (c) => `Companies House status: ${c.chStatus}` },
    { id: 'att_dl_noletter', label: 'Deadline in window, no letter on platform', tone: 'amber', info: true,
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
const ATT_METRICS = ATTENTION.flatMap((g) => g.metrics);
/** A client's issues, the red ones first. */
const flagsFor = (c: Client, w: number) => ATT_METRICS.filter((m) => m.test!(c, w)).sort((a, b) => Number(b.tone === 'red') - Number(a.tone === 'red'));
/** "Needs attention" leaves out information-only rows (most of the book predates the
 *  platform, so "no letter on the platform" would drown the real problems). */
const ANY: Metric = { id: 'att_any', label: 'Needs attention (any)', tone: 'red', test: (c, w) => flagsFor(c, w).some((m) => !m.info) };
const ALL: Metric[] = [...GROUPS.flatMap((g) => g.metrics), ...ATT_METRICS, ANY];
const byId = (id: string | null) => (id ? ALL.find((m) => m.id === id) ?? null : null);
const PENDING = [
  'VAT returns due', 'Deadline near, no task created', 'Stalled work (no update 14+ days)', 'Work status: not started / in progress / waiting on client / ready for review / done',
  'Tasks and notes per client', 'Staff hours from timesheets, over / under',
];
const toneText: Record<Tone, string> = { plain: 'text-gray-900', red: 'text-red-700', amber: 'text-amber-700', green: 'text-green-700', grey: 'text-gray-600' };
const dueTone = (n: number | null, w: number) => (n === null ? 'text-gray-300' : n < 0 ? 'text-red-700 font-semibold' : n <= 7 ? 'text-red-600 font-semibold' : n <= w ? 'text-amber-700 font-semibold' : 'text-gray-700');

type SortKey = 'auto' | 'name' | 'acc' | 'cs' | 'fee' | 'flags';

export default function FirmsOverviewPage() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [firm, setFirm] = useState('all');
  const [winRaw, setWin] = useState(30);
  const win = useDeferredValue(winRaw);
  const [metric, setMetric] = useState<string | null>(null);
  const [svc, setSvc] = useState<ServiceKey | ''>('');
  const [esign, setEsign] = useState<Esign | ''>('');
  const [onlyWin, setOnlyWin] = useState(false);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ k: SortKey; desc: boolean }>({ k: 'auto', desc: false });
  const [shown, setShown] = useState(200);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const restored = useRef(false);
  const needle = useDeferredValue(q.trim().toLowerCase());

  const load = useCallback(() => {
    setErr(null); setData(null);
    fetch('/api/firms/overview', { cache: 'no-store' }).then(async (r) => {
      if (r.status === 403) throw new Error('The Firms Overview is for partners only.');
      if (r.status === 401) throw new Error('Your sign-in has expired. Please sign in again.');
      if (!r.ok) throw new Error(`The server could not build the overview (error ${r.status}).`);
      setData(await r.json());
    }).catch((e: Error) => setErr(e.message === 'Failed to fetch' ? 'No connection to the server. Check the internet and try again.' : e.message));
  }, []);
  useEffect(load, [load]);

  // The view lives in the address, so a partner can bookmark or send an exact list.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get('firm')) setFirm(p.get('firm')!);
    const w = Number(p.get('w')); if (w >= 7 && w <= 365) setWin(w);
    if (p.get('m') && byId(p.get('m'))) setMetric(p.get('m'));
    const sv = p.get('svc'); if (sv && sv in SERVICE_LABEL) setSvc(sv as ServiceKey);
    const es = p.get('es'); if (es && ['none', 'draft', 'sent', 'signed', 'expired'].includes(es)) setEsign(es as Esign);
    if (p.get('only') === '1') setOnlyWin(true);
    if (p.get('q')) setQ(p.get('q')!);
    restored.current = true;
  }, []);
  useEffect(() => {
    if (!restored.current) return;
    const p = new URLSearchParams();
    if (firm !== 'all') p.set('firm', firm);
    if (win !== 30) p.set('w', String(win));
    if (metric) p.set('m', metric);
    if (svc) p.set('svc', svc);
    if (esign) p.set('es', esign);
    if (onlyWin) p.set('only', '1');
    if (needle) p.set('q', needle);
    const s = p.toString();
    window.history.replaceState(null, '', s ? `?${s}` : window.location.pathname);
  }, [firm, win, metric, svc, esign, onlyWin, needle]);
  useEffect(() => setShown(200), [firm, win, metric, svc, esign, onlyWin, q]);

  const clients = useMemo(() => data?.clients ?? [], [data]);
  const firms = useMemo(() => {
    const present = [...new Set(clients.map((c) => c.firm))];
    const order = ['gns', 'llp', 'galaxy'];
    return [...order.filter((f) => present.includes(f)), ...present.filter((f) => !order.includes(f)).sort()];
  }, [clients]);
  // A firm in the address that has no clients would leave an empty page with no way back.
  useEffect(() => { if (data && firm !== 'all' && !firms.includes(firm)) setFirm('all'); }, [data, firm, firms]);
  // Every filter except the firm: the firm buttons count from this, so each
  // button's number is exactly what pressing it lists.
  const others = useMemo(() => clients.filter((c) => (!svc || has(c, svc)) && (!esign || c.esign === esign)
    && (!onlyWin || dueInWin(c, win) || overdue(c) || saDue(c, win)) && matches(c, needle)), [clients, svc, esign, onlyWin, win, needle]);
  // The numbers and the list share one base, so a number always equals its list.
  const base = useMemo(() => others.filter((c) => firm === 'all' || c.firm === firm), [others, firm]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of ALL) if (x.test) m.set(x.id, base.filter((c) => x.test!(c, win)).length);
    return m;
  }, [base, win]);
  const count = (id: string) => counts.get(id) ?? 0;
  const fees = useMemo(() => base.reduce((a, c) => a + (c.annualFee ?? 0), 0), [base]);
  const penaltyTotal = useMemo(() => base.reduce((a, c) => a + (penalty(c) ?? 0), 0), [base]);

  const list = useMemo(() => {
    const m = byId(metric);
    const rows = base.filter((c) => !m?.test || m.test(c, win));
    const nextDue = (c: Client) => [accDays(c), csDays(c)].filter((n): n is number => n !== null).sort((a, b) => a - b)[0] ?? 99999;
    const key = (c: Client): number | string => {
      switch (sort.k) {
        case 'name': return (c.companyName ?? '').toLowerCase();
        case 'acc': return accDays(c) ?? 99999;
        case 'cs': return csDays(c) ?? 99999;
        case 'fee': return -(c.annualFee ?? 0);
        case 'flags': return -flagsFor(c, win).length;
        default:
          if (metric === 'fee') return -(c.annualFee ?? 0);
          if (metric?.startsWith('acc_') || metric === 'penalty' || metric === 'first_acc') return accDays(c) ?? 99999;
          if (metric?.startsWith('cs_')) return csDays(c) ?? 99999;
          if (metric === 'eng_sent' || metric === 'att_esign_old') return -(ageDays(c.esignSentAt) ?? 0);
          if (metric?.startsWith('att')) return -flagsFor(c, win).length * 100000 + nextDue(c);
          return nextDue(c);
      }
    };
    const dir = sort.desc ? -1 : 1;
    return rows.map((c) => [key(c), c] as const)
      .sort((a, b) => (a[0] < b[0] ? -dir : a[0] > b[0] ? dir : (a[1].companyName ?? '').localeCompare(b[1].companyName ?? '')))
      .map(([, c]) => c);
  }, [base, metric, win, sort]);

  const open = openKey ? clients.find((c) => c.key === openKey) ?? null : null;
  const closeDrawer = useCallback(() => setOpenKey(null), []);
  const pick = (id: string | null) => {
    setMetric(id); setSort({ k: 'auto', desc: false });
    setTimeout(() => document.getElementById('fo-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const exportCsv = () => {
    const esc = (v: unknown) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // never let a cell run as a formula in Excel
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = ['Client', 'Company number', 'Firm', 'CH status', 'Accounts due', 'Accounts days', 'CS due', 'CS days', 'Engagement', 'Services', 'Annual fee', 'Issues'];
    const rows = list.map((c) => [c.companyName, c.companyNumber, firmInfo(c.firm).short, c.chStatus, c.accountsDue, accDays(c), c.confirmationDue, csDays(c),
      c.esign, c.services.map((s) => s.name).join('; '), c.annualFee, flagsFor(c, win).map((f) => f.label).join('; ')]);
    const csv = '﻿' + [head, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `firms-overview-${firm}-${byId(metric)?.id ?? 'all'}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  if (err) {
    return (
      <div className="max-w-xl mx-auto px-5 py-16">
        <div role="alert" className="rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
          <AlertTriangle className="mx-auto text-[#cc2229]" size={28} />
          <p className="mt-3 font-semibold text-gray-900">We couldn&apos;t load the Firms Overview</p>
          <p className="mt-1 text-sm text-gray-500">{err}</p>
          <button onClick={load} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#1e3a8a] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1e3a8a]">
            <RefreshCw size={14} /> Try again
          </button>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="max-w-7xl mx-auto px-5 py-6 space-y-4" aria-busy="true" aria-label="Loading the firms">
        <div className="h-8 w-64 rounded-lg bg-gray-100 animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-2xl bg-gray-100 animate-pulse" />)}</div>
        <div className="h-40 rounded-2xl bg-gray-100 animate-pulse" />
        <div className="h-72 rounded-2xl bg-gray-100 animate-pulse" />
      </div>
    );
  }

  const staleHours = data.lastSynced ? (Date.now() - Date.parse(data.lastSynced)) / 3_600_000 : Infinity;
  const winEnd = fmt(TODAY() + winRaw * DAY);
  const chips: Array<{ label: string; clear: () => void }> = [
    ...(firm !== 'all' ? [{ label: firmInfo(firm).short, clear: () => setFirm('all') }] : []),
    ...(svc ? [{ label: `Service: ${SERVICE_LABEL[svc]}`, clear: () => setSvc('') }] : []),
    ...(esign ? [{ label: `Engagement: ${esign}`, clear: () => setEsign('') }] : []),
    ...(onlyWin ? [{ label: `Deadline within ${win} days`, clear: () => setOnlyWin(false) }] : []),
    ...(needle ? [{ label: `Search: ${needle}`, clear: () => setQ('') }] : []),
  ];
  const sortBtn = (k: SortKey, label: string) => (
    <button onClick={() => setSort((s) => ({ k, desc: s.k === k ? !s.desc : false }))} className="inline-flex items-center gap-1 hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a] rounded">
      {label}<ArrowUpDown size={11} className={sort.k === k ? 'text-[#1e3a8a]' : 'text-gray-300'} />
    </button>
  );
  const ariaSort = (k: SortKey) => (sort.k === k ? (sort.desc ? 'descending' : 'ascending') : undefined);
  const anyAtt = count('att_any');

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-5 py-5 space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3 gns-reveal">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><Building2 size={22} className="text-[#cc2229]" /> Firms Overview</h1>
          <p className="text-sm text-gray-500 mt-1">Press any number to see exactly the clients behind it, then a client for everything about them.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip ok={staleHours < 36} warn={staleHours >= 36} label={data.lastSynced ? `CRM data ${new Date(data.lastSynced).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : 'CRM data: never synced'} />
          <Chip ok label="Onboarding & e-sign" />
          <Chip ok={data.sources.tasks} label="CRM tasks & notes" />
          <Chip ok={data.sources.vat} label="VAT dates" />
          <Chip ok={data.sources.hours} label="Timesheets" />
        </div>
      </header>

      {/* Firm picker */}
      <div className="flex flex-wrap gap-2 print:hidden" role="group" aria-label="Firm">
        {['all', ...firms].map((f) => {
          const info = f === 'all' ? { label: 'All firms', color: '#111827' } : firmInfo(f);
          const n = f === 'all' ? others.length : others.filter((c) => c.firm === f).length;
          return (
            <button key={f} onClick={() => setFirm(f)} aria-pressed={firm === f}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a] ${firm === f ? 'bg-[#1e3a8a] border-[#1e3a8a] text-white' : 'bg-white border-gray-200 text-gray-700 hover:border-gray-400'}`}>
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: info.color }} />{info.label}<span className="opacity-70 font-normal tabular-nums">{n.toLocaleString('en-GB')}</span>
            </button>
          );
        })}
      </div>

      {/* Look-ahead window */}
      <div className="bg-white border border-gray-200 rounded-2xl shadow-sm px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-2 print:hidden">
        <label htmlFor="fo-win" className="text-sm font-semibold text-gray-800 flex items-center gap-1.5"><Clock size={15} /> Looking ahead</label>
        <input id="fo-win" type="range" min={7} max={365} step={1} value={winRaw} onChange={(e) => setWin(Number(e.target.value))}
               aria-valuetext={`${winRaw} days, to ${winEnd}`} className="flex-1 min-w-[180px] accent-[#cc2229]" />
        <span className="text-sm tabular-nums font-bold text-gray-900 min-w-[11rem]">{winRaw} days <span className="font-normal text-gray-500">(to {winEnd})</span></span>
        <div className="flex gap-1">
          {[7, 30, 60, 90, 180, 365].map((n) => (
            <button key={n} onClick={() => setWin(n)} aria-pressed={winRaw === n}
                    className={`text-xs px-2 py-1 rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a] ${winRaw === n ? 'bg-[#1e3a8a] text-white border-[#1e3a8a]' : 'border-gray-200 text-gray-600 hover:border-gray-400'}`}>{n === 365 ? '1y' : `${n}d`}</button>
          ))}
        </div>
      </div>

      {/* Headline strip: every figure opens its list */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Headline label="Clients" value={base.length.toLocaleString('en-GB')} sub={chips.length ? 'with the filters below' : firm === 'all' ? 'all firms' : firmInfo(firm).label} onClick={() => pick(null)} />
        <Headline label="Overdue at Companies House" value={count('dl_over')} sub={penaltyTotal ? `${gbp(penaltyTotal)} accounts penalties running` : 'accounts or CS'} onClick={() => pick('dl_over')} tone="red" />
        <Headline label={`Due in the next ${win} days`} value={count('dl_win')} sub="accounts or CS" onClick={() => pick('dl_win')} tone="amber" />
        <Headline label="Needs attention" value={anyAtt} sub="clients with any issue" onClick={() => pick('att_any')} tone="red" />
        <Headline label="Agreed fees a year" value={fees ? gbp(fees) : '—'} sub={`${plural(count('fee'), 'client')} with fees on their letter`} onClick={() => pick('fee')} tone="green" />
      </div>

      {/* Anomalies first: what a partner would otherwise find too late */}
      <section id="fo-attention" className="rounded-2xl border border-red-200 bg-red-50/40 shadow-sm p-4 gns-reveal">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="text-sm font-bold text-[#cc2229] flex items-center gap-1.5"><AlertTriangle size={15} /> Needs attention</h2>
          <button onClick={() => pick('att_any')} className="text-xs text-red-800 underline-offset-2 hover:underline">{plural(anyAtt, 'client')}, open them all</button>
        </div>
        <div className="mt-3 grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {ATTENTION.map((g) => {
            const live = g.metrics.map((m) => ({ m, n: count(m.id) })).sort((a, b) => Number(!!a.m.info) - Number(!!b.m.info) || Number(b.m.tone === 'red') - Number(a.m.tone === 'red') || b.n - a.n);
            return (
              <div key={g.id} className="bg-white rounded-xl border border-red-100 p-2">
                <h3 className="px-1.5 py-1 text-xs font-bold text-gray-700 flex items-center gap-1.5"><g.Icon size={13} /> {g.title}</h3>
                <ul>{live.map(({ m, n }) => <MetricRow key={m.id} m={m} n={n} on={metric === m.id} onPick={pick} />)}</ul>
              </div>
            );
          })}
        </div>
      </section>

      {/* All the numbers, by theme */}
      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
        {GROUPS.map((g) => (
          <section key={g.id} id={`fo-${g.id}`} className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden print:break-inside-avoid">
            <h2 className="px-4 py-2.5 border-b border-gray-100 text-sm font-bold text-gray-900 flex items-center gap-1.5"><g.Icon size={15} /> {g.title}</h2>
            <ul className="p-2">{g.metrics.map((m) => <MetricRow key={m.id} m={m} n={m.test ? count(m.id) : null} on={metric === m.id} onPick={pick} />)}</ul>
          </section>
        ))}
        <section className="bg-white border border-dashed border-gray-300 rounded-2xl px-4 py-3 print:hidden">
          <h2 className="text-sm font-bold text-gray-900 flex items-center gap-1.5"><Plug size={15} /> Coming with CRM tasks</h2>
          <p className="text-xs text-gray-500 mt-1">Switches on by itself once the CRM shares its tasks and timesheets. Every figure will open its clients like the rest.</p>
          <ul className="mt-2 space-y-1">{PENDING.map((p) => <li key={p} className="text-xs text-gray-500 flex gap-1.5"><Hourglass size={12} className="mt-0.5 shrink-0" />{p}</li>)}</ul>
          <p className="text-xs text-gray-400 mt-2 flex items-center gap-1"><Users size={12} /> Staff &amp; hours: from CRM timesheets only.</p>
        </section>
      </div>

      {/* The list */}
      <section id="fo-list" className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden scroll-mt-20">
        <div className="px-4 py-3 border-b border-gray-100 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-gray-900 mr-1">
              {byId(metric)?.label ?? 'All clients'} <span className="text-gray-400 font-normal tabular-nums">({list.length.toLocaleString('en-GB')})</span>
            </h3>
            {metric && <button onClick={() => setMetric(null)} className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200 flex items-center gap-1">show all <X size={11} /></button>}
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto print:hidden">
              <select value={svc} onChange={(e) => setSvc(e.target.value as ServiceKey | '')} aria-label="Service" className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white">
                <option value="">Any service</option>
                {(Object.keys(SERVICE_LABEL) as ServiceKey[]).filter((k) => k !== 'other').map((k) => <option key={k} value={k}>{SERVICE_LABEL[k]}</option>)}
              </select>
              <select value={esign} onChange={(e) => setEsign(e.target.value as Esign | '')} aria-label="Engagement status" className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white">
                <option value="">Any engagement status</option>
                <option value="signed">Signed</option><option value="sent">E-sign sent</option><option value="draft">Draft</option><option value="expired">Expired</option><option value="none">No letter</option>
              </select>
              <label className="text-xs text-gray-700 flex items-center gap-1.5 border border-gray-200 rounded-lg px-2 py-1.5 cursor-pointer">
                <input type="checkbox" checked={onlyWin} onChange={(e) => setOnlyWin(e.target.checked)} className="accent-[#cc2229]" /> Only deadlines within {win} days
              </label>
              <div className="relative w-full sm:w-56">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Company, number, director…" aria-label="Search clients"
                       className="w-full pl-8 pr-3 py-1.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:border-gray-400" />
              </div>
              <button onClick={exportCsv} className="text-xs rounded-lg border border-gray-200 px-2 py-1.5 hover:border-[#1e3a8a] inline-flex items-center gap-1"><Download size={12} /> CSV</button>
              <button onClick={() => window.print()} className="text-xs rounded-lg border border-gray-200 px-2 py-1.5 hover:border-[#1e3a8a] inline-flex items-center gap-1"><Printer size={12} /> Print</button>
            </div>
          </div>
          {chips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {chips.map((c) => <button key={c.label} onClick={c.clear} className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-[#1e3a8a] hover:bg-blue-100 flex items-center gap-1">{c.label} <X size={11} /></button>)}
            </div>
          )}
        </div>

        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th scope="col" aria-sort={ariaSort('name')} className="text-left font-medium px-4 py-2">{sortBtn('name', 'Client')}</th>
                <th scope="col" className="text-left font-medium px-2 py-2">Firm</th>
                <th scope="col" aria-sort={ariaSort('acc')} className="text-left font-medium px-2 py-2">{sortBtn('acc', 'Accounts due')}</th>
                <th scope="col" aria-sort={ariaSort('cs')} className="text-left font-medium px-2 py-2">{sortBtn('cs', 'Conf. statement due')}</th>
                <th scope="col" className="text-left font-medium px-2 py-2">Engagement</th>
                <th scope="col" className="text-left font-medium px-2 py-2">Services</th>
                <th scope="col" aria-sort={ariaSort('fee')} className="text-right font-medium px-2 py-2">{sortBtn('fee', 'Fee / yr')}</th>
                <th scope="col" aria-sort={ariaSort('flags')} className="text-left font-medium px-2 py-2">{sortBtn('flags', 'Issues')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {list.slice(0, shown).map((c) => (
                <tr key={c.key} onClick={() => setOpenKey(c.key)} className="hover:bg-blue-50/40 cursor-pointer">
                  <td className="px-4 py-2">
                    <button onClick={(e) => { e.stopPropagation(); setOpenKey(c.key); }} className="font-medium text-gray-900 text-left flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">
                      {c.companyName ?? `CRM ${c.crmId}`}<ChevronRight size={13} className="text-gray-300" />
                    </button>
                    <p className="text-xs text-gray-500">{c.companyNumber ?? 'no company number'}{c.directorName && ` · ${c.directorName}`}{closed(c) && <span className="text-red-700"> · {c.chStatus}</span>}</p>
                  </td>
                  <td className="px-2 py-2 text-xs whitespace-nowrap"><FirmDot f={c.firm} /></td>
                  <Due d={c.accountsDue} n={accDays(c)} w={win} extra={penalty(c) ? `${gbp(penalty(c)!)} penalty` : firstAccounts(c) ? 'first accounts' : null} />
                  <Due d={c.confirmationDue} n={csDays(c)} w={win} />
                  <td className="px-2 py-2 text-xs whitespace-nowrap"><EsignText c={c} /></td>
                  <td className="px-2 py-2"><Services c={c} /></td>
                  <td className="px-2 py-2 text-xs text-right tabular-nums text-gray-700">{c.annualFee ? gbp(c.annualFee) : <span className="text-gray-300">—</span>}</td>
                  <td className="px-2 py-2"><Flags c={c} w={win} /></td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={8} className="px-4 py-8 text-center text-sm text-gray-400">No clients match. {chips.length > 0 && 'Try clearing a filter above.'}</td></tr>}
            </tbody>
          </table>
        </div>

        {/* Phone: cards */}
        <ul className="md:hidden divide-y divide-gray-100">
          {list.slice(0, shown).map((c) => (
            <li key={c.key}>
              <button onClick={() => setOpenKey(c.key)} className="w-full text-left px-4 py-3 focus-visible:outline-none focus-visible:bg-blue-50">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium text-gray-900">{c.companyName ?? `CRM ${c.crmId}`}</p>
                  <FirmDot f={c.firm} />
                </div>
                <p className="text-xs text-gray-500">{c.companyNumber ?? 'no company number'}</p>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <span className={dueTone(accDays(c), win)}>Accounts {uk(c.accountsDue)}</span>
                  <span className={dueTone(csDays(c), win)}>CS {uk(c.confirmationDue)}</span>
                  <EsignText c={c} />
                </div>
                <div className="mt-1"><Flags c={c} w={win} /></div>
              </button>
            </li>
          ))}
          {!list.length && <li className="px-4 py-8 text-center text-sm text-gray-400">No clients match.</li>}
        </ul>

        {list.length > shown && (
          <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500 print:hidden">
            <span>Showing {shown.toLocaleString('en-GB')} of {list.length.toLocaleString('en-GB')}</span>
            <div className="flex gap-2">
              <button onClick={() => setShown((s) => s + 200)} className="px-3 py-1.5 rounded-lg border border-gray-200 hover:border-gray-400">Show 200 more</button>
              <button onClick={() => setShown(list.length)} className="px-3 py-1.5 rounded-lg border border-gray-200 hover:border-gray-400">Show all</button>
            </div>
          </div>
        )}
      </section>

      {open && <ClientDrawer c={open} w={win} onClose={closeDrawer} />}
    </div>
  );
}

function MetricRow({ m, n, on, onPick }: { m: Metric; n: number | null; on: boolean; onPick: (id: string) => void }) {
  if (n === null) {
    return (
      <li className="flex items-center justify-between gap-2 px-2 py-1.5 text-xs">
        <span className="text-gray-400">{m.label}</span>
        <span className="text-xs text-gray-400 flex items-center gap-1 shrink-0"><Hourglass size={11} />{m.pending}</span>
      </li>
    );
  }
  return (
    <li>
      <button onClick={() => onPick(m.id)} disabled={n === 0} aria-pressed={on}
              className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a] ${on ? 'bg-[#1e3a8a] text-white' : 'hover:bg-gray-50 disabled:hover:bg-transparent disabled:cursor-default'}`}>
        <span className={on ? '' : n === 0 ? 'text-gray-400' : 'text-gray-700'}>{m.label}{m.info && <span className={`block text-xs ${on ? 'opacity-80' : 'text-gray-400'}`}>for information, not in the total</span>}</span>
        <span className={`font-bold text-sm tabular-nums ${on ? '' : n === 0 ? 'text-gray-300' : toneText[m.tone]}`}>{n.toLocaleString('en-GB')}</span>
      </button>
    </li>
  );
}

function Chip({ ok, warn, label }: { ok: boolean; warn?: boolean; label: string }) {
  const cls = warn ? 'border-amber-200 bg-amber-50 text-amber-800' : ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-gray-200 bg-gray-50 text-gray-500';
  return <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border ${cls}`}>{warn ? <AlertTriangle size={11} /> : ok ? <CheckCircle2 size={11} /> : <Plug size={11} />}{label}</span>;
}

function Headline({ label, value, sub, onClick, tone = 'plain' }: { label: string; value: number | string; sub: string; onClick: () => void; tone?: Tone }) {
  const zero = value === 0 || value === '—';
  return (
    <button onClick={onClick} className="text-left bg-white border border-gray-200 rounded-2xl shadow-sm px-4 py-3 hover:border-gray-400 hover:shadow-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-2xl sm:text-3xl font-bold tabular-nums ${zero ? 'text-gray-300' : toneText[tone]}`}>{typeof value === 'number' ? value.toLocaleString('en-GB') : value}</p>
      <p className="text-xs text-gray-400">{sub}</p>
    </button>
  );
}

function FirmDot({ f }: { f: string }) {
  return <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap"><span className="w-2 h-2 rounded-full" style={{ background: firmInfo(f).color }} />{firmInfo(f).short}</span>;
}

function Due({ d, n, w, extra }: { d: string | null; n: number | null; w: number; extra?: string | null }) {
  return (
    <td className={`px-2 py-2 text-xs whitespace-nowrap ${dueTone(n, w)}`}>
      {uk(d)}
      {n !== null && <span className="block text-xs font-normal text-gray-500">{left(n)}</span>}
      {d && n === null && <span className="block text-xs font-normal text-gray-400">not filing (closed)</span>}
      {extra && <span className="block text-xs font-semibold">{extra}</span>}
    </td>
  );
}

function EsignText({ c }: { c: Client }) {
  if (c.esign === 'signed') return <span className="text-green-700 font-semibold">Signed {c.esignSignedAt && <span className="font-normal text-gray-500">{uk(c.esignSignedAt)}</span>}</span>;
  if (c.esign === 'sent') { const a = ageDays(c.esignSentAt); return <span className="text-amber-700 font-semibold">Sent {a !== null && <span className="font-normal text-gray-500">{a === 0 ? 'today' : `${plural(a, 'day')} ago`}</span>}</span>; }
  if (c.esign === 'expired') return <span className="text-red-700 font-semibold">Expired</span>;
  if (c.esign === 'draft') return <span className="text-gray-600">Draft</span>;
  return <span className="text-gray-400">No letter</span>;
}

function Services({ c }: { c: Client }) {
  if (!c.services.length) return <span className="text-xs text-gray-300">not recorded</span>;
  const keys = [...new Set(c.services.flatMap((s) => s.keys ?? [s.key]))].filter((k) => k !== 'other');
  const tag = (k: ServiceKey) => (k === 'accounts' ? 'ACC' : k === 'bookkeeping' ? 'BK' : k === 'mgmt' ? 'MA' : k.toUpperCase());
  return (
    <div className="flex flex-wrap gap-1" title={c.services.map((s) => s.name).join(', ')}>
      {keys.map((k) => <span key={k} className={`text-xs px-1.5 py-0.5 rounded font-semibold ${k === 'vat' ? 'bg-blue-50 text-blue-800' : k === 'cis' ? 'bg-orange-50 text-orange-800' : k === 'paye' ? 'bg-teal-50 text-teal-800' : 'bg-gray-100 text-gray-700'}`}>{tag(k)}</span>)}
      {!keys.length && <span className="text-xs text-gray-500">other</span>}
    </div>
  );
}

function Flags({ c, w }: { c: Client; w: number }) {
  const f = flagsFor(c, w);
  if (!f.length) return <span className="text-xs text-gray-300">—</span>;
  const red = f.some((x) => x.tone === 'red');
  return (
    <span className={`text-xs font-semibold inline-flex items-center gap-1 ${red ? 'text-red-700' : 'text-amber-700'}`}>
      <AlertTriangle size={11} aria-hidden /><span className="sr-only">{red ? 'Urgent: ' : 'Check: '}</span>
      {f[0]!.label}{f.length > 1 && <span className="font-normal text-gray-500">+{f.length - 1}</span>}
    </span>
  );
}

function Row({ l, children }: { l: string; children: React.ReactNode }) {
  return <div className="flex justify-between gap-4 py-1 text-sm"><span className="text-gray-500">{l}</span><span className="text-right text-gray-900">{children}</span></div>;
}

function ClientDrawer({ c, w, onClose }: { c: Client; w: number; onClose: () => void }) {
  const panel = useRef<HTMLElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtn.current?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && panel.current) { // keep Tab inside the drawer
        const f = panel.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input,select,[tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0]!, last = f[f.length - 1]!;
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', k);
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = overflow; before?.focus?.(); };
  }, [onClose]);
  const flags = flagsFor(c, w);
  const pen = penalty(c);
  const deadlines: Array<[string, string | null, number | null, string | null]> = [
    ['Accounts', c.accountsDue, accDays(c), pen ? `${gbp(pen)} late-filing penalty` : firstAccounts(c) ? 'First accounts' : null],
    ['Confirmation statement', c.confirmationDue, csDays(c), late(csDays(c)) ? 'No fine, but strike-off risk' : null],
    ...(has(c, 'sa') ? [['Self-Assessment', nextJan31(), days(nextJan31()), '£100 penalty from 1 Feb'] as [string, string, number | null, string]] : []),
    ['VAT', c.vatDue, days(c.vatDue), null],
  ];
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="fo-drawer-title">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <aside ref={panel} className="relative w-full max-w-xl h-full bg-white shadow-xl overflow-y-auto animate-[foSlide_.2s_ease-out] motion-reduce:animate-none">
        <style>{'@keyframes foSlide{from{transform:translateX(100%)}to{transform:translateX(0)}}'}</style>
        <div className="sticky top-0 z-10 bg-white border-b border-gray-100 px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold" style={{ color: firmInfo(c.firm).color }}>{firmInfo(c.firm).label}</p>
            <h2 id="fo-drawer-title" className="text-lg font-bold text-gray-900">{c.companyName ?? `CRM ${c.crmId}`}</h2>
            <p className="text-xs text-gray-500">
              {c.companyNumber
                ? <a href={`https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(c.companyNumber)}`} target="_blank" rel="noreferrer" className="hover:underline inline-flex items-center gap-0.5">{c.companyNumber} <ExternalLink size={10} /></a>
                : 'no company number'}
              {c.chStatus && ` · ${c.chStatus}`}{c.incorporated && ` · incorporated ${uk(c.incorporated)}`}{c.crmId && ` · CRM ${c.crmId}`}
            </p>
          </div>
          <button ref={closeBtn} onClick={onClose} className="text-gray-400 hover:text-gray-700 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]" aria-label="Close"><X size={20} /></button>
        </div>

        <div className="px-5 py-4 space-y-5">
          {flags.length > 0 && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2">
              <p className="text-xs font-bold text-red-800 mb-1 flex items-center gap-1"><AlertTriangle size={12} /> Needs attention</p>
              <ul className="space-y-1">
                {flags.map((f) => (
                  <li key={f.id} className="text-xs">
                    <span className={`font-semibold ${f.tone === 'red' ? 'text-red-800' : 'text-amber-800'}`}>{f.label}</span>
                    {f.why && <span className="block text-gray-600">{f.why(c, w)}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <section>
            <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Deadlines</h3>
            <div className="grid grid-cols-2 gap-2">
              {deadlines.map(([l, d, n, note]) => (
                <div key={l} className="border border-gray-200 rounded-xl px-3 py-2">
                  <p className="text-xs text-gray-400">{l}</p>
                  <p className={`text-sm font-semibold ${dueTone(n, w)}`}>{l === 'VAT' && !d ? 'with CRM tasks' : uk(d)}</p>
                  {n !== null && <p className="text-xs text-gray-500">{left(n)}</p>}
                  {d && n === null && l !== 'VAT' && <p className="text-xs text-gray-400">Company closed: nothing to file</p>}
                  {note && <p className="text-xs font-semibold text-red-700">{note}</p>}
                </div>
              ))}
            </div>
          </section>

          <section>
            <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Engagement</h3>
            <Row l="Letter / e-sign"><EsignText c={c} /></Row>
            {c.letterCreatedAt && c.esign !== 'signed' && <Row l="Letter drafted">{uk(c.letterCreatedAt)}</Row>}
            {c.esign === 'sent' && <Row l="Reminders sent to client">{c.clientChases}</Row>}
            {c.onboardingFirm && c.onboardingFirm !== c.firm && <Row l="Firm on the letter"><span className="text-red-700">{firmInfo(c.onboardingFirm).label}</span></Row>}
            {c.directorName && <Row l="Director">{c.directorName}</Row>}
            {c.prevAccountant && <Row l="Previous accountant">{c.prevAccountant}</Row>}
            {c.clearance && <Row l="Professional clearance">{c.clearance.receivedAt ? <span className="text-green-700">received {uk(c.clearance.receivedAt)}</span> : <span className="text-amber-700">{c.clearance.status.replace(/_/g, ' ')}{c.clearance.sentAt && `, sent ${uk(c.clearance.sentAt)}`}</span>}</Row>}
            {!c.inCrm && <p className="text-xs text-amber-800 mt-1">In onboarding but not in the CRM: add them to the CRM so deadlines and tasks are tracked.</p>}
            {c.onboardingToken && <a href={`https://practiceagents.co.uk/staff/clients/${c.onboardingToken}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-[#1e3a8a] hover:underline mt-1">Open the client in onboarding <ExternalLink size={11} /></a>}
          </section>

          <section>
            <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Services &amp; fees</h3>
            {c.services.length
              ? <table className="w-full text-sm"><tbody>
                  {c.services.map((s, i) => <tr key={i} className="border-b border-gray-50"><td className="py-1">{s.name}</td><td className="py-1 text-right text-gray-500 text-xs">{s.price ? gbp(s.price) : s.chFee ? `${gbp(s.chFee)} Companies House fee` : <span className="text-amber-700">no fee</span>}{s.oneOff ? ' · one-off' : s.frequency && s.key !== 'cs' ? ` · ${s.frequency}` : ''}</td></tr>)}
                  {c.annualFee ? <tr><td className="py-1 font-semibold">A year, all services</td><td className="py-1 text-right font-semibold">{gbp(c.annualFee)}</td></tr> : null}
                </tbody></table>
              : <p className="text-xs text-gray-400">Not recorded: no engagement letter on the platform. VAT / CIS / PAYE will also come from CRM tasks.</p>}
          </section>

          {(c.docsPending > 0 || c.checklistPending.length > 0) && (
            <section>
              <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Outstanding from the client</h3>
              {c.docsPending > 0 && <Row l="ID documents outstanding">{c.docsPending}</Row>}
              {c.checklistPending.map((it, i) => <Row key={i} l={it.label}><span className="text-amber-700 text-xs">{it.status}</span></Row>)}
            </section>
          )}

          <section>
            <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1 flex items-center gap-1"><ClipboardList size={12} /> Tasks &amp; notes</h3>
            {c.tasks.length
              ? c.tasks.map((t) => (
                  <div key={t.id} className="border border-gray-200 rounded-xl px-3 py-2 mb-2">
                    <div className="flex justify-between text-sm"><span className="font-semibold">{t.title}</span><span className="text-xs text-gray-500">{t.status}</span></div>
                    <p className="text-xs text-gray-500">{t.staff ?? 'unassigned'}{t.dueDate && ` · due ${uk(t.dueDate)}`}</p>
                    {t.notes && <p className="text-xs text-gray-800 mt-1 whitespace-pre-line">{t.notes}</p>}
                  </div>
                ))
              : <p className="text-xs text-gray-500 flex items-center gap-1 border border-dashed border-gray-300 rounded-xl px-3 py-2"><FileWarning size={12} /> Tasks, notes and hours for this client appear here once the CRM shares its task sheets.</p>}
          </section>
        </div>
      </aside>
    </div>
  );
}
