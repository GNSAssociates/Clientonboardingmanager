'use client';
/**
 * The three-dot menu at the end of every client row: edit, new engagement,
 * handover, archive and the rest. One component, so every list offers the same.
 *
 * The menu and its boxes are drawn on the page body, not inside the row: tables
 * here scroll sideways and cards move on hover, and either would cut them off.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  MoreVertical, ExternalLink, Pencil, PoundSterling, BellRing, FilePlus2, FileText,
  ClipboardList, DoorOpen, Archive, Trash2, PlayCircle, RefreshCw, X,
} from 'lucide-react';

export interface MenuClient {
  token: string;
  companyName: string | null;
  clientName?: string | null;
  companyNumber: string | null;
  directorName: string | null;
  clientEmail: string;
  firmSlug: string | null;
  status: string;
}

const PRACTICES = [
  { slug: 'gns', label: 'GNS Associates Ltd' },
  { slug: 'llp', label: 'GNS Associates UK LLP' },
  { slug: 'galaxy', label: 'Galaxy Accountants' },
];

const nameOf = (c: MenuClient) => c.companyName || c.clientName || c.directorName || c.clientEmail || 'Untitled draft';

const ITEM = 'w-full flex items-center gap-2.5 px-3 py-2 text-sm text-left rounded-lg focus:outline-none disabled:opacity-50';
const PLAIN = `${ITEM} text-gray-700 hover:bg-gray-100 focus:bg-gray-100`;
const DANGER = `${ITEM} text-red-700 hover:bg-red-50 focus:bg-red-50`;
const FIELD = 'mt-1 w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-gray-100 disabled:text-gray-500';

export function ClientMenu({ client: c, onDone }: {
  client: MenuClient;
  /** Something changed or was sent: show the message and reload the list. */
  onDone: (message: string) => void;
}) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const [box, setBox] = useState<'edit' | 'archive' | 'delete' | null>(null);
  const [sending, setSending] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const name = nameOf(c);
  const draft = c.status === 'draft';
  const signed = c.status === 'accepted';
  const firm = c.firmSlug ?? 'gns';

  const close = useCallback((refocus = false) => { setAt(null); if (refocus) button.current?.focus({ preventScroll: true }); }, []);
  const closeBox = useCallback(() => { setBox(null); button.current?.focus({ preventScroll: true }); }, []);

  // Place the menu under the button, or above it near the bottom of the screen.
  useLayoutEffect(() => {
    const m = menu.current;
    if (!at || !m) return;
    const h = m.offsetHeight;
    const below = at.bottom + 4 + h <= window.innerHeight;
    m.style.top = `${Math.max(8, below ? at.bottom + 4 : at.top - h - 4)}px`;
    m.style.left = `${Math.max(8, at.right - m.offsetWidth)}px`;
    m.style.visibility = 'visible';
    m.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true });
  }, [at]);

  useEffect(() => {
    if (!at) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) close();
    };
    const move = () => close();
    document.addEventListener('pointerdown', away);
    window.addEventListener('scroll', move, true);
    window.addEventListener('resize', move);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('scroll', move, true);
      window.removeEventListener('resize', move);
    };
  }, [at, close]);

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
    if (e.key === 'Tab') { close(true); return; }
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + step + items.length) % items.length]?.focus();
  };

  const remind = async () => {
    close(true); setSending(true);
    try {
      const res = await fetch(`/api/onboarding/links/${c.token}/resend`, { method: 'POST' });
      const j = await res.json().catch(() => ({}));
      onDone(res.ok ? `✅ ${j.message ?? `Reminder sent to ${c.clientEmail}`}` : `❌ ${j.error ?? 'Reminder failed'}`);
    } catch {
      onDone('❌ Reminder failed. Check your connection.');
    } finally { setSending(false); }
  };

  const link = (href: string, label: string, icon: ReactNode, newTab = false) => newTab
    ? <a role="menuitem" tabIndex={-1} href={href} target="_blank" rel="noreferrer" onClick={() => close()} className={PLAIN}>{icon}{label}</a>
    : <Link role="menuitem" tabIndex={-1} href={href} onClick={() => close()} className={PLAIN}>{icon}{label}</Link>;
  const act = (label: string, icon: ReactNode, run: () => void, cls = PLAIN) =>
    <button type="button" role="menuitem" tabIndex={-1} onClick={run} className={cls}>{icon}{label}</button>;
  const open = (b: 'edit' | 'archive' | 'delete') => () => { close(); setBox(b); };

  return (
    <>
      <button
        ref={button} type="button" disabled={sending}
        aria-haspopup="menu" aria-expanded={!!at} aria-label={`More actions for ${name}`} title="More actions"
        onClick={() => (at ? close() : setAt(button.current!.getBoundingClientRect()))}
        className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
      >
        {sending ? <RefreshCw size={16} className="animate-spin" /> : <MoreVertical size={16} />}
      </button>

      {at && createPortal(
        <div ref={menu} role="menu" aria-label={`Actions for ${name}`} onKeyDown={keys} style={{ visibility: 'hidden' }}
          className="fixed z-50 w-60 max-h-[calc(100vh-16px)] overflow-y-auto p-1.5 bg-white border border-gray-200 rounded-xl shadow-xl">
          {draft
            ? link(`/onboarding/services?draft=${c.token}&firm=${firm}`, 'Resume draft', <PlayCircle size={15} />)
            : link(`/staff/clients/${c.token}`, 'Open client', <ExternalLink size={15} />)}
          {act('Edit client', <Pencil size={15} />, open('edit'))}
          {!draft && !signed && link(`/onboarding/services?edit=${c.token}`, 'Edit fees & services', <PoundSterling size={15} />)}
          {c.status === 'sent' && act('Send reminder', <BellRing size={15} />, remind)}
          {!draft && link(`/api/onboarding/links/${c.token}/letter`, 'View letter', <FileText size={15} />, true)}
          {!draft && link(`/onboarding/services?firm=${firm}&companyNumber=${encodeURIComponent(c.companyNumber ?? '')}&directorEmail=${encodeURIComponent(c.clientEmail ?? '')}`, 'New engagement', <FilePlus2 size={15} />)}
          {link(`/staff/handover/${c.token}`, 'Handover checklist', <ClipboardList size={15} />)}
          {signed && link(`/staff/disengagement?client=${c.token}`, 'Disengage client', <DoorOpen size={15} />)}
          <div role="separator" className="my-1 border-t border-gray-100" />
          {act('Archive', <Archive size={15} />, open('archive'))}
          {act('Delete permanently', <Trash2 size={15} />, open('delete'), DANGER)}
        </div>, document.body)}

      {box === 'edit' && <EditBox c={c} onClose={closeBox} onDone={onDone} />}
      {(box === 'archive' || box === 'delete') && <RemoveBox c={c} forever={box === 'delete'} onClose={closeBox} onDone={onDone} />}
    </>
  );
}

