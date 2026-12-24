'use client';

/** The Engagement Hub's look: colours, buttons, stages and page frame. */

import { useEffect, useRef } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, X } from 'lucide-react';
import { firmInfo } from '@/app/(staff)/staff/firms/_lib/model';
import { STATUS_LABEL, type FeeSource, type HubClient, type HubStatus } from '@/lib/hub-rules';
import { useHub, type Hub, type Msg } from './data';

export const BASE = '/staff/engagement-hub';
export const money = (n: number) => n.toLocaleString('en-GB', { style: 'currency', currency: 'GBP' });
export const num = (n: number) => n.toLocaleString('en-GB');
export const day = (d: string | null | undefined) => (d ? new Date(d.length <= 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const count = (n: number, w: string) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;
export const nameOf = (c: HubClient) => c.companyName ?? `CRM ${c.crmId ?? 'client'}`;
export const clientsHref = (q: Record<string, string> = {}) => { const s = new URLSearchParams(q).toString(); return `${BASE}/clients${s ? `?${s}` : ''}`; };

export const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f5c4d]';
export const ctl = `h-11 sm:h-10 text-sm border border-[#cfd8d2] rounded-xl px-3 bg-white text-[#14211e] placeholder:text-[#6b7a73] disabled:bg-[#eef1ec] disabled:text-[#5b6b63] ${focus}`;
export const btn = `inline-flex items-center justify-center gap-1.5 whitespace-nowrap h-11 sm:h-10 px-3.5 rounded-xl text-sm font-semibold border border-[#cfd8d2] bg-white text-[#14211e] hover:border-[#0f5c4d] hover:bg-[#f3f8f5] disabled:opacity-50 disabled:pointer-events-none ${focus}`;
export const primary = `inline-flex items-center justify-center gap-1.5 whitespace-nowrap h-11 sm:h-10 px-4 rounded-xl text-sm font-semibold bg-[#0f5c4d] text-white hover:bg-[#0b483c] disabled:opacity-50 disabled:pointer-events-none focus-visible:ring-offset-2 ${focus}`;
export const card = 'bg-white border border-[#dfe5e0] rounded-2xl';
export const soft = 'text-[#4a5a53]';

/** One colour per status, everywhere. */
export const TONE: Record<HubStatus, { bar: string; pill: string }> = {
  missing: { bar: '#e0a03a', pill: 'bg-[#fdf3df] text-[#7a4d05]' }, check: { bar: '#4a86e0', pill: 'bg-[#e8f0fd] text-[#1f4f9c]' },
  ready: { bar: '#2bb5a0', pill: 'bg-[#dcf5f0] text-[#0c5f53]' }, queued: { bar: '#8a9a93', pill: 'bg-[#e9edea] text-[#3a4a43]' },
  sent: { bar: '#9a78dc', pill: 'bg-[#f0eafc] text-[#5a3a9e]' }, signed: { bar: '#2f9e5b', pill: 'bg-[#dff5e6] text-[#17603a]' },
  expired: { bar: '#d9534f', pill: 'bg-[#fdeaea] text-[#9b2320]' }, failed: { bar: '#d9534f', pill: 'bg-[#fdeaea] text-[#9b2320]' },
  excluded: { bar: '#cfd8d2', pill: 'bg-[#e9edea] text-[#4a5a53]' },
};
export const StatusPill = ({ s }: { s: HubStatus }) => <span className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${TONE[s].pill}`}>{STATUS_LABEL[s]}</span>;
export const Firm = ({ f, long }: { f: string; long?: boolean }) => <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm"><span className="w-2 h-2 rounded-full shrink-0" style={{ background: firmInfo(f).color }} aria-hidden />{long ? firmInfo(f).label : firmInfo(f).short}</span>;

const FLOW: HubStatus[] = ['signed', 'sent', 'queued', 'ready', 'check', 'missing', 'expired', 'failed'];
/** How far a set of clients has got, as one bar. */
export function ProgressBar({ clients, tall }: { clients: HubClient[]; tall?: boolean }) {
  const on = clients.filter((c) => c.status !== 'excluded'), parts = FLOW.map((s) => [s, on.filter((c) => c.status === s).length] as const).filter(([, n]) => n);
  return (
    <div role="img" aria-label={parts.map(([s, n]) => `${STATUS_LABEL[s]} ${n}`).join(', ') || 'No clients'} className={`flex gap-0.5 ${tall ? 'h-3' : 'h-2'} rounded-full overflow-hidden bg-[#e6ebe7]`}>
      {parts.map(([s, n]) => <span key={s} title={`${STATUS_LABEL[s]}: ${num(n)}`} style={{ flexGrow: n, flexBasis: 4, background: TONE[s].bar }} />)}
    </div>
  );
}

