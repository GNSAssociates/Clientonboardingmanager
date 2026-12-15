'use client';

/**
 * Firms Overview: the partners' view of every client, firm by firm.
 *
 * Built for a partner with five minutes: pick a firm, drag the time window,
 * and every number is a button that lists exactly the clients behind it.
 * Pressing a client opens everything known about them: deadlines, engagement
 * letter and e-sign, services, clearance, outstanding documents and (once the
 * CRM shares them) tasks, notes and hours. "Needs attention" counts the
 * anomalies a partner would otherwise find too late.
 */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Building2, CalendarClock, AlertTriangle, Search, ExternalLink, ClipboardList, Users, X,
  FileSignature, Layers, Clock, ChevronRight, Hourglass, CheckCircle2, Plug,
} from 'lucide-react';

type ServiceKey = 'accounts' | 'vat' | 'cis' | 'paye' | 'sa' | 'cs' | 'bookkeeping' | 'mgmt' | 'other';
interface Client {
  key: string; crmId: string | null; companyName: string | null; companyNumber: string | null; firm: string; inCrm: boolean;
  chStatus: string | null; incorporated: string | null; accountsDue: string | null; confirmationDue: string | null;
  onboardingToken: string | null; esign: 'none' | 'draft' | 'sent' | 'signed'; esignSentAt: string | null; esignSignedAt: string | null;
  clientChases: number; directorName: string | null;
  services: Array<{ key: ServiceKey; name: string; price: number | null; frequency: string | null }>;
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
const firmInfo = (s: string) => FIRMS[s] ?? { label: s === 'unassigned' ? 'No firm in CRM' : s, short: s, color: '#6b7280' };

const SERVICE_LABEL: Record<ServiceKey, string> = {
  accounts: 'Accounts & CT', vat: 'VAT', cis: 'CIS', paye: 'PAYE', sa: 'Self-Assessment', cs: 'Confirmation statement',
  bookkeeping: 'Bookkeeping', mgmt: 'Management accounts', other: 'Other',
};

const TODAY = () => new Date(new Date().setHours(0, 0, 0, 0)).getTime();
const days = (d: string | null) => (d ? Math.round((Date.parse(d.slice(0, 10) + 'T00:00:00') - TODAY()) / 86400000) : null);
const ago = (d: string | null) => (d ? -days(d)! : null);
const uk = (d: string | null) => (d ? new Date(d.slice(0, 10) + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const has = (c: Client, k: ServiceKey) => c.services.some((s) => s.key === k);
const active = (c: Client) => !c.chStatus || /^active$/i.test(c.chStatus);

type Tone = 'plain' | 'red' | 'amber' | 'green' | 'grey';
interface Metric { id: string; label: string; tone: Tone; test?: (c: Client, w: number) => boolean; pending?: string; hint?: string }
interface Group { id: string; title: string; Icon: typeof Building2; metrics: Metric[] }

/** Every number on the page. `w` is the look-ahead window in days from the slider. */
const GROUPS: Group[] = [
  { id: 'deadlines', title: 'Deadlines', Icon: CalendarClock, metrics: [
    { id: 'acc_over', label: 'Accounts overdue', tone: 'red', test: (c) => (days(c.accountsDue) ?? 1) < 0 },
    { id: 'acc_win', label: 'Accounts due in window', tone: 'amber', test: (c, w) => { const n = days(c.accountsDue); return n !== null && n >= 0 && n <= w; } },
    { id: 'cs_over', label: 'Confirmation statement overdue', tone: 'red', test: (c) => (days(c.confirmationDue) ?? 1) < 0 },
    { id: 'cs_win', label: 'Confirmation statement due in window', tone: 'amber', test: (c, w) => { const n = days(c.confirmationDue); return n !== null && n >= 0 && n <= w; } },
    { id: 'vat_win', label: 'VAT due in window', tone: 'amber', pending: 'VAT due dates come from CRM tasks' },
  ]},
  { id: 'engagement', title: 'Engagement & e-sign', Icon: FileSignature, metrics: [
    { id: 'eng_none', label: 'No engagement letter yet', tone: 'grey', test: (c) => c.esign === 'none' },
    { id: 'eng_draft', label: 'Letter in draft', tone: 'grey', test: (c) => c.esign === 'draft' },
    { id: 'eng_sent', label: 'E-sign sent, awaiting signature', tone: 'amber', test: (c) => c.esign === 'sent' },
    { id: 'eng_signed', label: 'Signed', tone: 'green', test: (c) => c.esign === 'signed' },
  ]},
  { id: 'services', title: 'Services we provide', Icon: Layers, metrics: [
    { id: 'svc_vat', label: 'VAT', tone: 'plain', test: (c) => has(c, 'vat') },
    { id: 'svc_cis', label: 'CIS', tone: 'plain', test: (c) => has(c, 'cis') },
    { id: 'svc_paye', label: 'PAYE & pension', tone: 'plain', test: (c) => has(c, 'paye') },
    { id: 'svc_sa', label: 'Self-Assessment', tone: 'plain', test: (c) => has(c, 'sa') },
    { id: 'svc_accounts', label: 'Accounts & CT', tone: 'plain', test: (c) => has(c, 'accounts') },
    { id: 'svc_book', label: 'Bookkeeping / management accounts', tone: 'plain', test: (c) => has(c, 'bookkeeping') || has(c, 'mgmt') },
    { id: 'svc_unknown', label: 'Services not recorded', tone: 'grey', test: (c) => !c.services.length, hint: 'No engagement letter on the platform, so we cannot tell VAT / CIS / PAYE yet.' },
  ]},
  { id: 'attention', title: 'Needs attention', Icon: AlertTriangle, metrics: [
    { id: 'att_esign_old', label: 'E-sign unsigned 7+ days', tone: 'red', test: (c) => c.esign === 'sent' && (ago(c.esignSentAt) ?? 0) >= 7 },
    { id: 'att_deadline_unsigned', label: 'Deadline in window, no signed engagement', tone: 'red',
      test: (c, w) => c.esign !== 'signed' && [c.accountsDue, c.confirmationDue].some((d) => { const n = days(d); return n !== null && n <= w; }) },
    { id: 'att_clearance', label: 'Clearance waiting 21+ days', tone: 'red', test: (c) => !!c.clearance && !c.clearance.receivedAt && (ago(c.clearance.sentAt) ?? 0) >= 21 },
    { id: 'att_docs', label: 'ID documents outstanding', tone: 'amber', test: (c) => c.docsPending > 0 },
    { id: 'att_checklist', label: 'Onboarding checklist items outstanding', tone: 'amber', test: (c) => c.checklistPending.length > 0 },
    { id: 'att_ch', label: 'Not active at Companies House', tone: 'red', test: (c) => !!c.chStatus && !active(c) },
    { id: 'att_not_in_crm', label: 'Onboarded but not in the CRM', tone: 'amber', test: (c) => !c.inCrm },
    { id: 'att_no_task', label: 'Deadline near, no task created', tone: 'red', pending: 'Needs CRM tasks' },
    { id: 'att_stalled', label: 'Stalled work (no update 14+ days)', tone: 'red', pending: 'Needs CRM tasks' },
    { id: 'att_load', label: 'Staff over / under hours', tone: 'amber', pending: 'Needs CRM timesheets' },
  ]},
  { id: 'work', title: 'Work in progress', Icon: ClipboardList, metrics: [
    { id: 'wk_none', label: 'Task not created', tone: 'red', pending: 'Needs CRM tasks' },
    { id: 'wk_notstarted', label: 'Not started', tone: 'grey', pending: 'Needs CRM tasks' },
    { id: 'wk_progress', label: 'In progress', tone: 'amber', pending: 'Needs CRM tasks' },
    { id: 'wk_client', label: 'Waiting on client', tone: 'amber', pending: 'Needs CRM tasks' },
    { id: 'wk_review', label: 'Ready for partner review', tone: 'plain', pending: 'Needs CRM tasks' },
    { id: 'wk_done', label: 'Completed', tone: 'green', pending: 'Needs CRM tasks' },
  ]},
];
const ALL_METRICS = GROUPS.flatMap((g) => g.metrics);
const metricById = (id: string) => ALL_METRICS.find((m) => m.id === id)!;
const toneText: Record<Tone, string> = { plain: 'text-gray-900', red: 'text-red-700', amber: 'text-amber-700', green: 'text-green-700', grey: 'text-gray-600' };

/** The date a list is about, so lists sort by what matters first. */
const sortDate = (id: string, c: Client) => (id.startsWith('cs_') ? c.confirmationDue : id.startsWith('acc_') ? c.accountsDue
  : id === 'eng_sent' || id === 'att_esign_old' ? c.esignSentAt : [c.accountsDue, c.confirmationDue].filter(Boolean).sort()[0] ?? null);

export default function FirmsOverviewPage() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [firm, setFirm] = useState<string>('all');
  const [win, setWin] = useState(30);
  const [metric, setMetric] = useState<string | null>(null);
  const [svc, setSvc] = useState<ServiceKey | ''>('');
  const [esign, setEsign] = useState<Client['esign'] | ''>('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Client | null>(null);

  useEffect(() => {
    fetch('/api/firms/overview').then(async (r) => {
      if (r.status === 403) throw new Error('The Firms Overview is for partners only.');
      if (r.status === 401) throw new Error('Please sign in again.');
      if (!r.ok) throw new Error('Could not load the overview.');
      setData(await r.json());
    }).catch((e) => setErr(e.message));
  }, []);

  const clients = useMemo(() => data?.clients ?? [], [data]);
  const firms = useMemo(() => {
    const present = [...new Set(clients.map((c) => c.firm))];
    const order = ['gns', 'llp', 'galaxy'];
    return [...order.filter((f) => present.includes(f)), ...present.filter((f) => !order.includes(f)).sort()];
  }, [clients]);
  const scoped = useMemo(() => clients.filter((c) => firm === 'all' || c.firm === firm), [clients, firm]);
  const count = (m: Metric) => (m.test ? scoped.filter((c) => m.test!(c, win)).length : null);

  const list = useMemo(() => {
    const m = metric ? metricById(metric) : null;
    const needle = q.trim().toLowerCase();
    const rows = scoped
      .filter((c) => !m?.test || m.test(c, win))
      .filter((c) => !svc || has(c, svc))
      .filter((c) => !esign || c.esign === esign)
      .filter((c) => !needle || (c.companyName ?? '').toLowerCase().includes(needle) || (c.companyNumber ?? '').toLowerCase().includes(needle) || (c.directorName ?? '').toLowerCase().includes(needle));
    const id = metric ?? '';
    return rows.sort((a, b) => (sortDate(id, a) ?? '9999').localeCompare(sortDate(id, b) ?? '9999') || (a.companyName ?? '').localeCompare(b.companyName ?? ''));
  }, [scoped, metric, svc, esign, q, win]);

  if (err) return <div className="max-w-3xl mx-auto px-5 py-10"><p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">{err}</p></div>;
  if (!data) return <p className="max-w-7xl mx-auto px-5 py-10 text-sm text-gray-500">Loading the firms…</p>;

  const pick = (id: string) => { setMetric(id); setTimeout(() => document.getElementById('fo-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); };
  const attention = GROUPS.find((g) => g.id === 'attention')!.metrics.filter((m) => m.test).reduce((n, m) => n + (count(m) ?? 0), 0);

  return (
    <div className="max-w-7xl mx-auto px-5 py-5 space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><Building2 size={22} className="text-[#cc2229]" /> Firms Overview</h1>
          <p className="text-sm text-gray-500 mt-1">
            Every client, every firm. Press any number to see the clients behind it, then a client to see everything about them.
            {data.lastSynced && <> CRM data as of {new Date(data.lastSynced).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.</>}
          </p>
        </div>
        <Sources s={data.sources} />
      </header>

      {/* Firm picker */}
      <div className="flex flex-wrap gap-2">
        {['all', ...firms].map((f) => {
          const info = f === 'all' ? { label: 'All firms', color: '#111827' } : firmInfo(f);
          const n = f === 'all' ? clients.length : clients.filter((c) => c.firm === f).length;
          return (
            <button key={f} onClick={() => setFirm(f)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-sm font-semibold ${firm === f ? 'bg-gray-900 border-gray-900 text-white' : 'bg-white border-gray-200 text-gray-700 hover:border-gray-400'}`}>
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: info.color }} />{info.label}<span className="opacity-60 font-normal">{n}</span>
            </button>
          );
        })}
      </div>

      {/* Look-ahead window */}
      <div className="bg-white border border-gray-200 rounded-xl px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="text-sm font-semibold text-gray-800 flex items-center gap-1.5"><Clock size={15} /> Looking ahead</span>
        <input type="range" min={7} max={365} step={1} value={win} onChange={(e) => setWin(Number(e.target.value))} className="flex-1 min-w-[200px] accent-[#cc2229]" aria-label="Look-ahead window in days" />
        <span className="text-sm tabular-nums font-bold text-gray-900 w-40">{win} days <span className="font-normal text-gray-500">(to {uk(new Date(TODAY() + win * 86400000).toISOString())})</span></span>
        <div className="flex gap-1">
          {[7, 30, 60, 90, 180].map((n) => (
            <button key={n} onClick={() => setWin(n)} className={`text-xs px-2 py-1 rounded-md border ${win === n ? 'bg-gray-900 text-white border-gray-900' : 'border-gray-200 text-gray-600 hover:border-gray-400'}`}>{n}d</button>
          ))}
        </div>
      </div>

      {/* Headline strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Headline label="Clients" n={scoped.length} onClick={() => setMetric(null)} sub={firm === 'all' ? 'all firms' : firmInfo(firm).short} />
        <Headline label="Deadlines in the next" n={count(metricById('acc_win'))! + count(metricById('cs_win'))!} sub={`${win} days (accounts + CS)`} onClick={() => pick('acc_win')} tone="amber" />
        <Headline label="Overdue at Companies House" n={count(metricById('acc_over'))! + count(metricById('cs_over'))!} sub="accounts + CS" onClick={() => pick('acc_over')} tone="red" />
        <Headline label="Needs attention" n={attention} sub="see the list below" onClick={() => document.getElementById('fo-attention')?.scrollIntoView({ behavior: 'smooth' })} tone="red" />
      </div>

      {/* All the numbers, by theme */}
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {GROUPS.map((g) => (
          <section key={g.id} id={`fo-${g.id}`} className="bg-white border border-gray-200 rounded-xl overflow-hidden">
            <h2 className="px-4 py-2.5 border-b border-gray-100 text-sm font-bold text-gray-900 flex items-center gap-1.5"><g.Icon size={15} /> {g.title}</h2>
            <ul className="p-2">
              {g.metrics.map((m) => {
                const n = count(m);
                const on = metric === m.id;
                return (
                  <li key={m.id}>
                    <button onClick={() => n !== null && pick(m.id)} disabled={n === null || n === 0} title={m.pending ?? m.hint}
                            className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs text-left ${on ? 'bg-gray-900 text-white' : 'hover:bg-gray-50 disabled:hover:bg-transparent'}`}>
                      <span className={on ? '' : n === null ? 'text-gray-400' : 'text-gray-700'}>{m.label}</span>
                      {n === null
                        ? <span className="text-[10px] text-gray-400 flex items-center gap-1 shrink-0"><Hourglass size={10} />{m.pending}</span>
                        : <span className={`font-bold text-sm tabular-nums ${on ? '' : n === 0 ? 'text-gray-300' : toneText[m.tone]}`}>{n}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <section className="bg-white border border-dashed border-gray-300 rounded-xl px-4 py-3">
          <h2 className="text-sm font-bold text-gray-900 flex items-center gap-1.5"><Users size={15} /> Staff & working hours</h2>
          <p className="text-xs text-gray-500 mt-1">Hours logged, open and overdue tasks per staff member, each clickable down to their task sheet and notes.</p>
          <p className="text-[11px] text-gray-400 mt-2 flex items-center gap-1"><Hourglass size={11} /> Appears when the CRM shares its timesheets.</p>
        </section>
      </div>

      {/* The list */}
      <section id="fo-list" className="bg-white border border-gray-200 rounded-xl overflow-hidden scroll-mt-4">
        <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-bold text-gray-900 mr-1">
            {metric ? metricById(metric).label : 'All clients'} <span className="text-gray-400 font-normal">({list.length})</span>
          </h3>
          {metric && <button onClick={() => setMetric(null)} className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200 flex items-center gap-1">clear <X size={10} /></button>}
          <select value={svc} onChange={(e) => setSvc(e.target.value as ServiceKey | '')} className="ml-auto text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white">
            <option value="">Any service</option>
            {(Object.keys(SERVICE_LABEL) as ServiceKey[]).filter((k) => k !== 'other').map((k) => <option key={k} value={k}>{SERVICE_LABEL[k]}</option>)}
          </select>
          <select value={esign} onChange={(e) => setEsign(e.target.value as Client['esign'] | '')} className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white">
            <option value="">Any engagement status</option>
            <option value="none">No letter</option><option value="draft">Draft</option><option value="sent">E-sign sent</option><option value="signed">Signed</option>
          </select>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Company, number, director…"
                   className="pl-8 pr-3 py-1.5 text-sm border border-gray-200 rounded-lg w-56 focus:outline-none focus:border-gray-400" />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="text-left font-medium px-4 py-2">Client</th>
                <th className="text-left font-medium px-2 py-2">Firm</th>
                <th className="text-left font-medium px-2 py-2">Accounts due</th>
                <th className="text-left font-medium px-2 py-2">Conf. statement due</th>
                <th className="text-left font-medium px-2 py-2">Engagement</th>
                <th className="text-left font-medium px-2 py-2">Services</th>
                <th className="text-left font-medium px-2 py-2">Flags</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {list.slice(0, 600).map((c) => (
                <tr key={c.key} onClick={() => setOpen(c)} className="hover:bg-blue-50/40 cursor-pointer">
                  <td className="px-4 py-2">
                    <p className="font-medium text-gray-900 flex items-center gap-1">{c.companyName ?? `CRM ${c.crmId}`}<ChevronRight size={13} className="text-gray-300" /></p>
                    <p className="text-xs text-gray-500">{c.companyNumber ?? 'no company number'}{c.directorName && ` · ${c.directorName}`}</p>
                  </td>
                  <td className="px-2 py-2 text-xs whitespace-nowrap"><span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: firmInfo(c.firm).color }} />{firmInfo(c.firm).short}</span></td>
                  <Due d={c.accountsDue} />
                  <Due d={c.confirmationDue} />
                  <td className="px-2 py-2 text-xs whitespace-nowrap"><Esign c={c} /></td>
                  <td className="px-2 py-2"><Services c={c} /></td>
                  <td className="px-2 py-2"><Flags c={c} w={win} /></td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={7} className="px-4 py-6 text-center text-sm text-gray-400">Nothing matches.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {open && <ClientDrawer c={open} w={win} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Sources({ s }: { s: Data['sources'] }) {
  const chip = (ok: boolean, label: string) => (
    <span className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border ${ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-gray-200 bg-gray-50 text-gray-500'}`}>
      {ok ? <CheckCircle2 size={11} /> : <Plug size={11} />}{label}
    </span>
  );
  return <div className="flex flex-wrap gap-1.5">{chip(true, 'CRM deadlines')}{chip(true, 'Onboarding & e-sign')}{chip(s.tasks, 'CRM tasks & notes')}{chip(s.vat, 'VAT dates')}{chip(s.hours, 'Timesheets')}</div>;
}

function Headline({ label, n, sub, onClick, tone = 'plain' }: { label: string; n: number; sub: string; onClick: () => void; tone?: Tone }) {
  return (
    <button onClick={onClick} className="text-left bg-white border border-gray-200 rounded-xl px-4 py-3 hover:border-gray-400">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-3xl font-bold tabular-nums ${n === 0 ? 'text-gray-300' : toneText[tone]}`}>{n}</p>
      <p className="text-[11px] text-gray-400">{sub}</p>
    </button>
  );
}

function Due({ d }: { d: string | null }) {
  const n = days(d);
  const cls = n === null ? 'text-gray-300' : n < 0 ? 'text-red-700 font-semibold' : n <= 30 ? 'text-amber-700 font-semibold' : 'text-gray-700';
  return (
    <td className={`px-2 py-2 text-xs whitespace-nowrap ${cls}`}>
      {uk(d)}{n !== null && <span className="block text-[11px] font-normal text-gray-400">{n < 0 ? `${-n} days late` : n === 0 ? 'today' : `${n} days left`}</span>}
    </td>
  );
}

function Esign({ c }: { c: Client }) {
  if (c.esign === 'signed') return <span className="text-green-700 font-semibold">Signed {c.esignSignedAt && <span className="font-normal text-gray-400">{uk(c.esignSignedAt)}</span>}</span>;
  if (c.esign === 'sent') return <span className="text-amber-700 font-semibold">Sent <span className="font-normal text-gray-400">{ago(c.esignSentAt)}d ago</span></span>;
  if (c.esign === 'draft') return <span className="text-gray-600">Draft</span>;
  return <span className="text-gray-300">None</span>;
}

function Services({ c }: { c: Client }) {
  if (!c.services.length) return <span className="text-[11px] text-gray-300">not recorded</span>;
  const keys = [...new Set(c.services.map((s) => s.key))].filter((k) => k !== 'other');
  return <div className="flex flex-wrap gap-1">{keys.map((k) => <span key={k} className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${k === 'vat' ? 'bg-blue-50 text-blue-800' : k === 'cis' ? 'bg-orange-50 text-orange-800' : k === 'paye' ? 'bg-teal-50 text-teal-800' : 'bg-gray-100 text-gray-700'}`}>{k === 'accounts' ? 'ACC' : k === 'bookkeeping' ? 'BK' : k === 'mgmt' ? 'MA' : k.toUpperCase()}</span>)}</div>;
}

function flagsFor(c: Client, w: number): Array<{ t: string; red: boolean }> {
  const out: Array<{ t: string; red: boolean }> = [];
  for (const m of GROUPS.find((g) => g.id === 'attention')!.metrics) if (m.test?.(c, w)) out.push({ t: m.label, red: m.tone === 'red' });
  return out;
}
function Flags({ c, w }: { c: Client; w: number }) {
  const f = flagsFor(c, w);
  if (!f.length) return <span className="text-[11px] text-gray-300">—</span>;
  return <span title={f.map((x) => x.t).join('\n')} className={`text-[11px] font-semibold inline-flex items-center gap-1 ${f.some((x) => x.red) ? 'text-red-700' : 'text-amber-700'}`}><AlertTriangle size={11} />{f.length} {f.length === 1 ? 'issue' : 'issues'}</span>;
}

function ClientDrawer({ c, w, onClose }: { c: Client; w: number; onClose: () => void }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const flags = flagsFor(c, w);
  const Row = ({ l, children }: { l: string; children: React.ReactNode }) => <div className="flex justify-between gap-4 py-1 text-sm"><span className="text-gray-500">{l}</span><span className="text-right text-gray-900">{children}</span></div>;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <aside className="relative w-full max-w-xl h-full bg-white shadow-xl overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-gray-100 px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold" style={{ color: firmInfo(c.firm).color }}>{firmInfo(c.firm).label}</p>
            <h2 className="text-lg font-bold text-gray-900">{c.companyName ?? `CRM ${c.crmId}`}</h2>
            <p className="text-xs text-gray-500">
              {c.companyNumber
                ? <a href={`https://find-and-update.company-information.service.gov.uk/company/${c.companyNumber}`} target="_blank" rel="noreferrer" className="hover:underline inline-flex items-center gap-0.5">{c.companyNumber} <ExternalLink size={10} /></a>
                : 'no company number'}
              {c.chStatus && ` · ${c.chStatus}`}{c.incorporated && ` · incorporated ${uk(c.incorporated)}`}{c.crmId && ` · CRM ${c.crmId}`}
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700" aria-label="Close"><X size={20} /></button>
        </div>

        <div className="px-5 py-4 space-y-5">
          {flags.length > 0 && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2">
              <p className="text-xs font-bold text-red-800 mb-1 flex items-center gap-1"><AlertTriangle size={12} /> Needs attention</p>
              <ul className="text-xs text-red-900 list-disc pl-4">{flags.map((f) => <li key={f.t}>{f.t}</li>)}</ul>
            </div>
          )}

          <section>
            <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Deadlines</h3>
            <div className="grid grid-cols-3 gap-2">
              {([['Accounts', c.accountsDue], ['Confirmation statement', c.confirmationDue], ['VAT', c.vatDue]] as Array<[string, string | null]>).map(([l, d]) => {
                const n = days(d);
                return (
                  <div key={l} className="border border-gray-200 rounded-lg px-3 py-2">
                    <p className="text-[11px] text-gray-400">{l}</p>
                    <p className={`text-sm font-semibold ${n === null ? 'text-gray-300' : n < 0 ? 'text-red-700' : n <= 30 ? 'text-amber-700' : 'text-gray-900'}`}>{l === 'VAT' && !d ? 'from CRM tasks' : uk(d)}</p>
                    {n !== null && <p className="text-[11px] text-gray-400">{n < 0 ? `${-n} days late` : `${n} days left`}</p>}
                  </div>
                );
              })}
            </div>
          </section>

          <section>
            <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Engagement</h3>
            <Row l="Letter / e-sign"><Esign c={c} /></Row>
            {c.esign === 'sent' && <Row l="Reminders sent to client">{c.clientChases}</Row>}
            {c.directorName && <Row l="Director">{c.directorName}</Row>}
            {c.prevAccountant && <Row l="Previous accountant">{c.prevAccountant}</Row>}
            {c.clearance && <Row l="Professional clearance">{c.clearance.receivedAt ? <span className="text-green-700">received {uk(c.clearance.receivedAt)}</span> : <span className="text-amber-700">{c.clearance.status}, sent {uk(c.clearance.sentAt)}</span>}</Row>}
            {!c.inCrm && <p className="text-xs text-amber-800 mt-1">This client is in onboarding but not in the CRM: add them to the CRM so deadlines and tasks are tracked.</p>}
            {c.onboardingToken && <Link href={`/staff/clients/${c.onboardingToken}`} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline mt-1">Open the client in onboarding <ChevronRight size={12} /></Link>}
          </section>

          <section>
            <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Services</h3>
            {c.services.length
              ? <table className="w-full text-sm"><tbody>{c.services.map((s, i) => <tr key={i} className="border-b border-gray-50"><td className="py-1">{s.name}</td><td className="py-1 text-right text-gray-500 text-xs">{s.price !== null ? `£${s.price.toLocaleString('en-GB')}` : ''}{s.frequency ? ` · ${s.frequency}` : ''}</td></tr>)}</tbody></table>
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
            <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Tasks & notes</h3>
            {c.tasks.length
              ? c.tasks.map((t) => (
                  <div key={t.id} className="border border-gray-200 rounded-lg px-3 py-2 mb-2">
                    <div className="flex justify-between text-sm"><span className="font-semibold">{t.title}</span><span className="text-xs text-gray-500">{t.status}</span></div>
                    <p className="text-xs text-gray-500">{t.staff ?? 'unassigned'}{t.dueDate && ` · due ${uk(t.dueDate)}`}</p>
                    {t.notes && <p className="text-xs text-gray-800 mt-1 whitespace-pre-line">{t.notes}</p>}
                  </div>
                ))
              : <p className="text-xs text-gray-400 flex items-center gap-1"><Hourglass size={11} /> Tasks, notes and hours for this client appear here once the CRM shares its task sheets.</p>}
          </section>
        </div>
      </aside>
    </div>
  );
}
