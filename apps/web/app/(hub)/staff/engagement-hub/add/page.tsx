'use client';

/** Add clients the CRM does not list, and fill in details for hundreds at once with Excel. Nothing is saved until the partner has seen what would change. */

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ClipboardPaste, Download, FileSpreadsheet, Upload, UserPlus } from 'lucide-react';
import { firmInfo } from '@/app/(staff)/staff/firms/_lib/model';
import { CHOICES, FIRM_CELL, HEADINGS, WIDTHS, planImport, toRow, type PlanRow } from '@/lib/hub-import';
import { CLIENT_TYPES, HUB_FIRMS, groupOf, isOpen, type HubClient } from '@/lib/hub-rules';
import { parseDelimited, readSheet, writeXlsx } from '@/lib/sheet-lite';
import { useHub, type Hub, type Msg } from '../_lib/data';
import { HubPage, Notice, XLSX, btn, card, clientsHref, count, ctl, download, focus, num, primary, soft } from '../_lib/ui';

export default function AddPage() { return <HubPage title="Add and fill">{(hub) => <Add hub={hub} />}</HubPage>; }

const today = () => new Date().toISOString().slice(0, 10);
const TONES: Record<PlanRow['action'], [string, string]> = { new: ['New client', 'bg-[#dff5e6] text-[#17603a]'], update: ['Fill in', 'bg-[#e8f0fd] text-[#1f4f9c]'], same: ['No change', 'bg-[#e9edea] text-[#4a5a53]'], problem: ['Needs fixing', 'bg-[#fdeaea] text-[#9b2320]'] };

