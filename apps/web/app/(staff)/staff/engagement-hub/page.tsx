'use client';

/** Engagement Hub overview: numbers only. Each number opens the list of exactly those clients. */

import { useMemo } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, ChevronRight } from 'lucide-react';
import { firmInfo } from '../firms/_lib/model';
import { Tile, FirmDot } from '../firms/_lib/ui';
import { HUB_FIRMS, HUB_SERVICES, MISSING_LABEL, SAFEGUARD_LABEL, STATUS_LABEL, safeguardsGap, type HubStatus, type Missing } from '@/lib/hub-rules';
import type { Hub } from './_lib/data';
import { BASE, HubPage, RefreshButton, card, count, ctl, day, focus, listHref, money } from './_lib/ui';

export default function HubOverviewPage() { return <HubPage title="Overview">{(hub) => <Overview hub={hub} />}</HubPage>; }

const TILES: Array<[HubStatus, string, 'plain' | 'red' | 'amber' | 'green' | 'grey']> = [
  ['missing', 'fill these in first', 'amber'], ['check', 'check fees and approve', 'plain'], ['ready', 'can go in a batch', 'green'], ['queued', 'going out', 'grey'],
  ['sent', 'waiting for the client', 'amber'], ['signed', 'all done', 'green'], ['expired', 'send a new one', 'red'], ['failed', 'needs a look', 'red'],
];

