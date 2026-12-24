'use client';

/** One send: what happened to each letter. The sending itself runs in the hub (see _lib/data.tsx), so this page can be left. */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Play, RotateCcw } from 'lucide-react';
import { getBatch, useHub, type BatchDetail, type Msg } from '../../_lib/data';
import { BASE, Firm, HubPage, Notice, btn, card, clientsHref, count, day, focus, money, num, primary, soft } from '../../_lib/ui';

const STATE: Record<string, [string, string]> = {
  queued: ['Waiting', soft], sending: ['Sending', 'text-[#7a4d05]'], sent: ['Sent', 'text-[#14211e]'], failed: ['Not delivered', 'text-[#9b2320]'], cancelled: ['Stopped, not sent', soft],
};
const FIRST = ['failed', 'sending', 'queued', 'sent', 'cancelled'];

export default function BatchPage() {
  const { id } = useParams<{ id: string }>();
  return <HubPage title="Sending">{() => <Detail id={id} />}</HubPage>;
}

function Detail({ id }: { id: string }) {
  const { act, load, job, live, sendBatch, said } = useHub();
  const [got, setGot] = useState<BatchDetail | null>(null);
  const [msg, setMsg] = useState<Msg | null>(null);
  const running = job?.batchId === id;
  // Once when opened, and again whenever a job here has just ended.
  useEffect(() => { let on = true; getBatch(id).then((r) => on && setGot(r)).catch((e: Error) => on && setMsg({ ok: false, text: e.message })); return () => { on = false; }; }, [id, running]);
  const d = running && live?.batch.id === id ? live : got;
  const items = useMemo(() => [...(d?.items ?? [])].sort((a, b) => FIRST.indexOf(a.state) - FIRST.indexOf(b.state)), [d]);
  const back = <Link href={`${BASE}/batches`} className={`${btn} print:hidden`}><ArrowLeft size={15} aria-hidden /> All sends</Link>;
  if (!d) return <>{back}<h1 className="text-2xl font-bold">Letters</h1><Notice m={msg} />{!msg && <p role="status" className={`text-sm ${soft}`}>Loading…</p>}</>;
  const { batch: b } = d, done = b.sent + b.failed + b.cancelled, stuck = !running && b.sending > 0;
  const stopRest = () => {
    if (!window.confirm(`Stop the ${count(b.queued, 'letter')} that have not gone? The clients go back to Ready to send.`)) return;
    act({ do: 'cancelBatch', batchId: id }).then(() => getBatch(id)).then((r) => { setGot(r); void load(); }).catch((e: Error) => setMsg({ ok: false, text: e.message }));
  };
  const retry = async (ids: string[]) => {
    setMsg(null);
    try { for (const i of ids) await act({ do: 'retry', itemId: i }); sendBatch(id); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); setGot(await getBatch(id).catch(() => got)); }
  };
  const failed = items.filter((i) => i.state === 'failed');
  return (
    <>
      {back}
      <header className="flex flex-wrap items-end gap-3">
        <div className="mr-auto"><h1 className="text-2xl font-bold tracking-tight">{count(b.clients, 'letter')}</h1><p className={`text-sm mt-0.5 ${soft}`}>Approved to send by {b.createdBy}, {day(b.createdAt)} · {money(b.annual)} a year before VAT</p></div>
        {!running && b.queued > 0 && <><button onClick={stopRest} disabled={!!job} className={btn}>Stop the rest</button><button onClick={() => sendBatch(id)} disabled={!!job} className={primary}><Play size={15} aria-hidden /> {done ? 'Continue' : 'Start'} sending</button></>}
        {!running && failed.length > 1 && !b.queued && <button onClick={() => void retry(failed.map((i) => i.id))} disabled={!!job} className={primary}><RotateCcw size={15} aria-hidden /> Try all {failed.length} again</button>}
      </header>
      <Notice m={said ? null : msg} />
      <div className={`${card} p-5`}>
        <div className="flex h-3 rounded-full bg-[#e6ebe7] overflow-hidden" role="progressbar" aria-label="Letters dealt with" aria-valuemin={0} aria-valuemax={b.clients} aria-valuenow={done}>
          <span className="bg-[#0f5c4d] transition-all" style={{ width: `${(b.sent / Math.max(1, b.clients)) * 100}%` }} /><span className="bg-[#d9534f]" style={{ width: `${(b.failed / Math.max(1, b.clients)) * 100}%` }} />
        </div>
        <p className="mt-2.5 text-sm"><strong>{num(b.sent)} sent</strong> · {num(b.signed)} signed · {num(b.queued + b.sending)} to go{b.failed > 0 && ` · ${num(b.failed)} not delivered`}{b.cancelled > 0 && ` · ${num(b.cancelled)} stopped`}</p>
        {stuck && <p className="mt-2 text-sm text-[#7a4d05]">{count(b.sending, 'letter')} still says “Sending”. If it stays like this for a few minutes, it was interrupted. Check the client&apos;s record before sending again, because their letter may already have gone.</p>}
      </div>
      <ul className={`${card} divide-y divide-[#edf1ee] text-sm`}>{items.map((i) => {
        const [label, tone] = i.signedAt ? ['Signed', 'text-[#17603a]'] : STATE[i.state] ?? [i.state, ''];
        return (
          <li key={i.id} className="grid sm:grid-cols-[minmax(0,1.6fr)_5rem_7rem_minmax(0,1.4fr)] gap-x-4 gap-y-1 items-center px-5 py-2.5">
            <span className="min-w-0"><Link href={clientsHref({ open: i.clientKey })} prefetch={false} className={`font-semibold hover:text-[#0f5c4d] hover:underline rounded ${focus}`}>{i.clientName ?? 'Client'}</Link><span className={`block text-xs truncate ${soft}`}>{i.email}</span></span>
            <Firm f={i.firm} /><span className="sm:text-right tabular-nums">{money(i.annual)}</span>
            <span><span className={`font-semibold ${tone}`}>{label}</span> <span className={`text-xs ${soft}`}>{i.signedAt ? day(i.signedAt) : i.sentAt ? day(i.sentAt) : ''}</span>
              {i.error && <span className="block text-xs text-[#8a1f1c]">{i.error}</span>}
              {i.state === 'failed' && !job && <button onClick={() => void retry([i.id])} className={`inline-flex items-center gap-1 text-xs font-semibold text-[#0f5c4d] underline min-h-[28px] rounded ${focus}`}><RotateCcw size={11} aria-hidden /> Try again</button>}</span>
          </li>
        );
      })}</ul>
    </>
  );
}
