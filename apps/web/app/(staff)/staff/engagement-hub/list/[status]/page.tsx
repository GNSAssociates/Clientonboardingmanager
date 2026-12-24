'use client';

/**
 * Exactly the clients behind one number, with every filter and sort. Filters live in the
 * address, so Back returns to the same list. Tick clients to work on several at once.
 */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ArrowUpDown, Building2, Check, Download, Printer, Search, Send, X } from 'lucide-react';
import { firmInfo } from '../../../firms/_lib/model';
import { FirmDot, useRowNav } from '../../../firms/_lib/ui';
import { BATCH_MAX, CLIENT_TYPES, HUB_FIRMS, HUB_SERVICES, MISSING_LABEL, PAYMENTS, SAFEGUARD_LABEL, STATUS_HELP, STATUS_LABEL, safeguardsGap, serviceById, type HubClient, type HubStatus, type Missing } from '@/lib/hub-rules';
import { act, useHub, type Hub } from '../../_lib/data';
import { BASE, BackLink, HubPage, Notice, StatusPill, btn, card, clientHref, count, ctl, day, focus, money, nameOf, primary, rememberList } from '../../_lib/ui';

type SortKey = 'name' | 'firm' | 'owner' | 'status' | 'fee' | 'acc' | 'sent';
const SORTS: SortKey[] = ['name', 'firm', 'owner', 'status', 'fee', 'acc', 'sent'];
const PER = { monthly: 'a month', quarterly: 'a quarter', annually: 'a year' };
const ORDER = Object.keys(STATUS_LABEL) as HubStatus[];
const days = (d: string | null) => (d ? Math.round((Date.parse(d) - Date.now()) / 86_400_000) : null);

export default function HubListPage() {
  const { status } = useParams<{ status: string }>();
  const s = status in STATUS_LABEL ? (status as HubStatus) : null;
  return <HubPage title={s ? STATUS_LABEL[s] : 'All clients'}>{(hub) => <List key={status} hub={hub} status={s} />}</HubPage>;
}

