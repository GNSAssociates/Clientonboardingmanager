'use client';

/** One client: the fee boxes, who signs, and where their letter is. */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertTriangle, Building2, Check, ExternalLink, Eye, RotateCcw, Save } from 'lucide-react';
import { firmInfo } from '../../../firms/_lib/model';
import { FirmDot } from '../../../firms/_lib/ui';
import { getFirm } from '@/lib/firms';
import { feeTotals, type FeeFrequency } from '@/lib/fees';
import { CLIENT_TYPES, HUB_FIRMS, MISSING_LABEL, PAYMENTS, STATUS_HELP, serviceById, type FeeBox, type HubClient } from '@/lib/hub-rules';
import { act, useHub } from '../../_lib/data';
import { BASE, BackLink, HubPage, Notice, SOURCE_LABEL, StatusPill, btn, card, ctl, day, money, nameOf, primary } from '../../_lib/ui';

export default function HubClientPage() {
  const { key } = useParams<{ key: string }>();
  let id = key; try { id = decodeURIComponent(key); } catch { /* as given */ }
  return (
    <HubPage title="Client">
      {(hub) => {
        const c = hub.clients.find((x) => x.key === id);
        return c ? <Client key={c.key} c={c} /> : <><BackLink to={BASE} label="Overview" /><h1 className="text-xl font-bold">This client is no longer in the list</h1></>;
      }}
    </HubPage>
  );
}

interface Line { on: boolean; price: string; frequency: FeeFrequency; chFee: string; auto: boolean }
const toLine = (f: FeeBox): Line => ({ on: f.on, price: f.price === null ? '' : String(f.price), frequency: f.frequency, chFee: f.chFee ? String(f.chFee) : '', auto: f.source !== 'typed' });
const num = (s: string) => { const t = s.replace(/[£,\s]/g, ''); return t !== '' && /^\d*\.?\d*$/.test(t) && t !== '.' ? Math.round(Number(t) * 100) / 100 : null; };
const FREQ: Record<FeeFrequency, string> = { monthly: 'a month', quarterly: 'a quarter', annually: 'a year' };

