'use client';
/**
 * The one place to start or stop chasing: the client for their signature and
 * ID, and their previous accountant for the handover. Each row says what is
 * sent on its own, so nobody has to guess whether an email is about to go.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { BellRing, IdCard, Send, UserSearch, FileSignature } from 'lucide-react';
import { StatusPicker } from '@/components/status-picker';
import { ID_DOCS_OPTIONS, type IdDocsMode } from '@/lib/id-docs-mode';
import { CLEARANCE_MODE_OPTIONS, type ClearanceMode } from '@/lib/clearance-mode';

const REMINDER_LIMIT = 8; // as in app/api/documents/auto-chase
const FOLLOW_UP_OPTIONS = [
  { value: 'on', label: 'Every 5 days', on: 'bg-amber-100 border-amber-300 text-amber-900' },
  { value: 'off', label: 'Stopped', on: 'bg-gray-200 border-gray-300 text-gray-700' },
] as const;

const day = (d: string | Date) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const FIELD = 'mt-1 w-full px-3 py-2 text-sm font-normal border border-gray-300 rounded-lg bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-500';
const BUTTON = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border disabled:opacity-50';

export interface ChasingClient {
  engagement: { status: string };
  sendMode?: string;
  idDocsMode?: IdDocsMode;
  idReminders?: { sent: number; lastAt: string | null };
  uploadedDocs?: { required: number; receivedRequired: number };
  clearanceMode?: ClearanceMode;
  clearance?: Array<{ id: string; prevFirmName: string; prevFirmEmail: string | null; status: string; receivedAt: string | null; nextChaseAt: string | null; stopChase?: boolean; authorityLetterIncluded?: boolean | null }>;
  authorisedAccountant?: string | null;
  previousAccountant: { firmName: string | null; email: string | null; phone: string | null; address?: string | null; noPreviousAccountant?: boolean; enteredBy?: string | null };
}

function Row({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="py-5 first:pt-0 last:pb-0 grid md:grid-cols-[11rem_1fr] gap-x-6 gap-y-3">
      <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2 self-start">{icon} {title}</h3>
      <div className="min-w-0 space-y-3">{children}</div>
    </section>
  );
}

export default function ChasingPanel({ token, details: d, onChange }: { token: string; details: ChasingClient; onChange: () => void }) {
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{ row: string; text: string; ok: boolean } | null>(null);
  const [confirmSend, setConfirmSend] = useState(false);

  const p = d.previousAccountant;
  const saved = { firmName: p.firmName ?? '', email: p.email ?? '', phone: p.phone ?? '', address: p.address ?? '' };
  const savedKey = JSON.stringify(saved);
  const [form, setForm] = useState(saved);
  useEffect(() => { setForm(JSON.parse(savedKey)); }, [savedKey]);
  const changed = JSON.stringify(form) !== savedKey;

  const draft = d.engagement.status === 'draft';
  const awaiting = d.engagement.status === 'sent';
  const signed = d.engagement.status === 'accepted';
  const idMode = d.idDocsMode ?? 'ask';
  const idDone = !!d.uploadedDocs && d.uploadedDocs.receivedRequired >= d.uploadedDocs.required;
  const mode = d.clearanceMode ?? 'client';
  const requests = d.clearance ?? [];
  const hasDetails = !!saved.firmName && !!saved.email;

  const call = async (row: string, url: string, method: 'POST' | 'PATCH', body: unknown, done: string) => {
    setBusy(row); setNote(null);
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.message || j.error || 'That did not work. Please try again.');
      setNote({ row, text: j.message ?? done, ok: true });
    } catch (e) {
      setNote({ row, text: e instanceof Error ? e.message : 'That did not work. Please try again.', ok: false });
    } finally { setBusy(''); onChange(); }
  };
  const said = (row: string) => note?.row === row && (
    <p role="status" className={`text-xs font-semibold ${note.ok ? 'text-green-700' : 'text-red-700'}`}>{note.text}</p>
  );
  const input = (key: keyof typeof form, label: string, type = 'text') => (
    <label className="block text-xs font-semibold text-gray-600">{label}
      <input type={type} value={form[key]} onChange={(e) => { setForm({ ...form, [key]: e.target.value }); setConfirmSend(false); }} className={FIELD} />
    </label>
  );

  const reminders = d.idReminders?.sent ?? 0;
  const idStatus = idDone ? 'All received. No more reminders.'
    : idMode !== 'ask' ? ID_DOCS_OPTIONS.find((o) => o.value === idMode)!.hint
    : !signed ? 'They are asked when they sign, then reminded every 2 days until they upload.'
    : reminders >= REMINDER_LIMIT ? `Reminded ${reminders} times, so the automatic reminders have ended.`
    : `Reminded every 2 days until they upload.${reminders ? ` ${reminders} of ${REMINDER_LIMIT} sent${d.idReminders?.lastAt ? `, last on ${day(d.idReminders.lastAt)}` : ''}.` : ''}`;

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-6">
      <h2 className="font-semibold text-gray-900 flex items-center gap-2"><BellRing size={16} className="text-purple-600" /> Chasing</h2>
      <p className="text-xs text-gray-500 mt-1 mb-5">Start or stop every reminder for this client here. Changing a choice never sends an email.</p>

      <div className="divide-y divide-gray-100">
        {awaiting && (
          <Row icon={<FileSignature size={15} className="text-gray-400" />} title="Signature">
            <p className="text-xs text-gray-600">Nothing is sent on its own. The client is only reminded when you press the button.</p>
            <button type="button" disabled={!!busy} onClick={() => call('sign', `/api/onboarding/links/${token}/resend`, 'POST', null, 'Letter sent to the client again.')}
              className={`${BUTTON} border-purple-300 text-purple-700 hover:bg-purple-50`}>
              <Send size={13} /> {busy === 'sign' ? 'Sending…' : 'Remind them to sign'}
            </button>
            {said('sign')}
          </Row>
        )}

        <Row icon={<IdCard size={15} className="text-gray-400" />} title="Client ID documents">
          {!(idDone && idMode !== 'received') && (
            <StatusPicker value={idMode} options={ID_DOCS_OPTIONS} busy={!!busy} compact={false} ariaLabel="ID documents"
              onPick={(m) => call('id', `/api/onboarding/links/${token}/id-docs`, 'PATCH', { mode: m }, 'Saved.')} />
          )}
          <p className="text-xs text-gray-600">{idStatus}</p>
          {!draft && !idDone && idMode === 'ask' && (
            <button type="button" disabled={!!busy} onClick={() => call('id', `/api/documents/${token}/followup`, 'POST', null, 'Reminder sent to the client.')}
              className={`${BUTTON} border-amber-300 text-amber-800 hover:bg-amber-50`}>
              <Send size={13} /> {busy === 'id' ? 'Working…' : 'Ask for ID now'}
            </button>
          )}
          {said('id')}
        </Row>

        <Row icon={<UserSearch size={15} className="text-gray-400" />} title="Previous accountant">
          {(draft || awaiting) && (
            <div>
              <StatusPicker value={mode} options={CLEARANCE_MODE_OPTIONS} busy={!!busy} compact={false} ariaLabel="Who deals with the previous accountant"
                onPick={(m) => call('prev', `/api/onboarding/links/${token}/previous-accountant`, 'PATCH', { mode: m }, 'Saved.')} />
              <p className="text-xs text-gray-600 mt-2">{
                requests.length > 0 ? `${mode === 'client' ? 'The client is asked to confirm the details when they sign.' : 'The client is not asked.'} The accountant has already been asked.${mode === 'none' ? '' : ' When the client signs online, their signed authority letter goes to them too.'}`
                  : CLEARANCE_MODE_OPTIONS.find((o) => o.value === mode)!.hint}</p>
            </div>
          )}
          {signed && p.noPreviousAccountant && <p className="text-xs text-gray-600">The client told us they have no previous accountant. If that is wrong, enter the details below.</p>}

          {/* Follow-ups already running with the accountant. */}
          {requests.map((c) => {
            const over = !!c.receivedAt || (c.status !== 'sent' && c.status !== 'chased');
            const next = c.nextChaseAt && new Date(c.nextChaseAt) > new Date() ? `Next one on ${day(c.nextChaseAt)}.` : 'Next one goes at the next morning run.';
            return (
              <div key={c.id} className="rounded-xl border border-gray-200 bg-gray-50 p-4 space-y-2">
                <p className="text-sm font-semibold text-gray-900 break-words">Follow-up emails to {c.prevFirmName}</p>
                {over ? <p className="text-xs text-gray-600">Finished. No more follow-ups.</p> : <>
                  <StatusPicker value={c.stopChase ? 'off' : 'on'} options={FOLLOW_UP_OPTIONS} busy={!!busy} compact={false} ariaLabel={`Follow-up emails to ${c.prevFirmName}`}
                    onPick={(v) => call('prev', `/api/clearance/requests/${c.id}`, 'PATCH', { stopChase: v === 'off' }, v === 'off' ? 'Stopped. They will not be emailed again unless you do it.' : 'Follow-ups are on again.')} />
                  <p className="text-xs text-gray-600">{c.stopChase ? 'Nothing is sent on its own.' : next}</p>
                  <button type="button" disabled={!!busy || !c.prevFirmEmail} onClick={() => call('prev', `/api/clearance/requests/${c.id}/chase`, 'POST', { caseId: '', entityId: '' }, `Follow-up sent to ${c.prevFirmEmail}.`)}
                    className={`${BUTTON} border-amber-300 text-amber-800 bg-white hover:bg-amber-50`}>
                    <Send size={13} /> {busy === 'prev' ? 'Working…' : 'Follow up now'}
                  </button>
                </>}
                {c.authorityLetterIncluded === false && signed && (d.authorisedAccountant ? (
                  <div className="pt-2 border-t border-gray-200 space-y-2">
                    <p className="text-xs text-gray-600">The client signed an authority for {d.authorisedAccountant}, but it has not been sent.</p>
                    <button type="button" disabled={!!busy || !c.prevFirmEmail} onClick={() => call('prev', `/api/onboarding/links/${token}/authority-send`, 'POST', null, 'Authority letter sent.')}
                      className={`${BUTTON} border-purple-300 text-purple-700 bg-white hover:bg-purple-50`}>
                      <FileSignature size={13} /> {busy === 'prev' ? 'Working…' : 'Send the signed authority'}
                    </button>
                  </div>
                ) : <p className="text-xs text-amber-800">The client has not signed an authority for this accountant. If they ask for one, get it from the client directly.</p>)}
              </div>
            );
          })}

          {(mode !== 'none' || signed || hasDetails || requests.length > 0) && (
            <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); call('prev', `/api/onboarding/links/${token}/previous-accountant`, 'PATCH', { details: form }, 'Details saved.'); }}>
              <div className="grid sm:grid-cols-2 gap-3">
                {input('firmName', 'Firm')}
                {input('email', 'Email', 'email')}
                {input('phone', 'Phone', 'tel')}
                {input('address', 'Postal address')}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button type="submit" disabled={!changed || !!busy} className={`${BUTTON} border-gray-800 bg-gray-800 text-white hover:bg-gray-900`}>
                  {busy === 'prev' ? 'Working…' : 'Save details'}
                </button>
                {requests.length === 0 && mode !== 'none' && !confirmSend && (
                  <button type="button" disabled={!hasDetails || changed || !!busy} onClick={() => setConfirmSend(true)}
                    title={!hasDetails || changed ? 'Save the firm and email first' : undefined}
                    className={`${BUTTON} border-amber-400 text-amber-800 hover:bg-amber-50`}>
                    <Send size={13} /> Request clearance now
                  </button>
                )}
              </div>
              {confirmSend && requests.length === 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3">
                  <p className="text-xs text-gray-800">
                    Our clearance letter goes to <strong className="break-all">{saved.email}</strong>, then a follow-up every 5 days until you stop it.
                    The client is not copied in. {signed ? 'Their authority letter is not attached.' : 'Their signed authority letter follows when they sign online.'}
                  </p>
                  <div className="flex items-center gap-2">
                    <button type="button" disabled={!!busy} onClick={() => { setConfirmSend(false); call('prev', `/api/onboarding/links/${token}/clearance-send`, 'POST', { prevFirmName: saved.firmName, prevFirmEmail: saved.email, prevFirmAddress: saved.address }, `Clearance request sent to ${saved.email}.`); }}
                      className={`${BUTTON} border-amber-700 bg-amber-700 text-white hover:bg-amber-800`}>Send it</button>
                    <button type="button" onClick={() => setConfirmSend(false)} className={`${BUTTON} border-transparent text-gray-600 hover:bg-white`}>Cancel</button>
                  </div>
                </div>
              )}
              {p.enteredBy && !changed && <p className="text-xs text-gray-500">Entered by {p.enteredBy}.</p>}
            </form>
          )}
          {said('prev')}
        </Row>
      </div>
    </div>
  );
}
