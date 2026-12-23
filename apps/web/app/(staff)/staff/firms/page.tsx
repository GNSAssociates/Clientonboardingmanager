'use client';

/**
 * Firms Overview: the dashboard. Numbers only, no client tables.
 *
 * Built for a partner with five minutes, top to bottom: what to act on today,
 * what is coming up, the money, and how each firm compares. Every number opens
 * its own page listing exactly the clients behind it (the number and the list
 * use the same rule, so they always agree); a client opens their summary page,
 * a task its own page. Staff and tasks work the same way: Staff → person → task.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Building2, CalendarClock, ChevronRight, Clock, ClipboardList, Hourglass, PoundSterling, RefreshCw, Users } from 'lucide-react';
import { useFirmsData, useView } from './_lib/data';
import { Chip, Gate, Page } from './_lib/ui';
import {
  ALL, ANY, ATTENTION, DAY, GROUPS, PENDING, TODAY, URGENT, allTasks, days, firmInfo, fmt, gbp, href, isOpen, labelFor, metricById, nextJan31,
  penalty, plural, saSeason, staffFrom, taskLate, toneText, type Client, type Data, type Metric, type Tone, type View,
} from './_lib/model';

export default function FirmsOverviewPage() {
  const view = useView();
  return <Gate>{(data) => <Dashboard data={data} view={view} />}</Gate>;
}

function Dashboard({ data, view }: { data: Data; view: View }) {
  const router = useRouter();
  const { load, refreshing } = useFirmsData();
  const { firm } = view;
  // The slider moves at once; the address (and so every link) follows a moment later.
  // `pushed` remembers what we wrote, so our own update never snaps the slider back mid-drag.
  const [win, setWin] = useState(view.w);
  const pushed = useRef(view.w);
  useEffect(() => { if (view.w !== pushed.current) { pushed.current = view.w; setWin(view.w); } }, [view.w]);
  useEffect(() => {
    if (win === pushed.current) return;
    const t = setTimeout(() => { pushed.current = win; router.replace(href('/staff/firms', { ...view, w: win }), { scroll: false }); }, 300);
    return () => clearTimeout(t);
  }, [win, view, router]);
  const v: View = { ...view, w: win, from: [] };

  const clients = data.clients;
  const firms = useMemo(() => {
    const present = [...new Set(clients.map((c) => c.firm))];
    const order = ['gns', 'llp', 'galaxy'];
    return [...order.filter((f) => present.includes(f)), ...present.filter((f) => !order.includes(f)).sort()];
  }, [clients]);
  // A firm in the address with no clients would leave an empty page.
  useEffect(() => { if (firm !== 'all' && !firms.includes(firm)) router.replace(href('/staff/firms', { ...v, firm: 'all' })); }, [firm, firms]); // eslint-disable-line react-hooks/exhaustive-deps

  const base = useMemo(() => clients.filter((c) => firm === 'all' || c.firm === firm), [clients, firm]);
  const countIn = (cs: Client[], id: string) => { const m = metricById(id); return m?.test ? cs.filter((c) => m.test!(c, win)).length : 0; };
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of ALL) if (x.test) m.set(x.id, base.filter((c) => x.test!(c, win)).length);
    return m;
  }, [base, win]);
  const count = (id: string) => counts.get(id) ?? 0;
  const sumFee = (id: string) => { const m = metricById(id)!; return base.filter((c) => m.test!(c, win)).reduce((a, c) => a + (c.annualFee ?? 0), 0); };
  const penaltyTotal = base.reduce((a, c) => a + (penalty(c) ?? 0), 0);
  const tasks = allTasks(base).filter(isOpen);
  const staff = staffFrom(allTasks(base));
  const saLeft = days(nextJan31()) ?? 0;

  const staleHours = data.lastSynced ? (Date.now() - Date.parse(data.lastSynced)) / 3_600_000 : Infinity;
  const winEnd = fmt(TODAY() + win * DAY);
  const list = (id: string, f = firm) => href(`/staff/firms/list/${id}`, { ...v, firm: f }, []);
  const t = (id: string) => labelFor(metricById(id)!, win);

  return (
    <Page title={firm === 'all' ? 'Overview' : `Overview · ${firmInfo(firm).short}`}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><Building2 size={22} className="text-[#cc2229]" aria-hidden /> Firms Overview</h1>
          <p className="text-sm text-gray-600 mt-1">Press any number to open the clients behind it. Press a client for their summary and tasks.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip ok={staleHours < 36} warn={staleHours >= 36} label={data.lastSynced ? `CRM data ${new Date(data.lastSynced).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : 'CRM data: never synced'} />
          <Chip ok={data.sources.tasks} label="CRM tasks & notes" />
          <Chip ok={data.sources.vat} label="VAT dates" />
          <Chip ok={data.sources.hours} label="Timesheets" />
          <button onClick={load} disabled={refreshing} className="inline-flex items-center gap-1 text-xs px-2.5 h-8 rounded-full border border-gray-200 bg-white text-gray-700 hover:border-gray-400 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">
            <RefreshCw size={12} className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden /> {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>
      {staleHours >= 36 && (
        <p role="note" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          The CRM copy is {Number.isFinite(staleHours) ? `${Math.round(staleHours)} hours old` : 'not synced yet'}: clients who have filed since may still show as due or overdue.
        </p>
      )}

      {/* Firm picker: a link each, so the view can be bookmarked or sent */}
      <div className="flex flex-wrap gap-2 print:hidden" role="group" aria-label="Firm">
        {['all', ...firms].map((f) => {
          const info = f === 'all' ? { label: 'All firms', color: '#111827' } : firmInfo(f);
          const n = f === 'all' ? clients.length : clients.filter((c) => c.firm === f).length;
          const on = firm === f;
          return (
            <Link key={f} href={href('/staff/firms', { ...v, firm: f })} replace scroll={false} aria-current={on ? 'page' : undefined}
                  className={`flex items-center gap-2 px-3 min-h-[44px] rounded-xl border text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a] ${on ? 'bg-[#1e3a8a] border-[#1e3a8a] text-white' : 'bg-white border-gray-200 text-gray-800 hover:border-gray-400'}`}>
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: info.color }} aria-hidden />{info.label}<span className={`font-normal tabular-nums ${on ? 'text-white/90' : 'text-gray-600'}`}>{n.toLocaleString('en-GB')}</span>
            </Link>
          );
        })}
      </div>

      {/* Look-ahead window */}
      <div className="bg-white border border-gray-200 rounded-2xl shadow-sm px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-2 print:hidden">
        <label htmlFor="fo-win" className="text-sm font-semibold text-gray-800 flex items-center gap-1.5"><Clock size={15} aria-hidden /> Looking ahead</label>
        <input id="fo-win" type="range" min={7} max={365} step={1} value={win} onChange={(e) => setWin(Number(e.target.value))}
               aria-valuetext={`${win} days, to ${winEnd}`} className="flex-1 min-w-[180px] accent-[#cc2229]" />
        <span className="text-sm tabular-nums font-bold text-gray-900 min-w-[11rem]">{win} days <span className="font-normal text-gray-600">(to {winEnd})</span></span>
        <div className="flex flex-wrap gap-1">
          {[7, 30, 60, 90, 180, 365].map((n) => (
            <button key={n} onClick={() => setWin(n)} aria-pressed={win === n}
                    className={`text-sm min-h-[44px] min-w-[44px] px-2 rounded-lg border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a] ${win === n ? 'bg-[#1e3a8a] text-white border-[#1e3a8a]' : 'border-gray-200 text-gray-700 hover:border-gray-400'}`}>{n === 365 ? '1y' : `${n}d`}</button>
          ))}
        </div>
      </div>

      {/* 1. Act today */}
      <Band title="Act today" Icon={AlertTriangle} tone="text-[#cc2229]">
        <Tile to={list('dl_over')} label="Overdue at Companies House" value={count('dl_over')} sub={penaltyTotal ? `at least ${gbp(penaltyTotal)} est. accounts penalties` : 'accounts or confirmation statement'} tone="red" />
        <Tile to={list('dl_7')} label="Due in the next 7 days" value={count('dl_7')} sub="accounts or confirmation statement" tone="red" />
        <Tile to={list(URGENT.id)} label="Urgent issues" value={count(URGENT.id)} sub={`clients with a red flag · ${plural(count(ANY.id), 'client')} with any issue`} tone="red" />
        <Tile to={list('att_cant_start')} label="Can't start yet" value={count('att_cant_start')} sub="deadline near, ID or clearance missing" tone="red" />
      </Band>

      {/* 2. Coming up */}
      <Band title="Coming up" Icon={CalendarClock} tone="text-amber-800">
        <Tile to={list('dl_win')} label={`Due in the next ${win} days`} value={count('dl_win')} sub="accounts or confirmation statement" tone="amber" />
        <Tile to={list('ct_win')} label={`Corporation Tax in the next ${win} days`} value={count('ct_win')} sub="payment or CT600, estimated from accounts date" tone="amber" />
        {saSeason()
          ? <Tile to={list('sa_win')} label="Self-Assessment 31 January" value={count('sa_win')} sub={`${plural(saLeft, 'day')} to go · SA clients on letters`} tone="amber" />
          : <Tile to={list('first_acc')} label="First accounts due or overdue" value={count('first_acc')} sub="21 months from incorporation" tone="amber" />}
        <Tile to={list('eng_sent')} label="Awaiting e-signature" value={count('eng_sent')} sub={`${plural(count('att_dl_unsigned'), 'client')} with a deadline and no signed letter`} tone="amber" />
      </Band>

      {/* 3. Money */}
      <Band title="Fees" Icon={PoundSterling} tone="text-green-800">
        <Tile to={list('fee')} label="Recurring fees, signed letters" value={sumFee('fee') ? gbp(sumFee('fee')) : '—'} sub={`${plural(count('fee'), 'client')} · a year`} tone="green" />
        <Tile to={list('fee_pipe')} label="Fees awaiting signature" value={sumFee('fee_pipe') ? gbp(sumFee('fee_pipe')) : '—'} sub={`${plural(count('fee_pipe'), 'client')} · letter sent or in draft`} tone="amber" />
        <Tile to={list('new_30')} label="Signed in the last 30 days" value={count('new_30')} sub={sumFee('new_30') ? `${gbp(sumFee('new_30'))} a year of new business` : 'new business'} tone="green" />
        <Tile to={list('all')} label="Clients" value={base.length} sub={firm === 'all' ? 'all firms' : firmInfo(firm).label} />
      </Band>

      {/* 4. Firm by firm */}
      {firm === 'all' && firms.length > 1 && (
        <section className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
          <h2 className="px-4 py-2.5 border-b border-gray-100 text-sm font-bold text-gray-900 flex items-center gap-1.5"><Building2 size={15} aria-hidden /> Firm by firm</h2>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Firm by firm comparison">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-600"><tr>
                <th scope="col" className="text-left font-medium px-4 py-2">Firm</th>
                {[['all', 'Clients'], ['dl_over', 'Overdue at CH'], ['dl_win', `Due in ${win} days`], [URGENT.id, 'Urgent'], ['att_dl_unsigned', 'Deadline, letter not signed'], ['att_firm', 'Letter under another firm']].map(([, l]) => <th key={l} scope="col" className="text-right font-medium px-2 py-2">{l}</th>)}
                <th scope="col" className="text-right font-medium px-4 py-2">Signed fees a year</th>
              </tr></thead>
              <tbody className="divide-y divide-gray-100">
                {firms.map((f) => {
                  const cs = clients.filter((c) => c.firm === f);
                  const fee = cs.filter((c) => metricById('fee')!.test!(c, win)).reduce((a, c) => a + (c.annualFee ?? 0), 0);
                  return (
                    <tr key={f}>
                      <th scope="row" className="text-left px-4 py-2 font-semibold text-gray-900"><span className="inline-flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: firmInfo(f).color }} aria-hidden />{firmInfo(f).label}</span></th>
                      {['all', 'dl_over', 'dl_win', URGENT.id, 'att_dl_unsigned', 'att_firm'].map((id) => {
                        const n = id === 'all' ? cs.length : countIn(cs, id);
                        const red = id !== 'all' && id !== 'dl_win' && n > 0;
                        return (
                          <td key={id} className="text-right px-2 py-1">
                            {n ? <Link href={list(id, f)} className={`inline-flex items-center justify-end min-h-[40px] min-w-[40px] px-2 rounded-lg tabular-nums font-semibold hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a] ${red ? 'text-red-700' : 'text-gray-900'}`}>{n.toLocaleString('en-GB')}</Link>
                               : <span className="px-2 text-gray-500 tabular-nums">0</span>}
                          </td>
                        );
                      })}
                      <td className="text-right px-4 py-2 tabular-nums">{fee ? <Link href={list('fee', f)} className="hover:underline">{gbp(fee)}</Link> : <span className="text-gray-500">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 5. People and work */}
      <Band title="Work and staff" Icon={Users} tone="text-[#1e3a8a]">
        <Tile to={href('/staff/firms/tasks', v)} label="Open tasks" value={data.sources.tasks ? tasks.length : '—'}
              sub={data.sources.tasks ? `${plural(tasks.filter(taskLate).length, 'task')} past due` : 'coming with CRM tasks'} Icon={ClipboardList} />
        <Tile to={href('/staff/firms/staff', v)} label="Staff working" value={data.sources.tasks ? staff.length : '—'}
              sub={data.sources.tasks ? `${plural(staff.reduce((a, s) => a + s.late, 0), 'task')} past due across them` : 'coming with CRM tasks'} Icon={Users} />
      </Band>

      {/* Every issue, in a fixed order so the page reads the same each morning */}
      <section className="rounded-2xl border border-red-200 bg-red-50/40 shadow-sm p-4">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="text-sm font-bold text-[#cc2229] flex items-center gap-1.5"><AlertTriangle size={15} aria-hidden /> Needs attention</h2>
          <Link href={list(ANY.id)} className="text-xs text-red-800 underline-offset-2 hover:underline">{plural(count(ANY.id), 'client')}, open them all</Link>
        </div>
        <div className="mt-3 grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {ATTENTION.map((g) => (
            <div key={g.id} className="bg-white rounded-xl border border-red-100 p-2">
              <h3 className="px-1.5 py-1 text-xs font-bold text-gray-800 flex items-center gap-1.5"><g.Icon size={13} aria-hidden /> {g.title}</h3>
              <ul>{g.metrics.map((m) => <MetricRow key={m.id} m={m} w={win} n={count(m.id)} to={list(m.id)} />)}</ul>
            </div>
          ))}
        </div>
      </section>

      {/* All the numbers, by theme */}
      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
        {GROUPS.map((g) => (
          <section key={g.id} className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
            <h2 className="px-4 py-2.5 border-b border-gray-100 text-sm font-bold text-gray-900 flex items-center gap-1.5"><g.Icon size={15} aria-hidden /> {g.title}</h2>
            <ul className="p-2">{g.metrics.map((m) => <MetricRow key={m.id} m={m} w={win} n={m.test ? count(m.id) : null} to={list(m.id)} />)}</ul>
          </section>
        ))}
        {!data.sources.tasks && (
          <section className="bg-white border border-dashed border-gray-300 rounded-2xl px-4 py-3">
            <h2 className="text-sm font-bold text-gray-900 flex items-center gap-1.5"><Hourglass size={15} aria-hidden /> Coming with CRM tasks</h2>
            <p className="text-xs text-gray-600 mt-1">Switches on by itself once the CRM shares its tasks and timesheets. Each will open its own list like the rest.</p>
            <ul className="mt-2 space-y-1">{PENDING.map((p) => <li key={p} className="text-xs text-gray-600 flex gap-1.5"><Hourglass size={12} className="mt-0.5 shrink-0" aria-hidden />{p}</li>)}</ul>
          </section>
        )}
      </div>
    </Page>
  );
}

function Band({ title, Icon, tone, children }: { title: string; Icon: typeof Users; tone: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className={`text-xs font-bold uppercase tracking-wider mb-2 flex items-center gap-1.5 ${tone}`}><Icon size={13} aria-hidden /> {title}</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{children}</div>
    </section>
  );
}

function Tile({ to, label, value, sub, tone = 'plain', Icon }: { to: string; label: string; value: number | string; sub: string; tone?: Tone; Icon?: typeof Users }) {
  const zero = value === 0 || value === '—';
  return (
    <Link href={to} className="group text-left bg-white border border-gray-200 rounded-2xl shadow-sm px-4 py-3 hover:border-[#1e3a8a] hover:shadow-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">
      <p className="text-xs font-medium text-gray-700 flex items-center gap-1">{Icon && <Icon size={12} aria-hidden />}{label}</p>
      <p className={`text-2xl sm:text-3xl font-bold tabular-nums ${zero ? 'text-gray-500' : toneText[tone]}`}>{typeof value === 'number' ? value.toLocaleString('en-GB') : value}</p>
      <p className="text-xs text-gray-600 flex items-center justify-between gap-2">{sub}<ChevronRight size={13} className="text-gray-400 group-hover:text-[#1e3a8a] shrink-0" aria-hidden /></p>
    </Link>
  );
}

function MetricRow({ m, n, w, to }: { m: Metric; n: number | null; w: number; to: string }) {
  if (n === null) {
    return (
      <li className="flex items-center justify-between gap-2 px-2 py-2 text-xs">
        <span className="text-gray-600">{m.label.replace(/ in window/, '')}</span>
        <span className="text-xs text-gray-600 flex items-center gap-1 shrink-0"><Hourglass size={11} aria-hidden />{m.pending}</span>
      </li>
    );
  }
  const body = (
    <>
      <span className="text-gray-800">{labelFor(m, w)}{m.info && <span className="block text-xs text-gray-600">for information, not in the total</span>}</span>
      <span className={`font-bold text-sm tabular-nums ${n === 0 ? 'text-gray-500' : toneText[m.tone]}`}>{n.toLocaleString('en-GB')}</span>
    </>
  );
  return (
    <li>
      {n === 0
        ? <span className="w-full flex items-center justify-between gap-2 px-2 min-h-[44px] text-xs">{body}</span>
        : <Link href={to} className="w-full flex items-center justify-between gap-2 px-2 min-h-[44px] rounded-lg text-xs text-left hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">{body}</Link>}
    </li>
  );
}
