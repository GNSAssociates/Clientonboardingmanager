'use client';

/**
 * The clients behind one dashboard number, and only them: press "Due in the next
 * 30 days: 10" and these are the 10. Narrow further, sort, export or print; press
 * a client for their summary page. Search, filters and sort live in the address,
 * so Back from a client returns to the list exactly as it was left.
 */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ArrowUpDown, ChevronRight, Download, Printer, Search, X } from 'lucide-react';
import { useView } from '../../_lib/data';
import { ComingWithCrm, Crumbs, Due, EsignText, FirmDot, Flags, Gate, Page, Services, useRowNav } from '../../_lib/ui';
import {
  inView, ownerLabel,
  SERVICE_LABEL, accDays, ageDays, clientName, closed, csDays, dueInWin, dueTone, firmInfo, firstAccounts, flagsFor, gbp, go, has, labelFor,
  matches, metricById, overdue, penalty, safeDecode, uk, type Client, type Data, type Esign, type ServiceKey, type View,
} from '../../_lib/model';

type SortKey = 'auto' | 'name' | 'acc' | 'cs' | 'fee' | 'flags';
const SORTS: SortKey[] = ['auto', 'name', 'acc', 'cs', 'fee', 'flags'];
const ESIGNS: Esign[] = ['none', 'draft', 'sent', 'signed', 'expired'];

export default function MetricListPage() {
  const view = useView();
  const { metric } = useParams<{ metric: string }>();
  return <Gate kind="detail">{(data) => <ClientList data={data} view={view} id={safeDecode(metric)} />}</Gate>;
}

