'use client';

/**
 * One copy of the Firms Overview data for every page under /staff/firms.
 * It is fetched the first time a page asks for it and kept while the partner
 * moves dashboard → list → client → task and back, so each step is instant.
 * It refreshes quietly when the partner comes back to the tab after 10 minutes,
 * or when they press Refresh; the old figures stay on screen meanwhile.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { readView, type Data } from './model';

interface FirmsData { data: Data | null; err: string | null; loadedAt: number | null; refreshing: boolean; load: () => void; ensure: () => void }
const Ctx = createContext<FirmsData | null>(null);
const STALE_MS = 10 * 60_000;

export function FirmsDataProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const started = useRef(false);
  const busy = useRef(false);

  const load = useCallback(() => {
    if (busy.current) return;
    started.current = true; busy.current = true;
    setErr(null); setRefreshing(true);
    fetch('/api/firms/overview', { cache: 'no-store' }).then(async (r) => {
      if (r.status === 403) throw new Error('The Firms Overview is for partners only.');
      if (r.status === 401) throw new Error('Your sign-in has expired. Please sign in again.');
      if (!r.ok) throw new Error(`The server could not build the overview (error ${r.status}).`);
      setData(await r.json()); setLoadedAt(Date.now());
    }).catch((e: Error) => setErr(e.message === 'Failed to fetch' ? 'No connection to the server. Check the internet and try again.' : e.message))
      .finally(() => { busy.current = false; setRefreshing(false); });
  }, []);
  const ensure = useCallback(() => { if (!started.current) load(); }, [load]);

  // Back to the tab after a while: fetch fresh figures.
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === 'visible' && loadedAt && Date.now() - loadedAt > STALE_MS) load(); };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [loadedAt, load]);

  const value = useMemo(() => ({ data, err, loadedAt, refreshing, load, ensure }), [data, err, loadedAt, refreshing, load, ensure]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The overview data (loading it on first use). */
export function useFirmsData() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useFirmsData outside FirmsDataProvider');
  const { ensure } = ctx;
  useEffect(ensure, [ensure]);
  return ctx;
}

/** Firm, look-ahead window and breadcrumb trail, from the address. */
export function useView() {
  const p = useSearchParams();
  return useMemo(() => readView(p), [p]);
}