function Overview({ hub }: { hub: Hub }) {
  const router = useRouter();
  const raw = useSearchParams().get('firm') ?? '';
  const firms = useMemo(() => [...HUB_FIRMS, ...[...new Set(hub.clients.map((c) => c.firm))].filter((f) => !HUB_FIRMS.includes(f)).sort()], [hub]);
  const firm = firms.includes(raw) ? raw : '';
  const base = useMemo(() => hub.clients.filter((c) => !firm || c.firm === firm), [hub, firm]);
  const f = firm ? `?firm=${firm}` : '', and = firm ? '&' : '?';
  const n = (s: HubStatus) => base.filter((c) => c.status === s).length;
  const open = base.filter((c) => c.status === 'missing');
  const blocked = hub.compliance.filter((c) => !firm || c.firm === firm).map((c) => ({ firm: c.firm, gap: safeguardsGap(c) })).filter((x) => x.gap.length);
  const priced = base.filter((c) => c.status !== 'excluded');

  return (
    <>
      <header className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-2xl font-bold text-gray-900">Engagement Hub</h1>
          <p className="text-sm text-gray-600 mt-1">{count(base.length, 'client')} from the CRM and onboarding · CRM last updated {day(hub.lastSynced)}</p>
        </div>
        <select aria-label="Firm" value={firm} onChange={(e) => router.replace(e.target.value ? `${BASE}?firm=${e.target.value}` : BASE, { scroll: false })} className={ctl}>
          <option value="">All firms</option>{firms.map((x) => <option key={x} value={x}>{firmInfo(x).label}</option>)}
        </select>
        <RefreshButton />
      </header>

      {blocked.length > 0 ? (
        <section className="rounded-2xl border border-red-200 bg-red-50 p-4" aria-labelledby="hub-blocked">
          <h2 id="hub-blocked" className="font-semibold text-red-900 flex items-center gap-2"><AlertTriangle size={16} aria-hidden /> Sending is off until the Nepal paperwork is recorded</h2>
          <ul className="mt-2 text-sm text-red-900 space-y-1">{blocked.map((b) => <li key={b.firm}><strong>{firmInfo(b.firm).label}:</strong> {b.gap.map((g) => SAFEGUARD_LABEL[g]).join(' · ')}</li>)}</ul>
          <Link href={`${BASE}/safeguards`} className={`mt-3 inline-flex items-center gap-1 min-h-[36px] text-sm font-semibold text-red-900 underline rounded ${focus}`}>Open data safeguards <ChevronRight size={14} aria-hidden /></Link>
        </section>
      ) : (
        <p className="flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-900"><CheckCircle2 size={15} aria-hidden /> The Nepal paperwork is recorded, so approved letters can be sent.</p>
      )}

      <section aria-label="Where every client's letter is" className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {TILES.map(([s, sub, tone]) => <Tile key={s} to={listHref(s, f)} label={STATUS_LABEL[s]} value={n(s)} sub={sub} tone={tone} />)}
      </section>

      <div className="grid lg:grid-cols-2 gap-5">
        <section className={`${card} p-4`}>
          <h2 className="font-semibold text-gray-900">What is missing</h2>
          <p className="text-xs text-gray-600">A client can be in more than one line.</p>
          <ul className="mt-2 divide-y divide-gray-100">
            {(Object.keys(MISSING_LABEL) as Missing[]).map((m) => {
              const k = open.filter((c) => c.missing.includes(m)).length;
              return k > 0 && <li key={m}><NumberRow to={listHref('missing', `${f}${and}miss=${m}`)} label={MISSING_LABEL[m]} n={k} /></li>;
            })}
            {!open.length && <li className="py-3 text-sm text-gray-600">Nothing. Every client has what the letter needs.</li>}
          </ul>
        </section>
        <section className={`${card} p-4`}>
          <h2 className="font-semibold text-gray-900">Fees by service</h2>
          <p className="text-xs text-gray-600">{hub.sources.fees ? 'CRM fees fill the boxes. Anything typed here comes first.' : 'The CRM does not share fees yet, so these come from the last letter or are typed here.'}</p>
          <ul className="mt-2 divide-y divide-gray-100">
            {HUB_SERVICES.map((s) => {
              const on = priced.filter((c) => c.fees.some((x) => x.id === s.id && x.on));
              const no = on.filter((c) => c.fees.some((x) => x.id === s.id && x.price === null)).length;
              return on.length > 0 && <li key={s.id}><NumberRow to={listHref('all', `${f}${and}svc=${s.id}`)} label={s.name} n={on.length} note={no ? `${no.toLocaleString('en-GB')} without a fee` : undefined} /></li>;
            })}
          </ul>
          <p className="mt-3 pt-3 border-t border-gray-100 text-sm text-gray-700 flex justify-between gap-3"><span>Total yearly fees known, before VAT</span><strong className="tabular-nums">{money(priced.reduce((t, c) => t + c.annual, 0))}</strong></p>
        </section>
      </div>

      {!firm && (
        <section className={`${card} overflow-x-auto`}>
          <table className="w-full text-sm">
            <caption className="text-left font-semibold text-gray-900 px-4 pt-4 pb-2">Firm by firm</caption>
            <thead className="bg-gray-50 text-xs text-gray-600"><tr><th scope="col" className="text-left font-medium px-4 py-2">Firm</th>{TILES.filter(([s]) => s !== 'queued').map(([s]) => <th key={s} scope="col" className="text-right font-medium px-3 py-2 whitespace-nowrap">{STATUS_LABEL[s]}</th>)}<th scope="col" className="text-right font-medium px-3 py-2 whitespace-nowrap">Left out</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {firms.map((x) => {
                const cs = hub.clients.filter((c) => c.firm === x);
                return cs.length > 0 && (
                  <tr key={x}>
                    <th scope="row" className="text-left px-4 py-2 font-medium"><FirmDot f={x} /></th>
                    {[...TILES.filter(([s]) => s !== 'queued').map(([s]) => s), 'excluded' as HubStatus].map((s) => {
                      const k = cs.filter((c) => c.status === s).length;
                      return <td key={s} className="text-right px-3 py-1 tabular-nums">{k ? <Link href={listHref(s, `?firm=${x}`)} aria-label={`${firmInfo(x).label}, ${STATUS_LABEL[s]}: ${k}`} className={`inline-flex items-center justify-end min-w-[44px] min-h-[36px] font-semibold text-[#1e3a8a] hover:underline rounded ${focus}`}>{k.toLocaleString('en-GB')}</Link> : <span className="text-gray-500">0</span>}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
      <p className="text-sm"><Link href={listHref('all', f)} className={`text-[#1e3a8a] font-semibold hover:underline inline-flex items-center gap-1 min-h-[36px] rounded ${focus}`}>All {count(base.length, 'client')} <ChevronRight size={14} aria-hidden /></Link>{firm && n('excluded') > 0 && <Link href={listHref('excluded', f)} className={`ml-4 text-[#1e3a8a] hover:underline rounded ${focus}`}>{n('excluded')} left out</Link>}</p>
    </>
  );
}

function NumberRow({ to, label, n, note }: { to: string; label: string; n: number; note?: string }) {
  return (
    <Link href={to} className={`flex items-center gap-2 min-h-[44px] text-sm rounded hover:bg-blue-50/50 ${focus}`}>
      <span className="text-gray-800">{label}{note && <span className="block text-xs text-amber-800">{note}</span>}</span>
      <span className="ml-auto font-semibold tabular-nums text-gray-900">{n.toLocaleString('en-GB')}</span><ChevronRight size={13} className="text-gray-400" aria-hidden />
    </Link>
  );
}
