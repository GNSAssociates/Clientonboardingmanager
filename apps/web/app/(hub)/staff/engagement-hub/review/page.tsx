'use client';

/** Review: one letter after another. The letter on the left as the client will see it, the details on the right. */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, PartyPopper } from 'lucide-react';
import { firmInfo } from '@/app/(staff)/staff/firms/_lib/model';
import { GROUP_LABEL, HUB_FIRMS, groupOf, type Group } from '@/lib/hub-rules';
import { ClientEditor, previewUrl } from '../_lib/editor';
import type { Hub } from '../_lib/data';
import { BASE, Firm, HubPage, StatusPill, btn, card, clientsHref, count, ctl, nameOf, num, primary, soft } from '../_lib/ui';

export default function ReviewPage() { return <HubPage title="Review" wide>{(hub) => <Review hub={hub} />}</HubPage>; }

function Review({ hub }: { hub: Hub }) {
  const [firm, setFirm] = useState(''), [group, setGroup] = useState('');
  const [skipped, setSkipped] = useState<string[]>([]);
  const [here, setHere] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const queue = useMemo(() => hub.clients.filter((c) => c.status === 'check' && (!firm || c.firm === firm) && (!group || groupOf(c.clientType) === group)), [hub, firm, group]);
  // Skipped letters come round again after the rest.
  const line = useMemo(() => [...queue.filter((c) => !skipped.includes(c.key)), ...skipped.flatMap((k) => queue.filter((c) => c.key === k))], [queue, skipped]);
  // A client stays on screen after a change that takes them out of the queue, until the partner moves on.
  const c = hub.clients.find((x) => x.key === here) ?? line[0];
  useEffect(() => { if (!here && line[0]) setHere(line[0].key); }, [here, line]);
  const go = (k: string | undefined) => { setHere(k ?? null); window.scrollTo({ top: 0 }); };
  const others = line.filter((x) => x.key !== c?.key);
  const move = (fn: () => void) => { if (!dirty || window.confirm('Leave without saving your changes?')) fn(); };
  const skip = () => move(() => { if (!c) return; setSkipped((s) => [...s.filter((k) => k !== c.key), c.key]); go(others[0]?.key ?? c.key); });
  const back = skipped.filter((k) => k !== c?.key && queue.some((x) => x.key === k)).at(-1);

  return (
    <>
      <header className="flex flex-wrap items-end gap-3">
        <div className="mr-auto"><h1 className="text-2xl font-bold tracking-tight">Review</h1><p className={`text-sm mt-0.5 ${soft}`}>{queue.length ? `${count(queue.length, 'letter')} to approve. Approval covers exactly what you see.` : 'Letters appear here once every detail is filled in.'}</p></div>
        <select aria-label="Client group" value={group} onChange={(e) => move(() => { setGroup(e.target.value); setHere(null); })} className={ctl}><option value="">All groups</option>{(Object.keys(GROUP_LABEL) as Group[]).filter((g) => g !== 'unknown').map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}</select>
        <select aria-label="Firm" value={firm} onChange={(e) => move(() => { setFirm(e.target.value); setHere(null); })} className={ctl}><option value="">All firms</option>{HUB_FIRMS.map((f) => <option key={f} value={f}>{firmInfo(f).label}</option>)}</select>
      </header>
      {c && (queue.length > 0 || here) ? (
        <div className="grid xl:grid-cols-[1fr_33rem] gap-5 items-start">
          <section className={`${card} overflow-hidden xl:sticky xl:top-5 order-2 xl:order-1`} aria-label="Letter preview">
            <p className={`px-4 py-2 text-xs border-b border-[#dfe5e0] ${soft}`}>The letter {nameOf(c)} would receive{dirty ? '. Save to see your changes in it' : ''}</p>
            <iframe key={`${c.key}|${c.print}`} src={previewUrl(c)} title={`Letter for ${nameOf(c)}`} sandbox="allow-same-origin" className="w-full h-[70vh] xl:h-[calc(100vh-9.5rem)] bg-white" />
          </section>
          <section className={`${card} px-5 pt-4 order-1 xl:order-2`} aria-label="Client details">
            <div className="flex items-start gap-2 mb-3">
              <div className="min-w-0 mr-auto"><h2 className="text-lg font-bold leading-snug">{nameOf(c)}</h2><p className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-sm mt-1 ${soft}`}><Firm f={c.firm} /><span>{c.companyNumber ?? (c.utr ? `UTR ${c.utr}` : 'No company number')}</span><StatusPill s={c.status} /></p></div>
              <button onClick={() => move(() => go(back))} disabled={!back} aria-label="Previous letter" className={`${btn} !px-2.5`}><ChevronLeft size={17} aria-hidden /></button>
              <button onClick={c.status === 'check' ? skip : () => move(() => go(others[0]?.key))} disabled={!others.length} className={btn}>{c.status === 'check' ? 'Skip' : 'Next'} <ChevronRight size={16} aria-hidden /></button>
            </div>
            <ClientEditor key={c.key} c={c} review onDirty={setDirty} onNext={() => go(others[0]?.key)} />
          </section>
        </div>
      ) : (
        <div className={`${card} p-10 text-center`}>
          <PartyPopper size={30} className="mx-auto text-[#0f5c4d]" aria-hidden /><h2 className="mt-3 text-lg font-bold">Nothing to approve</h2>
          <p className={`text-sm mt-1 ${soft}`}>{num(hub.clients.filter((x) => x.status === 'ready').length)} approved and ready to send. {num(hub.clients.filter((x) => x.status === 'missing').length)} still have details missing.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2"><Link href={clientsHref({ stage: 'send' })} className={primary}>Go to sending</Link><Link href={`${BASE}/add`} className={btn}>Fill in details</Link></div>
        </div>
      )}
    </>
  );
}
