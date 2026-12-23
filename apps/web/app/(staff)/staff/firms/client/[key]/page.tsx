'use client';

/** One client, on a page of its own: what needs attention (and what to do), deadlines, engagement, fees and tasks. */

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertTriangle, Check, ClipboardList, Copy, ExternalLink } from 'lucide-react';
import { useView } from '../../_lib/data';
import { ComingWithCrm, Crumbs, EsignText, Gate, Page, Row } from '../../_lib/ui';
import { TaskTable } from '../../_lib/task-table';
import {
  feeOf, lastVat, ownerKey, ownerLabel, go, usualMonth, volItems,
  accDays, allTasks, clientName, closed, csDays, ct600Due, ctPayDue, days, dueTone, firmInfo, firstAccounts, flagsFor, gbp, has, isOpen,
  late, left, nextJan31, penalty, penaltyNext, safeDecode, uk, type Client, type Data, type View,
} from '../../_lib/model';

export default function ClientPage() {
  const view = useView();
  const { key } = useParams<{ key: string }>();
  return <Gate kind="detail">{(data) => <ClientSummary data={data} view={view} id={safeDecode(key)} />}</Gate>;
}

const CH = 'https://find-and-update.company-information.service.gov.uk/company/';

function ClientSummary({ data, view, id }: { data: Data; view: View; id: string }) {
  const c = data.clients.find((x) => x.key === id);
  if (!c) {
    return (
      <Page title="Client not found">
        <Crumbs view={view} here="Client not found" />
        <h1 className="text-xl font-bold text-gray-900">Client not found</h1>
        <p className="text-sm text-gray-600">This client is no longer in the CRM or onboarding. They may have been archived.</p>
      </Page>
    );
  }
  const w = view.w;
  const here = `client:${c.key}`;
  const flags = flagsFor(c, w);
  const pen = penalty(c), next = penaltyNext(c);
  const insolvent = closed(c) && /administration|receiver|liquidat|insolv/i.test(c.chStatus ?? '');
  const tasks = allTasks([c]).sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
  const vat = lastVat(c), usual = usualMonth(c);
  const ctPay = ctPayDue(c), ct600 = ct600Due(c);
  const deadlines: Array<[string, string | null, number | null, string | null]> = [
    ['Accounts', c.accountsDue, accDays(c), pen ? `At least ${gbp(pen)} late-filing penalty${next ? `; ${gbp(next.amount)} from ${uk(next.from)}` : ''}` : firstAccounts(c) ? 'First accounts' : null],
    ['Confirmation statement', c.confirmationDue, csDays(c), late(csDays(c)) ? 'An offence for the directors; Companies House may strike the company off' : null],
    ...(ctPay ? [['Corporation Tax payment (est.)', ctPay, days(ctPay), 'Interest runs from the day after'] as [string, string, number | null, string]] : []),
    ...(ct600 ? [['CT600 return (est.)', ct600, days(ct600), late(days(ct600)) ? '£100 penalty, another £100 at 3 months' : null] as [string, string, number | null, string | null]] : []),
    ...(has(c, 'sa') ? [['Self-Assessment', nextJan31(), days(nextJan31()), '£100 penalty from 1 Feb'] as [string, string, number | null, string]] : []),
    ['VAT', c.vatDue ?? vat?.due ?? null, days(c.vatDue ?? vat?.due ?? null), vat ? `Quarter to ${uk(vat.end)}` : null],
  ];
  const card = 'bg-white border border-gray-200 rounded-2xl shadow-sm p-4';
  const h2 = 'text-xs font-bold text-gray-600 uppercase tracking-wider mb-2';

  return (
    <Page title={clientName(c)}>
      <Crumbs view={view} here={clientName(c)} />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold" style={{ color: firmInfo(c.firm).color }}>{firmInfo(c.firm).label}</p>
          <h1 className="text-2xl font-bold text-gray-900">{clientName(c)}</h1>
          <p className="text-sm text-gray-600">
            {c.companyNumber ?? 'no company number'}
            {c.chStatus && ` · ${c.chStatus}`}{c.incorporated && ` · incorporated ${uk(c.incorporated)}`}{c.directorName && ` · Director: ${c.directorName}`}
            {feeOf(c) ? ` · ${gbp(feeOf(c))} a year` : ''}
          </p>
          <p className="text-sm text-gray-600">Portfolio owner: <Link href={go(`owner:${ownerKey(c)}`, view, here)} className="text-[#1e3a8a] hover:underline">{ownerLabel(ownerKey(c))}</Link></p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          {c.companyNumber && (
            <a href={`${CH}${encodeURIComponent(c.companyNumber)}/filing-history`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-gray-800 hover:border-[#1e3a8a]">
              Companies House filings <ExternalLink size={13} aria-hidden /><span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
          {c.onboardingToken && (
            <a href={`https://practiceagents.co.uk/staff/clients/${c.onboardingToken}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-gray-800 hover:border-[#1e3a8a]">
              Open in onboarding <ExternalLink size={13} aria-hidden /><span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
          <CopySummary c={c} w={w} />
        </div>
      </header>

      {flags.length > 0 && (
        <section className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3">
          <h2 className="text-sm font-bold text-red-800 mb-1 flex items-center gap-1.5"><AlertTriangle size={14} aria-hidden /> Needs attention{c.annualFee ? <span className="font-normal text-red-900"> · {gbp(c.annualFee)} a year at stake</span> : null}</h2>
          <ul className="space-y-1.5">
            {flags.map((f) => (
              <li key={f.id} className="text-sm">
                <span className={`font-semibold ${f.tone === 'red' ? 'text-red-800' : 'text-amber-800'}`}>{f.label}</span>
                {f.why && <span className="block text-gray-800 text-xs">{f.why(c, w)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className={h2}>Deadlines</h2>
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          {deadlines.map(([l, d, n, note]) => (
            <div key={l} className={card}>
              <p className="text-xs text-gray-600">{l}</p>
              <p className={`text-lg font-semibold ${dueTone(n, w)}`}>{l === 'VAT' && !d ? <span className="text-sm text-gray-600 font-normal">{has(c, 'vat') ? 'quarter not known yet' : 'no VAT recorded'}</span> : uk(d)}</p>
              {n !== null && <p className="text-xs text-gray-600">{left(n)}</p>}
              {d && n === null && l !== 'VAT' && <p className="text-xs text-gray-600">{insolvent ? 'Insolvency practitioner now responsible' : 'Company closed: nothing to file'}</p>}
              {note && <p className={`text-xs font-semibold mt-0.5 ${n !== null && n < 0 ? 'text-red-700' : 'text-gray-700'}`}>{note}</p>}
            </div>
          ))}
        </div>
        {(ctPay || ct600) && <p className="text-xs text-gray-600 mt-2">Corporation Tax dates are estimated from the accounts due date for a 12-month period. Check against the CT600 period if it differs.</p>}
      </section>

      <div className="grid lg:grid-cols-2 gap-4">
        <section className={card}>
          <h2 className={h2}>Engagement</h2>
          <Row l="Letter / e-sign"><EsignText c={c} /></Row>
          {c.letterCreatedAt && c.esign !== 'signed' && <Row l="Letter drafted">{uk(c.letterCreatedAt)}</Row>}
          {c.esign === 'sent' && <Row l="Reminders sent to client">{c.clientChases}</Row>}
          {c.onboardingFirm && c.onboardingFirm !== c.firm && <Row l="Firm on the letter"><span className="text-red-700">{firmInfo(c.onboardingFirm).label}</span></Row>}
          {c.prevAccountant && <Row l="Previous accountant">{c.prevAccountant}</Row>}
          {c.clearance && <Row l="Professional clearance">{c.clearance.receivedAt ? <span className="text-green-700">received {uk(c.clearance.receivedAt)}</span> : <span className="text-amber-700">{c.clearance.status.replace(/_/g, ' ')}{c.clearance.sentAt && `, sent ${uk(c.clearance.sentAt)}`}</span>}</Row>}
          {c.docsPending > 0 && <Row l="ID documents outstanding"><span className="text-amber-700">{c.docsPending}</span></Row>}
          {c.checklistPending.map((it, i) => <Row key={i} l={it.label}><span className="text-amber-700 text-xs">{it.status}</span></Row>)}
          {!c.inCrm && <p className="text-xs text-amber-800 mt-1">In onboarding but not in the CRM: add them to the CRM so deadlines and tasks are tracked.</p>}
        </section>

        <section className={card}>
          <h2 className={h2}>Services &amp; fees</h2>
          {c.services.length
            ? <table className="w-full text-sm"><tbody>
                {c.services.map((s, i) => <tr key={i} className="border-b border-gray-100"><td className="py-1.5">{s.name}</td><td className="py-1.5 text-right text-gray-600 text-xs">{s.price ? gbp(s.price) : s.chFee ? `${gbp(s.chFee)} Companies House fee` : <span className="text-amber-700">no fee</span>}{s.oneOff ? ' · one-off' : s.frequency && s.key !== 'cs' ? ` · ${s.frequency}` : s.price ? ' · frequency not stated' : ''}</td></tr>)}
                {c.annualFee ? <tr><td className="py-1.5 font-semibold">A year, all services</td><td className="py-1.5 text-right font-semibold">{gbp(c.annualFee)}{c.esign !== 'signed' && <span className="block text-xs font-normal text-amber-700">letter not signed yet</span>}</td></tr> : null}
              </tbody></table>
            : <p className="text-sm text-gray-600">Not recorded: no e-signed letter on the platform.</p>}
        </section>
      </div>

      <section className={card}>
        <h2 className={h2}>Past work for this client</h2>
        {c.volume.length ? (
          <>
            <table className="w-full text-sm">
              <thead className="text-xs text-gray-600"><tr><th scope="col" className="text-left font-medium py-1">Month</th><th scope="col" className="text-right font-medium">Files</th><th scope="col" className="text-right font-medium">Invoice lines</th><th scope="col" className="text-right font-medium">Bank lines</th></tr></thead>
              <tbody>{[...c.volume].reverse().slice(0, 12).map((v) => (
                <tr key={v.month} className="border-t border-gray-100 tabular-nums"><td className="py-1.5">{new Date(`${v.month}-01T12:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</td>
                  <td className="text-right">{v.files.toLocaleString('en-GB')}</td><td className="text-right">{v.invoices.toLocaleString('en-GB')}</td><td className="text-right">{v.bankLines.toLocaleString('en-GB')}</td></tr>
              ))}</tbody>
            </table>
            <p className="text-xs text-gray-600 mt-2">{usual === null ? 'First month still running, so there is no usual month yet.' : `Usual month: ${usual.toLocaleString('en-GB')} invoice and bank lines, from this client's own finished months.${volItems(c.volume[c.volume.length - 1]!) > usual * 1.5 ? ' The latest month is well above that.' : ''}`} Counted by the month the paperwork was read in the invoice app.</p>
          </>
        ) : <p className="text-sm text-gray-600">No paperwork read for this client in the invoice app.</p>}
      </section>

      <section>
        <h2 className="text-lg font-bold text-gray-900 mb-2 flex items-center gap-1.5"><ClipboardList size={17} aria-hidden /> Tasks for this client {tasks.length > 0 && <span className="text-gray-600 font-normal">({tasks.length})</span>}</h2>
        {data.sources.tasks || tasks.length
          ? <TaskTable tasks={tasks} view={view} here={here} showClient={false} empty="No tasks for this client in the CRM." />
          : <ComingWithCrm what="This client's tasks, notes and hours" />}
      </section>
    </Page>
  );
}

/** A plain-text summary to paste into an email or a note. */
function CopySummary({ c, w }: { c: Client; w: number }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    const lines = [
      `${clientName(c)} (${c.companyNumber ?? 'no company number'}), ${firmInfo(c.firm).label}`,
      `Accounts due ${uk(c.accountsDue)}${accDays(c) !== null ? ` (${left(accDays(c)!)})` : ''}`,
      `Confirmation statement due ${uk(c.confirmationDue)}${csDays(c) !== null ? ` (${left(csDays(c)!)})` : ''}`,
      `Engagement letter: ${c.esign}${c.annualFee ? `; fees ${gbp(c.annualFee)} a year` : ''}`,
      ...flagsFor(c, w).map((f) => `- ${f.label}${f.why ? `: ${f.why(c, w)}` : ''}`),
    ];
    try { await navigator.clipboard.writeText(lines.join('\n')); setDone(true); setTimeout(() => setDone(false), 2000); } catch { /* clipboard blocked */ }
  };
  return (
    <button onClick={copy} className="inline-flex items-center gap-1.5 h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-gray-800 hover:border-[#1e3a8a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">
      {done ? <><Check size={14} aria-hidden /> Copied</> : <><Copy size={14} aria-hidden /> Copy summary</>}
      <span className="sr-only" aria-live="polite">{done ? 'Summary copied' : ''}</span>
    </button>
  );
}
