'use client';

/** The paperwork each firm needs before client records are opened in Nepal. It controls bulk sending and what letters say. */

import { useEffect, useState } from 'react';
import { CheckCircle2, Circle, Save } from 'lucide-react';
import { firmInfo } from '@/app/(staff)/staff/firms/_lib/model';
import { SAFEGUARD_LABEL, safeguardsGap, type FirmCompliance, type Safeguard } from '@/lib/hub-rules';
import { useHub } from '../_lib/data';
import { HubPage, Notice, card, ctl, day, primary, soft } from '../_lib/ui';

const WHY: Record<Safeguard, string> = {
  tra: 'Do this first. It records why client information is still protected to UK standards when opened in Nepal (UK GDPR Article 46).',
  dpa: 'The contract that makes the Nepal company work only on your instructions (UK GDPR Article 28).',
  idta: 'The ICO’s own agreement for sending personal data to a country UK regulations have not approved. Both sides sign.',
  ico: 'Each firm that decides how client data is used must be registered with the ICO. Printed in the letter.',
};

export default function SafeguardsPage() {
  return (
    <HubPage title="Data safeguards">
      {(hub) => (
        <>
          <header>
            <h1 className="text-2xl font-bold tracking-tight">Data safeguards</h1>
            <p className={`text-sm mt-0.5 max-w-3xl ${soft}`}>Each firm needs its own set. Enter a date only when the signed document is on file: it opens sending for that firm, and its new letters then tell clients the agreement is signed.</p>
          </header>
          <div className="grid lg:grid-cols-3 gap-5 items-start">{hub.compliance.map((c) => <Firm key={c.firm} c={c} />)}</div>
        </>
      )}
    </HubPage>
  );
}

function Firm({ c }: { c: FirmCompliance }) {
  const { load, act } = useHub();
  const from = (x: FirmCompliance) => ({ traDoneOn: x.traDoneOn ?? '', dpaSignedOn: x.dpaSignedOn ?? '', idtaSignedOn: x.idtaSignedOn ?? '', icoNumber: x.icoNumber ?? '', keptAt: x.keptAt ?? '' });
  const [v, setV] = useState(from(c));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [working, setWorking] = useState(false);
  useEffect(() => setV(from(c)), [c]);
  const gap = safeguardsGap(c);
  const today = new Date().toISOString().slice(0, 10);
  const changed = JSON.stringify(v) !== JSON.stringify(from(c));
  const save = async () => {
    setWorking(true); setMsg(null);
    try {
      await act({ do: 'compliance', firm: c.firm, traDoneOn: v.traDoneOn || null, dpaSignedOn: v.dpaSignedOn || null, idtaSignedOn: v.idtaSignedOn || null, icoNumber: v.icoNumber || null, keptAt: v.keptAt || null });
      await load(); setMsg({ ok: true, text: 'Saved.' });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setWorking(false); }
  };
  const item = (k: Safeguard, field: 'traDoneOn' | 'dpaSignedOn' | 'idtaSignedOn' | 'icoNumber') => (
    <li className="space-y-1">
      <label htmlFor={`${c.firm}-${k}`} className="flex items-start gap-2 text-sm font-medium text-[#14211e]">{gap.includes(k) ? <Circle size={16} className="mt-0.5 text-[#c0392b] shrink-0" aria-label="Not done" /> : <CheckCircle2 size={16} className="mt-0.5 text-[#2f9e5b] shrink-0" aria-label="Done" />}{SAFEGUARD_LABEL[k]}</label>
      <p className="text-xs text-[#4a5a53] pl-6">{WHY[k]}</p>
      <div className="pl-6"><input id={`${c.firm}-${k}`} type={field === 'icoNumber' ? 'text' : 'date'} max={today} value={v[field]} onChange={(e) => setV({ ...v, [field]: e.target.value })} placeholder={field === 'icoNumber' ? 'e.g. ZA123456' : undefined} className={`${ctl} w-full`} /></div>
    </li>
  );
  return (
    <section className={`${card} p-5 space-y-4`}>
      <div><h2 className="font-semibold text-[#14211e]">{firmInfo(c.firm).label}</h2><p className={`text-sm font-semibold ${gap.length ? 'text-[#9b2320]' : 'text-[#17603a]'}`}>{gap.length ? `Sending off: ${gap.length} to do` : 'Complete: sending on'}</p></div>
      <ul className="space-y-4">{item('tra', 'traDoneOn')}{item('dpa', 'dpaSignedOn')}{item('idta', 'idtaSignedOn')}{item('ico', 'icoNumber')}</ul>
      <div><label htmlFor={`${c.firm}-kept`} className="block text-xs font-medium text-[#3a4a43] mb-1">Where the signed copies are kept</label><input id={`${c.firm}-kept`} value={v.keptAt} onChange={(e) => setV({ ...v, keptAt: e.target.value })} placeholder="e.g. OneDrive › Compliance › Nepal" className={`${ctl} w-full`} /></div>
      <Notice m={msg} />
      <div className="flex items-center gap-3"><button onClick={save} disabled={working || !changed} className={primary}><Save size={14} aria-hidden /> {working ? 'Saving…' : 'Save'}</button>{c.updatedBy && <p className="text-xs text-[#4a5a53]">Last changed by {c.updatedBy}, {day(c.updatedAt)}</p>}</div>
    </section>
  );
}
