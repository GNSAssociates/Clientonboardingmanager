'use client';

/** Pieces shared by the Engagement Hub pages. */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AlertTriangle, ArrowLeft, CheckCircle2, FileSignature, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { STATUS_LABEL, type FeeSource, type HubClient, type HubStatus } from '@/lib/hub-rules';
import { useHub, type Hub } from './data';

export const BASE = '/staff/engagement-hub';
export const money = (n: number) => n.toLocaleString('en-GB', { style: 'currency', currency: 'GBP' });
export const day = (d: string | null | undefined) => (d ? new Date(d.length <= 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const count = (n: number, w: string) => `${n.toLocaleString('en-GB')} ${w}${n === 1 ? '' : 's'}`;
export const nameOf = (c: HubClient) => c.companyName ?? `CRM ${c.crmId ?? 'client'}`;
export const listHref = (s: string, extra = '') => `${BASE}/list/${s}${extra}`;
export const clientHref = (c: { key: string }) => `${BASE}/client/${encodeURIComponent(c.key)}`;

export const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]';
export const ctl = `h-11 sm:h-9 text-sm border border-gray-200 rounded-lg px-2 bg-white disabled:opacity-50 ${focus}`;
export const btn = `inline-flex items-center justify-center gap-1.5 whitespace-nowrap h-11 sm:h-9 px-3 rounded-lg text-sm font-semibold border border-gray-200 bg-white text-gray-800 hover:border-[#1e3a8a] disabled:opacity-50 disabled:pointer-events-none ${focus}`;
export const primary = `inline-flex items-center justify-center gap-1.5 h-11 sm:h-9 px-4 rounded-lg text-sm font-semibold bg-[#1e3a8a] text-white hover:opacity-90 disabled:opacity-50 disabled:pointer-events-none focus-visible:ring-offset-2 ${focus}`;
export const card = 'bg-white border border-gray-200 rounded-2xl shadow-sm';

export function HubTabs() {
  const path = usePathname();
  const tab = (to: string, label: string, Icon: typeof Send, on: boolean) => (
    <Link href={to} aria-current={on ? 'page' : undefined} className={`inline-flex items-center gap-1.5 h-11 sm:h-9 px-3 rounded-lg text-sm font-medium whitespace-nowrap ${on ? 'bg-[#1e3a8a] text-white' : 'text-gray-700 hover:bg-gray-100'} ${focus}`}><Icon size={14} aria-hidden /> {label}</Link>
  );
  return (
    <nav aria-label="Engagement Hub" className="print:hidden max-w-7xl mx-auto px-4 sm:px-5 pt-4 flex gap-1 overflow-x-auto">
      {tab(BASE, 'Overview', FileSignature, path === BASE || path.startsWith(`${BASE}/list`) || path.startsWith(`${BASE}/client`))}
      {tab(`${BASE}/batches`, 'Batches', Send, path.startsWith(`${BASE}/batches`))}
      {tab(`${BASE}/safeguards`, 'Data safeguards', ShieldCheck, path.startsWith(`${BASE}/safeguards`))}
    </nav>
  );
}

/** Loading, error, or the page. The heading takes focus on arrival so screen readers announce the new page. */
export function HubPage({ title, children }: { title: string; children: (hub: Hub) => React.ReactNode }) {
  const { hub, err, busy, load } = useHub();
  const box = useRef<HTMLDivElement>(null);
  const shown = !!hub;
  useEffect(() => { document.title = `${title} · Engagement Hub`; }, [title]);
  useEffect(() => {
    const h = box.current?.querySelector('h1');
    if (shown && h && document.activeElement === document.body) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }, [shown]);
  return (
    <div ref={box} className="max-w-7xl mx-auto px-4 sm:px-5 py-5 space-y-5 [&_h1]:outline-none">
      {err && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
          <AlertTriangle size={14} aria-hidden /> {hub ? `Couldn't refresh: ${err} Showing the figures from before.` : err}
          <button onClick={() => void load()} disabled={busy} className={`ml-auto underline min-h-[32px] ${focus}`}>Try again</button>
        </div>
      )}
      {hub ? children(hub) : !err && (
        <div role="status" className="space-y-4">
          <span className="sr-only">Loading the Engagement Hub…</span>
          <div className="h-8 w-64 rounded-lg bg-gray-100 animate-pulse" />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-2xl bg-gray-100 animate-pulse" />)}</div>
          <div className="h-72 rounded-2xl bg-gray-100 animate-pulse" />
        </div>
      )}
    </div>
  );
}

/** Remember the list a client was opened from, filters and all, so Back returns to it. */
export const rememberList = () => { try { sessionStorage.setItem('hub-list', window.location.pathname + window.location.search); } catch { /* private mode */ } };
export function BackLink({ to, label, list }: { to: string; label: string; list?: boolean }) {
  const [href, setHref] = useState(to);
  useEffect(() => {
    let from = ''; try { from = (list && sessionStorage.getItem('hub-list')) || ''; } catch { /* private mode */ }
    setHref(from.startsWith(`${BASE}/list/`) ? from : to);
  }, [to, list]);
  return <Link href={href} className={`${btn} text-[#1e3a8a] print:hidden`}><ArrowLeft size={14} aria-hidden /> {label}</Link>;
}

const TONE: Record<HubStatus, string> = {
  missing: 'bg-amber-50 text-amber-900 border-amber-200', check: 'bg-blue-50 text-[#1e3a8a] border-blue-200', ready: 'bg-teal-50 text-teal-900 border-teal-200',
  queued: 'bg-gray-100 text-gray-800 border-gray-200', failed: 'bg-red-50 text-red-800 border-red-200', sent: 'bg-amber-50 text-amber-900 border-amber-200',
  expired: 'bg-red-50 text-red-800 border-red-200', signed: 'bg-green-50 text-green-800 border-green-200', excluded: 'bg-gray-100 text-gray-700 border-gray-200',
};
export const StatusPill = ({ s }: { s: HubStatus }) => <span className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${TONE[s]}`}>{STATUS_LABEL[s]}</span>;

export const SOURCE_LABEL: Record<FeeSource | 'ch', string> = { typed: 'typed here', crm: 'from CRM', letter: 'from last letter', ch: 'from Companies House', none: 'not known' };

export function Notice({ m }: { m: { ok: boolean; text: string } | null }) {
  return (
    <div aria-live="polite">
      {m && <p className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-sm ${m.ok ? 'border-green-200 bg-green-50 text-green-900' : 'border-red-200 bg-red-50 text-red-900'}`}>
        {m.ok ? <CheckCircle2 size={15} className="mt-0.5 shrink-0" aria-hidden /> : <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />}<span>{m.text}</span></p>}
    </div>
  );
}

export function RefreshButton() {
  const { busy, load } = useHub();
  return <button onClick={() => void load()} disabled={busy} className={btn}><RefreshCw size={14} className={busy ? 'animate-spin' : ''} aria-hidden /> Refresh</button>;
}
