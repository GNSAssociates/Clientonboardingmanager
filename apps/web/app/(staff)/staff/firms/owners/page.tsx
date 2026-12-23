'use client';

/** The book split by portfolio owner: one row per person, each opening their own page. */

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { useView } from '../_lib/data';
import { Crumbs, Gate, Page, WindowSlider, useRowNav, useWindow } from '../_lib/ui';
import { NO_OWNER, accDays, feeOf, firmInfo, gbp, go, has, inWin, overdue, ownerKey, ownerLabel, plural, recentVolume, type Client, type Data, type View } from '../_lib/model';

export default function OwnersPage() {
  const view = useView();
  return <Gate kind="detail">{(data) => <Owners data={data} view={view} />}</Gate>;
}

function Owners({ data, view }: { data: Data; view: View }) {
  const row = useRowNav();
  const [win, setWin] = useWindow(view, '/staff/firms/owners');
  const v = { ...view, w: win };
  const by = new Map<string, Client[]>();
  for (const c of data.clients) if (view.firm === 'all' || c.firm === view.firm) (by.get(ownerKey(c)) ?? by.set(ownerKey(c), []).get(ownerKey(c))!).push(c);
  const all = [...by.values()].flat().reduce((a, c) => a + recentVolume(c), 0);
  const rows = [...by].map(([o, cs]) => ({
    o, clients: cs.length, due: cs.filter((c) => inWin(accDays(c), win)).length, over: cs.filter(overdue).length, vat: cs.filter((c) => has(c, 'vat')).length,
    fee: cs.reduce((a, c) => a + feeOf(c), 0), vol: cs.reduce((a, c) => a + recentVolume(c), 0),
  })).sort((a, b) => Number(a.o === NO_OWNER) - Number(b.o === NO_OWNER) || b.vol - a.vol || a.o.localeCompare(b.o));
  const to = (o: string) => go(`owner:${o}`, v, 'owners');
  const num = 'px-2 py-2 text-right tabular-nums';
  return (
    <Page title="Portfolio owners">
      <Crumbs view={v} here="Portfolio owners" />
      <header>
        <h1 className="text-2xl font-bold text-gray-900">Portfolio owners</h1>
        <p className="text-sm text-gray-600 mt-1">{view.firm === 'all' ? 'All firms' : firmInfo(view.firm).label}. Press an owner to open their VAT clients and accounts due.</p>
      </header>
      {!data.sources.owners && (
        <p role="note" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          The CRM does not share who owns each client yet, so everyone sits under &ldquo;No owner yet&rdquo;. The names appear here after the first nightly refresh that includes them.
        </p>
      )}
      <WindowSlider win={win} setWin={setWin} />
      <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-xs text-gray-600"><tr>
            <th scope="col" className="text-left font-medium px-4 py-2">Owner</th>
            {['Clients', `Accounts due in ${win} days`, 'Overdue', 'VAT clients', 'Fees recorded a year', 'Paperwork, 3 months', 'Share of paperwork'].map((h) => <th key={h} scope="col" className="text-right font-medium px-2 py-2">{h}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((r) => (
              <tr key={r.o} {...row(to(r.o))}>
                <td className="px-4 py-2"><Link href={to(r.o)} prefetch={false} className="font-medium text-[#1e3a8a] hover:underline inline-flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">{ownerLabel(r.o)}<ChevronRight size={13} className="text-gray-400" aria-hidden /></Link></td>
                <td className={num}>{r.clients.toLocaleString('en-GB')}</td>
                <td className={num}>{r.due}</td>
                <td className={`${num} ${r.over ? 'text-red-700 font-semibold' : ''}`}>{r.over}</td>
                <td className={num}>{r.vat}</td>
                <td className={num}>{r.fee ? gbp(r.fee) : '—'}</td>
                <td className={num}>{r.vol.toLocaleString('en-GB')}</td>
                <td className={num}>{all ? `${Math.round((r.vol / all) * 100)}%` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-600">Paperwork is invoice and bank lines read in the invoice app this month and the two before it, for {plural([...by.values()].flat().filter((c) => c.volume.length).length, 'client')} matched by name. Hours are added once the CRM shares timesheets.</p>
    </Page>
  );
}
