'use client';

/** The Engagement Hub's own frame, the same on practiceagents.co.uk and engagementhub.practiceagents.co.uk. */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowLeft, CheckCheck, FileSpreadsheet, Home, LogOut, Pause, PenLine, Send, ShieldCheck, Users } from 'lucide-react';
import { safeguardsGap } from '@/lib/hub-rules';
import { useHub } from './staff/engagement-hub/_lib/data';

const BASE = '/staff/engagement-hub';
const ring = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9f26b]';

export function HubShell({ name, children }: { name: string | null | undefined; children: React.ReactNode }) {
  const path = usePathname();
  const { hub, job, stopJob } = useHub();
  const [own, setOwn] = useState(false);
  useEffect(() => setOwn(window.location.hostname.startsWith('engagementhub.')), []);
  const main = own ? 'https://practiceagents.co.uk' : '';
  const signOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.href = own ? 'https://practiceagents.co.uk/api/auth/logout' : '/login';
  };
  const n = (s: string) => hub?.clients.filter((c) => c.status === s).length ?? 0;
  const going = hub?.batches.reduce((t, b) => t + b.queued + b.sending, 0) ?? 0;
  const gaps = hub?.compliance.filter((c) => safeguardsGap(c).length).length ?? 0;
  const nav: Array<[string, string, typeof Home, number, string]> = [
    [BASE, 'Home', Home, 0, ''], [`${BASE}/clients`, 'Clients', Users, 0, ''], [`${BASE}/review`, 'Review', CheckCheck, n('check'), 'to approve'],
    [`${BASE}/add`, 'Add and fill', FileSpreadsheet, 0, ''], [`${BASE}/batches`, 'Sending', Send, going || n('ready'), going ? 'still going out' : 'ready to send'],
    [`${BASE}/safeguards`, 'Safeguards', ShieldCheck, gaps, 'firms with paperwork to do'],
  ];
  const isOn = (to: string) => (to === BASE ? path === BASE : path.startsWith(to));
  const pct = job ? Math.round((job.done / Math.max(1, job.total)) * 100) : 0;

  return (
    <div className="min-h-screen bg-[#f4f6f1] text-[#14211e] lg:pl-[13.5rem] print:pl-0 print:bg-white">
      <a href="#hub-main" className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:top-2 focus:left-2 focus:bg-white focus:px-3 focus:py-2 focus:rounded-lg">Skip to content</a>
      <aside className="print:hidden bg-[#0d2a26] text-white lg:fixed lg:inset-y-0 lg:left-0 lg:w-[13.5rem] lg:flex lg:flex-col">
        <div className="flex items-center gap-3 px-4 h-14 lg:h-auto lg:pt-6 lg:pb-7">
          <Link href={BASE} className={`flex items-center gap-2.5 rounded-lg ${ring}`}>
            <span className="grid place-items-center w-9 h-9 rounded-xl bg-[#c9f26b] text-[#0d2a26]"><PenLine size={19} aria-hidden /></span>
            <span className="leading-tight"><span className="block font-bold tracking-tight">Engagement Hub</span><span className="block text-xs text-[#a9c3bb]">GNS partners</span></span>
          </Link>
          <a href={`${main}/dashboard`} className={`lg:hidden ml-auto inline-flex items-center gap-1 h-11 px-2 text-sm text-[#cfe0da] rounded-lg ${ring}`}><ArrowLeft size={15} aria-hidden /> Apps</a>
        </div>
        <nav aria-label="Engagement Hub" className="relative flex lg:flex-col gap-1 px-3 pb-2 lg:pb-0 overflow-x-auto [scrollbar-width:none]">
          {nav.map(([to, label, Icon, k, what]) => {
            const on = isOn(to);
            return (
              <Link key={to} href={to} aria-current={on ? 'page' : undefined} className={`flex items-center gap-2.5 h-11 px-3 rounded-xl text-sm font-medium whitespace-nowrap transition-colors ${on ? 'bg-[#c9f26b] text-[#0d2a26]' : 'text-[#d6e5e0] hover:bg-white/10'} ${ring}`}>
                <Icon size={17} aria-hidden /> {label}
                {k > 0 && <span className={`ml-auto min-w-[1.5rem] text-center text-xs font-semibold tabular-nums rounded-full px-1.5 py-0.5 ${on ? 'bg-[#0d2a26] text-white' : 'bg-white/15 text-white'}`}>{k.toLocaleString('en-GB')}<span className="sr-only"> {what}</span></span>}
              </Link>
            );
          })}
        </nav>
        <div className="hidden lg:block mt-auto p-3 text-sm">
          <a href={`${main}/dashboard`} className={`flex items-center gap-2.5 h-10 px-3 rounded-xl text-[#d6e5e0] hover:bg-white/10 ${ring}`}><ArrowLeft size={16} aria-hidden /> All GNS apps</a>
          <button onClick={signOut} className={`w-full flex items-center gap-2.5 h-10 px-3 rounded-xl text-[#d6e5e0] hover:bg-white/10 ${ring}`}><LogOut size={16} aria-hidden /> Sign out</button>
          {name && <p className="px-3 pt-2 text-xs text-[#a9c3bb] truncate">{name}</p>}
        </div>
      </aside>
      <main id="hub-main">{children}</main>
      {job && (
        <div role="status" className="print:hidden fixed right-4 bottom-4 z-50 w-72 rounded-2xl bg-[#0d2a26] text-white p-4 shadow-2xl">
          <div className="flex items-start gap-2"><p className="text-sm font-semibold mr-auto">{job.label}</p>
            <button onClick={stopJob} disabled={job.stopping} className={`inline-flex items-center gap-1 text-xs h-7 px-2 rounded-lg bg-white/15 hover:bg-white/25 ${ring}`}><Pause size={11} aria-hidden /> {job.stopping ? 'Stopping' : 'Pause'}</button></div>
          <div className="mt-2 h-1.5 rounded-full bg-white/20 overflow-hidden"><div className="h-full bg-[#c9f26b] transition-all" style={{ width: `${pct}%` }} /></div>
          <p className="mt-1.5 text-xs text-[#cfe0da]">{job.note ?? `${job.done.toLocaleString('en-GB')} of ${job.total.toLocaleString('en-GB')}`}. You can move around the hub, but keep this tab open.</p>
        </div>
      )}
    </div>
  );
}
