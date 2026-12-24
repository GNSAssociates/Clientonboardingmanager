'use client';

/** Every batch sent from the hub, newest first. */

import Link from 'next/link';
import { HubPage, BASE, card, count, day, focus, listHref, money } from '../_lib/ui';

export default function BatchesPage() {
  return (
    <HubPage title="Batches">
      {(hub) => (
        <>
          <header><h1 className="text-2xl font-bold text-gray-900">Batches</h1><p className="text-sm text-gray-600 mt-1">Who approved each send, and how many clients have signed.</p></header>
          {hub.batches.length ? (
            <ul className={`${card} divide-y divide-gray-100`}>
              {hub.batches.map((b) => (
                <li key={b.id}><Link href={`${BASE}/batches/${b.id}`} className={`flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 text-sm hover:bg-blue-50/50 rounded-2xl ${focus}`}>
                  <span className="mr-auto"><strong className="text-gray-900">{count(b.clients, 'client')}</strong><span className="block text-xs text-gray-600">{day(b.createdAt)} by {b.createdBy} · {money(b.annual)} a year</span></span>
                  {b.queued + b.sending > 0 && <span className="text-amber-800 font-semibold">{b.queued + b.sending} still to go</span>}
                  {b.failed > 0 && <span className="text-red-700 font-semibold">{b.failed} not delivered</span>}
                  <span>{b.sent} sent</span><span className="text-green-800 font-semibold">{b.signed} signed</span>
                </Link></li>
              ))}
            </ul>
          ) : <div className={`${card} p-10 text-center text-sm text-gray-600`}>Nothing has been sent yet. Approve letters, then tick them under <Link href={listHref('ready')} className="text-[#1e3a8a] underline">Approved to send</Link>.</div>}
        </>
      )}
    </HubPage>
  );
}