export const SOURCE_LABEL: Record<FeeSource | 'ch' | 'client', string> = { typed: 'typed here', crm: 'from CRM', letter: 'from last letter', ch: 'from Companies House', client: 'the client', none: 'not known' };

export function Notice({ m, onClose }: { m: Msg | null; onClose?: () => void }) {
  return (
    <div aria-live="polite">
      {m && <p className={`flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-sm ${m.ok ? 'bg-[#dff5e6] text-[#124d2e]' : 'bg-[#fdeaea] text-[#8a1f1c]'}`}>
        {m.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />}<span className="min-w-0 break-words">{m.text}</span>
        {onClose && <button onClick={onClose} aria-label="Close message" className={`ml-auto p-1 -m-1 rounded ${focus}`}><X size={15} aria-hidden /></button>}</p>}
    </div>
  );
}

/** Loading, error, or the page. The heading takes focus on arrival so screen readers announce the new page. */
export function HubPage({ title, wide, children }: { title: string; wide?: boolean; children: (hub: Hub) => React.ReactNode }) {
  const { hub, err, busy, load, said, clearSaid } = useHub();
  const box = useRef<HTMLDivElement>(null);
  const shown = !!hub;
  useEffect(() => { document.title = `${title} · Engagement Hub`; }, [title]);
  useEffect(() => {
    const h = box.current?.querySelector('h1');
    if (shown && h && document.activeElement === document.body) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }, [shown]);
  return (
    <div ref={box} className={`${wide ? 'max-w-[110rem]' : 'max-w-6xl'} mx-auto px-4 sm:px-6 lg:px-8 py-5 lg:py-7 space-y-5 [&_h1]:outline-none xl:[&:has([data-panel])]:pr-[38.5rem]`}>
      {err && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl bg-[#fdeaea] px-3.5 py-2 text-sm text-[#8a1f1c]">
          <AlertTriangle size={15} aria-hidden /> {hub ? `Couldn't refresh: ${err} Showing the figures from before.` : err}
          <button onClick={() => void load()} disabled={busy} className={`ml-auto underline min-h-[32px] rounded ${focus}`}>Try again</button>
        </div>
      )}
      <Notice m={said} onClose={clearSaid} />
      {hub ? children(hub) : !err && (
        <div role="status" className="space-y-4">
          <span className="sr-only">Loading the Engagement Hub…</span>
          <div className="h-56 rounded-3xl bg-[#e3e9e4] animate-pulse" />
          <div className="grid md:grid-cols-2 gap-5">{[0, 1].map((i) => <div key={i} className="h-64 rounded-2xl bg-[#e9eeea] animate-pulse" />)}</div>
        </div>
      )}
    </div>
  );
}

export function RefreshButton() {
  const { busy, load } = useHub();
  return <button onClick={() => void load()} disabled={busy} className={btn} aria-label="Refresh"><RefreshCw size={15} className={busy ? 'animate-spin' : ''} aria-hidden /></button>;
}

/** A real dialog: the browser keeps focus inside it and Escape closes it. */
export function Dialog({ label, children, onClose, busy }: { label: string; children: React.ReactNode; onClose: () => void; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (ref.current && !ref.current.open) ref.current.showModal(); }, []);
  return <dialog ref={ref} aria-label={label} onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }} className="w-full max-w-lg rounded-2xl p-5 shadow-xl text-[#14211e] backdrop:bg-[#0d2a26]/60">{children}</dialog>;
}

export function download(name: string, data: BlobPart, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
