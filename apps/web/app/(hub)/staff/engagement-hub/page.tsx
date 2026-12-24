'use client';

/** Home: where every letter is, what to do next, and the quickest way to fill each gap. */

import Link from 'next/link';
import { ArrowRight, Building2, ChevronRight, FileSpreadsheet, ShieldAlert, UserPlus } from 'lucide-react';
import { firmInfo } from '@/app/(staff)/staff/firms/_lib/model';
import { GROUP_LABEL, HUB_FIRMS, MISSING_LABEL, canRemind, groupOf, isOpen, safeguardsGap, type Group, type HubClient, type HubStatus, type Missing } from '@/lib/hub-rules';
import { useHub, type Hub } from './_lib/data';
import { BASE, Firm, HubPage, ProgressBar, RefreshButton, TONE, btn, card, clientsHref, count, day, focus, money, num, primary, soft } from './_lib/ui';

export default function HubHomePage() { return <HubPage title="Home">{(hub) => <Home hub={hub} />}</HubPage>; }

const STEPS: Array<[string, HubStatus[], string, string]> = [
  ['Fill in', ['missing'], 'fill', 'details missing'], ['Approve', ['check'], 'approve', 'for a partner to check'], ['Send', ['ready', 'queued'], 'send', 'approved'],
  ['Waiting', ['sent'], 'waiting', 'for the client to sign'], ['Signed', ['signed'], 'signed', 'all done'],
];

/** The one thing most worth doing now. */
function nextJob(by: (s: HubStatus) => number, chase: number, canSend: boolean): [string, string, string, string] {
  if (by('failed')) return [`${count(by('failed'), 'letter')} did not go out`, 'See why, put it right and try again.', 'See what happened', clientsHref({ stage: 'problems' })];
  if (by('check')) return [`${count(by('check'), 'letter')} waiting for approval`, 'Read each letter, check the fees and approve. One after another.', 'Start reviewing', `${BASE}/review`];
  if (by('ready') && canSend) return [`${count(by('ready'), 'letter')} ready to send`, 'Approved and complete. Send them in one go.', 'Choose and send', clientsHref({ stage: 'send' })];
  if (chase) return [`${count(chase, 'client')} to remind`, 'They have had their letter for a few days and not signed.', 'Remind them', clientsHref({ stage: 'waiting' })];
  if (by('missing')) return [`${count(by('missing'), 'client')} with details missing`, 'Fill them in together with Excel, or one at a time.', 'Fill in with Excel', `${BASE}/add`];
  if (by('expired')) return [`${count(by('expired'), 'link')} ran out`, 'They were not signed in 30 days. Prepare new letters.', 'See them', clientsHref({ stage: 'problems' })];
  return ['Everything is up to date', 'Nothing needs you right now.', 'See all clients', clientsHref()];
}

