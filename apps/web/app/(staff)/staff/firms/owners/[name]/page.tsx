'use client';

/** One portfolio owner: accounts due in the chosen window, VAT clients for the last quarter, and the work behind them. */

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { useView } from '../../_lib/data';
import { Crumbs, FirmDot, Gate, Page, Tile, WindowSlider, useRowNav, useWindow } from '../../_lib/ui';
import {
  NO_OWNER, accDays, clientName, days, dueTone, feeOf, firmInfo, gbp, go, has, inView, inWin, lastVat, left, overdue, ownerLabel, plural, recentVolume,
  safeDecode, stepPath, uk, usualMonth, type Client, type Data, type View,
} from '../../_lib/model';

export default function OwnerPage() {
  const view = useView();
  const { name } = useParams<{ name: string }>();
  return <Gate kind="detail">{(data) => <Owner data={data} view={view} owner={safeDecode(name).trim()} />}</Gate>;
}

function Owner({ data, view, owner }: { data: Data; view: View; owner: string }) {
  const here = `owner:${owner}`;
  const [win, setWin] = useWindow(view, stepPath(here));
  const v: View = { ...view, w: win, owner };
  const mine = data.clients.filter((c) => inView(c, v));
  const due = mine.filter((c) => inWin(accDays(c), win)).sort((a, b) => accDays(a)! - accDays(b)!);
  const vat = mine.filter((c) => has(c, 'vat')).sort((a, b) => (lastVat(a)?.due ?? '9').localeCompare(lastVat(b)?.due ?? '9') || clientName(a).localeCompare(clientName(b)));
  const noQuarter = vat.filter((c) => c.vatMonth === null).length;
  const list = (id: string) => go(`list:${id}`, v, here);
  const fees = mine.reduce((a, c) => a + feeOf(c), 0), withFee = mine.filter((c) => feeOf(c) > 0).length;
  const vol = mine.reduce((a, c) => a + recentVolume(c), 0);
  const label = ownerLabel(owner);
  return (
    <Page title={label}>
      <Crumbs view={v} here={label} />
      <header>
        <h1 className="text-2xl font-bold text-gray-900">{label}</h1>
        <p className="text-sm text-gray-600 mt-1">
          {view.firm === 'all' ? 'All firms' : firmInfo(view.firm).label} · {plural(mine.length, 'client')}
          {fees > 0 && ` · ${gbp(fees)} a year in fees, recorded for ${withFee}`} · {vol.toLocaleString('en-GB')} invoice and bank lines in 3 months
        </p>
        {owner === NO_OWNER && <p className="text-sm text-gray-600">Clients the CRM names no portfolio owner for.</p>}
      </header>
      <WindowSlider win={win} setWin={setWin} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile to={list('acc_win')} label={`Accounts due in the next ${win} days`} value={due.length} sub="open as a list" tone="amber" />
        <Tile to={list('dl_over')} label="Overdue at Companies House" value={mine.filter(overdue).length} sub="accounts or confirmation statement" tone="red" />
        <Tile to={list('svc_vat')} label="VAT clients" value={vat.length} sub={noQuarter ? `quarter not known for ${noQuarter}` : 'last quarter below'} />
        <Tile to={list('all')} label="Clients" value={mine.length} sub="the whole portfolio" />
      </div>
      <Work title={`Accounts due in the next ${win} days`} rows={due} to={(c) => go(`client:${c.key}`, v, here)} empty="No accounts due in this window. Move the slider to look further ahead."
            cols={[['Accounts due', (c) => <span className={dueTone(accDays(c), win)}>{uk(c.accountsDue)} <span className="font-normal text-gray-600">{left(accDays(c)!)}</span></span>]]} />
      <Work title="VAT clients, last quarter" rows={vat} to={(c) => go(`client:${c.key}`, v, here)} empty="No VAT clients recorded. VAT comes from engagement letters and, once shared, the CRM."
            cols={[
              ['Quarter ended', (c) => { const q = lastVat(c); return q ? uk(q.end) : <span className="text-amber-700">not known yet</span>; }],
              ['Return due', (c) => { const q = lastVat(c); const n = q && days(q.due); return q ? <span className={(n ?? 0) < 0 ? 'text-gray-700' : dueTone(n, win)}>{uk(q.due)} <span className="font-normal text-gray-600">{(n ?? 0) < 0 ? 'date passed' : left(n!)}</span></span> : '—'; }],
            ]} />
      <p className="text-xs text-gray-600">Usual month is the client&apos;s own past: the middle of their finished months in the invoice app. VAT returns are due one month and 7 days after the quarter ends; whether each was filed comes with CRM tasks.</p>
    </Page>
  );
}

function Work({ title, rows, cols, to, empty }: { title: string; rows: Client[]; cols: Array<[string, (c: Client) => React.ReactNode]>; to: (c: Client) => string; empty: string }) {
  const nav = useRowNav();
  return (
    <section>
      <h2 className="text-lg font-bold text-gray-900 mb-2">{title} <span className="text-gray-600 font-normal">({rows.length})</span></h2>
      <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-x-auto">
        {!rows.length ? <p className="px-4 py-6 text-center text-sm text-gray-600">{empty}</p> : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-600"><tr>
              <th scope="col" className="text-left font-medium px-4 py-2">Client</th><th scope="col" className="text-left font-medium px-2 py-2">Firm</th>
              {cols.map(([h]) => <th key={h} scope="col" className="text-left font-medium px-2 py-2">{h}</th>)}
              <th scope="col" className="text-right font-medium px-2 py-2">Fee / yr</th><th scope="col" className="text-right font-medium px-2 py-2">Paperwork, 3 months</th><th scope="col" className="text-right font-medium px-4 py-2">Usual month</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((c) => (
                <tr key={c.key} {...nav(to(c))}>
                  <td className="px-4 py-2"><Link href={to(c)} prefetch={false} className="font-medium text-gray-900 hover:text-[#1e3a8a] inline-flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">{clientName(c)}<ChevronRight size={13} className="text-gray-400" aria-hidden /></Link></td>
                  <td className="px-2 py-2"><FirmDot f={c.firm} /></td>
                  {cols.map(([h, f]) => <td key={h} className="px-2 py-2 text-xs whitespace-nowrap">{f(c)}</td>)}
                  <td className="px-2 py-2 text-right tabular-nums text-xs">{feeOf(c) ? gbp(feeOf(c)) : '—'}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-xs">{c.volume.length ? recentVolume(c).toLocaleString('en-GB') : '—'}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-xs">{usualMonth(c)?.toLocaleString('en-GB') ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
