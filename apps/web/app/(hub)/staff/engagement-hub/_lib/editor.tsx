'use client';

/** One client's fees, signatory and letter. Used beside the client list and in Review. */

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Building2, Check, ExternalLink, Eye, MoreHorizontal, RotateCcw, Save } from 'lucide-react';
import { firmInfo } from '@/app/(staff)/staff/firms/_lib/model';
import { getFirm } from '@/lib/firms';
import { feeTotals, type FeeFrequency } from '@/lib/fees';
import { CLIENT_TYPES, HUB_FIRMS, MISSING_LABEL, PAYMENTS, STATUS_HELP, groupOf, isOpen, serviceById, type FeeBox, type HubClient } from '@/lib/hub-rules';
import { useHub, type Msg } from './data';
import { Notice, SOURCE_LABEL, btn, ctl, day, focus, money, nameOf, primary, soft } from './ui';

interface Line { on: boolean; price: string; frequency: FeeFrequency; chFee: string; auto: boolean }
const toLine = (f: FeeBox): Line => ({ on: f.on, price: f.price === null ? '' : String(f.price), frequency: f.frequency, chFee: f.chFee ? String(f.chFee) : '', auto: f.source !== 'typed' });
export const toNumber = (s: string) => { const t = s.replace(/[£,\s]/g, ''); return t !== '' && /^\d*\.?\d*$/.test(t) && t !== '.' ? Math.round(Number(t) * 100) / 100 : null; };
export const FREQ: Record<FeeFrequency, string> = { monthly: 'a month', quarterly: 'a quarter', annually: 'a year' };
const lab = 'block text-xs font-semibold text-[#3a4a43] mb-1';
export const previewUrl = (c: HubClient) => `/api/engagement-hub/preview?key=${encodeURIComponent(c.key)}`;

/**
 * `onDirty` tells the page there is unsaved typing, so it can ask before moving on.
 * `onNext`, when given, is offered with Save and Approve to keep the work moving.
 */
