'use client';

/** Pieces shared by the Firms Overview pages: breadcrumb, page frame, states, chips and cells. */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronRight, Clock, Plug, RefreshCw } from 'lucide-react';
import { useFirmsData } from './data';
import {
  DAY, TODAY, ageDays, clientName, dueTone, findTask, firmInfo, flagsFor, fmt, href, left, metricById, ownerLabel, plural, stepPath, uk,
  toneText, type Client, type Data, type ServiceKey, type Tone, type View,
} from './model';

/** What a trail step is called in the breadcrumb. */
function stepLabel(step: string, data: Data | null, w: number) {
  const i = step.indexOf(':');
  const kind = i < 0 ? step : step.slice(0, i), id = i < 0 ? '' : step.slice(i + 1);
  switch (kind) {
    case 'list': { const m = metricById(id); return m ? m.label.replace(/ in window/, ` in the next ${w} days`) : 'List'; }
    case 'client': { const c = data?.clients.find((x) => x.key === id); return c ? clientName(c) : 'Client'; }
    case 'task': return (data && findTask(data.clients, id)?.title) || 'Task';
    case 'tasks': return 'Open tasks';
    case 'owners': return 'Portfolio owners';
    case 'owner': return ownerLabel(id);
    case 'staff': return 'Staff';
    case 'person': return id || 'Staff member';
    default: return step;
  }
}

const PREV = 'fo-prev', CUR = 'fo-cur';

/**
 * "Overview › Due in the next 30 days › Northbridge Joinery": every step a link
 * back, plus a Back button. Back uses the browser's own history when the page
 * before really was the parent, so the list comes back exactly as it was left
 * (search, filters, sort, scroll); otherwise it opens the parent page.
 */
export function Crumbs({ view, here }: { view: View; here: string }) {
  const { data } = useFirmsData();
  const router = useRouter();
  const steps = [
    { label: 'Overview', to: href('/staff/firms', view) },
    ...view.from.map((s, i) => ({ label: stepLabel(s, data, view.w), to: href(stepPath(s), view, view.from.slice(0, i)) })),
  ];
  const back = steps[steps.length - 1]!;
  const goBack = (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // new tab: let the link do it
    e.preventDefault();
    let prev = '';
    try { prev = sessionStorage.getItem(PREV) ?? ''; } catch { /* private mode */ }
    if (prev && prev === back.to.split('?')[0]) router.back(); else router.push(back.to);
  };
  return (
    <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm print:hidden">
      <Link href={back.to} onClick={goBack} className="inline-flex items-center gap-1.5 h-11 px-4 rounded-xl border border-gray-200 bg-white font-semibold text-[#1e3a8a] hover:border-[#1e3a8a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">
        <ArrowLeft size={15} /> Back
      </Link>
      <ol className="hidden sm:flex flex-wrap items-center gap-x-1 gap-y-1 min-w-0">
        {steps.map((s, i) => (
          <li key={i} className="flex items-center gap-1 min-w-0">
            <Link href={s.to} title={s.label} className="inline-flex items-center min-h-[44px] px-1 text-[#1e3a8a] hover:underline truncate max-w-[16rem] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">{s.label}</Link>
            <ChevronRight size={13} className="text-gray-400 shrink-0" aria-hidden />
          </li>
        ))}
        <li aria-current="page" title={here} className="font-semibold text-gray-900 truncate max-w-[20rem] px-1">{here}</li>
      </ol>
    </nav>
  );
}

/** Loading, error or the page: every page starts with this. */
export function Gate({ children, kind = 'dashboard' }: { children: (data: Data) => React.ReactNode; kind?: 'dashboard' | 'detail' }) {
  const { data, err, load } = useFirmsData();
  if (err && !data) {
    return (
      <div className="max-w-xl mx-auto px-5 py-16">
        <div role="alert" className="rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
          <AlertTriangle className="mx-auto text-[#cc2229]" size={28} />
          <p className="mt-3 font-semibold text-gray-900">We couldn&apos;t load the Firms Overview</p>
          <p className="mt-1 text-sm text-gray-600">{err}</p>
          <button onClick={load} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#1e3a8a] px-4 h-11 text-sm font-semibold text-white hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1e3a8a]">
            <RefreshCw size={14} /> Try again
          </button>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="max-w-7xl mx-auto px-5 py-6 space-y-4" role="status">
        <span className="sr-only">Loading the Firms Overview…</span>
        <div className="h-8 w-64 rounded-lg bg-gray-100 animate-pulse" />
        {kind === 'dashboard'
          ? <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-2xl bg-gray-100 animate-pulse" />)}</div>
          : <div className="h-28 rounded-2xl bg-gray-100 animate-pulse" />}
        <div className="h-72 rounded-2xl bg-gray-100 animate-pulse" />
      </div>
    );
  }
  return <>{children(data)}</>;
}