function Client({ c }: { c: HubClient }) {
  const { load, busy } = useHub();
  const fresh = useMemo(() => ({
    lines: Object.fromEntries(c.fees.map((f) => [f.id, toLine(f)])) as Record<string, Line>,
    who: { contactName: c.contactName, contactEmail: c.contactEmail, address: c.address, clientType: c.clientType, partner: c.partner, payment: c.payment, note: c.note },
  }), [c]);
  const [lines, setLines] = useState(fresh.lines);
  const [who, setWho] = useState(fresh.who);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [working, setWorking] = useState(false);
  const [why, setWhy] = useState('');
  // New figures from the server replace the form (after a save, a lookup or a refresh).
  useEffect(() => { setLines(fresh.lines); setWho(fresh.who); }, [fresh]);

  const locked = ['queued', 'sent', 'signed', 'failed', 'expired'].includes(c.status);
  const changedLines = Object.keys(lines).filter((id) => JSON.stringify(lines[id]) !== JSON.stringify(fresh.lines[id]));
  const changedWho = (Object.keys(who) as Array<keyof typeof who>).filter((k) => who[k] !== fresh.who[k]);
  const dirty = changedLines.length > 0 || changedWho.length > 0;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const total = feeTotals(Object.values(lines).filter((l) => l.on).map((l) => ({ price: num(l.price) ?? 0, frequency: l.frequency, chFee: num(l.chFee) ?? 0 })));
  const run = async (fn: () => Promise<string>) => {
    setWorking(true); setMsg(null);
    try { const text = await fn(); await load(); setMsg({ ok: true, text }); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setWorking(false); }
  };
  const save = () => {
    const bad = changedLines.find((id) => { const l = lines[id]!; return !l.auto && ((l.price.trim() !== '' && num(l.price) === null) || (l.chFee.trim() !== '' && num(l.chFee) === null)); });
    if (bad) { setMsg({ ok: false, text: `${serviceById(bad)!.name}: please type the fee as a number, such as 1200 or 95.50.` }); return; }
    void run(async () => {
      const fees = Object.fromEntries(changedLines.map((id) => { const l = lines[id]!; return [id, l.auto ? null : { on: l.on, price: num(l.price), frequency: l.frequency, chFee: num(l.chFee) ?? 0 }]; }));
      await act({ do: 'save', keys: [c.key], set: { ...(changedLines.length ? { fees } : {}), ...Object.fromEntries(changedWho.map((k) => [k, who[k]])) } });
      return 'Saved.';
    });
  };
  const edit = (id: string, v: Partial<Line>) => setLines((s) => ({ ...s, [id]: { ...s[id]!, ...v, auto: false } }));
  const partners = HUB_FIRMS.includes(c.firm) ? getFirm(c.firm).partners ?? [] : [];
  const main = typeof window !== 'undefined' && window.location.hostname.startsWith('engagementhub.') ? 'https://practiceagents.co.uk' : '';
  const off = locked || working || busy;
  const field = `${ctl} w-full`;
  const label = 'block text-xs font-medium text-gray-700 mb-1';

  return (
    <>
      <BackLink to={`${BASE}/list/${c.status}`} label="Back to list" list />
      <header className="flex flex-wrap items-start gap-3">
        <div className="mr-auto min-w-0">
          <h1 className="text-2xl font-bold text-gray-900">{nameOf(c)}</h1>
          <p className="text-sm text-gray-600 mt-1 flex flex-wrap gap-x-3"><FirmDot f={c.firm} /><span>{c.companyNumber ?? 'No company number'}</span><span>Owner: {c.owner ?? 'not in the CRM yet'}</span><span>Accounts due {day(c.accountsDue)}</span></p>
        </div>
        <StatusPill s={c.status} />
      </header>
      <Notice m={msg} />

      <section className={`${card} p-4 flex flex-wrap items-center gap-3`}>
        <div className="mr-auto text-sm text-gray-700 max-w-2xl">
          <p>{STATUS_HELP[c.status]}</p>
          {c.status === 'missing' && <p className="font-semibold text-amber-900">{c.missing.map((m) => MISSING_LABEL[m]).join(' · ')}</p>}
          {c.approvalLapsed && <p className="font-semibold text-amber-900">Something changed after approval, so it needs approving again.</p>}
          {c.approvedBy && c.status === 'ready' && <p>Approved by {c.approvedBy}, {day(c.approvedAt)}.</p>}
          {c.status === 'excluded' && <p>Reason: {c.excludedReason}</p>}
          {c.status === 'failed' && <p className="text-red-800">{c.send?.error}</p>}
          {c.send?.sentAt && <p>Sent {day(c.send.sentAt)}{c.send.signedAt ? `, signed ${day(c.send.signedAt)}` : ''}.</p>}
        </div>
        <a href={`/api/engagement-hub/preview?key=${encodeURIComponent(c.key)}`} target="_blank" rel="noreferrer" aria-disabled={dirty} className={btn}><Eye size={14} aria-hidden /> Preview letter{dirty ? ' (last saved)' : ''}</a>
        {c.send && <Link href={`${BASE}/batches/${c.send.batchId}`} className={btn}>Open batch</Link>}
        {c.status === 'check' && <button disabled={off || dirty} title={dirty ? 'Save your changes first' : undefined} onClick={() => run(async () => { const r = await act({ do: 'approve', clients: [{ key: c.key, print: c.print }] }); if (!r.approved) throw new Error('Details changed since you opened this page. Please check them again.'); return 'Approved. It can now go in a batch.'; })} className={primary}><Check size={14} aria-hidden /> Approve letter</button>}
        {c.status === 'ready' && <button disabled={off} onClick={() => run(async () => { await act({ do: 'unapprove', keys: [c.key] }); return 'Approval removed.'; })} className={btn}>Remove approval</button>}
        {(c.status === 'signed' || c.status === 'expired' || (c.status === 'failed' && !c.send?.token)) && <button disabled={working} onClick={() => run(async () => { await act({ do: 'newRound', keys: [c.key] }); return 'Ready to prepare a new letter. The old one is kept.'; })} className={btn}><RotateCcw size={14} aria-hidden /> Prepare a new letter</button>}
      </section>

      {c.warnings.length > 0 && !locked && <ul className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 space-y-1">{c.warnings.map((w) => <li key={w} className="flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />{w}</li>)}</ul>}

      <div className="grid lg:grid-cols-[3fr_2fr] gap-5 items-start">
        <section className={`${card} overflow-hidden`}>
          <h2 className="font-semibold text-gray-900 px-4 pt-4">Services and fees</h2>
          <p className="text-xs text-gray-600 px-4 pb-2">Before VAT. Tick what the letter should cover.</p>
          <ul className="divide-y divide-gray-100">
            {c.fees.map((f) => {
              const s = serviceById(f.id)!, l = lines[f.id]!, typed = !l.auto;
              return (
                <li key={f.id} className="px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 min-h-[36px] mr-auto text-sm text-gray-900"><input type="checkbox" checked={l.on} disabled={off} onChange={(e) => edit(f.id, { on: e.target.checked })} className="w-4 h-4 accent-[#1e3a8a]" />{s.name}</label>
                    {l.on && <span className="inline-flex gap-2">
                      <span className="relative"><span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500 text-sm" aria-hidden>£</span><input inputMode="decimal" value={l.price} disabled={off} onChange={(e) => edit(f.id, { price: e.target.value })} aria-label={`${s.name} fee in pounds`} placeholder="fee" className={`${ctl} w-28 pl-6 text-right tabular-nums ${l.price.trim() === '' ? 'border-amber-400 bg-amber-50' : ''}`} /></span>
                      <select value={l.frequency} disabled={off} onChange={(e) => edit(f.id, { frequency: e.target.value as FeeFrequency })} aria-label={`${s.name} fee is charged`} className={ctl}>{Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                    </span>}
                  </div>
                  {l.on && s.chFee !== undefined && <label className="mt-1.5 flex items-center justify-end gap-2 text-xs text-gray-700">Companies House fee, no VAT (£ a year)<input inputMode="decimal" value={l.chFee} disabled={off} onChange={(e) => edit(f.id, { chFee: e.target.value })} className={`${ctl} w-24 text-right tabular-nums`} /></label>}
                  <p className="text-xs text-gray-600 mt-1 text-right">
                    {l.on && (typed ? 'Typed here' : f.source === 'none' ? 'Waiting for a fee' : `Fee ${SOURCE_LABEL[f.source]}`)}
                    {f.crmAnnual !== null && typed && ` · CRM says ${money(f.crmAnnual)} a year`}
                    {typed && !off && f.source === 'typed' && <button onClick={() => setLines((x) => ({ ...x, [f.id]: { ...x[f.id]!, auto: true } }))} className="ml-2 underline text-[#1e3a8a] min-h-[28px]">Use the automatic fee</button>}
                    {l.auto && f.source === 'typed' && <span className="text-[#1e3a8a]"> · goes back to automatic when saved</span>}
                  </p>
                </li>
              );
            })}
          </ul>
          <dl className="px-4 py-3 bg-gray-50 text-sm grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
            <dt className="text-gray-600">Yearly fee</dt><dd className="text-right font-semibold">{money(total.annual)}</dd>
            <dt className="text-gray-600">Same, per month</dt><dd className="text-right">{money(total.monthly)}</dd>
            <dt className="text-gray-600">VAT at 20%</dt><dd className="text-right">{money(total.vatOnAnnual)}</dd>
            {total.chAnnual > 0 && <><dt className="text-gray-600">Companies House fees</dt><dd className="text-right">{money(total.chAnnual)}</dd></>}
            <dt className="text-gray-900 font-semibold">Client pays in a year</dt><dd className="text-right font-bold">{money(total.annualPayable)}</dd>
          </dl>
        </section>

        <section className={`${card} p-4 space-y-3`}>
          <div className="flex items-center justify-between gap-2"><h2 className="font-semibold text-gray-900">Who signs and where it goes</h2>
            {c.companyNumber && !locked && <button disabled={off || dirty} title={dirty ? 'Save your changes first' : undefined} onClick={() => run(async () => { const r = await act<{ filled: number; failed: string[] }>({ do: 'lookup', keys: [c.key] }); if (!r.filled) throw new Error(r.failed[0] ?? 'Nothing found.'); return 'Filled from Companies House.'; })} className={btn}><Building2 size={13} aria-hidden /> Look up</button>}</div>
          <div><label className={label} htmlFor="h-name">Signatory ({SOURCE_LABEL[c.nameFrom]})</label><input id="h-name" list="h-directors" value={who.contactName} disabled={off} onChange={(e) => setWho({ ...who, contactName: e.target.value })} className={field} />
            <datalist id="h-directors">{(c.ch?.directors ?? []).map((d) => <option key={d} value={d} />)}</datalist>
            {!who.contactName && (c.ch?.directors?.length ?? 0) > 1 && <p className="text-xs text-gray-600 mt-1">Directors: {c.ch!.directors!.join(', ')}. Choose who signs.</p>}</div>
          <div><label className={label} htmlFor="h-email">Email ({SOURCE_LABEL[c.emailFrom]})</label><input id="h-email" type="email" value={who.contactEmail} disabled={off} onChange={(e) => setWho({ ...who, contactEmail: e.target.value })} className={field} /></div>
          <div><label className={label} htmlFor="h-addr">Address on the letter</label><textarea id="h-addr" rows={2} value={who.address} disabled={off} onChange={(e) => setWho({ ...who, address: e.target.value })} className={`${field} h-auto sm:h-auto py-1.5`} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className={label} htmlFor="h-type">Client type</label><select id="h-type" value={who.clientType} disabled={off} onChange={(e) => setWho({ ...who, clientType: e.target.value })} className={field}><option value="">Choose…</option>{Object.entries(CLIENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label className={label} htmlFor="h-pay">How they pay</label><select id="h-pay" value={who.payment} disabled={off} onChange={(e) => setWho({ ...who, payment: e.target.value })} className={field}><option value="">Choose…</option>{Object.entries(PAYMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          </div>
          {who.payment === 'dd' && <p className="text-xs text-gray-600">With Direct Debit, the client must set up a mandate before they can sign, even if they have paid you that way before.</p>}
          {partners.length > 0 && <div><label className={label} htmlFor="h-partner">Signed for {firmInfo(c.firm).label} by</label><select id="h-partner" value={partners.includes(who.partner) ? who.partner : ''} disabled={off} onChange={(e) => setWho({ ...who, partner: e.target.value })} className={field}><option value="">{getFirm(c.firm).partnerName} (usual)</option>{partners.map((p) => <option key={p} value={p}>{p}</option>)}</select></div>}
          <div><label className={label} htmlFor="h-note">Note for partners (never printed)</label><textarea id="h-note" rows={2} value={who.note} disabled={working || busy} onChange={(e) => setWho({ ...who, note: e.target.value })} className={`${field} h-auto sm:h-auto py-1.5`} /></div>
          {c.lastLetter && <p className="text-sm text-gray-700">Letter on file: {c.lastLetter.status === 'accepted' ? `signed ${day(c.lastLetter.signedAt)}` : c.lastLetter.status === 'draft' ? 'draft' : `sent ${day(c.lastLetter.sentAt)}, not signed`}. <a className="text-[#1e3a8a] underline inline-flex items-center gap-1" href={`${main}/staff/clients/${c.lastLetter.token}`} target="_blank" rel="noreferrer">Open client <ExternalLink size={12} aria-hidden /></a></p>}
        </section>
      </div>

      {!locked && (
        <section className="flex flex-wrap items-center gap-2">
          {c.status === 'excluded'
            ? <button disabled={off} onClick={() => run(async () => { await act({ do: 'include', keys: [c.key] }); return 'Back in the list.'; })} className={btn}>Put back in the list</button>
            : <><label className="sr-only" htmlFor="h-why">Reason to leave this client out</label><input id="h-why" value={why} disabled={off} onChange={(e) => setWhy(e.target.value)} placeholder="Reason, e.g. leaving us in March" className={`${ctl} w-64`} /><button disabled={off || !why.trim()} onClick={() => run(async () => { await act({ do: 'exclude', keys: [c.key], reason: why }); return 'Left out. No letter will be sent.'; })} className={btn}>Leave this client out</button></>}
        </section>
      )}
      {dirty && (
        <div className="sticky bottom-3 z-20 rounded-2xl border border-blue-200 bg-white shadow-lg p-3 flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-gray-900 mr-auto">Changes not saved</p>
          <button onClick={() => { setLines(fresh.lines); setWho(fresh.who); }} disabled={working} className={btn}>Undo</button>
          <button onClick={save} disabled={working} className={primary}><Save size={14} aria-hidden /> {working ? 'Saving…' : 'Save'}</button>
        </div>
      )}
    </>
  );
}
