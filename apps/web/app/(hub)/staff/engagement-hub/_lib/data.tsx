'use client';

/**
 * One copy of the hub's data for all its pages, and the single way to change it.
 * Long jobs (sending, Companies House, reminders) run here, not in a page, so they
 * carry on while the partner moves around the hub.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { FirmCompliance, HubClient } from '@/lib/hub-rules';

export interface Batch { id: string; createdBy: string; createdAt: string; clients: number; annual: number; queued: number; sending: number; sent: number; failed: number; cancelled: number; signed: number }
export interface Item { id: string; clientKey: string; clientName: string | null; firm: string; email: string; annual: number; state: string; error: string | null; token: string | null; sentAt: string | null; signedAt: string | null }
export interface BatchDetail { batch: Batch; items: Item[] }
export interface Hub {
  clients: HubClient[]; compliance: FirmCompliance[]; batches: Batch[]; lastSynced: string | null;
  sources: { fees: boolean; contacts: boolean; owners: boolean };
}
export interface Msg { ok: boolean; text: string }
export interface Job { kind: 'send' | 'lookup' | 'remind'; label: string; done: number; total: number; note?: string; batchId?: string; stopping?: boolean }

const API = '/api/engagement-hub';
async function call<T>(url: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  } catch { throw new Error('No connection to the server. Check the internet and try again.'); }
  const j = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? `The server answered with error ${r.status}.`);
  return j;
}
export const getBatch = (id: string) => call<BatchDetail>(`${API}?batch=${encodeURIComponent(id)}`);
const post = <T,>(body: Record<string, unknown>) => call<T>(API, body);

interface Ctx {
  hub: Hub | null; err: string | null; busy: boolean; load: () => Promise<void>;
  /** Change something. Clients the server sends back replace the ones on screen at once. */
  act: <T = Record<string, number>>(body: Record<string, unknown>) => Promise<T & { clients?: HubClient[] }>;
  job: Job | null; stopJob: () => void; said: Msg | null; clearSaid: () => void;
  /** The batch as the running job last saw it. */
  live: BatchDetail | null;
  sendBatch: (id: string) => void; lookup: (keys: string[]) => void; remind: (keys: string[]) => void;
}
const HubCtx = createContext<Ctx | null>(null);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function HubProvider({ children }: { children: React.ReactNode }) {
  const [hub, setHub] = useState<Hub | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [said, setSaid] = useState<Msg | null>(null);
  const [live, setLive] = useState<BatchDetail | null>(null);
  const latest = useRef(0), running = useRef(false), stop = useRef(false);

  const load = useCallback(async () => {
    const n = ++latest.current;
    setBusy(true); setErr(null);
    // Only the newest answer counts: an older, slower one must not undo a change on screen.
    try { const h = await call<Hub>(API); if (n === latest.current) setHub(h); }
    catch (e) { if (n === latest.current) setErr((e as Error).message); }
    finally { if (n === latest.current) setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = useCallback(async <T,>(body: Record<string, unknown>) => {
    const r = await post<T & { clients?: HubClient[] }>(body);
    if (r.clients) {
      if (latest.current > 0) latest.current++; // a full refresh asked for before this change is out of date
      setBusy(false);
      const now = new Map(r.clients.map((c) => [c.key, c]));
      setHub((h) => h && { ...h, clients: h.clients.map((c) => now.get(c.key) ?? c) });
    }
    return r;
  }, []);

  /** One long job at a time. */
  const start = useCallback(async (first: Job, work: (show: (j: Partial<Job>) => void) => Promise<Msg>) => {
    if (running.current) { setSaid({ ok: false, text: 'Something is already running. Let it finish, or pause it first.' }); return; }
    running.current = true; stop.current = false; setSaid(null); setJob(first);
    try { setSaid(await work((j) => setJob((x) => x && { ...x, ...j }))); }
    catch (e) { setSaid({ ok: false, text: `Stopped: ${(e as Error).message}` }); }
    finally { running.current = false; setJob(null); await load(); }
  }, [load]);

  const sendBatch = useCallback((id: string) => void start({ kind: 'send', label: 'Sending letters', done: 0, total: 1, note: 'Starting', batchId: id }, async (show) => {
    for (;;) {
      const r = await post<BatchDetail>({ do: 'sendNext', batchId: id }), b = r.batch;
      setLive(r); show({ done: b.sent + b.failed + b.cancelled, total: b.clients, note: undefined });
      if (!b.queued) return b.failed ? { ok: false, text: `Finished sending. ${b.failed} did not go; open the batch to see why.` } : { ok: true, text: `Finished. ${b.sent} ${b.sent === 1 ? 'letter has' : 'letters have'} gone.` };
      if (stop.current) return { ok: true, text: `Paused. ${b.queued} still to go.` };
    }
  }), [start]);

  const lookup = useCallback((keys: string[]) => void start({ kind: 'lookup', label: 'Asking Companies House', done: 0, total: keys.length }, async (show) => {
    let left = keys, filled = 0; const failed: string[] = [];
    while (left.length && !stop.current) {
      const r = await act<{ filled: number; failed: string[]; later: string[] }>({ do: 'lookup', keys: left.slice(0, 10) });
      filled += r.filled; failed.push(...r.failed); left = [...r.later, ...left.slice(10)];
      show({ done: keys.length - left.length, note: undefined });
      // Companies House allows 600 questions in five minutes. Wait and carry on, rather than fail.
      if (r.later.length) for (let s = 60; s > 0 && !stop.current; s--) { show({ note: `${keys.length - left.length} of ${keys.length}. Companies House limit reached, carrying on in ${s} seconds` }); await wait(1000); }
    }
    const f = failed.length ? ` Not found: ${failed.slice(0, 4).join('; ')}${failed.length > 4 ? ` and ${failed.length - 4} more` : ''}.` : '';
    return { ok: !failed.length, text: `${left.length ? 'Paused. ' : ''}${filled} ${filled === 1 ? 'client' : 'clients'} filled from Companies House.${f}` };
  }), [start, act]);

  const remind = useCallback((keys: string[]) => void start({ kind: 'remind', label: 'Sending reminders', done: 0, total: keys.length }, async (show) => {
    let sent = 0, at = 0; const failed: string[] = [];
    while (at < keys.length && !stop.current) {
      const r = await act<{ sent: number; failed: string[] }>({ do: 'remind', keys: keys.slice(at, at + 5) });
      sent += r.sent; failed.push(...r.failed); at = Math.min(keys.length, at + 5); show({ done: at });
    }
    return { ok: !failed.length, text: `${sent} ${sent === 1 ? 'reminder' : 'reminders'} sent.${failed.length ? ` Not sent: ${failed.slice(0, 4).join('; ')}${failed.length > 4 ? ` and ${failed.length - 4} more` : ''}.` : ''}` };
  }), [start, act]);

  const stopJob = useCallback(() => { stop.current = true; setJob((j) => j && { ...j, stopping: true }); }, []);
  const clearSaid = useCallback(() => setSaid(null), []);
  const on = !!job;
  useEffect(() => {
    if (!on) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [on]);
  // Leaving the hub altogether stops the job after the letter in hand.
  useEffect(() => () => { stop.current = true; }, []);

  const value = useMemo(() => ({ hub, err, busy, load, act, job, stopJob, said, clearSaid, live, sendBatch, lookup, remind }), [hub, err, busy, load, act, job, stopJob, said, clearSaid, live, sendBatch, lookup, remind]);
  return <HubCtx.Provider value={value}>{children}</HubCtx.Provider>;
}
export function useHub() {
  const c = useContext(HubCtx);
  if (!c) throw new Error('useHub outside HubProvider');
  return c;
}
