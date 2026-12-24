'use client';

/** One batch: sends two letters at a time while this page is open, and shows what happened to each. */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { FirmDot } from '../../../firms/_lib/ui';
import { act, getBatch, useHub, type Batch, type Item } from '../../_lib/data';
import { BASE, BackLink, HubPage, Notice, btn, card, clientHref, count, day, focus, money, primary } from '../../_lib/ui';

const STATE: Record<string, [string, string]> = {
  queued: ['Waiting', 'text-gray-700'], sending: ['Sending', 'text-amber-800'], sent: ['Sent', 'text-gray-900'], failed: ['Not delivered', 'text-red-700'], cancelled: ['Stopped, not sent', 'text-gray-600'],
};

export default function BatchPage() {
  const { id } = useParams<{ id: string }>();
  return <HubPage title="Batch">{() => <Detail id={id} />}</HubPage>;
}

function Detail({ id }: { id: string }) {
  const { load } = useHub();
  const router = useRouter();
  const go = useSearchParams().get('go') === '1';
  const [d, setD] = useState<{ batch: Batch; items: Item[] } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [running, setRunning] = useState(false);
  const on = useRef(false);

  const send = useCallback(async () => {
    if (on.current) return;
    on.current = true; setRunning(true); setMsg(null);
    try {
      while (on.current) {
        const r = await act<{ batch: Batch; items: Item[] }>({ do: 'sendNext', batchId: id });
        setD(r);
        if (!r.batch.queued) { setMsg(r.batch.failed ? { ok: false, text: `Finished. ${count(r.batch.failed, 'letter')} did not go; see below.` } : { ok: true, text: 'Finished. Every letter has gone.' }); break; }
      }
    } catch (e) { setMsg({ ok: false, text: `Stopped: ${(e as Error).message} Press Continue to carry on.` }); }
    finally { on.current = false; setRunning(false); void load(); }
  }, [id, load]);

  useEffect(() => {
    let live = true;
    getBatch(id).then((r) => {
      if (!live) return;
      setD(r);
      // Straight from "Send": start now, and drop the marker so a refresh does not start it again by itself.
      if (go) { router.replace(`${BASE}/batches/${id}`, { scroll: false }); if (r.batch.queued) void send(); }
    }).catch((e: Error) => live && setMsg({ ok: false, text: e.message }));
    return () => { live = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { on.current = false; }, []);
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [running]);

  if (!d) return <><BackLink to={`${BASE}/batches`} label="Batches" /><h1 className="text-2xl font-bold text-gray-900">Batch</h1><Notice m={msg} />{!msg && <p role="status" className="text-sm text-gray-600">Loading…</p>}</>;
  const { batch: b, items } = d;
  const done = b.sent + b.failed + b.cancelled;
  const stuck = !running && b.sending > 0;
  return (
    <>
      <BackLink to={`${BASE}/batches`} label="Batches" />
      <header className="flex flex-wrap items-end gap-3">
        <div className="mr-auto"><h1 className="text-2xl font-bold text-gray-900">{count(b.clients, 'letter')}</h1><p className="text-sm text-gray-600 mt-1">Approved to send by {b.createdBy}, {day(b.createdAt)} · {money(b.annual)} a year before VAT</p></div>
        {running ? <button onClick={() => { on.current = false; }} className={btn}><Pause size={14} aria-hidden /> Pause</button>
          : b.queued > 0 && <><button onClick={() => { if (window.confirm(`Stop the ${count(b.queued, 'letter')} that have not gone? The clients go back to the approved list.`)) act({ do: 'cancelBatch', batchId: id }).then(() => getBatch(id)).then((r) => { setD(r); void load(); }).catch((e: Error) => setMsg({ ok: false, text: e.message })); }} className={btn}>Stop the rest</button><button onClick={() => void send()} className={primary}><Play size={14} aria-hidden /> {done ? 'Continue' : 'Start'} sending</button></>}
      </header>
      <Notice m={msg} />
      <div className={`${card} p-4`}>
        <div className="h-2 rounded-full bg-gray-100 overflow-hidden" role="progressbar" aria-label="Letters dealt with" aria-valuemin={0} aria-valuemax={b.clients} aria-valuenow={done}><div className="h-full bg-[#1e3a8a] transition-all" style={{ width: `${(done / Math.max(1, b.clients)) * 100}%` }} /></div>
        <p className="mt-2 text-sm text-gray-700">{b.sent} sent · {b.signed} signed · {b.queued + b.sending} to go{b.failed > 0 && ` · ${b.failed} not delivered`}{b.cancelled > 0 && ` · ${b.cancelled} stopped`}{running && '. Keep this page open until it finishes.'}</p>
        {stuck && <p className="mt-2 text-sm text-amber-900">{count(b.sending, 'letter')} still says “Sending”. If it stays like this for a few minutes, it was interrupted. Check the client&apos;s record before sending again, because their letter may already have gone.</p>}
      </div>
      <div className={`${card} overflow-x-auto`}>
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-xs text-gray-600"><tr>{['Client', 'Firm', 'Email', 'Fee / yr', 'Result'].map((h) => <th key={h} scope="col" className={`font-medium px-3 py-2 ${h === 'Fee / yr' ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-gray-100">{items.map((i) => {
            const [label, tone] = i.signedAt ? ['Signed', 'text-green-800'] : STATE[i.state] ?? [i.state, ''];
            return (
              <tr key={i.id}>
                <td className="px-3 py-2"><Link href={clientHref({ key: i.clientKey })} prefetch={false} className={`font-medium text-gray-900 hover:text-[#1e3a8a] rounded ${focus}`}>{i.clientName ?? 'Client'}</Link></td>
                <td className="px-3 py-2"><FirmDot f={i.firm} /></td><td className="px-3 py-2 text-gray-700">{i.email}</td><td className="px-3 py-2 text-right tabular-nums">{money(i.annual)}</td>
                <td className="px-3 py-2"><span className={`font-semibold ${tone}`}>{label}</span> <span className="text-xs text-gray-600">{i.signedAt ? day(i.signedAt) : i.sentAt ? day(i.sentAt) : ''}</span>
                  {i.error && <p className="text-xs text-red-800">{i.error}</p>}
                  {i.state === 'failed' && !running && <button onClick={() => act({ do: 'retry', itemId: i.id }).then(() => send()).catch((e: Error) => setMsg({ ok: false, text: e.message }))} className={`mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#1e3a8a] underline min-h-[32px] rounded ${focus}`}><RotateCcw size={11} aria-hidden /> Try again</button>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </>
  );
}