/** A small box over the page. Escape or the cross closes it. */
function Box({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('input:not(:disabled), select, [data-first]')?.focus();
  }, []);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab') return;
    // Keep Tab inside the box.
    const all = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)') ?? []);
    const first = all[0], last = all[all.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/40" onKeyDown={keys}>
      <div ref={panel} role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-md max-h-full overflow-y-auto bg-white rounded-2xl shadow-2xl p-5">
        <div className="flex items-start justify-between gap-3 mb-3">
          <h2 className="text-lg font-bold text-gray-900 break-words min-w-0">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 -m-1 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>, document.body);
}

const Problem = ({ text }: { text: string }) =>
  text ? <p role="alert" className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{text}</p> : null;

function EditBox({ c, onClose, onDone }: { c: MenuClient; onClose: () => void; onDone: (m: string) => void }) {
  const [company, setCompany] = useState(c.companyName ?? '');
  const [contact, setContact] = useState(c.directorName ?? '');
  const [email, setEmail] = useState(c.clientEmail ?? '');
  const [firm, setFirm] = useState(c.firmSlug ?? 'gns');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  // A signed letter is the contract: who signed it, and where it went, are fixed.
  const signed = c.status === 'accepted';
  const changed = firm !== (c.firmSlug ?? 'gns') || (!signed && (
    company.trim() !== (c.companyName ?? '') || contact.trim() !== (c.directorName ?? '') || email.trim() !== (c.clientEmail ?? '')));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signed && email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) { setProblem('That email address does not look right.'); return; }
    if (!signed && !email.trim() && c.clientEmail) { setProblem('The email address cannot be blank.'); return; }
    if (!signed && !company.trim() && c.companyName) { setProblem('The client name cannot be blank.'); return; }
    setSaving(true); setProblem('');
    try {
      const res = await fetch(`/api/onboarding/links/${c.token}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        // Names go with a practice change too, so an unsigned letter is rebuilt for the new practice.
        body: JSON.stringify({
          ...(firm !== (c.firmSlug ?? 'gns') ? { firmSlug: firm } : {}),
          ...(signed ? {} : { companyName: company, directorName: contact, clientEmail: email }),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setProblem(j.error ?? 'Could not save. Nothing was changed.'); return; }
      onClose();
      onDone(`✏️ ${company.trim() || nameOf(c)} updated`);
    } catch {
      setProblem('Could not save. Check your connection and try again.');
    } finally { setSaving(false); }
  };

  return (
    <Box title="Edit client" onClose={onClose}>
      <form onSubmit={save} className="space-y-3" noValidate>
        {signed && <p className="text-sm text-gray-700 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">This client has signed, so the name, contact and email on the contract are fixed. To change them, start a new engagement.</p>}
        <label className="block text-xs font-semibold text-gray-600">Client or company name
          <input value={company} onChange={(e) => setCompany(e.target.value)} disabled={signed} className={FIELD} /></label>
        <label className="block text-xs font-semibold text-gray-600">Main contact
          <input value={contact} onChange={(e) => setContact(e.target.value)} disabled={signed} className={FIELD} /></label>
        <label className="block text-xs font-semibold text-gray-600">Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={signed} className={FIELD} /></label>
        <label className="block text-xs font-semibold text-gray-600">Practice
          <select value={firm} onChange={(e) => setFirm(e.target.value)} className={FIELD}>
            {PRACTICES.map((p) => <option key={p.slug} value={p.slug}>{p.label}</option>)}
          </select></label>
        {!signed && c.status !== 'draft' && <p className="text-xs text-gray-500">The letter behind the client&apos;s link is updated. Nothing is emailed to them.</p>}
        <Problem text={problem} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-semibold text-gray-700 hover:bg-gray-100">Cancel</button>
          <button type="submit" disabled={!changed || saving} className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50">{saving ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </Box>
  );
}

function RemoveBox({ c, forever, onClose, onDone }: { c: MenuClient; forever: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const name = nameOf(c);
  // Deleting destroys a signed letter and its ID checks, so the name must be typed first.
  const ready = !forever || typed.trim().toLowerCase() === name.trim().toLowerCase();

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true); setProblem('');
    try {
      const res = await fetch(`/api/onboarding/links/${c.token}${forever ? '?permanent=1' : ''}`, { method: 'DELETE' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setProblem(j.error ?? 'That did not work. Nothing was changed.'); return; }
      onClose();
      onDone(forever ? `🗑️ ${name} permanently deleted`
        : `📦 ${name} archived${j.oneDriveMoved === false ? ` (OneDrive folder not moved: ${j.oneDriveReason ?? 'unknown'})` : ''}`);
    } catch {
      setProblem('Could not reach the server. Check your connection and try again.');
    } finally { setBusy(false); }
  };

  return (
    <Box title={forever ? `Delete ${name}?` : `Archive ${name}?`} onClose={onClose}>
      <form onSubmit={go} className="space-y-3">
        <p className="text-sm text-gray-700">{forever
          ? 'This destroys the record, any signed letter and the ID checks. It cannot be undone. For a real client, use Archive.'
          : 'They leave the working lists and their OneDrive folder moves to Completed Clients. Nothing is deleted: the letter and documents are kept.'}</p>
        {forever && <label className="block text-xs font-semibold text-gray-600">Type <span className="text-gray-900">{name}</span> to confirm
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className={FIELD} /></label>}
        <Problem text={problem} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" data-first onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-semibold text-gray-700 hover:bg-gray-100">Cancel</button>
          <button type="submit" disabled={!ready || busy} className={`px-4 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-50 ${forever ? 'bg-red-700 hover:bg-red-800' : 'bg-gray-900 hover:bg-gray-800'}`}>
            {busy ? 'Working…' : forever ? 'Delete permanently' : 'Archive'}</button>
        </div>
      </form>
    </Box>
  );
}
