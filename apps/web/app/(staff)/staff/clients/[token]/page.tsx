'use client';
import { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import KycPanel from './_kyc';
import ChasingPanel from './_chasing';
import type { IdDocsMode } from '@/lib/id-docs-mode';
import type { ClearanceMode } from '@/lib/clearance-mode';
import {
  RefreshCw, ChevronLeft, Eye, Download, FileSignature, FileJson, Banknote,
  CheckCircle2, XCircle, AlertTriangle, RotateCw, FilePlus2, UserSearch, FileText, Cloud, Mail,
  Copy, Check, Send, Link2, Clock3, FileSpreadsheet, FileDown, ChevronRight,
} from 'lucide-react';

interface EmailLogRow {
  id: string; templateKey: string; toEmail: string; toName: string | null;
  subject: string; provider: string; success: boolean; error: string | null; sentAt: string;
}

const TEMPLATE_LABELS: Record<string, string> = {
  client_engagement: 'Engagement letter',
  client_engagement_renewal: 'Updated engagement letter',
  client_proposal: 'Proposal',
  client_details_request: 'Previous accountant details request',
  client_welcome: 'Welcome (signed)',
  client_welcome_no_docs: 'Welcome (signed)',
  prev_clearance_request: 'Professional clearance request',
  prev_authority_letter: 'Client authority letter',
  prev_clearance_chase: 'Clearance follow-up',
  client_doc_reminder: 'ID document reminder',
};

interface Details {
  company: { name: string | null; number: string | null; address?: string | null; clientType?: string | null };
  director: { name: string | null; email: string };
  firm: string | null;
  sendMode?: string;
  paymentMethod?: string;
  clearanceMode?: ClearanceMode;
  authorisedAccountant?: string | null;
  draftStep?: string | null;
  idReminders?: { sent: number; lastAt: string | null };
  specialTerms?: string;
  workDescription?: string;
  adviceMode?: boolean;
  adviceSummary?: string;
  editState?: { editable: boolean; blockers: string[]; warnings: string[] };
  gocardless?: { mandateId?: string; ddConfirmed?: boolean; success?: boolean; configured?: boolean; error?: string } | null;
  engagement: {
    status: string; sentAt: string | null; acceptedAt: string | null; expiresAt: string;
    services: Array<{ name: string; price: number; oneoff?: boolean; frequency?: string }> | null;
    signatureName: string | null; signedAt: string | null; contactPreferences: string[];
  };
  clearance?: Array<{
    id: string; prevFirmName: string; prevFirmEmail: string | null;
    status: string; sentAt: string | null; receivedAt: string | null; nextChaseAt: string | null; stopChase?: boolean;
    attachmentsSent: string[] | null; authorityLetterIncluded: boolean | null;
    raisedByStaff: string | null; href: string;
  }>;
  previousAccountant: {
    firmName: string | null; email: string | null; phone: string | null;
    address?: string | null; noPreviousAccountant?: boolean; missing?: string[]; enteredBy?: string | null;
  };
  uploadedDocs?: {
    required: number;
    receivedRequired: number;
    items: Array<{ id: string; label: string; required: boolean; received: boolean; receivedBy?: string | null; fileName: string | null; uploadedAt: string | null }>;
  };
  directDebit: {
    accountName: string | null; accountNumber: string | null; sortCode: string | null; bankAddress: string | null;
    gocardless: { configured?: boolean; success?: boolean; ddConfirmed?: boolean; mandateId?: string; error?: string } | null;
  } | null;
  documents: { director: Array<{ label: string; status: string }>; company: Array<{ label: string; status: string }> };
  idDocsMode?: IdDocsMode;
  audit: { ipAddress?: string; documentSha256?: string } | null;
}

const FIRMS: Record<string, { label: string; color: string }> = {
  gns:    { label: 'GNS Associates Ltd',    color: '#cc2229' },
  llp:    { label: 'GNS Associates UK LLP', color: '#1e3a8a' },
  galaxy: { label: 'Galaxy Accountants',    color: '#7c3aed' },
};

interface TemplateOption { key: string; name: string; audience: string }

// Manually send any template (built-in or custom) to this client — for ad-hoc
// sends that don't fit the automatic flows, e.g. a bespoke clearance letter.
function SendTemplateForm({ token, details, onSent }: { token: string; details: Details; onSent: () => void }) {
  const [open, setOpen] = useState(false);
  const [templates, setTemplates] = useState<TemplateOption[] | null>(null);
  const [key, setKey] = useState('');
  const [to, setTo] = useState('');
  const [toName, setToName] = useState('');
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState('');

  const openForm = async () => {
    setOpen(true); setMsg('');
    if (!templates) {
      const res = await fetch('/api/templates').then((r) => (r.ok ? r.json() : null));
      const opts: TemplateOption[] = res?.templates?.map((t: { key: string; name: string; audience: string }) =>
        ({ key: t.key, name: t.name, audience: t.audience })) ?? [];
      setTemplates(opts);
      if (opts[0]) selectTemplate(opts[0]);
    }
  };

  const selectTemplate = (t: TemplateOption) => {
    setKey(t.key);
    if (t.audience === 'Previous Accountant') {
      setTo(details.previousAccountant.email ?? '');
      setToName(details.previousAccountant.firmName ?? '');
    } else {
      setTo(details.director.email ?? '');
      setToName(details.director.name ?? '');
    }
  };

  const send = async () => {
    if (!key || !to.trim()) { setMsg('Choose a template and a recipient email.'); return; }
    setSending(true); setMsg('');
    try {
      const res = await fetch(`/api/onboarding/links/${token}/send-template`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, to: to.trim(), toName: toName.trim() || undefined }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Send failed');
      setMsg('Sent.');
      onSent();
      setTimeout(() => { setOpen(false); setMsg(''); }, 1200);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally { setSending(false); }
  };

  if (!open) {
    return (
      <button onClick={openForm} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-purple-300 text-purple-700 hover:border-purple-500 hover:bg-purple-50">
        <Mail size={13} /> Send an email
      </button>
    );
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <select value={key} onChange={(e) => { const t = templates?.find((x) => x.key === e.target.value); if (t) selectTemplate(t); }}
        className="border border-gray-300 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none focus:ring-1 focus:ring-purple-500">
        {templates === null && <option>Loading…</option>}
        {templates?.map((t) => <option key={t.key} value={t.key}>{t.name} ({t.audience})</option>)}
      </select>
      <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Recipient email" type="email"
        className="border border-gray-300 rounded-lg px-2 py-1.5 text-xs w-44 focus:outline-none focus:ring-1 focus:ring-purple-500" />
      <input value={toName} onChange={(e) => setToName(e.target.value)} placeholder="Recipient name (optional)"
        className="border border-gray-300 rounded-lg px-2 py-1.5 text-xs w-40 focus:outline-none focus:ring-1 focus:ring-purple-500" />
      <button onClick={send} disabled={sending}
        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-40">
        {sending ? 'Sending…' : 'Send'}
      </button>
      <button onClick={() => setOpen(false)} className="text-xs text-gray-400 hover:text-gray-600">Cancel</button>
      {msg && <span className={`text-xs ${msg === 'Sent.' ? 'text-green-600' : 'text-red-600'}`}>{msg}</span>}
    </div>
  );
}


/**
 * Change how a SENT engagement works, without reissuing it.
 *
 * Plans change between sending the letter and getting it back: the client asks
 * to pay by invoice, or turns out to have no previous accountant after all.
 * The alternative was rebuilding the whole engagement to alter one setting.
 * Same link, same token, nothing re-sent — the stored letter is rebuilt so the
 * contract matches the new arrangement.
 */
function EngagementSettingsForm({ token, details, onSaved }: { token: string; details: Details; onSaved: () => void }) {
  const currentDd = details.paymentMethod !== 'manual';
  const [dd, setDd] = useState(currentDd);
  const currentTerms = details.specialTerms ?? '';
  const [terms, setTerms] = useState(currentTerms);
  const currentDesc = details.workDescription ?? '';
  const [desc, setDesc] = useState(currentDesc);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const changed = dd !== currentDd || terms.trim() !== currentTerms.trim() || desc.trim() !== currentDesc.trim();
  const ddAlreadySetUp = Boolean(details.gocardless?.ddConfirmed);

  const save = async () => {
    setSaving(true); setMsg(null);
    try {
      const res = await fetch(`/api/onboarding/links/${token}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentMethod: dd ? 'dd' : 'manual', specialTerms: terms, workDescription: desc }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save');
      setMsg({ text: 'Saved. The letter has been updated to match.', ok: true });
      onSaved();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Could not save', ok: false });
    } finally { setSaving(false); }
  };

  const Row = ({ on, set, title, desc }: { on: boolean; set: (v: boolean) => void; title: string; desc: string }) => (
    <div className="flex items-center justify-between gap-4 py-2">
      <div className="pr-2">
        <p className="text-sm font-semibold text-gray-800">{title}</p>
        <p className="text-xs text-gray-500">{desc}</p>
      </div>
      <label className="relative inline-flex items-center cursor-pointer flex-shrink-0">
        <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="sr-only peer" />
        <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-purple-400 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-purple-600" />
      </label>
    </div>
  );

  return (
    <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50/70 p-4">
      <p className="text-sm font-bold text-gray-900">Engagement settings</p>
      <p className="text-xs text-gray-600 mt-0.5 mb-2">
        Change these on a letter already sent. The client keeps the same link.
      </p>

      <div className="divide-y divide-gray-200">
        <Row on={dd} set={setDd}
          title="Collect fees by Direct Debit"
          desc={dd
            ? 'The client must set up a GoCardless mandate before they can sign.'
            : 'Switched off — fees are invoiced monthly and no mandate is needed to sign.'} />
      </div>

      {/* Whether the commercial terms are still open, stated plainly. Staff
          should not have to guess, or discover it only when a save is
          refused. */}
      {details.editState && (
        <div className={`mt-1 mb-1 rounded-lg px-3 py-2 text-xs border ${
          details.editState.editable
            ? 'bg-green-50 border-green-200 text-green-900'
            : 'bg-gray-100 border-gray-300 text-gray-700'
        }`}>
          {details.editState.editable ? (
            <>
              <strong>Fees and services can still be changed.</strong> The client has not committed to anything yet.
              <a
                href={`/onboarding/services?edit=${token}`}
                className="ml-2 inline-flex items-center gap-1 font-semibold underline underline-offset-2"
              >
                Edit fees &amp; services
              </a>
              {details.editState.warnings.length > 0 && (
                <span className="block mt-1 text-amber-800">
                  {details.editState.warnings.join(' ')} Let them know if you change anything.
                </span>
              )}
            </>
          ) : (
            <>
              <strong>Fees and services are locked.</strong> {details.editState.blockers.join(' ')}{' '}
              Issue a new engagement, or record the change as agreed terms below.
            </>
          )}
        </div>
      )}

      {/* The plain description of the work, editable on the same terms as the
          specific terms below: same link, letter rebuilt, nothing re-sent. */}
      <div className="pt-3 mt-1 border-t border-gray-200">
        <p className="text-sm font-semibold text-gray-800">Description of the work</p>
        <p className="text-xs text-gray-500 mb-2">
          What was discussed with the client, in your own words. Prints under &ldquo;Scope of services&rdquo;; it does
          not override anything else in the letter.
        </p>
        <textarea
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          rows={4}
          placeholder="e.g. Rental income and expenses for the two let properties, and the self-assessment return each year."
          className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-400 bg-white"
        />
        {desc.trim() !== currentDesc.trim() && (
          <p className="mt-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Saving rewrites the contract this client opens. They keep the same link and nothing is re-sent, so
            let them know if they have already read it.
          </p>
        )}
      </div>

      {/* Where a negotiated change goes. Editing it rebuilds the letter the
          client opens, on the same link — nothing is re-sent, so if they have
          already read it, tell them it has changed. */}
      <div className="pt-3 mt-1 border-t border-gray-200">
        <p className="text-sm font-semibold text-gray-800">Specific terms agreed with this client</p>
        <p className="text-xs text-gray-500 mb-2">
          Anything agreed that the standard letter does not cover. Prints as its own clause just above the
          signature and takes precedence over the rest of the letter.
        </p>
        <textarea
          value={terms}
          onChange={(e) => setTerms(e.target.value)}
          rows={4}
          placeholder="e.g. The first quarter's bookkeeping fee is waived."
          className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-400 bg-white"
        />
        {terms.trim() !== currentTerms.trim() && (
          <p className="mt-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Saving rewrites the contract this client opens. They keep the same link and nothing is re-sent, so
            let them know if they have already read it.
          </p>
        )}
      </div>

      {dd !== currentDd && !dd && ddAlreadySetUp && (
        <p className="mt-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          This client already has a confirmed Direct Debit mandate. Switching to invoicing removes the
          requirement to have one before signing, but <strong>does not cancel the mandate</strong> — cancel it in
          GoCardless if it should no longer collect.
        </p>
      )}

      {msg && <p className={`mt-2 text-xs font-semibold ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.text}</p>}

      <div className="flex items-center gap-2 mt-3">
        <button onClick={save} disabled={!changed || saving}
          className="px-3 py-2 rounded-lg text-xs font-bold bg-gray-800 text-white hover:bg-gray-900 disabled:opacity-40">
          {saving ? 'Saving…' : 'Save settings'}
        </button>
        {!changed && <span className="text-xs text-gray-500">Nothing changed yet.</span>}
      </div>
    </div>
  );
}

/**
 * Correct who signs and where the letter goes, without reissuing anything.
 *
 * The signatory leaves, or the address was wrong, and the whole engagement had
 * to be rebuilt to fix one line. Same link, same token, nothing re-sent — the
 * record is corrected and the stored letter is rebuilt so the contract names
 * the person who will actually sign it. Refused once signed: that contract is
 * executed, and editing the signatory on it would rewrite who entered into it.
 */
function EditSignatoryForm({ token, details, onSaved }: { token: string; details: Details; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(details.director.name ?? '');
  const [email, setEmail] = useState(details.director.email ?? '');
  const [resend, setResend] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const emailChanged = email.trim().toLowerCase() !== (details.director.email ?? '').toLowerCase();
  const nameChanged = name.trim() !== (details.director.name ?? '');
  const ready = name.trim().length > 1 && /\S+@\S+\.\S+/.test(email.trim()) && (emailChanged || nameChanged);

  const save = async () => {
    setSaving(true); setMsg(null);
    try {
      const res = await fetch(`/api/onboarding/links/${token}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ directorName: name.trim(), clientEmail: email.trim() }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save the change');

      if (resend) {
        const r2 = await fetch(`/api/onboarding/links/${token}/resend`, { method: 'POST' });
        if (!r2.ok) {
          const j2 = await r2.json().catch(() => ({}));
          setMsg({ text: `Saved, but the letter could not be re-sent: ${j2.error ?? 'send failed'}`, ok: false });
          onSaved();
          return;
        }
      }
      setMsg({
        text: resend
          ? `Saved and the letter re-sent to ${email.trim()}.`
          : `Saved.${j.letterRebuilt ? ' The letter now names the new signatory.' : ''}`,
        ok: true,
      });
      onSaved();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Could not save', ok: false });
    } finally { setSaving(false); }
  };

  const field = "w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-purple-500";

  if (!open) {
    return (
      <button onClick={() => { setOpen(true); setMsg(null); }}
        className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-gray-300 text-gray-700 hover:border-gray-500 hover:bg-gray-50">
        <UserSearch size={13} /> Change signatory / email
      </button>
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-purple-300 bg-purple-50/50 p-4">
      <p className="text-sm font-bold text-gray-900">Change who signs, or where it goes</p>
      <p className="text-xs text-gray-600 mt-0.5">
        Keeps the same link and the same engagement — nothing is reissued.
      </p>

      <div className="grid sm:grid-cols-2 gap-3 mt-3">
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Signatory *</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" className={field} />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Email the letter goes to *</label>
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="name@company.com" className={field} />
        </div>
      </div>

      {emailChanged && (
        <label className="flex items-start gap-2 mt-3 text-xs text-gray-700 cursor-pointer">
          <input type="checkbox" checked={resend} onChange={(e) => setResend(e.target.checked)}
            className="w-4 h-4 rounded text-purple-600 mt-0.5" />
          <span>
            Send the engagement letter to the new address now. The old address keeps the same link, so
            revoke it separately if it should no longer be used.
          </span>
        </label>
      )}

      {nameChanged && (
        <p className="mt-3 text-xs text-gray-700 bg-white border border-purple-200 rounded-lg px-3 py-2">
          The stored letter will be rebuilt so the contract names <strong>{name.trim()}</strong> as the signatory.
          The fees, services and terms are untouched.
        </p>
      )}

      {msg && <p className={`mt-2 text-xs font-semibold ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.text}</p>}

      <div className="flex items-center gap-2 mt-3">
        <button onClick={save} disabled={!ready || saving}
          className="px-3 py-2 rounded-lg text-xs font-bold bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-40">
          {saving ? 'Saving…' : 'Save change'}
        </button>
        <button onClick={() => setOpen(false)} className="text-xs text-gray-500 hover:text-gray-700">Cancel</button>
        {!ready && !saving && <span className="text-xs text-gray-500">Change a name or email to save.</span>}
      </div>
    </div>
  );
}

/**
 * Record that the client signed a PRINTED copy.
 *
 * Not everyone will sign in a browser. This marks the engagement signed so the
 * client stops being chased and everything that follows a signature happens —
 * but it never pretends an electronic signature took place: the stored copy
 * says "signed on paper", shows no handwriting, carries no e-signature
 * certificate, and names whoever recorded it.
 */
function PaperSignatureForm({ token, details, onDone }: { token: string; details: Details; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(details.director.name ?? '');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [ddAck, setDdAck] = useState(false);
  const [needsDdAck, setNeedsDdAck] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const ready = name.trim().length > 1 && !!date;

  const submit = async () => {
    setSaving(true); setMsg(null);
    try {
      const res = await fetch(`/api/onboarding/links/${token}/paper-signature`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signatureName: name.trim(), signedAt: date, ddAcknowledged: ddAck }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.status === 409 && j.error === 'needs_dd_acknowledgement') {
        setNeedsDdAck(true);
        setMsg({ text: j.message || 'No confirmed Direct Debit mandate for this client.', ok: false });
        return;
      }
      if (!res.ok) throw new Error(j.error || 'Could not record the signature');
      setMsg({ text: 'Recorded. The engagement is now marked as signed.', ok: true });
      onDone();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Could not record', ok: false });
    } finally { setSaving(false); }
  };

  const field = "w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500";

  if (!open) {
    return (
      <button onClick={() => { setOpen(true); setMsg(null); setNeedsDdAck(false); }}
        className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-blue-300 text-blue-700 hover:border-blue-500 hover:bg-blue-50">
        <FileSignature size={13} /> Signed on paper
      </button>
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-blue-300 bg-blue-50/60 p-4">
      <p className="text-sm font-bold text-gray-900">Record a paper signature</p>
      <p className="text-xs text-gray-600 mt-0.5">
        For a client who signed a printed copy. Marks the engagement signed and triggers everything that normally
        follows — clearance, the welcome email, and the archived copy.
      </p>

      <div className="grid sm:grid-cols-2 gap-3 mt-3">
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Who signed it *</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name as signed" className={field} />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Date on the signed copy *</label>
          <input type="date" value={date} max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setDate(e.target.value)} className={field} />
        </div>
      </div>

      {needsDdAck && (
        <label className="flex items-start gap-2 mt-3 text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2 cursor-pointer">
          <input type="checkbox" checked={ddAck} onChange={(e) => setDdAck(e.target.checked)}
            className="w-4 h-4 rounded text-amber-600 mt-0.5" />
          <span>
            <strong>No confirmed Direct Debit mandate.</strong> Recording this signature completes their onboarding
            without one. Tick to confirm you know, and that the fees are arranged another way. This is recorded
            against the client.
          </span>
        </label>
      )}

      <p className="mt-3 text-xs text-gray-700 bg-white border border-blue-200 rounded-lg px-3 py-2">
        The stored copy will state <strong>&ldquo;signed on paper&rdquo;</strong> — no signature is drawn and no
        e-signature certificate is produced, because none was given. <strong>Keep the wet-signed original on file;</strong> it
        is the executed contract.
      </p>

      {msg && <p className={`mt-2 text-xs font-semibold ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.text}</p>}

      <div className="flex items-center gap-2 mt-3">
        <button onClick={submit} disabled={!ready || saving || (needsDdAck && !ddAck)}
          className="px-3 py-2 rounded-lg text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40">
          {saving ? 'Recording…' : 'Record paper signature'}
        </button>
        <button onClick={() => setOpen(false)} className="text-xs text-gray-500 hover:text-gray-700">Cancel</button>
      </div>
    </div>
  );
}

/** The two links to share with the client. Reminders are under Chasing. */
function ClientLinksPanel({ token }: { token: string }) {
  const [copied, setCopied] = useState<string>('');
  const [msg, setMsg] = useState('');
  const [origin, setOrigin] = useState('');

  useEffect(() => { setOrigin(window.location.origin); }, []);

  const engageUrl = origin ? `${origin}/onboarding/engage/${token}` : '';
  const docsUrl = origin ? `${origin}/onboarding/documents/${token}` : '';

  const copy = async (which: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(which);
      setTimeout(() => setCopied(''), 1800);
    } catch {
      setMsg('Could not copy. Select the link and copy it by hand.');
    }
  };

  const LinkRow = ({ label, url, which, hint }: { label: string; url: string; which: string; hint: string }) => (
    <div className="border border-gray-200 rounded-xl p-3">
      <div className="flex items-center justify-between gap-3 mb-1">
        <p className="text-xs font-semibold text-gray-700">{label}</p>
        <button
          type="button"
          onClick={() => copy(which, url)}
          disabled={!url}
          className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border border-purple-300 text-purple-700 hover:bg-purple-50 disabled:opacity-50"
        >
          {copied === which ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy link</>}
        </button>
      </div>
      <p className="text-[11px] text-gray-400 mb-1">{hint}</p>
      <code className="block text-[11px] text-gray-600 bg-gray-50 rounded px-2 py-1 break-all">{url || '…'}</code>
    </div>
  );

  return (
    <div className="gns-reveal gns-press bg-white border border-gray-200 rounded-2xl p-6 transition-shadow hover:shadow-lg">
      <h2 className="font-semibold text-gray-900 mb-1 flex items-center gap-2">
        <Link2 size={16} className="text-purple-600" /> Client Links
      </h2>
      <p className="text-xs text-gray-500 mb-4">
        Share these with the director.
      </p>

      <div className="grid sm:grid-cols-2 gap-3">
        <LinkRow
          label="Engagement letter (sign)"
          url={engageUrl}
          which="engage"
          hint="Where the director reviews and signs."
        />
        <LinkRow
          label="ID document portal"
          url={docsUrl}
          which="docs"
          hint="Where the director uploads their ID and proof of address."
        />
      </div>

      {msg && <p className="text-xs text-red-700">{msg}</p>}
    </div>
  );
}

export default function ClientDetailPage() {
  const params = useParams();
  const router = useRouter();
  const token = params.token as string;

  const [d, setD] = useState<Details | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [savingIdDocs, setSavingIdDocs] = useState(false);
  const [idDocsError, setIdDocsError] = useState('');
  const [msg, setMsg] = useState('');
  const [emailLog, setEmailLog] = useState<EmailLogRow[] | null>(null);

  const load = useCallback(() => {
    fetch(`/api/onboarding/links/${token}/details`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setD)
      .finally(() => setLoading(false));
    fetch(`/api/onboarding/links/${token}/email-log`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setEmailLog(j?.emails ?? []));
  }, [token]);

  useEffect(() => { load(); }, [load]);

  /** Record that we hold one document, or undo it. Never sends an email. */
  const saveIdDocs = async (change: { docType: string; received: boolean }) => {
    setSavingIdDocs(true); setIdDocsError('');
    try {
      const res = await fetch(`/api/onboarding/links/${token}/id-docs`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change),
      });
      if (!res.ok) setIdDocsError((await res.json().catch(() => ({}))).error || 'Could not save that. Please try again.');
      else load();
    } catch { setIdDocsError('Could not save that. Please try again.'); }
    finally { setSavingIdDocs(false); }
  };

  const retryGc = async () => {
    setRetrying(true);
    setMsg('');
    try {
      const res = await fetch(`/api/onboarding/links/${token}/gocardless-retry`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as { error?: string }).error || 'Retry failed');
      setMsg(`✅ Mandate created — ${(data as { mandateId?: string }).mandateId}`);
      load();
    } catch (e) {
      setMsg(`❌ ${e instanceof Error ? e.message : 'Retry failed'}`);
    } finally {
      setRetrying(false);
    }
  };

  if (loading) return <div className="flex items-center justify-center py-32"><RefreshCw size={24} className="animate-spin text-purple-500" /></div>;
  if (!d) return (
    <div className="max-w-3xl mx-auto px-4 py-16 text-center">
      <AlertTriangle className="mx-auto text-amber-500 mb-3" size={36} />
      <p className="font-bold text-gray-900">Client not found</p>
      <Link href="/staff/clients" className="text-sm text-blue-600 hover:underline mt-2 inline-block">← All clients</Link>
    </div>
  );

  const firm = d.firm ? FIRMS[d.firm] : null;
  const signed = d.engagement.status === 'accepted';
  const draft = d.engagement.status === 'draft';
  const setupHref = `/onboarding/services?draft=${token}&firm=${d.firm ?? 'gns'}`;
  const clearanceMode = d.clearanceMode ?? 'client';
  const sendMode = d.sendMode ?? 'engagement';
  const isDetailsOnly = sendMode === 'details_only';
  const isManualPayment = d.paymentMethod === 'manual';
  const hasPrev = Boolean(d.previousAccountant.firmName);
  const clearanceSent = (d.clearance?.length ?? 0) > 0 || (emailLog ?? []).some((e) => e.templateKey === 'prev_clearance_request' && e.success);
  const engagementSent = !isDetailsOnly && (emailLog ?? []).some((e) => (e.templateKey === 'client_engagement' || e.templateKey === 'client_engagement_renewal' || e.templateKey === 'client_proposal') && e.success);

  const PILL = {
    green: 'bg-green-50 text-green-700 border-green-200',
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
    amber: 'bg-amber-50 text-amber-700 border-amber-200',
    grey: 'bg-gray-100 text-gray-500 border-gray-200',
  } as const;
  // Per-document status — an authority-only ("details only") signature must NOT
  // read as a signed engagement.
  const steps: Array<{ label: string; text: string; cls: string }> = [
    isDetailsOnly
      ? { label: 'Engagement letter', text: 'Not sent yet', cls: PILL.grey }
      : signed
        ? { label: 'Engagement letter', text: 'Signed', cls: PILL.green }
        : { label: 'Engagement letter', text: engagementSent ? 'Awaiting signature' : 'Draft', cls: engagementSent ? PILL.blue : PILL.grey },
    isDetailsOnly
      ? (signed
          ? { label: 'Accountant authority', text: 'Signed', cls: PILL.green }
          : { label: 'Accountant authority', text: 'Awaiting signature', cls: PILL.blue })
      : (hasPrev
          ? { label: 'Previous accountant', text: 'Provided', cls: PILL.green }
          : signed
            ? { label: 'Previous accountant', text: 'None declared', cls: PILL.grey }
            : clearanceMode === 'none' ? { label: 'Previous accountant', text: 'Not needed', cls: PILL.grey }
            : { label: 'Previous accountant', text: 'Pending', cls: PILL.amber }),
    clearanceSent
      ? { label: 'Professional clearance', text: 'Sent', cls: PILL.green }
      : !signed && clearanceMode === 'client'
        ? { label: 'Professional clearance', text: 'After signing', cls: PILL.amber }
      : hasPrev && clearanceMode !== 'none'
        ? { label: 'Professional clearance', text: 'Not sent', cls: PILL.amber }
        : { label: 'Professional clearance', text: 'Not required', cls: PILL.grey },
  ];
  // A service's price is quoted at ITS OWN frequency: £600 "annually" is £50 a
  // month, not £600 a month. Ignoring that made every annual line read as monthly
  // and inflated the total twelve-fold (£900/mo instead of £75/mo).
  const toMonthlyAmount = (price: number, frequency?: string) =>
    frequency === 'annually' ? price / 12 : frequency === 'quarterly' ? price / 3 : price;
  const toAnnualAmount = (price: number, frequency?: string) =>
    frequency === 'annually' ? price : frequency === 'quarterly' ? price * 4 : price * 12;
  const money = (n: number) =>
    n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const monthly = (d.engagement.services ?? []).filter((s) => !s.oneoff);
  const oneoff = (d.engagement.services ?? []).filter((s) => s.oneoff);
  const monthlyTotal = monthly.reduce((t, s) => t + toMonthlyAmount(s.price, s.frequency), 0);
  const annualTotal = monthly.reduce((t, s) => t + toAnnualAmount(s.price, s.frequency), 0);
  // New records keep the mandate at the top level (no bank details are stored);
  // older ones nested it under directDebit.
  const gc = d.gocardless ?? d.directDebit?.gocardless;

  const docBadge = (status: string) =>
    status === 'ready' ? 'bg-green-50 text-green-700'
    : status === 'na' ? 'bg-gray-100 text-gray-500'
    : 'bg-amber-50 text-amber-700';

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      <button onClick={() => router.push('/staff/clients')} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800">
        <ChevronLeft size={16} /> All clients
      </button>

      {/* Header */}
      <div className="gns-reveal gns-press bg-white border border-gray-200 rounded-2xl p-6 transition-shadow hover:shadow-lg">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              {firm && <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ background: `${firm.color}18`, color: firm.color }}>{firm.label}</span>}
              <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${signed ? 'bg-green-50 text-green-700' : draft ? 'bg-gray-100 text-gray-700' : 'bg-blue-50 text-blue-700'}`}>
                {signed ? (isDetailsOnly ? 'Authority signed' : 'Signed') : draft ? 'Draft, not sent' : d.engagement.status === 'archived' ? 'Archived' : 'Awaiting signature'}
              </span>
            </div>
            <h1 className="text-2xl font-bold text-gray-900 break-words">{d.company.name || d.director.name || d.director.email || 'Untitled draft'}</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              {d.company.number && <>Company No. {d.company.number} · </>}
              {[d.director.name, d.director.email].filter(Boolean).join(' · ') || 'No contact details yet'}
            </p>
            {signed && d.engagement.signatureName && (
              <p className="text-xs text-green-700 mt-1">
                Signed by <strong>{d.engagement.signatureName}</strong>
                {d.engagement.signedAt && <> on {new Date(d.engagement.signedAt).toLocaleString('en-GB')}</>}
              </p>
            )}
            {/* Granular per-document status — what's signed vs still pending */}
            <div className="flex flex-wrap gap-2 mt-3">
              {steps.map((s) => (
                <span key={s.label} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium ${s.cls}`}>
                  <span className="opacity-70 font-normal">{s.label}:</span> {s.text}
                </span>
              ))}
            </div>
          </div>
          {draft ? (
            <Link href={setupHref} className="flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white bg-purple-700 hover:bg-purple-800">
              Continue setup <ChevronRight size={15} />
            </Link>
          ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <Link
              // Carry the client's details through so a repeat engagement starts
              // pre-filled up to the fees step, instead of being re-keyed.
              href={`/onboarding/services?firm=${d.firm ?? 'gns'}&companyNumber=${encodeURIComponent(d.company.number ?? '')}&directorEmail=${encodeURIComponent(d.director.email)}&clientName=${encodeURIComponent(d.company.name ?? '')}&businessAddress=${encodeURIComponent(d.company.address ?? '')}&clientType=${encodeURIComponent(d.company.clientType ?? '')}`}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-gray-300 text-gray-700 hover:border-gray-500"
            >
              <FilePlus2 size={13} /> New Engagement
            </Link>
            {/* Client summary in the three formats the practice actually uses.
                CSV opens straight in Excel; the JSON export beside it remains the
                full record. */}
            <a href={`/api/onboarding/links/${token}/summary?format=csv`}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-green-300 text-green-700 hover:border-green-500 hover:bg-green-50">
              <FileSpreadsheet size={13} /> Excel
            </a>
            <a href={`/api/onboarding/links/${token}/summary?format=docx`}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-blue-300 text-blue-700 hover:border-blue-500 hover:bg-blue-50">
              <FileText size={13} /> Word
            </a>
            <a href={`/api/onboarding/links/${token}/summary?format=pdf`}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-red-300 text-red-700 hover:border-red-500 hover:bg-red-50">
              <FileDown size={13} /> PDF
            </a>
            <a href={`/api/onboarding/links/${token}/details?download=1`}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-gray-300 text-gray-700 hover:border-gray-500">
              <FileJson size={13} /> Full record (JSON)
            </a>
            <a href={`/api/onboarding/links/${token}/onedrive`} target="_blank" rel="noreferrer"
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-sky-300 text-sky-700 hover:border-sky-500 hover:bg-sky-50">
              <Cloud size={13} /> Open OneDrive Folder
            </a>
          </div>
          )}
        </div>
      </div>

      <ChasingPanel token={token} details={d} onChange={load} />

      {/* Nothing below exists until the letter goes out. */}
      {!draft && (<>
      {/* Letters */}
      <div className="gns-reveal gns-press bg-white border border-gray-200 rounded-2xl p-6 transition-shadow hover:shadow-lg">
        <h2 className="font-semibold text-gray-900 mb-4 flex items-center gap-2"><FileText size={16} className="text-purple-600" /> Engagement Letter</h2>
        <div className="flex items-center gap-2 flex-wrap">
          <a href={`/api/onboarding/links/${token}/letter`} target="_blank" rel="noreferrer"
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-gray-300 text-gray-700 hover:border-gray-500">
            <Eye size={13} /> View Letter
          </a>
          <a href={`/api/onboarding/links/${token}/letter?pdf=1&download=1`}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-gray-300 text-gray-700 hover:border-gray-500">
            <Download size={13} /> Download PDF
          </a>
          <a href={`/api/onboarding/links/${token}/letter?docx=1`}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-blue-300 text-blue-700 hover:border-blue-500 hover:bg-blue-50">
            <FileText size={13} /> Download Word
          </a>
          {signed && (
            <>
              <a href={`/api/onboarding/links/${token}/letter?signed=1&pdf=1`} target="_blank" rel="noreferrer"
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-green-600 text-white hover:bg-green-700">
                <FileSignature size={13} /> Signed PDF + Audit Report
              </a>
              <a href={`/api/onboarding/links/${token}/letter?signed=1&pdf=1&download=1`}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border-2 border-green-600 text-green-700 hover:bg-green-50">
                <Download size={13} /> Download Signed PDF
              </a>
            </>
          )}
          {/* Before signing: the same contract rendered as it will look once
              the client signs, stamped SPECIMEN on every page so it can never
              be mistaken for the executed one. */}
          {!signed && (
            <a href={`/api/onboarding/links/${token}/letter?specimen=1&download=1`}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-gray-300 text-gray-700 hover:border-gray-500 hover:bg-gray-50">
              <Download size={13} /> Preview signed copy (specimen)
            </a>
          )}
        </div>

        {/* Correct the signatory or the address without reissuing. */}
        {!signed && <EditSignatoryForm token={token} details={d} onSaved={load} />}

        {/* Direct Debit and clearance, changeable after sending. */}
        {!signed && <EngagementSettingsForm token={token} details={d} onSaved={load} />}

        {/* For a client who signs a printed copy rather than in the browser. */}
        {!signed && <PaperSignatureForm token={token} details={d} onDone={load} />}
        {!signed && (
          <div className="mt-3 flex items-center gap-3 flex-wrap">
            {/* Rebuilds the letter from the CURRENT template. The letter HTML is
                stored when the link is created, so a template fix does not reach an
                engagement that was already sent until it is rebuilt. Hidden once
                signed: the executed contract must never be regenerated. */}
            <a href={`/api/onboarding/links/${token}/letter?refresh=1`} target="_blank" rel="noreferrer"
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-amber-300 text-amber-700 hover:border-amber-500 hover:bg-amber-50">
              <RotateCw size={13} /> Rebuild from latest template
            </a>
            <p className="text-xs text-gray-400">The signed copy with the audit report appears here as soon as the client signs.</p>
          </div>
        )}
      </div>

      {/* Client links + follow-up actions */}
      <ClientLinksPanel token={token} />
      </>)}

      {/* AI ID verification (KYC) */}
      <KycPanel token={token} expectedName={d?.director?.name} />

      {/* Professional Clearance — raised from any of the three routes, shown
          here so the client's own page answers "has it gone, and what went
          with it" without anyone opening the clearance tracker. */}
      {d.clearance && d.clearance.length > 0 && (
        <div className="gns-reveal gns-press bg-white border border-gray-200 rounded-2xl p-6 transition-shadow hover:shadow-lg">
          <h2 className="font-semibold text-gray-900 flex items-center gap-2 mb-4">
            <Send size={16} className="text-amber-600" /> Professional Clearance
          </h2>
          <div className="space-y-3">
            {d.clearance.map((c) => (
              <div key={c.id} className="rounded-xl border border-gray-200 p-4">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900">{c.prevFirmName}</p>
                    {c.prevFirmEmail && <p className="text-xs text-gray-500">{c.prevFirmEmail}</p>}
                  </div>
                  <span className={`text-xs font-bold px-2 py-1 rounded-full ${
                    c.receivedAt ? 'bg-green-100 text-green-800'
                      : c.status === 'sent' || c.status === 'chased' ? 'bg-blue-100 text-blue-800'
                      : 'bg-gray-100 text-gray-700'
                  }`}>
                    {c.receivedAt ? 'Records received' : c.status === 'sent' || c.status === 'chased' ? 'Awaiting response' : c.status}
                  </span>
                </div>

                <dl className="mt-3 grid sm:grid-cols-2 gap-x-6 gap-y-1 text-xs">
                  {c.sentAt && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-gray-500">Sent</dt>
                      <dd className="text-gray-900 font-medium">{new Date(c.sentAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</dd>
                    </div>
                  )}
                  {c.nextChaseAt && !c.receivedAt && !c.stopChase && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-gray-500">Next chase</dt>
                      <dd className="text-gray-900 font-medium">{new Date(c.nextChaseAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</dd>
                    </div>
                  )}
                  {c.raisedByStaff && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-gray-500">Raised by</dt>
                      <dd className="text-gray-900 font-medium truncate">{c.raisedByStaff}</dd>
                    </div>
                  )}
                </dl>

                {/* What actually went with it — the question the email log
                    cannot answer, since it does not record attachments. */}
                {c.attachmentsSent && c.attachmentsSent.length > 0 && (
                  <div className="mt-3 rounded-lg bg-gray-50 border border-gray-200 px-3 py-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500">Sent with it</p>
                    <ul className="mt-1 space-y-0.5">
                      {c.attachmentsSent.map((a) => (
                        <li key={a} className="text-xs text-gray-700 flex items-center gap-1.5">
                          <Check size={12} className="text-green-600 flex-shrink-0" /> {a}
                        </li>
                      ))}
                      {c.authorityLetterIncluded === false && (
                        <li className="text-xs text-amber-800 flex items-start gap-1.5">
                          <AlertTriangle size={12} className="text-amber-600 flex-shrink-0 mt-0.5" />
                          Client authority letter not sent yet.
                        </li>
                      )}
                    </ul>
                  </div>
                )}

                <a href={c.href} target="_blank" rel="noreferrer"
                  className="inline-flex items-center gap-1 mt-3 text-xs font-semibold text-purple-700 hover:text-purple-900">
                  Open in clearance tracker <ChevronRight size={13} />
                </a>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Email History — what we've sent to (or about) this client */}
      <div className="gns-reveal gns-press bg-white border border-gray-200 rounded-2xl p-6 transition-shadow hover:shadow-lg">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold text-gray-900 flex items-center gap-2"><Mail size={16} className="text-purple-600" /> Email History</h2>
          {d && <SendTemplateForm token={token} details={d} onSent={load} />}
        </div>
        {emailLog === null ? (
          <p className="text-xs text-gray-400">Loading…</p>
        ) : emailLog.length === 0 ? (
          <p className="text-xs text-gray-400">No emails sent yet for this client.</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {emailLog.map((e) => (
              <div key={e.id} className="py-2.5 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{e.subject}</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {TEMPLATE_LABELS[e.templateKey] ?? e.templateKey} &middot; to {e.toName ? `${e.toName} ` : ''}&lt;{e.toEmail}&gt;
                  </p>
                  {!e.success && e.error && <p className="text-xs text-red-600 mt-0.5 truncate" title={e.error}>Failed: {e.error}</p>}
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-xs text-gray-400">{new Date(e.sentAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
                  <p className={`text-xs font-semibold mt-0.5 ${e.success ? 'text-green-600' : 'text-red-600'}`}>{e.success ? 'Sent' : 'Failed'} &middot; {e.provider}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {/* Direct Debit — GoCardless mandate status.
            The client sets the mandate up on GoCardless's own hosted page, so the
            practice never receives or stores bank details. This card therefore
            reports the MANDATE, not account numbers (older records captured
            before that change still show their masked summary). */}
        <div className="gns-reveal gns-press bg-white border border-gray-200 rounded-2xl p-6 transition-shadow hover:shadow-lg">
          <h2 className="font-semibold text-gray-900 mb-1 flex items-center gap-2"><Banknote size={16} className="text-purple-600" /> Direct Debit</h2>
          <p className="text-xs text-gray-400 mb-4">Set up by the client on GoCardless — we never see or store bank details.</p>

          {isManualPayment ? (
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
              <p className="text-sm font-semibold text-gray-700">Manual invoicing</p>
              <p className="text-xs text-gray-500 mt-1">This engagement is invoiced manually — no Direct Debit is required.</p>
            </div>
          ) : gc?.mandateId || gc?.ddConfirmed || gc?.success ? (
            <div className="rounded-xl border-2 border-green-200 bg-green-50 p-4">
              <div className="flex items-center gap-2 mb-1">
                <CheckCircle2 size={18} className="text-green-600" />
                <span className="text-sm font-bold text-green-800">Mandate confirmed</span>
              </div>
              {gc?.mandateId && (
                <p className="text-xs text-green-700">Mandate — <span className="font-mono font-semibold">{gc.mandateId}</span></p>
              )}
            </div>
          ) : signed ? (
            <div className="rounded-xl border-2 border-red-200 bg-red-50 p-4">
              <div className="flex items-center gap-2 mb-1">
                <XCircle size={18} className="text-red-600" />
                <span className="text-sm font-bold text-red-800">Signed without a confirmed mandate</span>
              </div>
              <p className="text-xs text-red-700">{gc?.error || 'No mandate recorded — set one up before collecting fees.'}</p>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-center gap-2 mb-1">
                <Clock3 size={16} className="text-amber-600" />
                <span className="text-sm font-bold text-amber-800">Not set up yet</span>
              </div>
              <p className="text-xs text-amber-700">The client sets this up on the engagement page. They cannot sign until it is confirmed.</p>
            </div>
          )}

          {/* Legacy records only: bank details captured before the hosted flow. */}
          {d.directDebit?.accountNumber && (
            <p className="text-xs text-gray-400 mt-3">
              Legacy record — account ending {String(d.directDebit.accountNumber).slice(-4)}
            </p>
          )}
          {msg && <p className="text-xs mt-2 text-gray-700">{msg}</p>}
        </div>


        {/* Services */}
        <div className="gns-reveal gns-press bg-white border border-gray-200 rounded-2xl p-6 transition-shadow hover:shadow-lg">
          <h2 className="font-semibold text-gray-900 mb-4">Agreed Services</h2>
          {monthly.length + oneoff.length === 0 ? (
            <p className="text-sm text-gray-500">No services on this engagement.</p>
          ) : (
            <div className="space-y-1.5 text-sm">
              {monthly.map((s, i) => (
                <div key={`m${i}`} className="flex justify-between gap-3">
                  <span className="text-gray-700">{s.name}</span>
                  <span className="font-semibold whitespace-nowrap">
                    £{money(s.price)}
                    <span className="text-xs font-normal text-gray-400">
                      {s.frequency === 'annually' ? '/yr' : s.frequency === 'quarterly' ? '/qtr' : '/mo'}
                    </span>
                  </span>
                </div>
              ))}
              {oneoff.map((s, i) => (
                <div key={`o${i}`} className="flex justify-between gap-3"><span className="text-gray-700">{s.name} <span className="text-xs text-gray-400">(one-off)</span></span><span className="font-semibold whitespace-nowrap">£{money(s.price)}</span></div>
              ))}
              <div className="border-t border-gray-100 pt-2 mt-2 space-y-1">
                <div className="flex justify-between font-bold">
                  <span>Monthly total</span><span>£{money(monthlyTotal)}/mo</span>
                </div>
                <div className="flex justify-between text-xs text-gray-500">
                  <span>Annual equivalent</span><span>£{money(annualTotal)}/yr</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Director documents */}
        <div className="gns-reveal gns-press bg-white border border-gray-200 rounded-2xl p-6 transition-shadow hover:shadow-lg">
          <h2 className="font-semibold text-gray-900 mb-3">Director ID Documents</h2>
          {idDocsError && <p className="text-xs text-red-600 mb-3">{idDocsError}</p>}
          {/* What was REQUESTED vs what has actually ARRIVED. The list used to show
              only the client's intention at signing ("I'll send it later"), which
              never changed even after they uploaded, so staff could not tell what
              was genuinely outstanding. */}
          {!draft && d.uploadedDocs && (
            <p className={`text-xs mb-3 font-semibold ${
              d.uploadedDocs.receivedRequired >= d.uploadedDocs.required ? 'text-green-700' : 'text-amber-700'
            }`}>
              {d.uploadedDocs.receivedRequired} of {d.uploadedDocs.required} required documents received
              {d.uploadedDocs.receivedRequired < d.uploadedDocs.required
                ? ` · ${d.uploadedDocs.required - d.uploadedDocs.receivedRequired} still needed`
                : ' · complete'}
            </p>
          )}
          {!draft && d.uploadedDocs && d.uploadedDocs.items.length > 0 ? (
            <div className="space-y-2">
              {d.uploadedDocs.items.map((doc) => (
                <div key={doc.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-gray-700">
                    {doc.label}
                    {doc.required && <span className="text-[10px] text-gray-400 ml-1">required</span>}
                  </span>
                  <span className="flex items-center gap-2 flex-shrink-0">
                  {doc.required && (doc.receivedBy || !doc.received) && (
                    <button type="button" disabled={savingIdDocs} onClick={() => saveIdDocs({ docType: doc.id, received: !doc.received })}
                      className="text-xs text-blue-600 hover:underline disabled:opacity-50">
                      {doc.received ? 'Undo' : 'Mark received'}
                    </button>
                  )}
                  <span title={doc.receivedBy ? `Recorded by ${doc.receivedBy}` : undefined} className={`px-2 py-0.5 rounded-full text-xs font-semibold flex-shrink-0 ${
                    doc.received ? 'bg-green-100 text-green-700' : doc.required ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-500'
                  }`}>
                    {doc.received ? 'Received' : doc.required ? 'Outstanding' : 'Optional'}
                  </span>
                  </span>
                </div>
              ))}
              <a href={`/onboarding/documents/${token}`} target="_blank" rel="noreferrer" className="inline-block mt-2 text-xs text-blue-600 hover:underline">
                Open upload portal →
              </a>
            </div>
          ) : (
            <p className="text-sm text-gray-500">
              {signed ? 'No documents requested for this client.' : 'The document list appears once the letter is sent.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
