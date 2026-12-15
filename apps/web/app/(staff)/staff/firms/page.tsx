'use client';

/**
 * Firms Overview: the partners' view of every client, firm by firm.
 *
 * Each firm card shows its clients and their Companies House deadlines. Every
 * number is a button: pressing it lists exactly the companies behind it below.
 * Data comes from the platform's copy of the GNS CRM (see /staff/crm).
 * Task status and staff workload appear here once the CRM exposes them.
 */

import { useEffect, useMemo, useState } from 'react';
import { Building2, CalendarClock, AlertTriangle, Search, ExternalLink, ClipboardList, Users, X } from 'lucide-react';

interface Company {
  crmId: string; companyName: string | null; companyNumber: string | null; firm: string;
  chStatus: string | null; accountsDue: string | null; confirmationDue: string | null; matched: boolean; gone: boolean;
}

const FIRMS: Record<string, { label: string; short: string; color: string }> = {
  gns: { label: 'GNS Associates Ltd', short: 'GNS', color: '#cc2229' },
  llp: { label: 'GNS Associates UK LLP', short: 'LLP', color: '#1e3a8a' },
  galaxy: { label: 'Galaxy Accountants', short: 'Galaxy', color: '#7c3aed' },
};
const firmInfo = (s: string) => FIRMS[s] ?? { label: s === 'unassigned' ? 'No firm in CRM' : s, short: s, color: '#6b7280' };

type Metric = 'clients' | 'acc_over' | 'acc_30' | 'acc_90' | 'cs_over' | 'cs_30' | 'not_onboarded';
const METRICS: Array<{ m: Metric; label: string; tone: 'plain' | 'red' | 'amber' | 'grey' }> = [
  { m: 'clients', label: 'Clients', tone: 'plain' },
  { m: 'acc_over', label: 'Accounts overdue', tone: 'red' },
  { m: 'acc_30', label: 'Accounts due in 30 days', tone: 'amber' },
  { m: 'acc_90', label: 'Accounts due in 31–90 days', tone: 'grey' },
  { m: 'cs_over', label: 'Confirmation statement overdue', tone: 'red' },
  { m: 'cs_30', label: 'Confirmation statement due in 30 days', tone: 'amber' },
  { m: 'not_onboarded', label: 'Not set up in onboarding', tone: 'grey' },
];
const METRIC_LABEL = Object.fromEntries(METRICS.map((x) => [x.m, x.label])) as Record<Metric, string>;

const days = (d: string | null) => (d ? Math.round((Date.parse(d + 'T00:00:00') - new Date().setHours(0, 0, 0, 0)) / 86400000) : null);
const uk = (d: string | null) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

function inMetric(c: Company, m: Metric): boolean {
  const a = days(c.accountsDue), s = days(c.confirmationDue);
  switch (m) {
    case 'clients': return true;
    case 'acc_over': return a !== null && a < 0;
    case 'acc_30': return a !== null && a >= 0 && a <= 30;
    case 'acc_90': return a !== null && a > 30 && a <= 90;
    case 'cs_over': return s !== null && s < 0;
    case 'cs_30': return s !== null && s >= 0 && s <= 30;
    case 'not_onboarded': return !c.matched;
  }
}

/** Which date a list is about, so it can be sorted and highlighted. */
const focusDate = (m: Metric) => (m === 'cs_over' || m === 'cs_30' ? 'confirmationDue' : 'accountsDue') as 'accountsDue' | 'confirmationDue';