function List({ hub, status }: { hub: Hub; status: HubStatus | null }) {
  const router = useRouter();
  const sp = useSearchParams();
  const row = useRowNav();
  const { load, busy } = useHub();
  const get = (k: string) => sp.get(k) ?? '';
  const set = (v: Record<string, string>) => {
    const p = new URLSearchParams(window.location.search);
    for (const [k, x] of Object.entries(v)) { if (x) p.set(k, x); else p.delete(k); }
    const s = p.toString(); router.replace(`${window.location.pathname}${s ? `?${s}` : ''}`, { scroll: false });
  };
  const [q, setQ] = useState(get('q'));
  useEffect(() => { if (q === get('q')) return; const t = setTimeout(() => set({ q }), 300); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const firm = get('firm'), owner = get('owner'), svc = get('svc'), src = get('src'), miss = get('miss'), pay = get('pay'), last = get('last'), due = Number(get('due')) || 0;
  const sort = (SORTS.includes(get('sort') as SortKey) ? get('sort') : 'name') as SortKey, desc = get('desc') === '1';
  const shown = Math.max(100, Number(get('show')) || 100);

  const behind = useMemo(() => hub.clients.filter((c) => !status || c.status === status), [hub, status]);
  const owners = useMemo(() => [...new Set(hub.clients.map((c) => c.owner).filter((o): o is string => !!o))].sort(), [hub]);
  const firms = useMemo(() => [...new Set(hub.clients.map((c) => c.firm))].sort((a, b) => (HUB_FIRMS.indexOf(a) + 9) % 9 - (HUB_FIRMS.indexOf(b) + 9) % 9), [hub]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const box = (c: HubClient) => c.fees.filter((f) => f.on && (!svc || f.id === svc));
    const rows = behind.filter((c) => (!firm || c.firm === firm) && (!owner || (owner === '-' ? !c.owner : c.owner === owner))
      && (!svc || box(c).length > 0) && (!src || box(c).some((f) => (src === 'none' ? f.price === null : f.price !== null && f.source === src)))
      && (!miss || c.missing.includes(miss as Missing)) && (!pay || (pay === '-' ? !c.payment : c.payment === pay))
      && (!last || (last === 'none' ? !c.lastLetter : last === 'signed' ? c.lastLetter?.status === 'accepted' : !!c.lastLetter && c.lastLetter.status !== 'accepted'))
      && (!due || ((d) => d !== null && d >= 0 && d <= due)(days(c.accountsDue)))
      && (!needle || [c.companyName, c.companyNumber, c.contactName, c.contactEmail, c.owner].some((x) => x?.toLowerCase().includes(needle))));
    const key = (c: HubClient): string | number => {
      switch (sort) {
        case 'firm': return firmInfo(c.firm).short; case 'owner': return (c.owner ?? '\uffff').toLowerCase(); case 'status': return ORDER.indexOf(c.status);
        case 'fee': return -c.annual; case 'acc': return c.accountsDue ?? '9999'; case 'sent': return c.send?.sentAt ?? '9999';
        default: return nameOf(c).toLowerCase();
      }
    };
    const dir = desc ? -1 : 1;
    return rows.map((c) => [key(c), c] as const).sort((a, b) => (a[0] < b[0] ? -dir : a[0] > b[0] ? dir : nameOf(a[1]).localeCompare(nameOf(b[1])))).map(([, c]) => c);
  }, [behind, q, firm, owner, svc, src, miss, pay, last, due, sort, desc]);

  // Only clients still on screen count as ticked: a filter must never leave a hidden client in a batch.
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const chosen = useMemo(() => list.filter((c) => ticked.has(c.key)), [list, ticked]);
  const toggle = (k: string) => setTicked((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [working, setWorking] = useState('');
  const [confirming, setConfirming] = useState(false);
  const run = async (label: string, fn: () => Promise<string>) => {
    setWorking(label); setMsg(null);
    try { setMsg({ ok: true, text: await fn() }); setTicked(new Set()); await load(); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); await load(); }
    finally { setWorking(''); }
  };
  const keys = chosen.map((c) => c.key);
  const annual = chosen.reduce((t, c) => t + c.annual, 0);
  const gaps = [...new Set(chosen.map((c) => c.firm))].map((f) => ({ f, gap: safeguardsGap(hub.compliance.find((x) => x.firm === f)) })).filter((x) => x.gap.length);

  const approve = () => run('Approving…', async () => {
    const r = await act({ do: 'approve', clients: chosen.map((c) => ({ key: c.key, print: c.print })) });
    return `${count(r.approved ?? 0, 'letter')} approved.${r.skipped ? ` ${r.skipped} not approved because details are missing or changed.` : ''}`;
  });
  const lookup = () => run('Asking Companies House…', async () => {
    let filled = 0; const failed: string[] = [];
    for (let i = 0; i < keys.length; i += 10) {
      setWorking(`Asking Companies House… ${i} of ${keys.length}`);
      const r = await act<{ filled: number; failed: string[] }>({ do: 'lookup', keys: keys.slice(i, i + 10) }); filled += r.filled; failed.push(...r.failed);
      if (r.failed.some((f) => /slow down/.test(f))) break;
    }
    return `${count(filled, 'client')} filled from Companies House.${failed.length ? ` Not filled: ${failed.slice(0, 5).join('; ')}${failed.length > 5 ? ` and ${failed.length - 5} more` : ''}.` : ''}`;
  });
  const payBy = (p: string) => run('Saving…', async () => { await act({ do: 'save', keys, set: { payment: p } }); return `${count(keys.length, 'client')} set to ${PAYMENTS[p]}.`; });
  const send = async () => {
    setWorking('Creating the batch…'); setMsg(null);
    try { const r = await act<{ batchId: string }>({ do: 'batch', keys, clients: keys.length, annual }); await load(); router.push(`${BASE}/batches/${r.batchId}?go=1`); }
    catch (e) { setConfirming(false); setMsg({ ok: false, text: (e as Error).message }); await load(); setWorking(''); }
  };

  const exportCsv = () => {
    const esc = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const head = ['Client', 'Company number', 'Firm', 'Portfolio owner', 'Status', 'Missing', 'Signatory', 'Email', 'Payment', ...HUB_SERVICES.map((s) => `${s.short} (yearly £)`), 'Total yearly fee', 'Accounts due', 'Letter sent', 'Signed', 'Check'];
    const yr = (c: HubClient, id: string) => { const f = c.fees.find((x) => x.id === id); return !f?.on || f.price === null ? '' : f.frequency === 'monthly' ? f.price * 12 : f.frequency === 'quarterly' ? f.price * 4 : f.price; };
    const rows = list.map((c) => [nameOf(c), c.companyNumber, firmInfo(c.firm).short, c.owner, STATUS_LABEL[c.status], c.missing.map((m) => MISSING_LABEL[m]).join('; '), c.contactName, c.contactEmail, PAYMENTS[c.payment] ?? '', ...HUB_SERVICES.map((s) => yr(c, s.id)), c.annual, c.accountsDue, c.send?.sentAt?.slice(0, 10), c.send?.signedAt?.slice(0, 10), c.warnings.join(' ')]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + [head, ...rows].map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `engagements-${status ?? 'all'}-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const th = (k: SortKey, l: string, right = false) => (
    <th scope="col" aria-sort={sort === k ? (desc ? 'descending' : 'ascending') : undefined} className={`font-medium px-2 py-1 ${right ? 'text-right' : 'text-left'}`}>
      <button onClick={() => set({ sort: k, desc: sort === k && !desc ? '1' : '' })} className={`inline-flex items-center gap-1 min-h-[32px] hover:text-gray-900 rounded ${focus}`}>{l}<ArrowUpDown size={11} className={sort === k ? 'text-[#1e3a8a]' : 'text-gray-400'} aria-hidden /></button>
    </th>
  );
  const pick = (k: string, label: string, v: string, opts: Array<[string, string]>) => (
    <select aria-label={label} value={v} onChange={(e) => set({ [k]: e.target.value })} className={`${ctl} max-w-full ${v ? 'border-[#1e3a8a] text-[#1e3a8a] font-medium' : ''}`}><option value="">{label}</option>{opts.map(([x, l]) => <option key={x} value={x}>{l}</option>)}</select>
  );
  const page = list.slice(0, shown), allTicked = page.length > 0 && page.every((c) => ticked.has(c.key));
  const filtered = !!(q || firm || owner || svc || src || miss || pay || last || due);
  const title = status ? STATUS_LABEL[status] : 'All clients';
  const lock = !!working || busy;

  return (
    <>
      <BackLink to={BASE} label="Overview" />
      <header>
        <h1 className="text-2xl font-bold text-gray-900">{title} <span className="font-normal text-gray-600 tabular-nums">({list.length.toLocaleString('en-GB')}{filtered ? ` of ${behind.length.toLocaleString('en-GB')}` : ''})</span></h1>
        <p className="text-sm text-gray-600 mt-1">{status ? STATUS_HELP[status] : 'Every client from the CRM and onboarding.'} Fees shown: {money(list.reduce((t, c) => t + c.annual, 0))} a year before VAT.</p>
      </header>
      <Notice m={msg} />

      <section className={`${card} overflow-hidden`}>
        <div className="p-3 border-b border-gray-100 flex flex-wrap gap-2 print:hidden">
          <div className="relative w-full sm:w-60"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" placeholder="Company, number, person, email…" className={`${ctl} w-full pl-8`} /></div>
          {pick('firm', 'Any firm', firm, firms.map((f) => [f, firmInfo(f).label]))}
          {pick('owner', 'Any portfolio owner', owner, [['-', 'No owner yet'], ...owners.map((o): [string, string] => [o, o])])}
          {pick('svc', 'Any service', svc, HUB_SERVICES.map((s) => [s.id, s.name]))}
          {pick('src', 'Any fee source', src, [['crm', 'Fee from CRM'], ['letter', 'Fee from last letter'], ['typed', 'Fee typed here'], ['none', 'No fee yet']])}
          {pick('miss', 'Anything missing', miss, Object.entries(MISSING_LABEL))}
          {pick('pay', 'Any payment', pay, [...Object.entries(PAYMENTS), ['-', 'Not chosen']])}
          {pick('last', 'Any last letter', last, [['signed', 'Last letter signed'], ['open', 'Last letter not signed'], ['none', 'No letter on platform']])}
          {pick('due', 'Accounts due any time', get('due'), [['30', 'Accounts due in 30 days'], ['60', 'Accounts due in 60 days'], ['90', 'Accounts due in 90 days'], ['180', 'Accounts due in 180 days']])}
          {filtered && <button onClick={() => { setQ(''); router.replace(window.location.pathname, { scroll: false }); }} className={btn}><X size={13} aria-hidden /> Clear filters</button>}
          <div className="flex gap-2 sm:ml-auto"><button onClick={exportCsv} className={btn}><Download size={13} aria-hidden /> CSV</button><button onClick={() => window.print()} className={btn}><Printer size={13} aria-hidden /> Print</button></div>
        </div>

        {(chosen.length > 0 || working) && (
          <div className="sticky top-14 z-20 p-3 bg-blue-50 border-b border-blue-100 flex flex-wrap items-center gap-2 print:hidden">
            <p className="text-sm font-semibold text-[#1e3a8a] mr-1" aria-live="polite">{working || `${count(chosen.length, 'client')} ticked`}</p>
            <button onClick={lookup} disabled={lock} className={btn}><Building2 size={13} aria-hidden /> Fill from Companies House</button>
            <button onClick={() => payBy('dd')} disabled={lock} className={btn}>Pay by Direct Debit</button>
            <button onClick={() => payBy('manual')} disabled={lock} className={btn}>Pay by invoice</button>
            {chosen.some((c) => c.status === 'check') && <button onClick={approve} disabled={lock} className={primary}><Check size={14} aria-hidden /> Approve {chosen.filter((c) => c.status === 'check').length}</button>}
            {chosen.length > 0 && chosen.every((c) => c.status === 'ready') && <button onClick={() => { setMsg(null); setConfirming(true); }} disabled={lock || chosen.length > BATCH_MAX} className={primary}><Send size={14} aria-hidden /> Send {chosen.length}…</button>}
            {chosen.length > BATCH_MAX && chosen.every((c) => c.status === 'ready') && <span className="text-sm text-amber-900">Up to {BATCH_MAX} in one batch.</span>}
            <button onClick={() => setTicked(new Set())} disabled={lock} className={`text-sm underline min-h-[36px] px-2 rounded ${focus}`}>Untick all</button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-600"><tr>
              <th scope="col" className="pl-4 pr-1 w-10 text-left print:hidden"><label className="inline-flex items-center justify-center w-8 h-8"><input type="checkbox" checked={allTicked} aria-label={`Tick the ${page.length} clients shown`} onChange={() => setTicked(allTicked ? new Set() : new Set(page.map((c) => c.key)))} className="w-4 h-4 accent-[#1e3a8a]" /></label></th>
              {th('name', 'Client')}{th('firm', 'Firm')}{th('owner', 'Owner')}<th scope="col" className="text-left font-medium px-2 py-1">Services and fees</th>{th('fee', 'Fee / yr', true)}{th('acc', 'Accounts due')}{th('status', 'Status')}
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {page.map((c) => (
                <tr key={c.key} {...row(clientHref(c))} onClickCapture={rememberList}>
                  <td className="pl-4 pr-1 print:hidden"><label className="inline-flex items-center justify-center w-8 h-8 cursor-pointer" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={ticked.has(c.key)} onChange={() => toggle(c.key)} aria-label={`Tick ${nameOf(c)}`} className="w-4 h-4 accent-[#1e3a8a]" /></label></td>
                  <td className="px-2 py-2 min-w-[12rem]"><Link href={clientHref(c)} prefetch={false} className={`font-medium text-gray-900 hover:text-[#1e3a8a] rounded ${focus}`}>{nameOf(c)}</Link>
                    <p className="text-xs text-gray-600">{[c.companyNumber, c.contactName].filter(Boolean).join(' · ') || CLIENT_TYPES[c.clientType] || 'no details yet'}</p></td>
                  <td className="px-2 py-2"><FirmDot f={c.firm} /></td>
                  <td className="px-2 py-2 text-xs text-gray-700">{c.owner ?? <span className="text-gray-500">No owner yet</span>}</td>
                  <td className="px-2 py-2"><div className="flex flex-wrap gap-1">{c.fees.filter((f) => f.on).map((f) => <span key={f.id} className={`text-xs px-1.5 py-0.5 rounded ${f.price === null ? 'bg-amber-50 text-amber-900' : 'bg-gray-100 text-gray-800'}`}>{serviceById(f.id)!.short} {f.price === null ? 'no fee' : `${money(f.price)} ${PER[f.frequency]}`}</span>)}</div></td>
                  <td className="px-2 py-2 text-right tabular-nums">{c.annual ? money(c.annual) : <span className="text-gray-500">—</span>}</td>
                  <td className="px-2 py-2 text-xs whitespace-nowrap">{day(c.accountsDue)}</td>
                  <td className="px-2 py-2"><StatusPill s={c.status} />
                    <p className="text-xs text-gray-600 mt-0.5 max-w-[16rem]">{c.status === 'missing' ? c.missing.map((m) => MISSING_LABEL[m]).join(', ') : c.status === 'excluded' ? c.excludedReason : c.status === 'sent' ? day(c.send?.sentAt) : c.status === 'signed' ? day(c.send?.signedAt) : c.status === 'failed' ? c.send?.error : c.approvalLapsed ? 'Changed since it was approved' : c.warnings.length ? `${c.warnings.length} to check` : ''}</p></td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={8} className="px-4 py-10 text-center text-gray-600">{behind.length ? 'No clients match these filters. Clear them to see everyone.' : 'No clients here right now.'}</td></tr>}
            </tbody>
          </table>
        </div>
        {list.length > shown && <div className="p-3 border-t border-gray-100 flex items-center justify-between gap-2 text-sm text-gray-600 print:hidden"><span>Showing {shown} of {list.length.toLocaleString('en-GB')}</span><button onClick={() => set({ show: String(shown + 200) })} className={btn}>Show more</button></div>}
      </section>

      {confirming && (
        <Confirm onClose={() => setConfirming(false)} busy={!!working}>
          <h2 id="hub-confirm" className="text-lg font-bold text-gray-900">Send {count(chosen.length, 'engagement letter')}?</h2>
          <p className="text-sm text-gray-700 mt-1">Each client is emailed a link to read and sign. Emails cannot be taken back.</p>
          <dl className="mt-3 text-sm grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            {[...new Set(chosen.map((c) => c.firm))].map((f) => <Line key={f} k={firmInfo(f).label} v={count(chosen.filter((c) => c.firm === f).length, 'client')} />)}
            <Line k="Total yearly fees" v={`${money(annual)} before VAT`} />
            <Line k="Asked for a Direct Debit" v={count(chosen.filter((c) => c.payment === 'dd').length, 'client')} />
          </dl>
          <ul className="mt-3 max-h-48 overflow-y-auto border border-gray-200 rounded-lg divide-y divide-gray-100 text-sm">{chosen.map((c) => <li key={c.key} className="px-3 py-1.5"><div className="flex justify-between gap-3"><span>{nameOf(c)}</span><span className="tabular-nums">{money(c.annual)}</span></div><span className="text-xs text-gray-600">{c.contactName} · {c.contactEmail}</span>{c.warnings.length > 0 && <span className="block text-xs text-amber-900">{c.warnings.join(' ')}</span>}</li>)}</ul>
          {gaps.length > 0 && <p className="mt-3 text-sm text-red-800 rounded-lg bg-red-50 border border-red-200 p-2">{gaps.map((g) => `${firmInfo(g.f).label} cannot send yet: ${g.gap.map((x) => SAFEGUARD_LABEL[x]).join(', ')}.`).join(' ')} <Link href={`${BASE}/safeguards`} className="underline font-semibold">Open data safeguards</Link></p>}
          <div className="mt-4 flex justify-end gap-2"><button onClick={() => setConfirming(false)} disabled={!!working} className={btn}>Go back</button><button onClick={send} disabled={!!working || gaps.length > 0} className={primary}><Send size={14} aria-hidden /> {working || `Send ${count(chosen.length, 'letter')}`}</button></div>
        </Confirm>
      )}
    </>
  );
}

const Line = ({ k, v }: { k: string; v: string }) => <><dt className="text-gray-600">{k}</dt><dd className="font-semibold text-gray-900 text-right">{v}</dd></>;

/** A real dialog: the browser keeps focus inside it and Escape closes it. */
function Confirm({ children, onClose, busy }: { children: React.ReactNode; onClose: () => void; busy: boolean }) {
  const [el, setEl] = useState<HTMLDialogElement | null>(null);
  useEffect(() => { if (el && !el.open) el.showModal(); }, [el]);
  return <dialog ref={setEl} aria-labelledby="hub-confirm" onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }} className="w-full max-w-lg rounded-2xl p-5 shadow-xl backdrop:bg-black/40">{children}</dialog>;
}