function Add({ hub }: { hub: Hub }) {
  const { act, load, job } = useHub();
  const [table, setTable] = useState<{ name: string; cells: string[][] } | null>(null);
  const [def, setDef] = useState({ firm: '', type: '' });
  const [msg, setMsg] = useState<Msg | null>(null);
  const [working, setWorking] = useState('');
  const [over, setOver] = useState(false), [pasting, setPasting] = useState(false), [paste, setPaste] = useState('');
  const [show, setShow] = useState<PlanRow['action'] | ''>('');
  const input = useRef<HTMLInputElement>(null);
  const plan = useMemo(() => (table ? planImport(table.cells, hub.clients, def) : null), [table, hub, def]);
  const n = (a: PlanRow['action']) => plan?.rows.filter((r) => r.action === a).length ?? 0;
  const needsDefault = !!plan?.rows.some((r) => r.problem?.startsWith('New client: choose')) || !!def.firm || !!def.type;

  const take = async (f: File | undefined) => {
    if (!f) return;
    setMsg(null); setShow('');
    try { setTable({ name: f.name, cells: await readSheet(f) }); } catch (e) { setTable(null); setMsg({ ok: false, text: e instanceof Error && e.message ? e.message : 'This file could not be read. Save it as .xlsx or .csv and try again.' }); }
    if (input.current) input.current.value = '';
  };
  const sheet = (cs: HubClient[], name: string) => download(`${name}-${today()}.xlsx`, writeXlsx({ rows: [HEADINGS, ...cs.map(toRow)], widths: WIDTHS, choices: CHOICES }) as BlobPart, XLSX);
  const save = async () => {
    const rows = plan!.rows.flatMap((r) => (r.send ? [r.send] : []));
    let created = 0, updated = 0; const skipped: string[] = [];
    try {
      for (let i = 0; i < rows.length; i += 50) {
        setWorking(`Saving ${num(i)} of ${num(rows.length)}…`);
        const r = await act<{ created: number; updated: number; skipped: string[] }>({ do: 'import', rows: rows.slice(i, i + 50) });
        created += r.created; updated += r.updated; skipped.push(...r.skipped);
      }
      setTable(null); setMsg({ ok: !skipped.length, text: `${count(created, 'client')} added and ${num(updated)} filled in.${skipped.length ? ` Not saved: ${skipped.slice(0, 5).join('; ')}${skipped.length > 5 ? ` and ${skipped.length - 5} more` : ''}.` : ''}` });
    } catch (e) { setMsg({ ok: false, text: `Stopped after ${num(created + updated)}: ${(e as Error).message} Nothing is lost: load the same file again to carry on.` }); }
    finally { setWorking(''); await load(); }
  };

  const gaps = hub.clients.filter((c) => c.status === 'missing' && !c.missing.includes('closed')), visible = plan?.rows.filter((r) => !show || r.action === show) ?? [];
  return (
    <>
      <header><h1 className="text-2xl font-bold tracking-tight">Add and fill</h1><p className={`text-sm mt-0.5 ${soft}`}>Do hundreds of clients in Excel, or add one by hand.</p></header>
      <Notice m={msg} onClose={() => setMsg(null)} />

      {!plan ? <>
        <div className="grid lg:grid-cols-2 gap-5">
          <section className={`${card} p-5`} aria-labelledby="s1">
            <h2 id="s1" className="text-lg font-bold">1. Get the sheet</h2>
            <p className={`text-sm mt-1 ${soft}`}>What we already know is filled in. Type into the blanks only.</p>
            <div className="mt-4 grid gap-2">
              <SheetButton onClick={() => sheet(gaps, 'clients-to-fill-in')} off={!gaps.length} title={`Clients with details missing (${num(gaps.length)})`} text="Fees, emails, addresses and how they pay" />
              <SheetButton onClick={() => sheet([], 'new-clients')} title="Blank sheet for new clients" text="Self-employed, individuals and anyone not in the CRM" />
              <SheetButton onClick={() => sheet(hub.clients.filter((c) => isOpen(c.status) && ['self', 'person'].includes(groupOf(c.clientType))), 'self-employed-and-individuals')} off={!hub.clients.some((c) => isOpen(c.status) && ['self', 'person'].includes(groupOf(c.clientType)))} title="Self-employed and individuals" text="Everyone in those two groups so far" />
            </div>
          </section>
          <section className={`${card} p-5 flex flex-col`} aria-labelledby="s2">
            <h2 id="s2" className="text-lg font-bold">2. Bring it back</h2>
            <p className={`text-sm mt-1 ${soft}`}>Your own list works too, if its first row has headings. You see every change before it is saved.</p>
            <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}
              className={`mt-4 grow min-h-[11rem] rounded-2xl border-2 border-dashed grid place-items-center p-5 text-center ${over ? 'border-[#0f5c4d] bg-[#eaf5ef]' : 'border-[#b9c6be] bg-[#f7f9f5]'}`}>
              <div><Upload size={26} className="mx-auto text-[#0f5c4d]" aria-hidden /><p className="mt-2 text-sm">Drop an Excel or CSV file here</p>
                <div className="mt-3 flex flex-wrap justify-center gap-2"><button onClick={() => input.current?.click()} className={primary}>Choose a file</button><button onClick={() => setPasting(!pasting)} aria-expanded={pasting} className={btn}><ClipboardPaste size={15} aria-hidden /> Paste from Excel</button></div>
                <input ref={input} type="file" accept=".xlsx,.csv,.tsv,.txt" className="sr-only" tabIndex={-1} aria-label="Spreadsheet of clients" onChange={(e) => void take(e.target.files?.[0])} /></div>
            </div>
            {pasting && <div className="mt-3"><label className="text-sm font-semibold">Copy the rows in Excel, headings included, and paste<textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} className={`${ctl} !h-auto w-full mt-1 py-2 font-normal`} /></label><button disabled={!paste.trim()} onClick={() => { setMsg(null); setShow(''); setTable({ name: 'Pasted rows', cells: parseDelimited(paste) }); setPaste(''); setPasting(false); }} className={`${primary} mt-2`}>Check these rows</button></div>}
          </section>
        </div>
        <OneClient hub={hub} />
      </> : (
        <section className={`${card} p-5`} aria-labelledby="chk">
          <div className="flex flex-wrap items-start gap-3">
            <div className="mr-auto"><h2 id="chk" className="text-lg font-bold">Check before saving</h2><p className={`text-sm ${soft}`}>{table!.name}</p></div>
            <button onClick={() => setTable(null)} disabled={!!working} className={btn}>Use another file</button>
            <button onClick={() => void save()} disabled={!!working || !!job || !(n('new') + n('update'))} className={primary}>{working || `Save ${count(n('new') + n('update'), 'client')}`}</button>
          </div>
          {plan.error ? <p className="mt-4 rounded-xl bg-[#fdeaea] text-[#8a1f1c] p-3 text-sm">{plan.error}</p> : <>
            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="Show">
              {(Object.keys(TONES) as Array<PlanRow['action']>).map((a) => <button key={a} aria-pressed={show === a} onClick={() => setShow(show === a ? '' : a)} className={`text-left rounded-xl p-3 ${TONES[a][1]} ${show === a ? 'ring-2 ring-[#0f5c4d]' : ''} ${focus}`}><span className="block text-2xl font-bold tabular-nums">{num(n(a))}</span><span className="text-sm">{TONES[a][0]}</span></button>)}
            </div>
            {needsDefault && <div className="mt-4 flex flex-wrap items-end gap-3 rounded-xl bg-[#eef6e0] p-3.5 text-sm">
              <p className="mr-auto max-w-md">Some new clients have no firm or type in the sheet. Choose what to use for those rows.</p>
              <label className="font-semibold">Firm<select value={def.firm} onChange={(e) => setDef({ ...def, firm: e.target.value })} className={`${ctl} block mt-1 font-normal`}><option value="">Choose…</option>{HUB_FIRMS.map((f) => <option key={f} value={f}>{firmInfo(f).label}</option>)}</select></label>
              <label className="font-semibold">Type<select value={def.type} onChange={(e) => setDef({ ...def, type: e.target.value })} className={`${ctl} block mt-1 font-normal`}><option value="">Choose…</option>{Object.entries(CLIENT_TYPES).filter(([k]) => k !== 'limited' && k !== 'llp').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            </div>}
            {plan.ignored.length > 0 && <p className={`mt-3 text-sm ${soft}`}>Columns not used: {plan.ignored.join(', ')}.</p>}
            {n('problem') > 0 && <p className="mt-3 text-sm text-[#8a1f1c]">Rows that need fixing are not saved. Correct them in Excel and load the file again; the rest is safe to save now.</p>}
            <div className="mt-3 overflow-x-auto border border-[#dfe5e0] rounded-xl"><table className="w-full text-sm">
              <thead className={`bg-[#f7f9f5] text-xs text-left ${soft}`}><tr>{['Row', 'Client', 'Result', 'What changes'].map((h) => <th key={h} scope="col" className="font-semibold px-3 py-2">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-[#edf1ee]">{visible.slice(0, 200).map((r) => <tr key={r.line}><td className={`px-3 py-2 tabular-nums ${soft}`}>{r.line}</td><td className="px-3 py-2 font-medium">{r.name}</td><td className="px-3 py-2"><span className={`text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${TONES[r.action][1]}`}>{TONES[r.action][0]}</span></td><td className={`px-3 py-2 ${r.problem ? 'text-[#8a1f1c]' : soft}`}>{r.problem ?? (r.changes.filter(Boolean).join(', ') || (r.action === 'new' ? 'Name only' : 'Same as now'))}</td></tr>)}</tbody>
            </table></div>
            {visible.length > 200 && <p className={`mt-2 text-sm ${soft}`}>Showing the first 200 of {num(visible.length)}. All are saved.</p>}
          </>}
        </section>
      )}
    </>
  );
}

const SheetButton = ({ onClick, off, title, text }: { onClick: () => void; off?: boolean; title: string; text: string }) => (
  <button onClick={onClick} disabled={off} className={`flex items-center gap-3 text-left rounded-xl border border-[#cfd8d2] p-3 hover:border-[#0f5c4d] hover:bg-[#f3f8f5] disabled:opacity-50 disabled:pointer-events-none ${focus}`}>
    <span className="grid place-items-center w-10 h-10 rounded-lg bg-[#e3f2ea] text-[#0f5c4d] shrink-0"><FileSpreadsheet size={19} aria-hidden /></span><span className="mr-auto"><span className="block text-sm font-semibold">{title}</span><span className={`block text-xs ${soft}`}>{text}</span></span><Download size={16} className="text-[#5b6b63]" aria-hidden />
  </button>
);

/** One client by hand, checked by the same rules as a spreadsheet row. */
function OneClient({ hub }: { hub: Hub }) {
  const { act, load } = useHub();
  const blank = { name: '', type: 'individual', firm: '', id: '', email: '' };
  const [v, setV] = useState(blank), [msg, setMsg] = useState<Msg | null>(null), [working, setWorking] = useState(false), [added, setAdded] = useState('');
  const company = v.type === 'limited' || v.type === 'llp';
  const add = async () => {
    setMsg(null); setAdded('');
    const r = planImport([['Client name', 'Type', 'Firm', company ? 'Company number' : 'UTR', 'Email'], [v.name, CLIENT_TYPES[v.type]!, FIRM_CELL[v.firm] ?? '', v.id, v.email]], hub.clients, { firm: '', type: '' }).rows[0];
    if (!r || r.action === 'problem') return setMsg({ ok: false, text: r?.problem ?? 'Please type the client name.' });
    if (r.action !== 'new') return setMsg({ ok: false, text: `${v.name} is already in the hub. Find them under Clients.` });
    setWorking(true);
    try { const x = await act<{ created: number; skipped: string[] }>({ do: 'import', rows: [r.send] }); if (!x.created) throw new Error(x.skipped[0] ?? 'Not added.'); await load(); setAdded(v.name); setMsg({ ok: true, text: `${v.name} added.` }); setV({ ...blank, type: v.type, firm: v.firm }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setWorking(false); }
  };
  const l = 'text-sm font-semibold', f = `${ctl} block w-full mt-1 font-normal`;
  return (
    <section className={`${card} p-5`} aria-labelledby="one">
      <h2 id="one" className="text-lg font-bold">Add one client</h2>
      <form onSubmit={(e) => { e.preventDefault(); void add(); }} className="mt-3 grid sm:grid-cols-2 lg:grid-cols-[2fr_1.3fr_1.5fr_1.2fr_2fr_auto] gap-3 items-end">
        <label className={l}>{v.type === 'individual' || v.type === 'btl' ? 'Full name' : 'Business name'}<input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} className={f} /></label>
        <label className={l}>Type<select value={v.type} onChange={(e) => setV({ ...v, type: e.target.value, id: '' })} className={f}>{Object.entries(CLIENT_TYPES).map(([k, x]) => <option key={k} value={k}>{x}</option>)}</select></label>
        <label className={l}>Firm<select required value={v.firm} onChange={(e) => setV({ ...v, firm: e.target.value })} className={f}><option value="">Choose…</option>{HUB_FIRMS.map((x) => <option key={x} value={x}>{firmInfo(x).label}</option>)}</select></label>
        <label className={l}>{company ? 'Company number' : 'UTR (optional)'}<input required={company} value={v.id} onChange={(e) => setV({ ...v, id: e.target.value })} className={f} /></label>
        <label className={l}>Email (optional)<input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} className={f} /></label>
        <button disabled={working} className={primary}><UserPlus size={15} aria-hidden /> {working ? 'Adding…' : 'Add'}</button>
      </form>
      <div className="mt-3"><Notice m={msg} />{added && <Link href={clientsHref({ q: added })} className={`mt-2 inline-block text-sm font-semibold text-[#0f5c4d] underline rounded ${focus}`}>Open {added} to fill in the rest</Link>}</div>
    </section>
  );
}