export default function FirmsOverviewPage() {
  const [data, setData] = useState<{ companies: Company[]; lastSynced: string | null } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pick, setPick] = useState<{ firm: string; m: Metric } | null>(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    fetch('/api/firms/overview').then(async (r) => {
      if (r.status === 403) throw new Error('The Firms Overview is for partners only.');
      if (r.status === 401) throw new Error('Please sign in again.');
      if (!r.ok) throw new Error('Could not load the overview.');
      setData(await r.json());
    }).catch((e) => setErr(e.message));
  }, []);

  const live = useMemo(() => (data?.companies ?? []).filter((c) => !c.gone), [data]);
  const firms = useMemo(() => {
    const present = [...new Set(live.map((c) => c.firm))];
    const order = ['gns', 'llp', 'galaxy'];
    return [...order.filter((f) => present.includes(f)), ...present.filter((f) => !order.includes(f)).sort()];
  }, [live]);

  const count = (firm: string, m: Metric) => live.filter((c) => (firm === 'all' || c.firm === firm) && inMetric(c, m)).length;

  const list = useMemo(() => {
    if (!pick) return [];
    const key = focusDate(pick.m);
    const needle = q.trim().toLowerCase();
    return live
      .filter((c) => (pick.firm === 'all' || c.firm === pick.firm) && inMetric(c, pick.m))
      .filter((c) => !needle || (c.companyName ?? '').toLowerCase().includes(needle) || (c.companyNumber ?? '').includes(needle))
      .sort((x, y) => pick.m === 'clients' || pick.m === 'not_onboarded'
        ? (x.companyName ?? '').localeCompare(y.companyName ?? '')
        : (x[key] ?? '9999').localeCompare(y[key] ?? '9999'));
  }, [pick, q, live]);

  if (err) return <div className="max-w-3xl mx-auto px-5 py-10"><p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">{err}</p></div>;
  if (!data) return <p className="max-w-7xl mx-auto px-5 py-10 text-sm text-gray-500">Loading the firms…</p>;

  const open = (firm: string, m: Metric) => { setPick({ firm, m }); setQ(''); setTimeout(() => document.getElementById('fo-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); };

  return (
    <div className="max-w-7xl mx-auto px-5 py-5 space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><Building2 size={22} className="text-[#cc2229]" /> Firms Overview</h1>
        <p className="text-sm text-gray-500 mt-1">
          Every client by firm, from the GNS CRM. Press any number to see the companies behind it.
          {data.lastSynced && <> CRM data as of {new Date(data.lastSynced).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.</>}
        </p>
      </header>

      {!live.length && <p className="text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-3">No CRM companies here yet. They arrive with the CRM sync.</p>}

      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
        {['all', ...firms].map((f) => {
          const info = f === 'all' ? { label: 'All firms', short: 'All', color: '#111827' } : firmInfo(f);
          return (
            <section key={f} className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: info.color }} />
                <h2 className="text-sm font-bold text-gray-900">{info.label}</h2>
              </div>
              <button onClick={() => open(f, 'clients')} className="w-full text-left px-4 pt-3 pb-2 hover:bg-gray-50">
                <span className="text-3xl font-bold text-gray-900">{count(f, 'clients')}</span>
                <span className="text-sm text-gray-500 ml-1.5">clients</span>
              </button>
              <ul className="px-2 pb-2">
                {METRICS.filter((x) => x.m !== 'clients').map(({ m, label, tone }) => {
                  const n = count(f, m);
                  const color = n === 0 ? 'text-gray-300' : tone === 'red' ? 'text-red-700' : tone === 'amber' ? 'text-amber-700' : 'text-gray-700';
                  const active = pick?.firm === f && pick.m === m;
                  return (
                    <li key={m}>
                      <button onClick={() => open(f, m)} disabled={n === 0}
                              className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs ${active ? 'bg-gray-900 text-white' : 'hover:bg-gray-50 disabled:hover:bg-transparent'}`}>
                        <span className={active ? '' : 'text-gray-600'}>{label}</span>
                        <span className={`font-bold text-sm tabular-nums ${active ? '' : color}`}>{n}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {[{ Icon: ClipboardList, t: 'Task status', d: 'Not started, in progress, waiting on client, done and overdue, per firm, with notes.' },
          { Icon: Users, t: 'Staff workload', d: 'Open tasks and hours logged per staff member, down to their task sheet.' }].map(({ Icon, t, d }) => (
          <div key={t} className="border border-dashed border-gray-300 rounded-xl px-4 py-3 bg-gray-50/50">
            <p className="text-sm font-semibold text-gray-700 flex items-center gap-1.5"><Icon size={15} /> {t} <span className="text-[11px] font-normal text-gray-400">· coming soon</span></p>
            <p className="text-xs text-gray-500 mt-0.5">{d} Appears here once the CRM shares its task-sheet data.</p>
          </div>
        ))}
      </div>

      {pick && (
        <section id="fo-list" className="bg-white border border-gray-200 rounded-xl overflow-hidden scroll-mt-4">
          <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
              {pick.m.includes('over') ? <AlertTriangle size={15} className="text-red-600" /> : <CalendarClock size={15} className="text-gray-500" />}
              {pick.firm === 'all' ? 'All firms' : firmInfo(pick.firm).label} · {METRIC_LABEL[pick.m]} <span className="text-gray-400 font-normal">({list.length})</span>
            </h3>
            <div className="relative ml-auto">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Company or number…"
                     className="pl-8 pr-3 py-1.5 text-sm border border-gray-200 rounded-lg w-56 focus:outline-none focus:border-gray-400" />
            </div>
            <button onClick={() => setPick(null)} className="text-gray-400 hover:text-gray-700" aria-label="Close list"><X size={18} /></button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500">
                <tr>
                  <th className="text-left font-medium px-4 py-2">Company</th>
                  {pick.firm === 'all' && <th className="text-left font-medium px-2 py-2">Firm</th>}
                  <th className="text-left font-medium px-2 py-2">Accounts due</th>
                  <th className="text-left font-medium px-2 py-2">Confirmation statement due</th>
                  <th className="text-left font-medium px-2 py-2">Onboarding</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {list.map((c) => (
                  <tr key={c.crmId} className="hover:bg-gray-50">
                    <td className="px-4 py-2">
                      <p className="font-medium text-gray-900">{c.companyName ?? `CRM ${c.crmId}`}</p>
                      <p className="text-xs text-gray-500">
                        {c.companyNumber
                          ? <a href={`https://find-and-update.company-information.service.gov.uk/company/${c.companyNumber}`} target="_blank" rel="noreferrer" className="hover:underline inline-flex items-center gap-0.5">{c.companyNumber} <ExternalLink size={10} /></a>
                          : 'no company number'}
                        {c.chStatus && ` · ${c.chStatus}`}
                      </p>
                    </td>
                    {pick.firm === 'all' && <td className="px-2 py-2 text-xs"><span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: firmInfo(c.firm).color }} />{firmInfo(c.firm).short}</span></td>}
                    <DueCell d={c.accountsDue} />
                    <DueCell d={c.confirmationDue} />
                    <td className="px-2 py-2 text-xs">{c.matched ? <span className="text-green-700 font-semibold">Set up</span> : <span className="text-gray-400">Not yet</span>}</td>
                  </tr>
                ))}
                {!list.length && <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-gray-400">Nothing matches.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function DueCell({ d }: { d: string | null }) {
  const n = days(d);
  const cls = n === null ? 'text-gray-300' : n < 0 ? 'text-red-700 font-semibold' : n <= 30 ? 'text-amber-700 font-semibold' : 'text-gray-700';
  return (
    <td className={`px-2 py-2 text-xs whitespace-nowrap ${cls}`}>
      {uk(d)}{n !== null && <span className="text-[11px] font-normal text-gray-400 ml-1">{n < 0 ? `${-n}d late` : n === 0 ? 'today' : `in ${n}d`}</span>}
    </td>
  );
}