function Home({ hub }: { hub: Hub }) {
  const { lookup, job } = useHub();
  const all = hub.clients.filter((c) => c.status !== 'excluded'), by = (s: HubStatus) => all.filter((c) => c.status === s).length;
  const blocked = hub.compliance.filter((c) => safeguardsGap(c).length);
  const now = Date.now(), chase = all.filter((c) => canRemind(c, now)).length;
  const [head, sub, act, to] = nextJob(by, chase, blocked.length < hub.compliance.length || !hub.compliance.length);
  const pct = all.length ? (by('signed') / all.length) * 100 : 0;
  const open = all.filter((c) => c.status === 'missing'), missing = (Object.keys(MISSING_LABEL) as Missing[]).map((m) => [m, open.filter((c) => c.missing.includes(m)).length] as const).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  const canAsk = open.filter((c) => isOpen(c.status) && c.companyNumber && !c.ch && (c.missing.includes('address') || c.missing.includes('name')));
  const groups: Group[] = ['company', 'self', 'person', 'unknown'];
  const firms = [...HUB_FIRMS, ...[...new Set(all.map((c) => c.firm))].filter((f) => !HUB_FIRMS.includes(f)).sort()];
  const few = all.filter((c) => ['self', 'person'].includes(groupOf(c.clientType))).length < 20;

  return (
    <>
      <section className="rounded-3xl bg-[#0d2a26] text-white p-5 sm:p-7 relative overflow-hidden">
        <div className="absolute -right-24 -top-32 w-96 h-96 rounded-full bg-[#c9f26b]/10 blur-2xl pointer-events-none" aria-hidden />
        <div className="relative flex flex-wrap items-center gap-6">
          <div className="mr-auto max-w-xl">
            <p className="text-sm text-[#a9c3bb]">Next job</p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mt-1">{head}</h1>
            <p className="text-[#cfe0da] mt-1.5">{sub}</p>
            <Link href={to} className="mt-4 inline-flex items-center gap-2 h-12 px-5 rounded-xl bg-[#c9f26b] text-[#0d2a26] font-bold hover:bg-[#d9fa8c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">{act} <ArrowRight size={17} aria-hidden /></Link>
          </div>
          <div className="flex items-center gap-4">
            <svg viewBox="0 0 100 100" className="w-28 h-28 -rotate-90" aria-hidden><circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255,255,255,.14)" strokeWidth="9" /><circle cx="50" cy="50" r="42" fill="none" stroke="#c9f26b" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${pct * 2.639} 264`} opacity={pct ? 1 : 0} /></svg>
            <p><span className="block text-3xl font-bold tabular-nums">{pct > 0 && pct < 1 ? '<1' : Math.floor(pct)}%</span><span className="text-sm text-[#cfe0da]">signed<br />{num(by('signed'))} of {num(all.length)}</span></p>
          </div>
        </div>
        <ol className="relative mt-7 grid grid-cols-2 sm:grid-cols-5 gap-2">
          {STEPS.map(([label, s, stage, note], i) => {
            const n = s.reduce((t, x) => t + by(x), 0);
            return (
              <li key={label} className={i === 4 ? 'col-span-2 sm:col-span-1' : ''}>
                <Link href={clientsHref({ stage })} className="block h-full rounded-2xl bg-white/[.07] hover:bg-white/[.14] p-3.5 border-t-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9f26b]" style={{ borderColor: TONE[s[0]!].bar }}>
                  <span className="flex items-center justify-between text-sm font-semibold">{label}{i < 4 && <ChevronRight size={15} className="text-[#a9c3bb]" aria-hidden />}</span>
                  <span className="block text-3xl font-bold tabular-nums mt-1">{num(n)}</span><span className="block text-xs text-[#a9c3bb]">{note}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      </section>

      {blocked.length > 0 && (
        <Link href={`${BASE}/safeguards`} className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-[#fdf3df] px-4 py-3 text-sm text-[#6b4304] hover:bg-[#fbebcb] ${focus}`}>
          <ShieldAlert size={18} aria-hidden /><span><strong>Sending is off for {blocked.length === hub.compliance.length ? 'all firms' : blocked.map((b) => firmInfo(b.firm).short).join(' and ')}</strong> until the Nepal paperwork is recorded. You can fill in and approve meanwhile.</span>
          <span className="ml-auto font-semibold inline-flex items-center gap-1">See what is left <ChevronRight size={15} aria-hidden /></span>
        </Link>
      )}

      <div className="grid lg:grid-cols-[3fr_2fr] gap-5 items-start">
        <section className={`${card} p-5`} aria-labelledby="gaps">
          <h2 id="gaps" className="text-lg font-bold">Fill the gaps</h2>
          <p className={`text-sm ${soft}`}>{open.length ? `${count(open.length, 'client')} cannot have a letter yet. Do many at once:` : 'Every client has what the letter needs.'}</p>
          {open.length > 0 && <div className="mt-3 flex flex-wrap gap-2">
            <Link href={`${BASE}/add`} className={primary}><FileSpreadsheet size={16} aria-hidden /> Fill in with Excel</Link>
            {canAsk.length > 0 && <button onClick={() => lookup(canAsk.map((c) => c.key))} disabled={!!job} className={`${btn} !whitespace-normal !h-auto min-h-[2.5rem] py-1.5 text-left`}><Building2 size={16} className="shrink-0" aria-hidden /> Get {num(canAsk.length)} addresses from Companies House</button>}
          </div>}
          <ul className="mt-4 space-y-1">
            {missing.map(([m, n]) => (
              <li key={m}><Link href={clientsHref({ stage: 'fill', miss: m })} className={`grid grid-cols-[10.5rem_1fr_auto] items-center gap-3 min-h-[40px] -mx-2 px-2 rounded-lg text-sm hover:bg-[#f3f8f5] ${focus}`}>
                <span>{MISSING_LABEL[m]}</span><span className="h-2 rounded-full bg-[#eef1ec] overflow-hidden" aria-hidden><span className="block h-full rounded-full bg-[#e0a03a]" style={{ width: `${Math.max(1, (n / open.length) * 100)}%` }} /></span><span className="font-semibold tabular-nums">{num(n)}</span>
              </Link></li>
            ))}
          </ul>
        </section>

        <section className={`${card} p-5`} aria-labelledby="groups">
          <h2 id="groups" className="text-lg font-bold">Client groups</h2>
          <ul className="mt-2">
            {groups.map((g) => {
              const cs = all.filter((c) => groupOf(c.clientType) === g);
              return (cs.length > 0 || g !== 'unknown') && <GroupRow key={g} to={clientsHref({ group: g })} label={GROUP_LABEL[g]} cs={cs} />;
            })}
          </ul>
          {few && <div className="mt-3 rounded-xl bg-[#eef6e0] p-3.5 text-sm text-[#33440f]">
            <p><strong>The CRM lists companies only.</strong> Add your self-employed and individual clients here, from a spreadsheet or by hand.</p>
            <Link href={`${BASE}/add`} className={`mt-2 inline-flex items-center gap-1.5 font-semibold underline min-h-[32px] rounded ${focus}`}><UserPlus size={15} aria-hidden /> Add clients</Link>
          </div>}
        </section>
      </div>

      <section className={`${card} p-5`} aria-labelledby="firms">
        <div className="flex flex-wrap items-center gap-3"><h2 id="firms" className="text-lg font-bold mr-auto">Firm by firm</h2>
          <p className={`text-sm ${soft}`}>Yearly fees known: <strong className="text-[#14211e] tabular-nums">{money(all.reduce((t, c) => t + c.annual, 0))}</strong> before VAT</p><RefreshButton /></div>
        <ul className="mt-2">{firms.map((f) => { const cs = all.filter((c) => c.firm === f); return cs.length > 0 && <GroupRow key={f} to={clientsHref({ firm: f })} label={<Firm f={f} long />} cs={cs} fees />; })}</ul>
        <p className={`mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs ${soft}`}>
          {([['missing', 'Details missing'], ['check', 'To approve'], ['ready', 'Ready'], ['sent', 'Waiting'], ['signed', 'Signed'], ['failed', 'Problem']] as Array<[HubStatus, string]>).map(([s, l]) => <span key={s} className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: TONE[s].bar }} aria-hidden />{l}</span>)}
          <span className="ml-auto">CRM last updated {day(hub.lastSynced)}</span>
        </p>
      </section>
    </>
  );
}

function GroupRow({ to, label, cs, fees }: { to: string; label: React.ReactNode; cs: HubClient[]; fees?: boolean }) {
  return (
    <li><Link href={to} className={`block -mx-2 px-2 py-2.5 rounded-lg hover:bg-[#f3f8f5] ${focus}`}>
      <span className="flex items-baseline gap-3 text-sm mb-1.5"><span className="font-medium mr-auto">{label}</span>{fees && <span className={`text-xs tabular-nums ${soft}`}>{money(cs.reduce((t, c) => t + c.annual, 0))}</span>}<span className="font-semibold tabular-nums">{num(cs.length)}</span></span>
      <ProgressBar clients={cs} />
    </Link></li>
  );
}
