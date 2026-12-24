'use client';

/** Sending: what is ready to go, and every send so far. */

import Link from 'next/link';
import { Send } from 'lucide-react';
import { safeguardsGap } from '@/lib/hub-rules';
import { BASE, HubPage, card, clientsHref, count, day, focus, money, num, primary, soft } from '../_lib/ui';

export default function BatchesPage() {
  return (
    <HubPage title="Sending">
      {(hub) => {
        const ready = hub.clients.filter((c) => c.status === 'ready'), held = ready.filter((c) => safeguardsGap(hub.compliance.find((x) => x.firm === c.firm)).length).length;
        return (
          <>
            <header><h1 className="text-2xl font-bold tracking-tight">Sending</h1></header>
            <section className="rounded-3xl bg-[#0d2a26] text-white p-6 flex flex-wrap items-center gap-5">
              <p className="mr-auto"><span className="block text-3xl font-bold tabular-nums">{num(ready.length)}</span><span className="text-[#cfe0da]">approved and ready · {money(ready.reduce((t, c) => t + c.annual, 0))} a year{held > 0 && <span className="block text-sm text-[#f5cf8a]">{num(held)} held until their firm&apos;s Nepal paperwork is recorded</span>}</span></p>
              <Link href={clientsHref({ stage: ready.length ? 'send' : 'approve' })} className="inline-flex items-center gap-2 h-12 px-5 rounded-xl bg-[#c9f26b] text-[#0d2a26] font-bold hover:bg-[#d9fa8c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"><Send size={17} aria-hidden /> {ready.length ? 'Choose who to send to' : 'Approve letters first'}</Link>
            </section>
            <section className={card} aria-labelledby="past">
              <h2 id="past" className="text-lg font-bold px-5 pt-4 pb-2">Sent so far</h2>
              {hub.batches.length ? <ul className="divide-y divide-[#edf1ee]">{hub.batches.map((b) => {
                const left = b.queued + b.sending;
                return (
                  <li key={b.id}><Link href={`${BASE}/batches/${b.id}`} className={`grid sm:grid-cols-[1.4fr_1fr_auto] items-center gap-x-6 gap-y-2 px-5 py-3.5 text-sm hover:bg-[#f7f9f5] ${focus} focus-visible:ring-inset`}>
                    <span><strong>{count(b.clients, 'letter')}</strong><span className={`block text-xs ${soft}`}>{day(b.createdAt)} by {b.createdBy} · {money(b.annual)} a year</span></span>
                    <span><span className="block h-2 rounded-full bg-[#e6ebe7] overflow-hidden" aria-hidden><span className="block h-full bg-[#2f9e5b]" style={{ width: `${(b.signed / Math.max(1, b.sent)) * 100}%` }} /></span><span className={`text-xs ${soft}`}>{num(b.signed)} of {num(b.sent)} signed</span></span>
                    <span className="font-semibold">{left > 0 ? <span className="text-[#7a4d05]">{num(left)} still to go</span> : b.failed > 0 ? <span className="text-[#9b2320]">{num(b.failed)} not delivered</span> : <span className={soft}>Finished</span>}</span>
                  </Link></li>);
              })}</ul> : <p className={`px-5 pb-6 text-sm ${soft}`}>Nothing has been sent yet. <Link href={`${BASE}/review`} className="text-[#0f5c4d] underline">Review letters</Link> to get the first ones ready.</p>}
            </section>
          </>
        );
      }}
    </HubPage>
  );
}