export function ClientEditor({ c, onDirty, onNext, review }: { c: HubClient; onDirty: (d: boolean) => void; onNext?: () => void; review?: boolean }) {
  const { act, load, lookup, job } = useHub();
  const fresh = useMemo(() => ({
    lines: Object.fromEntries(c.fees.map((f) => [f.id, toLine(f)])) as Record<string, Line>,
    who: { contactName: c.contactName, contactEmail: c.contactEmail, address: c.address, clientType: c.clientType, partner: c.partner, payment: c.payment, note: c.note, utr: c.utr ?? '' },
  }), [c]);
  const [lines, setLines] = useState(fresh.lines);
  const [who, setWho] = useState(fresh.who);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [working, setWorking] = useState(false);
  const [more, setMore] = useState(false);
  const [why, setWhy] = useState('');
  const [base, setBase] = useState({ name: c.companyName ?? '', firm: c.firm });
  // New figures from the server replace the form (after a save, a lookup or a refresh).
  useEffect(() => { setLines(fresh.lines); setWho(fresh.who); }, [fresh]);
  useEffect(() => setBase({ name: c.companyName ?? '', firm: c.firm }), [c.companyName, c.firm]);

  const locked = !isOpen(c.status), off = locked || working;
  const changedLines = Object.keys(lines).filter((id) => JSON.stringify(lines[id]) !== JSON.stringify(fresh.lines[id]));
  const changedWho = (Object.keys(who) as Array<keyof typeof who>).filter((k) => who[k] !== fresh.who[k]);
  const dirty = changedLines.length > 0 || changedWho.length > 0;
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = feeTotals(Object.values(lines).filter((l) => l.on).map((l) => ({ price: toNumber(l.price) ?? 0, frequency: l.frequency, chFee: toNumber(l.chFee) ?? 0 })));
  const run = async (fn: () => Promise<string>, then?: () => void) => {
    setWorking(true); setMsg(null);
    try { const text = await fn(); setMsg({ ok: true, text }); setWorking(false); then?.(); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); setWorking(false); }
  };
  const save = (then?: () => void) => {
    const bad = changedLines.find((id) => { const l = lines[id]!; return !l.auto && ((l.price.trim() !== '' && toNumber(l.price) === null) || (l.chFee.trim() !== '' && toNumber(l.chFee) === null)); });
    if (bad) return setMsg({ ok: false, text: `${serviceById(bad)!.name}: please type the fee as a number, such as 1200 or 95.50.` });
    const utr = who.utr.replace(/\s/g, '');
    if (utr && !/^\d{10}$/.test(utr)) return setMsg({ ok: false, text: 'A UTR has 10 digits.' });
    void run(async () => {
      const fees = Object.fromEntries(changedLines.map((id) => { const l = lines[id]!; return [id, l.auto ? null : { on: l.on, price: toNumber(l.price), frequency: l.frequency, chFee: toNumber(l.chFee) ?? 0 }]; }));
      await act({ do: 'save', keys: [c.key], set: { ...(changedLines.length ? { fees } : {}), ...Object.fromEntries(changedWho.map((k) => [k, k === 'utr' ? utr : who[k]])) } });
      return 'Saved.';
    }, then);
  };
  const approve = () => run(async () => {
    const r = await act({ do: 'approve', clients: [{ key: c.key, print: c.print }] });
    if (!r.approved) throw new Error('Details changed since you opened this. Please check them again.');
    return 'Approved. It is ready to send.';
  }, onNext);
  const edit = (id: string, v: Partial<Line>) => setLines((s) => ({ ...s, [id]: { ...s[id]!, ...v, auto: false } }));
  const [all, setAll] = useState(false);
  const shown = c.fees.filter((f) => all || lines[f.id]!.on || fresh.lines[f.id]!.on);
  const hidden = c.fees.filter((f) => !shown.includes(f));

  const partners = HUB_FIRMS.includes(c.firm) ? getFirm(c.firm).partners ?? [] : [];
  const company = groupOf(who.clientType) === 'company' || !!c.companyNumber;
  const main = typeof window !== 'undefined' && window.location.hostname.startsWith('engagementhub.') ? 'https://practiceagents.co.uk' : '';
  const field = `${ctl} w-full`, need = (m: string) => (c.missing.includes(m as 'fee') && !locked ? ' !border-[#d9902f] !bg-[#fffaf0]' : '');
  const id = (s: string) => `ed-${s}`;

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <p className={`text-sm ${soft}`}>{STATUS_HELP[c.status]}{c.approvedBy && c.status === 'ready' ? ` Approved by ${c.approvedBy}, ${day(c.approvedAt)}.` : ''}{c.status === 'excluded' ? ` Reason: ${c.excludedReason}` : ''}</p>
        {c.status === 'missing' && <p className="flex flex-wrap gap-1.5">{c.missing.map((m) => <span key={m} className="text-xs font-semibold px-2 py-1 rounded-lg bg-[#fdf3df] text-[#7a4d05]">{MISSING_LABEL[m]}</span>)}</p>}
        {c.approvalLapsed && <p className="text-sm font-semibold text-[#7a4d05]">Something changed after approval, so it needs approving again.</p>}
        {c.status === 'failed' && <p className="text-sm text-[#8a1f1c]">{c.send?.error}</p>}
        {c.send?.sentAt && <p className={`text-sm ${soft}`}>Sent {day(c.send.sentAt)}{c.send.signedAt ? `, signed ${day(c.send.signedAt)}` : ''}{c.send.reminders ? `. ${c.send.reminders} ${c.send.reminders === 1 ? 'reminder' : 'reminders'}, last ${day(c.send.remindedAt)}` : ''}.</p>}
        {c.warnings.length > 0 && !locked && <ul className="rounded-xl bg-[#fdf3df] p-3 text-sm text-[#6b4304] space-y-1">{c.warnings.map((w) => <li key={w} className="flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />{w}</li>)}</ul>}
      </div>

      <section aria-label="Services and fees">
        <h3 className="font-bold">Services and fees <span className={`font-normal text-sm ${soft}`}>before VAT</span></h3>
        <ul className="mt-2 space-y-2">
          {shown.map((f) => {
            const s = serviceById(f.id)!, l = lines[f.id]!, typed = !l.auto;
            return (
              <li key={f.id} className={`rounded-xl border p-3 ${l.on ? 'border-[#cfd8d2]' : 'border-dashed border-[#dfe5e0]'}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 min-h-[32px] mr-auto text-sm font-medium"><input type="checkbox" checked={l.on} disabled={off} onChange={(e) => edit(f.id, { on: e.target.checked })} className="w-4 h-4 accent-[#0f5c4d]" />{s.name}</label>
                  {l.on && <span className="inline-flex gap-2">
                    <span className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5b6b63] text-sm" aria-hidden>£</span><input inputMode="decimal" value={l.price} disabled={off} onChange={(e) => edit(f.id, { price: e.target.value })} aria-label={`${s.name} fee in pounds`} placeholder="fee" className={`${ctl} w-28 pl-6 text-right tabular-nums ${l.price.trim() === '' ? '!border-[#d9902f] !bg-[#fffaf0]' : ''}`} /></span>
                    <select value={l.frequency} disabled={off} onChange={(e) => edit(f.id, { frequency: e.target.value as FeeFrequency })} aria-label={`${s.name} fee is charged`} className={`${ctl} !px-2`}>{Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                  </span>}
                </div>
                {l.on && s.chFee !== undefined && <label className={`mt-2 flex items-center justify-end gap-2 text-xs ${soft}`}>Companies House fee, no VAT (£ a year)<input inputMode="decimal" value={l.chFee} disabled={off} onChange={(e) => edit(f.id, { chFee: e.target.value })} className={`${ctl} w-24 text-right tabular-nums`} /></label>}
                {l.on && (typed || f.source !== 'none') && <p className={`text-xs mt-1 text-right ${soft}`}>
                  {typed ? 'Typed here' : `Fee ${SOURCE_LABEL[f.source]}`}{f.crmAnnual !== null && typed && ` · CRM says ${money(f.crmAnnual)} a year`}
                  {typed && !off && f.source === 'typed' && <button onClick={() => setLines((x) => ({ ...x, [f.id]: { ...x[f.id]!, auto: true } }))} className={`ml-2 underline text-[#0f5c4d] rounded ${focus}`}>Use the automatic fee</button>}
                  {l.auto && f.source === 'typed' && ' · goes back to automatic when saved'}</p>}
              </li>
            );
          })}
        </ul>
        {hidden.length > 0 && !locked && <button onClick={() => setAll(true)} className={`mt-2 text-sm font-semibold text-[#0f5c4d] underline min-h-[36px] rounded ${focus}`}>Add another service ({hidden.length} more)</button>}
        <p className="mt-2 flex flex-wrap justify-between gap-2 rounded-xl bg-[#f4f6f1] px-3 py-2.5 text-sm tabular-nums"><span><strong>{money(total.annual)}</strong> a year · {money(total.monthly)} a month</span><span className={soft}>{money(total.annualPayable)} a year with VAT{total.chAnnual > 0 ? ' and Companies House fees' : ''}</span></p>
      </section>

      <section aria-label="Who signs and where it goes" className="space-y-3">
        <div className="flex items-center justify-between gap-2"><h3 className="font-bold">Who signs and where it goes</h3>
          {c.companyNumber && !locked && <button disabled={off || dirty || !!job} title={dirty ? 'Save your changes first' : undefined} onClick={() => lookup([c.key])} className={`${btn} !h-9`}><Building2 size={14} aria-hidden /> Companies House</button>}</div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className={lab} htmlFor={id('name')}>Who signs <span className="font-normal">({SOURCE_LABEL[c.nameFrom]})</span></label><input id={id('name')} list={id('dirs')} value={who.contactName} disabled={off} onChange={(e) => setWho({ ...who, contactName: e.target.value })} className={field + need('name')} />
            <datalist id={id('dirs')}>{(c.ch?.directors ?? []).map((d) => <option key={d} value={d} />)}</datalist></div>
          <div><label className={lab} htmlFor={id('email')}>Email <span className="font-normal">({SOURCE_LABEL[c.emailFrom]})</span></label><input id={id('email')} type="email" value={who.contactEmail} disabled={off} onChange={(e) => setWho({ ...who, contactEmail: e.target.value })} className={field + need('email')} /></div>
        </div>
        {!who.contactName && !locked && (c.ch?.directors?.length ?? 0) > 1 && <p className="text-sm flex flex-wrap items-center gap-1.5">Choose who signs: {c.ch!.directors!.map((d) => <button key={d} onClick={() => setWho({ ...who, contactName: d })} className={`px-2.5 py-1 rounded-lg bg-[#eef6e0] text-[#33440f] font-medium ${focus}`}>{d}</button>)}</p>}
        <div><label className={lab} htmlFor={id('addr')}>Address on the letter</label><textarea id={id('addr')} rows={2} value={who.address} disabled={off} onChange={(e) => setWho({ ...who, address: e.target.value })} className={`${field} !h-auto py-2${need('address')}`} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={lab} htmlFor={id('type')}>Client type</label><select id={id('type')} value={who.clientType} disabled={off} onChange={(e) => setWho({ ...who, clientType: e.target.value })} className={field + need('type')}><option value="">Choose…</option>{Object.entries(CLIENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div><label className={lab} htmlFor={id('pay')}>How they pay</label><select id={id('pay')} value={who.payment} disabled={off} onChange={(e) => setWho({ ...who, payment: e.target.value })} className={field + need('payment')}><option value="">Choose…</option>{Object.entries(PAYMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          {!company && <div><label className={lab} htmlFor={id('utr')}>UTR (optional)</label><input id={id('utr')} inputMode="numeric" value={who.utr} disabled={off} onChange={(e) => setWho({ ...who, utr: e.target.value })} className={field} /></div>}
          {partners.length > 0 && <div><label className={lab} htmlFor={id('partner')}>Signed for {firmInfo(c.firm).short} by</label><select id={id('partner')} value={partners.includes(who.partner) ? who.partner : ''} disabled={off} onChange={(e) => setWho({ ...who, partner: e.target.value })} className={field}><option value="">{getFirm(c.firm).partnerName} (usual)</option>{partners.map((p) => <option key={p} value={p}>{p}</option>)}</select></div>}
        </div>
        {who.payment === 'dd' && !locked && <p className={`text-xs ${soft}`}>With Direct Debit, the client must set up a mandate before they can sign, even if they have paid you that way before.</p>}
        <div><label className={lab} htmlFor={id('note')}>Note for partners (never printed)</label><textarea id={id('note')} rows={1} value={who.note} disabled={working} onChange={(e) => setWho({ ...who, note: e.target.value })} className={`${field} !h-auto py-2`} /></div>
        {c.lastLetter && <p className={`text-sm ${soft}`}>Letter on file: {c.lastLetter.status === 'accepted' ? `signed ${day(c.lastLetter.signedAt)}` : c.lastLetter.status === 'draft' ? 'draft' : `sent ${day(c.lastLetter.sentAt)}, not signed`}. <a className={`text-[#0f5c4d] underline inline-flex items-center gap-1 rounded ${focus}`} href={`${main}/staff/clients/${c.lastLetter.token}`} target="_blank" rel="noreferrer">Open client <ExternalLink size={12} aria-hidden /></a></p>}
      </section>

      {more && !locked && (
        <section className="rounded-xl border border-[#dfe5e0] p-3 space-y-3" aria-label="More options">
          {c.added && <div className="flex flex-wrap items-end gap-2">
            <div className="grow"><label className={lab} htmlFor={id('nm')}>Client name</label><input id={id('nm')} value={base.name} disabled={off} onChange={(e) => setBase({ ...base, name: e.target.value })} className={field} /></div>
            <div><label className={lab} htmlFor={id('fm')}>Firm</label><select id={id('fm')} value={base.firm} disabled={off} onChange={(e) => setBase({ ...base, firm: e.target.value })} className={ctl}>{HUB_FIRMS.map((f) => <option key={f} value={f}>{firmInfo(f).short}</option>)}</select></div>
            <button disabled={off || dirty || !base.name.trim() || (base.name === c.companyName && base.firm === c.firm)} onClick={() => run(async () => { await act({ do: 'editAdded', key: c.key, ...base }); return 'Changed.'; })} className={btn}>Change</button>
            {!c.lastLetter && <button disabled={off} onClick={() => { if (window.confirm(`Remove ${nameOf(c)} from the hub? What was typed here for them goes too.`)) void run(async () => { await act({ do: 'removeAdded', key: c.key }); await load(); return 'Removed.'; }); }} className={`${btn} !text-[#9b2320]`}>Remove client</button>}
          </div>}
          {c.status === 'excluded'
            ? <button disabled={off} onClick={() => run(async () => { await act({ do: 'include', keys: [c.key] }); return 'Back in the list.'; })} className={btn}>Put back in the list</button>
            : <div className="flex flex-wrap items-end gap-2"><div className="grow"><label className={lab} htmlFor={id('why')}>Leave this client out: reason</label><input id={id('why')} value={why} disabled={off} onChange={(e) => setWhy(e.target.value)} placeholder="Leaving us in March" className={field} /></div><button disabled={off || !why.trim()} onClick={() => run(async () => { await act({ do: 'exclude', keys: [c.key], reason: why }); return 'Left out. No letter will be sent.'; }, onNext)} className={btn}>Leave out</button></div>}
        </section>
      )}

      <div className="sticky bottom-0 -mx-5 px-5 py-3 bg-white/95 backdrop-blur border-t border-[#dfe5e0] space-y-2">
        <Notice m={msg} />
        <div className="flex flex-wrap items-center gap-2">
          {!locked && <button onClick={() => setMore(!more)} aria-expanded={more} className={btn}><MoreHorizontal size={16} aria-hidden /> <span className="sr-only sm:not-sr-only">More</span></button>}
          {!review && <a href={previewUrl(c)} target="_blank" rel="noreferrer" className={btn}><Eye size={15} aria-hidden /> Letter{dirty ? ' (last saved)' : ''}</a>}
          <span className="ml-auto" />
          {dirty ? <>
            <button onClick={() => { setLines(fresh.lines); setWho(fresh.who); setMsg(null); }} disabled={working} className={btn}>Undo</button>
            <button onClick={() => save()} disabled={working} className={onNext && !review ? btn : primary}><Save size={15} aria-hidden /> {working ? 'Saving…' : 'Save'}</button>
            {onNext && !review && <button onClick={() => save(onNext)} disabled={working} className={primary}>Save and next</button>}
          </> : <>
            {c.status === 'check' && <button disabled={working} onClick={approve} className={primary}><Check size={16} aria-hidden /> {onNext ? 'Approve and next' : 'Approve letter'}</button>}
            {c.status === 'ready' && <button disabled={working} onClick={() => run(async () => { await act({ do: 'unapprove', keys: [c.key] }); return 'Approval removed.'; })} className={btn}>Remove approval</button>}
            {(c.status === 'signed' || c.status === 'expired' || (c.status === 'failed' && !c.send?.token)) && <button disabled={working} onClick={() => run(async () => { await act({ do: 'newRound', keys: [c.key] }); return 'Ready to prepare a new letter. The old one is kept.'; })} className={btn}><RotateCcw size={15} aria-hidden /> Prepare a new letter</button>}
          </>}
        </div>
      </div>
    </div>
  );
}