function ClientList({ data, view, id }: { data: Data; view: View; id: string }) {
  const m = metricById(id);
  const { firm, w: win } = view;
  const router = useRouter();
  const sp = useSearchParams();
  const row = useRowNav();

  // This page's own settings, kept in the address (replace, so Back is not cluttered).
  const setParams = (set: Record<string, string | null>) => {
    const p = new URLSearchParams(window.location.search);
    for (const [k, val] of Object.entries(set)) { if (val) p.set(k, val); else p.delete(k); }
    const s = p.toString();
    router.replace(s ? `${window.location.pathname}?${s}` : window.location.pathname, { scroll: false });
  };
  const svcRaw = sp.get('svc') ?? '';
  const svc = (svcRaw in SERVICE_LABEL ? svcRaw : '') as ServiceKey | '';
  const esRaw = sp.get('es') ?? '';
  const esign = (ESIGNS.includes(esRaw as Esign) ? esRaw : '') as Esign | '';
  const onlyWin = sp.get('only') === '1';
  const sortRaw = sp.get('sort') as SortKey | null;
  const sort = { k: sortRaw && SORTS.includes(sortRaw) ? sortRaw : 'auto' as SortKey, desc: sp.get('desc') === '1' };
  const shown = Math.max(200, Number(sp.get('show')) || 200);
  const [q, setQ] = useState(sp.get('q') ?? '');
  const needle = q.trim().toLowerCase();
  useEffect(() => {
    if ((sp.get('q') ?? '') === q) return;
    const t = setTimeout(() => setParams({ q: q || null }), 350);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  // Exactly the dashboard's count: same firm, same window, same rule.
  const behind = useMemo(() => (m?.test ? data.clients.filter((c) => inView(c, view) && m.test!(c, win)) : []), [data, view, m, win]);
  const list = useMemo(() => {
    const rows = behind.filter((c) => (!svc || has(c, svc)) && (!esign || c.esign === esign) && (!onlyWin || dueInWin(c, win) || overdue(c)) && matches(c, needle));
    const nextDue = (c: Client) => [accDays(c), csDays(c)].filter((n): n is number => n !== null).sort((a, b) => a - b)[0] ?? 99999;
    const key = (c: Client): number | string => {
      switch (sort.k) {
        case 'name': return (c.companyName ?? '').toLowerCase();
        case 'acc': return accDays(c) ?? 99999;
        case 'cs': return csDays(c) ?? 99999;
        case 'fee': return -(c.annualFee ?? 0);
        case 'flags': return -flagsFor(c, win).length;
        default:
          if (id === 'fee' || id === 'fee_pipe' || id === 'new_30') return -(c.annualFee ?? 0);
          if (id.startsWith('acc_') || id === 'pen_up' || id === 'first_acc') return accDays(c) ?? 99999;
          if (id.startsWith('cs_')) return csDays(c) ?? 99999;
          if (id === 'eng_sent' || id === 'att_esign_old') return -(ageDays(c.esignSentAt) ?? 0);
          // Issues: red first, then the most fees at stake, then the soonest deadline.
          if (id.startsWith('att')) return -(flagsFor(c, win).some((f) => f.tone === 'red') ? 1e12 : 0) - (c.annualFee ?? 0) * 1000 + Math.min(nextDue(c), 99999);
          if (id === 'all' || id.startsWith('svc_') || id.startsWith('eng_')) return (c.companyName ?? '').toLowerCase();
          return nextDue(c);
      }
    };
    const dir = sort.desc ? -1 : 1;
    return rows.map((c) => [key(c), c] as const)
      .sort((a, b) => (a[0] < b[0] ? -dir : a[0] > b[0] ? dir : (a[1].companyName ?? '').localeCompare(b[1].companyName ?? '')))
      .map(([, c]) => c);
  }, [behind, svc, esign, onlyWin, needle, sort.k, sort.desc, id, win]);

  if (!m) {
    return (
      <Page title="List not found">
        <Crumbs view={view} here="Not found" />
        <h1 className="text-xl font-bold text-gray-900">This list no longer exists</h1>
        <p className="text-sm text-gray-600">Go back to the overview and press a number.</p>
      </Page>
    );
  }
  const label = labelFor(m, win);
  if (!m.test) {
    return (
      <Page title={label}>
        <Crumbs view={view} here={label} />
        <h1 className="text-2xl font-bold text-gray-900">{label.replace(/ in the next \d+ days/, '')}</h1>
        <ComingWithCrm what="This list" />
      </Page>
    );
  }

  const here = `list:${id}`;
  const toClient = (c: Client) => go(`client:${c.key}`, view, here);
  const narrowed = list.length !== behind.length;
  const fees = list.reduce((a, c) => a + (c.annualFee ?? 0), 0);

  const exportCsv = () => {
    const esc = (v: unknown) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // never let a cell run as a formula in Excel
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = ['Client', 'Company number', 'Firm', 'CH status', 'Accounts due', 'Accounts days', 'CS due', 'CS days', 'Engagement', 'Services', 'Annual fee', 'Issues'];
    const rows = list.map((c) => [c.companyName, c.companyNumber, firmInfo(c.firm).short, c.chStatus, c.accountsDue, accDays(c), c.confirmationDue, csDays(c),
      c.esign, c.services.map((s) => s.name).join('; '), c.annualFee, flagsFor(c, win).map((f) => f.label).join('; ')]);
    const csv = '\uFEFF' + [head, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `firms-${firm}-${id}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const sortBtn = (k: SortKey, l: string) => (
    <button onClick={() => setParams({ sort: k, desc: sort.k === k && !sort.desc ? '1' : null })} aria-label={`Sort by ${l}`}
            className="inline-flex items-center gap-1 min-h-[32px] hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a] rounded">
      {l}<ArrowUpDown size={11} className={sort.k === k ? 'text-[#1e3a8a]' : 'text-gray-400'} aria-hidden />
    </button>
  );
  const ariaSort = (k: SortKey) => (sort.k === k ? (sort.desc ? 'descending' : 'ascending') : undefined);
  const ctl = 'h-11 sm:h-9 text-sm border border-gray-200 rounded-lg px-2 bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]';

  return (
    <Page title={label}>
      <Crumbs view={view} here={label} />
      <header>
        <h1 className="text-2xl font-bold text-gray-900">{label} <span className="text-gray-600 font-normal tabular-nums">({behind.length.toLocaleString('en-GB')})</span></h1>
        <p className="text-sm text-gray-600 mt-1">
          {view.owner && `${ownerLabel(view.owner)} · `}{firm === 'all' ? 'All firms' : firmInfo(firm).label}{!m.fixed && id !== 'all' && ` · looking ${win} days ahead`}{fees > 0 && ` · ${gbp(fees)} a year in fees`}. Press a client to open their summary.
        </p>
      </header>

      <section className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2 print:hidden">
          <div className="relative w-full sm:w-64">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Company, number, director…" aria-label="Search these clients" type="search"
                   className={`${ctl} w-full pl-8 pr-3`} />
          </div>
          <select value={svc} onChange={(e) => setParams({ svc: e.target.value || null })} aria-label="Service" className={ctl}>
            <option value="">Any service</option>
            {(Object.keys(SERVICE_LABEL) as ServiceKey[]).filter((k) => k !== 'other').map((k) => <option key={k} value={k}>{SERVICE_LABEL[k]}</option>)}
          </select>
          <select value={esign} onChange={(e) => setParams({ es: e.target.value || null })} aria-label="Engagement status" className={ctl}>
            <option value="">Any engagement status</option>
            <option value="signed">Signed</option><option value="sent">E-sign sent</option><option value="draft">Draft</option><option value="expired">Expired</option><option value="none">No e-signed letter</option>
          </select>
          {id !== 'dl_win' && id !== 'dl_7' && id !== 'dl_over' && (
            <label className={`${ctl} inline-flex items-center gap-1.5 cursor-pointer`}>
              <input type="checkbox" checked={onlyWin} onChange={(e) => setParams({ only: e.target.checked ? '1' : null })} className="accent-[#cc2229]" /> Only with a deadline within {win} days
            </label>
          )}
          {narrowed && (
            <button onClick={() => { setQ(''); setParams({ svc: null, es: null, q: null, only: null }); }} className="text-sm min-h-[36px] px-3 rounded-full bg-blue-50 text-[#1e3a8a] hover:bg-blue-100 inline-flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">
              Showing {list.length.toLocaleString('en-GB')} of {behind.length.toLocaleString('en-GB')}: clear <X size={12} aria-hidden />
            </button>
          )}
          <p className="sr-only" aria-live="polite">{list.length} of {behind.length} clients shown</p>
          <div className="flex gap-2 sm:ml-auto">
            <button onClick={exportCsv} className={`${ctl} inline-flex items-center gap-1 hover:border-[#1e3a8a]`}><Download size={13} aria-hidden /> CSV</button>
            <button onClick={() => window.print()} className={`${ctl} inline-flex items-center gap-1 hover:border-[#1e3a8a]`}><Printer size={13} aria-hidden /> Print</button>
          </div>
        </div>

        {/* Computer: table, the whole row opens the client */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-600">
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
                <tr key={c.key} {...row(toClient(c))}>
                  <td className="px-4 py-2">
                    <Link href={toClient(c)} prefetch={false} className="font-medium text-gray-900 text-left inline-flex items-center gap-1 rounded hover:text-[#1e3a8a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">
                      {clientName(c)}<ChevronRight size={13} className="text-gray-400" aria-hidden />
                    </Link>
                    <p className="text-xs text-gray-600">{c.companyNumber ?? 'no company number'}{c.directorName && ` · ${c.directorName}`}{closed(c) && <span className="text-red-700"> · {c.chStatus}</span>}</p>
                  </td>
                  <td className="px-2 py-2 text-xs whitespace-nowrap"><FirmDot f={c.firm} /></td>
                  <Due d={c.accountsDue} n={accDays(c)} w={win} extra={penalty(c) ? `${gbp(penalty(c)!)} penalty` : firstAccounts(c) ? 'first accounts' : null} />
                  <Due d={c.confirmationDue} n={csDays(c)} w={win} />
                  <td className="px-2 py-2 text-xs whitespace-nowrap"><EsignText c={c} /></td>
                  <td className="px-2 py-2"><Services c={c} /></td>
                  <td className="px-2 py-2 text-xs text-right tabular-nums text-gray-800">{c.annualFee ? gbp(c.annualFee) : <span className="text-gray-500">—</span>}</td>
                  <td className="px-2 py-2"><Flags c={c} w={win} /></td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={8} className="px-4 py-8 text-center text-sm text-gray-600">{behind.length ? 'No clients match your search. Clear it to see them all.' : 'No clients here right now.'}</td></tr>}
            </tbody>
          </table>
        </div>

        {/* Phone: cards */}
        <ul className="md:hidden divide-y divide-gray-100">
          {list.slice(0, shown).map((c) => (
            <li key={c.key}>
              <Link href={toClient(c)} prefetch={false} className="block px-4 py-3 focus-visible:outline-none focus-visible:bg-blue-50">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium text-gray-900">{clientName(c)}</p>
                  <FirmDot f={c.firm} />
                </div>
                <p className="text-xs text-gray-600">{c.companyNumber ?? 'no company number'}</p>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <span className={dueTone(accDays(c), win)}>Accounts {uk(c.accountsDue)}</span>
                  <span className={dueTone(csDays(c), win)}>CS {uk(c.confirmationDue)}</span>
                  <EsignText c={c} />
                </div>
                <div className="mt-1"><Flags c={c} w={win} /></div>
              </Link>
            </li>
          ))}
          {!list.length && <li className="px-4 py-8 text-center text-sm text-gray-600">No clients here.</li>}
        </ul>

        {list.length > shown && (
          <div className="px-4 py-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600 print:hidden">
            <span>Showing {shown.toLocaleString('en-GB')} of {list.length.toLocaleString('en-GB')}</span>
            <div className="flex gap-2">
              <button onClick={() => setParams({ show: String(shown + 200) })} className={`${ctl} px-3 hover:border-gray-400`}>Show 200 more</button>
              <button onClick={() => setParams({ show: String(list.length) })} className={`${ctl} px-3 hover:border-gray-400`}>Show all</button>
            </div>
          </div>
        )}
      </section>
    </Page>
  );
}
