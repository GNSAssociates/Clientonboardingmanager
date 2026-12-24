'use client';

/**
 * Every client, by stage and group. A client opens beside the list, so the place in the
 * list is never lost. Filters live in the address, so Back and shared links work.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowUpDown, BellRing, Building2, Check, ChevronLeft, ChevronRight, Download, PoundSterling, Search, Send, SlidersHorizontal, UserPlus, X } from 'lucide-react';
import { firmInfo } from '@/app/(staff)/staff/firms/_lib/model';
import type { FeeFrequency } from '@/lib/fees';
import { HEADINGS, WIDTHS, toRow } from '@/lib/hub-import';
import { BATCH_MAX, CLIENT_TYPES, GROUP_LABEL, HUB_FIRMS, HUB_SERVICES, MISSING_LABEL, PAYMENTS, SAFEGUARD_LABEL, STATUS_LABEL, canRemind, groupOf, isOpen, safeguardsGap, serviceById, type Group, type HubClient, type HubStatus, type Missing } from '@/lib/hub-rules';
import { writeXlsx } from '@/lib/sheet-lite';
import { ClientEditor, FREQ, toNumber } from '../_lib/editor';
import { useHub, type Hub, type Msg } from '../_lib/data';
import { BASE, Dialog, Firm, HubPage, Notice, StatusPill, XLSX, btn, card, count, ctl, day, download, focus, money, nameOf, num, primary, soft } from '../_lib/ui';

const STAGES: Array<[string, string, HubStatus[]]> = [
  ['', 'All', []], ['fill', 'Fill in', ['missing']], ['approve', 'Approve', ['check']], ['send', 'Ready to send', ['ready']], ['going', 'Going out', ['queued']],
  ['waiting', 'Waiting', ['sent']], ['signed', 'Signed', ['signed']], ['problems', 'Problems', ['failed', 'expired']], ['out', 'Left out', ['excluded']],
];
type SortKey = 'name' | 'firm' | 'status' | 'fee' | 'acc' | 'sent';
const SORTS: Array<[SortKey, string]> = [['name', 'Name'], ['fee', 'Highest fee'], ['acc', 'Accounts due soonest'], ['sent', 'Sent longest ago'], ['status', 'Status'], ['firm', 'Firm']];
const ORDER = Object.keys(STATUS_LABEL) as HubStatus[];
const PAGE = 100;

export default function ClientsPage() { return <HubPage title="Clients" wide>{(hub) => <Clients hub={hub} />}</HubPage>; }

function Clients({ hub }: { hub: Hub }) {
  const sp = useSearchParams(), router = useRouter();
  const { act, load, job, lookup, remind, sendBatch } = useHub();
  const get = (k: string) => sp.get(k) ?? '';
  /** Written straight to the address bar: no round trip to the server for a filter. */
  const set = useCallback((v: Record<string, string>, push = false) => {
    const p = new URLSearchParams(window.location.search);
    for (const [k, x] of Object.entries(v)) { if (x) p.set(k, x); else p.delete(k); }
    const s = p.toString(); window.history[push ? 'pushState' : 'replaceState'](null, '', `${window.location.pathname}${s ? `?${s}` : ''}`);
  }, []);
  const [q, setQ] = useState(get('q'));
  const inUrl = get('q');
  useEffect(() => { if (q === inUrl) return; const t = setTimeout(() => set({ q }), 200); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const stage = STAGES.find(([s]) => s === get('stage')) ?? STAGES[0]!, group = get('group') as Group | '', firm = get('firm'), owner = get('owner');
  const svc = get('svc'), src = get('src'), miss = get('miss'), pay = get('pay'), last = get('last'), due = Number(get('due')) || 0;
  const sort = (SORTS.some(([s]) => s === get('sort')) ? get('sort') : 'name') as SortKey, openKey = get('open');
  const extra = [svc, src, miss, pay, last, owner, due].filter(Boolean).length;
  const [more, setMore] = useState(extra > 0);
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [q, stage, group, firm, svc, src, miss, pay, last, due, owner, sort]);

  const owners = useMemo(() => [...new Set(hub.clients.map((c) => c.owner).filter((o): o is string => !!o))].sort(), [hub]);
  const firms = useMemo(() => [...HUB_FIRMS, ...[...new Set(hub.clients.map((c) => c.firm))].filter((f) => !HUB_FIRMS.includes(f)).sort()], [hub]);
  // Everything but the stage, so each stage tab can show how many it would hold.
  const matching = useMemo(() => {
    const needle = q.trim().toLowerCase(), box = (c: HubClient) => c.fees.filter((f) => f.on && (!svc || f.id === svc));
    const inDays = (d: string | null) => (d ? Math.round((Date.parse(d) - Date.now()) / 86_400_000) : null);
    return hub.clients.filter((c) => (!group || groupOf(c.clientType) === group) && (!firm || c.firm === firm) && (!owner || (owner === '-' ? !c.owner : c.owner === owner))
      && (!svc || box(c).length > 0) && (!src || box(c).some((f) => (src === 'none' ? f.price === null : f.price !== null && f.source === src)))
      && (!miss || c.missing.includes(miss as Missing)) && (!pay || (pay === '-' ? !c.payment : c.payment === pay))
      && (!last || (last === 'none' ? !c.lastLetter : last === 'signed' ? c.lastLetter?.status === 'accepted' : !!c.lastLetter && c.lastLetter.status !== 'accepted'))
      && (!due || ((d) => d !== null && d >= 0 && d <= due)(inDays(c.accountsDue)))
      && (!needle || [c.companyName, c.companyNumber, c.contactName, c.contactEmail, c.owner, c.utr].some((x) => x?.toLowerCase().includes(needle))));
  }, [hub, q, group, firm, owner, svc, src, miss, pay, last, due]);
  const list = useMemo(() => {
    const key = (c: HubClient): string | number => sort === 'firm' ? firmInfo(c.firm).short : sort === 'status' ? ORDER.indexOf(c.status) : sort === 'fee' ? -c.annual : sort === 'acc' ? c.accountsDue ?? '9999' : sort === 'sent' ? c.send?.sentAt ?? '9999' : '';
    return matching.filter((c) => !stage[2].length || stage[2].includes(c.status)).map((c) => [key(c), nameOf(c), c] as const)
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1].localeCompare(b[1]))).map(([, , c]) => c);
  }, [matching, stage, sort]);
  const inStage = (s: HubStatus[]) => (s.length ? matching.filter((c) => s.includes(c.status)).length : matching.length);

  // Only clients still in the list count as ticked: a filter must never leave a hidden client in a send.
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const lastTick = useRef<number | null>(null);
  const chosen = useMemo(() => list.filter((c) => ticked.has(c.key)), [list, ticked]);
  const page = list.slice(0, shown), allTicked = list.length > 0 && chosen.length === list.length;
  const toggle = (i: number, range: boolean) => {
    const from = range && lastTick.current !== null ? Math.min(lastTick.current, i) : i, to = range && lastTick.current !== null ? Math.max(lastTick.current, i) : i;
    const on = !ticked.has(list[i]!.key);
    setTicked((s) => { const n = new Set(s); for (let x = from; x <= to; x++) { if (on) n.add(list[x]!.key); else n.delete(list[x]!.key); } return n; });
    lastTick.current = i;
  };

  // The client beside the list. Its place is remembered, so "next" still works once it leaves this stage.
  const opened = hub.clients.find((c) => c.key === openKey) ?? null;
  const place = useRef(0), at = list.findIndex((c) => c.key === openKey);
  useEffect(() => { if (at >= 0) place.current = at; }, [at]);
  const dirty = useRef(false);
  const safe = () => !dirty.current || window.confirm('Leave without saving your changes?');
  const open = (k: string, ask = true) => { if (!ask || safe()) { dirty.current = false; set({ open: k }, !openKey && !!k); } };
  const nextKey = at >= 0 ? list[at + 1]?.key : list[Math.min(place.current, list.length - 1)]?.key;
  const prevKey = at > 0 ? list[at - 1]?.key : undefined;
  const after = () => open(nextKey && nextKey !== openKey ? nextKey : '', false);

  const [msg, setMsg] = useState<Msg | null>(null);
  const [working, setWorking] = useState('');
  const [dialog, setDialog] = useState<'send' | 'fee' | 'out' | null>(null);
  const busy = !!working || !!job;
  const run = async (label: string, fn: () => Promise<string>) => {
    setWorking(label); setMsg(null);
    try { setMsg({ ok: true, text: await fn() }); setTicked(new Set()); setDialog(null); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); setDialog(null); }
    finally { setWorking(''); }
  };
  /** In lots of 200, so a thousand clients never make one enormous request. */
  const each = async (keys: string[], body: Record<string, unknown>) => { for (let i = 0; i < keys.length; i += 200) await act({ ...body, keys: keys.slice(i, i + 200) }); };
  const editable = chosen.filter((c) => isOpen(c.status)), toApprove = chosen.filter((c) => c.status === 'check'), ready = chosen.filter((c) => c.status === 'ready');
  const now = Date.now(), chase = chosen.filter((c) => canRemind(c, now)), askable = editable.filter((c) => c.companyNumber);
  const setAll = (v: Record<string, string>, what: string) => run('Saving…', async () => { await each(editable.map((c) => c.key), { do: 'save', set: v }); return `${count(editable.length, 'client')} set to ${what}.`; });
  const approve = () => {
    const flagged = toApprove.filter((c) => c.warnings.length).length;
    if (!window.confirm(`Approve ${count(toApprove.length, 'letter')} worth ${money(toApprove.reduce((t, c) => t + c.annual, 0))} a year, without opening each one?${flagged ? ` ${flagged} of them ${flagged === 1 ? 'has' : 'have'} something to check.` : ''}`)) return;
    void run('Approving…', async () => {
      let ok = 0, no = 0;
      for (let i = 0; i < toApprove.length; i += 200) { const r = await act({ do: 'approve', clients: toApprove.slice(i, i + 200).map((c) => ({ key: c.key, print: c.print })) }); ok += r.approved ?? 0; no += r.skipped ?? 0; }
      return `${count(ok, 'letter')} approved.${no ? ` ${no} not approved because details changed.` : ''}`;
    });
  };
  const send = async (cs: HubClient[]) => {
    setWorking('Creating the batch…'); setMsg(null);
    try {
      const r = await act<{ batchId: string }>({ do: 'batch', keys: cs.map((c) => c.key), clients: cs.length, annual: cs.reduce((t, c) => t + c.annual, 0) });
      sendBatch(r.batchId); router.push(`${BASE}/batches/${r.batchId}`);
    } catch (e) { setDialog(null); setMsg({ ok: false, text: (e as Error).message }); setWorking(''); await load(); }
  };
  const exportXlsx = () => {
    const rows = list.map((c) => [...toRow(c), STATUS_LABEL[c.status], c.missing.map((m) => MISSING_LABEL[m]).join('; '), c.annual, c.owner ?? '', c.accountsDue ?? '', c.send?.sentAt?.slice(0, 10) ?? '', c.send?.signedAt?.slice(0, 10) ?? '', c.warnings.join(' ')]);
    download(`engagement-clients-${new Date().toISOString().slice(0, 10)}.xlsx`, writeXlsx({ rows: [[...HEADINGS, 'Status', 'Still missing', 'Total a year', 'Portfolio owner', 'Accounts due', 'Letter sent', 'Signed', 'To check'], ...rows], widths: [...WIDTHS, 18, 30, 14, 20, 14, 14, 14, 50] }) as BlobPart, XLSX);
  };

  const pick = (k: string, label: string, v: string, opts: Array<[string, string]>) => (
    <select aria-label={label} value={v} onChange={(e) => set({ [k]: e.target.value })} className={`${ctl} max-w-full ${v ? '!border-[#0f5c4d] !bg-[#eaf5ef] font-semibold' : ''}`}><option value="">{label}</option>{opts.map(([x, l]) => <option key={x} value={x}>{l}</option>)}</select>
  );
  const filtered = !!(q || group || firm || extra), chip = 'h-9 px-3 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap';
  const dark = 'inline-flex items-center gap-1.5 h-10 px-3 rounded-xl text-sm font-semibold bg-white/10 hover:bg-white/20 disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9f26b]';

  return (
    <div>
      <div className="space-y-4">
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight mr-auto">Clients <span className={`font-normal tabular-nums ${soft}`}>{num(list.length)}</span></h1>
          <button onClick={exportXlsx} disabled={!list.length} className={btn}><Download size={15} aria-hidden /> Excel</button>
          <Link href={`${BASE}/add`} className={btn}><UserPlus size={15} aria-hidden /> Add clients</Link>
        </header>

        <div className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-[#d3dcd6] [scrollbar-width:none]" role="group" aria-label="Stage">
          {STAGES.map(([s, label, st]) => { const n = inStage(st), on = s === stage[0]; return (n > 0 || on || !['going', 'problems', 'out'].includes(s)) && (
            <button key={s} aria-pressed={on} onClick={() => set({ stage: s })} className={`h-11 px-3 text-sm whitespace-nowrap border-b-[3px] ${on ? 'border-[#0f5c4d] font-bold text-[#0f5c4d]' : `border-transparent font-medium ${soft} hover:text-[#14211e]`} ${focus}`}>{label} <span className="tabular-nums font-normal">{num(n)}</span></button>); })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-60"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5b6b63]" aria-hidden /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search clients" placeholder="Name, number, email or UTR" className={`${ctl} w-full pl-9`} /></div>
          <div className="flex p-0.5 rounded-xl bg-[#e3e9e4] overflow-x-auto" role="group" aria-label="Client group">
            {([['', 'Everyone'], ...Object.entries(GROUP_LABEL)] as Array<[string, string]>).filter(([g]) => g !== 'unknown' || hub.clients.some((c) => groupOf(c.clientType) === 'unknown')).map(([g, l]) => <button key={g} aria-pressed={group === g} onClick={() => set({ group: g })} className={`${chip} ${group === g ? 'bg-white shadow-sm text-[#0f5c4d]' : soft} ${focus}`}>{l}</button>)}
          </div>
          {pick('firm', 'All firms', firm, firms.map((f) => [f, firmInfo(f).label]))}
          <button onClick={() => setMore(!more)} aria-expanded={more} className={btn}><SlidersHorizontal size={15} aria-hidden /> Filters{extra ? ` (${extra})` : ''}</button>
          <label className={`ml-auto flex items-center gap-1.5 text-sm ${soft}`}><ArrowUpDown size={14} aria-hidden /><span className="sr-only">Sort by</span><select value={sort} onChange={(e) => set({ sort: e.target.value === 'name' ? '' : e.target.value })} className={ctl}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        {more && <div className="flex flex-wrap gap-2 rounded-2xl bg-[#e9eeea] p-3">
          {pick('miss', 'Anything missing', miss, Object.entries(MISSING_LABEL))}{pick('svc', 'Any service', svc, HUB_SERVICES.map((s) => [s.id, s.name]))}
          {pick('src', 'Any fee source', src, [['crm', 'Fee from CRM'], ['letter', 'Fee from last letter'], ['typed', 'Fee typed here'], ['none', 'No fee yet']])}
          {pick('pay', 'Any payment', pay, [...Object.entries(PAYMENTS), ['-', 'Not chosen']])}{pick('last', 'Any last letter', last, [['signed', 'Last letter signed'], ['open', 'Last letter not signed'], ['none', 'No letter on file']])}
          {pick('due', 'Accounts due any time', get('due'), [['30', 'Accounts due in 30 days'], ['60', 'Accounts due in 60 days'], ['90', 'Accounts due in 90 days'], ['180', 'Accounts due in 180 days']])}
          {owners.length > 0 && pick('owner', 'Any portfolio owner', owner, [['-', 'No owner yet'], ...owners.map((o): [string, string] => [o, o])])}
        </div>}
        {filtered && <button onClick={() => { setQ(''); set(Object.fromEntries(['q', 'group', 'firm', 'svc', 'src', 'miss', 'pay', 'last', 'due', 'owner'].map((k) => [k, '']))); }} className={`inline-flex items-center gap-1 text-sm font-semibold text-[#0f5c4d] underline min-h-[32px] rounded ${focus}`}><X size={14} aria-hidden /> Clear filters</button>}
        <Notice m={msg} onClose={() => setMsg(null)} />

        <div className={`${card} overflow-hidden`}>
          <div className={`flex items-center gap-3 pl-3 pr-4 h-11 bg-[#f7f9f5] border-b border-[#dfe5e0] text-sm ${soft}`}>
            <label className="flex items-center gap-2 min-h-[40px]"><input type="checkbox" checked={allTicked} disabled={!list.length} onChange={() => setTicked(allTicked ? new Set() : new Set(list.map((c) => c.key)))} className="w-4 h-4 accent-[#0f5c4d]" /> Tick all {num(list.length)}</label>
            <span className="ml-auto tabular-nums">{money(list.reduce((t, c) => t + c.annual, 0))} a year</span>
          </div>
          <ul>
            {page.map((c, i) => <Row key={c.key} c={c} on={c.key === openKey} ticked={ticked.has(c.key)} onTick={(r) => toggle(i, r)} onOpen={() => open(c.key)} narrow={!!opened} />)}
            {!list.length && <li className={`px-4 py-12 text-center text-sm ${soft}`}>{filtered ? 'No clients match. Clear the filters to see everyone.' : 'No clients at this stage right now.'}</li>}
          </ul>
          {list.length > shown && <div className={`p-3 border-t border-[#dfe5e0] flex items-center justify-between text-sm ${soft}`}><span>Showing {num(shown)} of {num(list.length)}</span><button onClick={() => setShown(shown + 300)} className={btn}>Show more</button></div>}
        </div>
        {chosen.length > 0 && <div className="h-24" aria-hidden />}
      </div>

      {(chosen.length > 0 || working) && (
        <div className={`print:hidden fixed z-30 bottom-3 inset-x-3 lg:left-[14.5rem] ${opened ? 'xl:right-[37rem]' : ''} ${job ? 'lg:mr-80' : ''}`}>
          <div className="rounded-2xl bg-[#0d2a26] text-white p-2.5 pl-4 shadow-2xl flex flex-wrap items-center gap-2 max-h-[40vh] overflow-y-auto">
            <p className="text-sm font-bold whitespace-nowrap mr-2" aria-live="polite">{working || `${num(chosen.length)} ticked`}</p>
            {ready.length > 0 && <button onClick={() => { setMsg(null); setDialog('send'); }} disabled={busy} className={`${dark} !bg-[#c9f26b] !text-[#0d2a26]`}><Send size={15} aria-hidden /> Send {num(ready.length)}</button>}
            {toApprove.length > 0 && <button onClick={approve} disabled={busy} className={`${dark} !bg-[#c9f26b] !text-[#0d2a26]`}><Check size={15} aria-hidden /> Approve {num(toApprove.length)}</button>}
            {chase.length > 0 && <button onClick={() => { if (window.confirm(`Email a reminder to ${count(chase.length, 'client')}?`)) { remind(chase.map((c) => c.key)); setTicked(new Set()); } }} disabled={busy} className={dark}><BellRing size={15} aria-hidden /> Remind {num(chase.length)}</button>}
            {askable.length > 0 && <button onClick={() => { lookup(askable.map((c) => c.key)); setTicked(new Set()); }} disabled={busy} className={dark}><Building2 size={15} aria-hidden /> Companies House</button>}
            {editable.length > 0 && <>
              <button onClick={() => setDialog('fee')} disabled={busy} className={dark}><PoundSterling size={15} aria-hidden /> Set a fee</button>
              <select aria-label="Set how they pay" value="" disabled={busy} onChange={(e) => { const v = e.target.value; if (v) void setAll({ payment: v }, PAYMENTS[v]!); }} className={`${dark} [&>option]:text-[#14211e]`}><option value="">How they pay</option>{Object.entries(PAYMENTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <select aria-label="Set client type" value="" disabled={busy} onChange={(e) => { const v = e.target.value; if (v) void setAll({ clientType: v }, CLIENT_TYPES[v]!); }} className={`${dark} [&>option]:text-[#14211e]`}><option value="">Client type</option>{Object.entries(CLIENT_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <button onClick={() => setDialog('out')} disabled={busy} className={dark}>Leave out</button>
            </>}
            <button onClick={() => setTicked(new Set())} disabled={busy} aria-label="Untick all" className={`${dark} ml-auto !px-2.5`}><X size={16} aria-hidden /></button>
          </div>
        </div>
      )}

      {opened && (
        <Panel c={opened} at={at} of={list.length} onClose={() => open('')} onPrev={prevKey ? () => open(prevKey) : undefined} onNext={nextKey && nextKey !== openKey ? () => open(nextKey) : undefined}>
          <ClientEditor key={opened.key} c={opened} onDirty={(d) => { dirty.current = d; }} onNext={nextKey && nextKey !== openKey ? after : undefined} />
        </Panel>
      )}
      {dialog === 'send' && <SendDialog hub={hub} cs={ready} working={working} onClose={() => setDialog(null)} onSend={send} />}
      {dialog === 'fee' && <FeeDialog cs={editable} working={!!working} onClose={() => setDialog(null)} onSave={(id, price, frequency, only) => {
        const cs = editable.filter((c) => { const f = c.fees.find((x) => x.id === id)!; return !only || !f.on || f.price === null; });
        const s = serviceById(id)!;
        void run('Saving…', async () => { if (cs.length) await each(cs.map((c) => c.key), { do: 'save', set: { fees: { [id]: { on: true, price, frequency, ...(s.chFee ? { chFee: s.chFee } : {}) } } } }); return `${s.short} set to ${money(price)} ${FREQ[frequency]} for ${count(cs.length, 'client')}.`; });
      }} />}
      {dialog === 'out' && <OutDialog n={editable.length} working={!!working} onClose={() => setDialog(null)} onSave={(why) => void run('Saving…', async () => { await each(editable.map((c) => c.key), { do: 'exclude', reason: why }); return `${count(editable.length, 'client')} left out. Find them under Left out.`; })} />}
    </div>
  );
}

function Row({ c, on, ticked, onTick, onOpen, narrow }: { c: HubClient; on: boolean; ticked: boolean; onTick: (range: boolean) => void; onOpen: () => void; narrow: boolean }) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => { if (on) ref.current?.scrollIntoView({ block: 'nearest' }); }, [on]);
  const fees = c.fees.filter((f) => f.on);
  const note = c.status === 'missing' ? c.missing.map((m) => MISSING_LABEL[m]).join(', ') : c.status === 'excluded' ? c.excludedReason : c.status === 'failed' ? c.send?.error
    : c.status === 'sent' ? `Sent ${day(c.send?.sentAt)}${c.send?.reminders ? `, ${c.send.reminders} reminded` : ''}` : c.status === 'signed' ? day(c.send?.signedAt) : c.approvalLapsed ? 'Changed since approval' : c.warnings.length ? `${c.warnings.length} to check` : '';
  return (
    <li ref={ref} className={`flex items-stretch border-b border-[#edf1ee] last:border-0 scroll-mt-16 scroll-mb-24 ${on ? 'bg-[#e6f3ec]' : ticked ? 'bg-[#f3f8f5]' : 'hover:bg-[#f7f9f5]'}`}>
      <label className="grid place-items-center w-11 shrink-0 cursor-pointer"><input type="checkbox" checked={ticked} onChange={(e) => onTick((e.nativeEvent as MouseEvent).shiftKey)} aria-label={`Tick ${nameOf(c)}`} className="w-4 h-4 accent-[#0f5c4d]" /></label>
      <button onClick={onOpen} aria-expanded={on} className={`grow min-w-0 text-left py-2.5 pr-4 grid gap-x-4 gap-y-0.5 items-center grid-cols-[1fr_auto] ${narrow ? 'md:grid-cols-[minmax(0,1fr)_6rem_11rem]' : 'md:grid-cols-[minmax(0,1.5fr)_5rem_minmax(0,1.3fr)_7rem_13rem]'} ${focus} focus-visible:ring-inset`}>
        <span className="min-w-0"><span className="block font-semibold text-sm truncate">{nameOf(c)}</span><span className={`block text-xs truncate ${soft}`}>{[c.companyNumber ?? (CLIENT_TYPES[c.clientType] || 'Type not set'), c.contactName !== c.companyName && c.contactName, c.contactEmail].filter(Boolean).join(' · ')}</span></span>
        {!narrow && <span className="hidden md:block"><Firm f={c.firm} /></span>}
        {!narrow && <span className={`hidden md:block text-xs truncate ${soft}`}>{fees.map((f) => `${serviceById(f.id)!.short}${f.price === null ? ' (no fee)' : ''}`).join(', ') || 'No services yet'}</span>}
        <span className="hidden md:block text-sm text-right tabular-nums">{c.annual ? money(c.annual) : <span className={soft}>No fee</span>}</span>
        <span className="min-w-0 text-right md:text-left"><StatusPill s={c.status} />{note && <span className={`hidden md:block text-xs truncate mt-0.5 ${soft}`} title={note}>{note}</span>}</span>
      </button>
    </li>
  );
}

/** The client beside the list. On a small screen it covers the page. */
function Panel({ c, at, of, children, onClose, onPrev, onNext }: { c: HubClient; at: number; of: number; children: React.ReactNode; onClose: () => void; onPrev?: () => void; onNext?: () => void }) {
  const box = useRef<HTMLElement>(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => { box.current?.focus({ preventScroll: true }); box.current?.scrollTo({ top: 0 }); }, [c.key]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) close.current(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  return (
    <aside data-panel ref={box} tabIndex={-1} aria-label={nameOf(c)} className="print:hidden fixed z-40 inset-0 sm:left-auto sm:w-[36rem] bg-white sm:border-l border-[#d3dcd6] sm:shadow-2xl xl:shadow-none overflow-y-auto outline-none">
      <div className="sticky top-0 z-10 bg-white/95 backdrop-blur px-5 pt-4 pb-3 border-b border-[#edf1ee]">
        <div className="flex items-center gap-1.5">
          <button onClick={onPrev} disabled={!onPrev} aria-label="Previous client" className={`${btn} !h-9 !px-2`}><ChevronLeft size={17} aria-hidden /></button>
          <button onClick={onNext} disabled={!onNext} aria-label="Next client" className={`${btn} !h-9 !px-2`}><ChevronRight size={17} aria-hidden /></button>
          <span className={`text-xs tabular-nums ml-1 ${soft}`}>{at >= 0 ? `${num(at + 1)} of ${num(of)}` : 'Moved to another stage'}</span>
          <button onClick={onClose} aria-label="Close" className={`${btn} !h-9 !px-2 ml-auto`}><X size={17} aria-hidden /></button>
        </div>
        <h2 className="text-lg font-bold leading-snug mt-2">{nameOf(c)}</h2>
        <p className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-sm mt-1 ${soft}`}><StatusPill s={c.status} /><Firm f={c.firm} /><span>{c.companyNumber ?? (c.added ? 'Added here' : 'No company number')}</span>{c.owner && <span>{c.owner}</span>}{c.accountsDue && <span>Accounts due {day(c.accountsDue)}</span>}</p>
      </div>
      <div className="px-5 pt-4">{children}</div>
    </aside>
  );
}

function SendDialog({ hub, cs, working, onClose, onSend }: { hub: Hub; cs: HubClient[]; working: string; onClose: () => void; onSend: (cs: HubClient[]) => void }) {
  const gapOf = (f: string) => safeguardsGap(hub.compliance.find((x) => x.firm === f));
  const firms = [...new Set(cs.map((c) => c.firm))], stopped = firms.filter((f) => gapOf(f).length);
  const able = cs.filter((c) => !stopped.includes(c.firm)), go = able.slice(0, BATCH_MAX), flagged = go.filter((c) => c.warnings.length);
  return (
    <Dialog label="Send letters" onClose={onClose} busy={!!working}>
      <h2 className="text-lg font-bold">{go.length ? `Send ${count(go.length, 'engagement letter')}?` : 'Nothing can be sent yet'}</h2>
      {go.length > 0 && <>
        <p className={`text-sm mt-1 ${soft}`}>Each client is emailed a link to read and sign. Emails cannot be taken back.</p>
        <dl className="mt-3 text-sm grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5">
          {firms.filter((f) => !stopped.includes(f)).map((f) => <Line key={f} k={firmInfo(f).label} v={count(go.filter((c) => c.firm === f).length, 'client')} />)}
          <Line k="Total yearly fees" v={`${money(go.reduce((t, c) => t + c.annual, 0))} before VAT`} /><Line k="Asked for a Direct Debit" v={count(go.filter((c) => c.payment === 'dd').length, 'client')} />
        </dl>
        {able.length > go.length && <p className="mt-3 text-sm rounded-xl bg-[#e8f0fd] text-[#1f4f9c] p-3">{BATCH_MAX} go at a time. The other {num(able.length - go.length)} stay ready for the next send.</p>}
        <details className="mt-3 text-sm" open={flagged.length > 0}><summary className={`cursor-pointer font-semibold min-h-[32px] rounded ${focus}`}>Who will get one{flagged.length > 0 && ` (${flagged.length} to check)`}</summary>
          <ul className="mt-1 max-h-52 overflow-y-auto border border-[#dfe5e0] rounded-xl divide-y divide-[#edf1ee]">{[...flagged, ...go.filter((c) => !c.warnings.length)].map((c) => <li key={c.key} className="px-3 py-1.5"><div className="flex justify-between gap-3"><span>{nameOf(c)}</span><span className="tabular-nums">{money(c.annual)}</span></div><span className={`text-xs ${soft}`}>{c.contactName} · {c.contactEmail}</span>{c.warnings.length > 0 && <span className="block text-xs text-[#7a4d05]">{c.warnings.join(' ')}</span>}</li>)}</ul></details>
      </>}
      {stopped.length > 0 && <p className="mt-3 text-sm rounded-xl bg-[#fdeaea] text-[#8a1f1c] p-3">{stopped.map((f) => `${firmInfo(f).label} cannot send yet (${count(cs.filter((c) => c.firm === f).length, 'letter')} held back): ${gapOf(f).map((x) => SAFEGUARD_LABEL[x]).join(', ')}.`).join(' ')} <Link href={`${BASE}/safeguards`} className="underline font-semibold">Open safeguards</Link></p>}
      <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} disabled={!!working} className={btn}>Go back</button>{go.length > 0 && <button onClick={() => onSend(go)} disabled={!!working} className={primary}><Send size={15} aria-hidden /> {working || `Send ${count(go.length, 'letter')}`}</button>}</div>
    </Dialog>
  );
}
const Line = ({ k, v }: { k: string; v: string }) => <><dt className={soft}>{k}</dt><dd className="font-semibold text-right">{v}</dd></>;

function FeeDialog({ cs, working, onClose, onSave }: { cs: HubClient[]; working: boolean; onClose: () => void; onSave: (id: string, price: number, f: FeeFrequency, only: boolean) => void }) {
  const [id, setId] = useState(cs.every((c) => !c.companyNumber) ? 'self_assessment' : 'annual_accounts');
  const [f, setF] = useState<FeeFrequency>(serviceById(id)!.frequency), [v, setV] = useState(''), [only, setOnly] = useState(true);
  const price = toNumber(v), hit = cs.filter((c) => { const b = c.fees.find((x) => x.id === id)!; return !only || !b.on || b.price === null; }).length;
  return (
    <Dialog label="Set a fee" onClose={onClose} busy={working}>
      <h2 className="text-lg font-bold">Set the same fee for {count(cs.length, 'client')}</h2>
      <div className="mt-3 space-y-3">
        <label className="block text-sm font-semibold">Service<select value={id} onChange={(e) => { setId(e.target.value); setF(serviceById(e.target.value)!.frequency); }} className={`${ctl} w-full mt-1 font-normal`}>{HUB_SERVICES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <div className="flex gap-2"><label className="grow text-sm font-semibold">Fee before VAT (£)<input autoFocus inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} className={`${ctl} w-full mt-1 font-normal`} /></label><label className="text-sm font-semibold">Charged<select value={f} onChange={(e) => setF(e.target.value as FeeFrequency)} className={`${ctl} mt-1 block font-normal`}>{Object.entries(FREQ).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} className="w-4 h-4 mt-0.5 accent-[#0f5c4d]" /> Keep fees that are already there, and fill in only the missing ones</label>
        <p className={`text-sm ${soft}`}>{hit ? `Changes ${count(hit, 'client')}. Letters still need approving.` : 'They all have this fee already.'}</p>
      </div>
      <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} disabled={working} className={btn}>Cancel</button><button disabled={working || price === null || !hit} onClick={() => onSave(id, price!, f, only)} className={primary}>{working ? 'Saving…' : `Set for ${num(hit)}`}</button></div>
    </Dialog>
  );
}

function OutDialog({ n, working, onClose, onSave }: { n: number; working: boolean; onClose: () => void; onSave: (why: string) => void }) {
  const [why, setWhy] = useState('');
  return (
    <Dialog label="Leave clients out" onClose={onClose} busy={working}>
      <h2 className="text-lg font-bold">Leave out {count(n, 'client')}?</h2><p className={`text-sm mt-1 ${soft}`}>They get no letter. You can put them back at any time.</p>
      <label className="block mt-3 text-sm font-semibold">Reason<input autoFocus value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Dormant, or leaving us" className={`${ctl} w-full mt-1 font-normal`} /></label>
      <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} disabled={working} className={btn}>Cancel</button><button disabled={working || !why.trim()} onClick={() => onSave(why.trim())} className={primary}>{working ? 'Saving…' : 'Leave out'}</button></div>
    </Dialog>
  );
}