/**
 * The frame of every page: names the browser tab (so screen readers announce the
 * new page), moves focus to the page heading, remembers this page for Back, and
 * fades in quickly.
 */
export function Page({ title, children }: { title: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const { err, data, load, refreshing } = useFirmsData();
  // Every render: Next puts back the site title when the address changes (filters, slider).
  useEffect(() => { const t = `${title} · Firms Overview`; if (document.title !== t) document.title = t; });
  useEffect(() => {
    try {
      const cur = sessionStorage.getItem(CUR);
      if (cur && cur !== window.location.pathname) sessionStorage.setItem(PREV, cur);
      sessionStorage.setItem(CUR, window.location.pathname);
    } catch { /* private mode */ }
    const h = box.current?.querySelector('h1');
    if (h && document.activeElement === document.body) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }, []);
  return (
    <div ref={box} className="max-w-7xl mx-auto px-4 sm:px-5 py-5 space-y-5 fo-fade [&_h1]:outline-none">
      {err && data && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle size={14} /> Couldn&apos;t refresh: {err} Showing the figures from before.
          <button onClick={load} disabled={refreshing} className="ml-auto underline">Try again</button>
        </div>
      )}
      {children}
    </div>
  );
}

/**
 * The look-ahead window. The slider moves at once; the address (and so every link)
 * follows a moment later. `pushed` remembers what we wrote, so our own update never
 * snaps the slider back mid-drag.
 */
export function useWindow(view: View, path: string) {
  const router = useRouter();
  const [win, setWin] = useState(view.w);
  const pushed = useRef(view.w);
  useEffect(() => { if (view.w !== pushed.current) { pushed.current = view.w; setWin(view.w); } }, [view.w]);
  useEffect(() => {
    if (win === pushed.current) return;
    const t = setTimeout(() => { pushed.current = win; router.replace(href(path, { ...view, w: win }, view.from), { scroll: false }); }, 300);
    return () => clearTimeout(t);
  }, [win, view, router, path]);
  return [win, setWin] as const;
}

export function WindowSlider({ win, setWin }: { win: number; setWin: (n: number) => void }) {
  const winEnd = fmt(TODAY() + win * DAY);
  return (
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
  );
}

/** A headline number that opens its own page. */
export function Tile({ to, label, value, sub, tone = 'plain', Icon }: { to: string; label: string; value: number | string; sub: string; tone?: Tone; Icon?: typeof Clock }) {
  const zero = value === 0 || value === '—';
  return (
    <Link href={to} prefetch className="group text-left bg-white border border-gray-200 rounded-2xl shadow-sm px-4 py-3 hover:border-[#1e3a8a] hover:shadow-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">
      <p className="text-xs font-medium text-gray-700 flex items-center gap-1">{Icon && <Icon size={12} aria-hidden />}{label}</p>
      <p className={`text-2xl sm:text-3xl font-bold tabular-nums ${zero ? 'text-gray-500' : toneText[tone]}`}>{typeof value === 'number' ? value.toLocaleString('en-GB') : value}</p>
      <p className="text-xs text-gray-600 flex items-center justify-between gap-2">{sub}<ChevronRight size={13} className="text-gray-400 group-hover:text-[#1e3a8a] shrink-0" aria-hidden /></p>
    </Link>
  );
}

/** Shown where the CRM's task system has not shared its data yet. */
export function ComingWithCrm({ what }: { what: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-5 py-8 text-center">
      <Plug className="mx-auto text-gray-500" size={24} />
      <p className="mt-2 font-semibold text-gray-800">Coming with CRM tasks</p>
      <p className="mt-1 text-sm text-gray-600 max-w-md mx-auto">{what} will appear here by itself once the CRM shares its task sheets and timesheets.</p>
    </div>
  );
}

