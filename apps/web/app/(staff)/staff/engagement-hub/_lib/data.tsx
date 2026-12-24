'use client';

/** One copy of the hub's data for all its pages, and the single way to change it. */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { FirmCompliance, HubClient } from '@/lib/hub-rules';

export interface Batch { id: string; createdBy: string; createdAt: string; clients: number; annual: number; queued: number; sending: number; sent: number; failed: number; cancelled: number; signed: number }
export interface Item { id: string; clientKey: string; clientName: string | null; firm: string; email: string; annual: number; state: string; error: string | null; token: string | null; sentAt: string | null; signedAt: string | null }
export interface Hub {
  clients: HubClient[]; compliance: FirmCompliance[]; batches: Batch[]; lastSynced: string | null;
  sources: { fees: boolean; contacts: boolean; owners: boolean };
}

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
export const getBatch = (id: string) => call<{ batch: Batch; items: Item[] }>(`${API}?batch=${encodeURIComponent(id)}`);
export const act = <T = Record<string, number>>(body: Record<string, unknown>) => call<T>(API, body);

interface Ctx { hub: Hub | null; err: string | null; busy: boolean; load: () => Promise<void> }
const HubCtx = createContext<Ctx | null>(null);

export function HubProvider({ children }: { children: React.ReactNode }) {
  const [hub, setHub] = useState<Hub | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const n = ++latest.current;
    setBusy(true); setErr(null);
    // Only the newest answer counts: an older, slower one must not undo a change on screen.
    try { const h = await call<Hub>(API); if (n === latest.current) setHub(h); }
    catch (e) { if (n === latest.current) setErr((e as Error).message); }
    finally { if (n === latest.current) setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const value = useMemo(() => ({ hub, err, busy, load }), [hub, err, busy, load]);
  return <HubCtx.Provider value={value}>{children}</HubCtx.Provider>;
}
export function useHub() {
  const c = useContext(HubCtx);
  if (!c) throw new Error('useHub outside HubProvider');
  return c;
}