export function Chip({ ok, warn, label }: { ok: boolean; warn?: boolean; label: string }) {
  const cls = warn ? 'border-amber-200 bg-amber-50 text-amber-800' : ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-gray-200 bg-gray-50 text-gray-600';
  return <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border ${cls}`}>{warn ? <AlertTriangle size={11} /> : ok ? <CheckCircle2 size={11} /> : <Plug size={11} />}{label}</span>;
}

export function FirmDot({ f }: { f: string }) {
  return <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap"><span className="w-2 h-2 rounded-full" style={{ background: firmInfo(f).color }} aria-hidden />{firmInfo(f).short}</span>;
}

export function Due({ d, n, w, extra }: { d: string | null; n: number | null; w: number; extra?: string | null }) {
  return (
    <td className={`px-2 py-2 text-xs whitespace-nowrap ${dueTone(n, w)}`}>
      {uk(d)}
      {n !== null && <span className="block text-xs font-normal text-gray-600">{left(n)}</span>}
      {d && n === null && <span className="block text-xs font-normal text-gray-500">not filing (closed)</span>}
      {extra && <span className="block text-xs font-semibold">{extra}</span>}
    </td>
  );
}

export function EsignText({ c }: { c: Client }) {
  if (c.esign === 'signed') return <span className="text-green-700 font-semibold">Signed {c.esignSignedAt && <span className="font-normal text-gray-600">{uk(c.esignSignedAt)}</span>}</span>;
  if (c.esign === 'sent') { const a = ageDays(c.esignSentAt); return <span className="text-amber-700 font-semibold">Sent {a !== null && <span className="font-normal text-gray-600">{a === 0 ? 'today' : `${plural(a, 'day')} ago`}</span>}</span>; }
  if (c.esign === 'expired') return <span className="text-red-700 font-semibold">Expired</span>;
  if (c.esign === 'draft') return <span className="text-gray-600">Draft</span>;
  return <span className="text-gray-500">No e-signed letter</span>;
}

export function Services({ c }: { c: Client }) {
  if (!c.services.length) return <span className="text-xs text-gray-500">not recorded</span>;
  const keys = [...new Set(c.services.flatMap((s) => s.keys ?? [s.key]))].filter((k) => k !== 'other');
  const tag = (k: ServiceKey) => (k === 'accounts' ? 'ACC' : k === 'bookkeeping' ? 'BK' : k === 'mgmt' ? 'MA' : k.toUpperCase());
  return (
    <div className="flex flex-wrap gap-1" title={c.services.map((s) => s.name).join(', ')}>
      {keys.map((k) => <span key={k} className={`text-xs px-1.5 py-0.5 rounded font-semibold ${k === 'vat' ? 'bg-blue-50 text-blue-800' : k === 'cis' ? 'bg-orange-50 text-orange-800' : k === 'paye' ? 'bg-teal-50 text-teal-800' : 'bg-gray-100 text-gray-700'}`}>{tag(k)}</span>)}
      {!keys.length && <span className="text-xs text-gray-600">other</span>}
    </div>
  );
}

export function Flags({ c, w }: { c: Client; w: number }) {
  const f = flagsFor(c, w);
  if (!f.length) return <span className="text-xs text-gray-500">—</span>;
  const red = f.some((x) => x.tone === 'red');
  return (
    <span className={`text-xs font-semibold inline-flex items-center gap-1 ${red ? 'text-red-700' : 'text-amber-700'}`}>
      <AlertTriangle size={11} aria-hidden /><span className="sr-only">{red ? 'Urgent: ' : 'Check: '}</span>
      {f[0]!.label}{f.length > 1 && <span className="font-normal text-gray-600">+{f.length - 1}</span>}
    </span>
  );
}

export function Row({ l, children }: { l: string; children: React.ReactNode }) {
  return <div className="flex justify-between gap-4 py-1 text-sm"><span className="text-gray-600">{l}</span><span className="text-right text-gray-900">{children}</span></div>;
}

export function TaskStatus({ s }: { s: string }) {
  const k = s.toLowerCase();
  const cls = /done|complete|filed/.test(k) ? 'bg-gray-100 text-gray-700' : /review/.test(k) ? 'bg-green-50 text-green-800'
    : /wait|client/.test(k) ? 'bg-amber-50 text-amber-800' : /progress/.test(k) ? 'bg-blue-50 text-[#1e3a8a]' : 'bg-gray-100 text-gray-700';
  return <span className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${cls}`}>{s || 'No status'}</span>;
}

/**
 * A table row that opens a page when clicked anywhere (the real link stays in the first cell for keyboard and new-tab use).
 * The page is fetched when the pointer reaches the row, so the click is instant without fetching all 200 rows up front:
 * give the links inside `prefetch={false}`.
 */
export function useRowNav() {
  const router = useRouter();
  return (to: string) => ({
    onMouseEnter: () => router.prefetch(to),
    onClick: (e: React.MouseEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || (e.target as HTMLElement).closest('a,button,input,select')) return;
      if (window.getSelection()?.toString()) return; // they were selecting text, e.g. a company number
      router.push(to);
    },
    className: 'cursor-pointer hover:bg-blue-50/40',
  });
}
