'use client';
import { useState, useEffect, useRef } from 'react';
import { useParams } from 'next/navigation';
import { AlertCircle, Clock, CheckCircle2, FileText, Lock, ChevronDown, ChevronUp, ChevronRight, Upload, ShieldCheck } from 'lucide-react';
import { getFirm } from '@/lib/firms';
import { SignaturePad } from '@/components/signature-pad';
import { FORM_648_TAX_LABELS, EMPTY_648_TAXES, read648Taxes, type Form648Taxes } from '@/lib/form-648-shared';

// Documents the DIRECTOR personally provides (KYC / ID), chosen via dropdown at
// signing. "ready" → upload immediately after signing; "later" → we email the
// director every 2 days; "na" → requested from the previous accountant instead.
const DIRECTOR_DOCS = [
  { id: 'photo_id', label: 'Photo ID', description: 'Passport or driving licence' },
  { id: 'proof_address', label: 'Proof of Address', description: 'Utility bill or bank statement (less than 3 months old)' },
];

const DOC_STATUS_OPTIONS = [
  { value: 'ready', label: 'I have this ready to upload' },
  { value: 'later', label: "I'll send this within a few days" },
  { value: 'na', label: 'Not applicable — request from my previous accountant' },
];

const CONTACT_PREFS = [
  { id: 'post', label: 'Post' },
  { id: 'email', label: 'Email' },
  { id: 'telephone', label: 'Telephone' },
  { id: 'text', label: 'Text message' },
  { id: 'automated_call', label: 'Automated call' },
];

interface OnboardingLinkData {
  id: string;
  companyName: string;
  companyNumber: string;
  /** Masked ("j•••@e•••.co.uk"). The real address is only returned once the
   *  client has proved they hold the mailbox, by verify-otp or /session. */
  clientEmailHint: string | null;
  directorName: string;
  firmSlug: string;
  services: Array<{ id: string; name: string; price: number; oneoff?: boolean }>;
  expiresAt: string;
  status: string;
  letterMeta?: {
    sendMode?: string;
    paymentMethod?: string;
    includeClearance?: boolean;
    askIdDocs?: boolean;
    include648?: boolean;
    specialTerms?: string | null;
    workDescription?: string | null;
    adviceMode?: boolean | null;
    adviceSummary?: string | null;
    taxes648?: Form648Taxes | null;
  } | null;
  /** Staff already wrote to this accountant; the client authorises them by signing. */
  authorityFor?: string | null;
  prevAccountant?: { firmName: string | null; email: string | null; phone: string | null; address: string | null } | null;
}

export default function EngagementPage() {
  const params = useParams();
  const token = params.token as string;

  const [link, setLink] = useState<OnboardingLinkData | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [pageError, setPageError] = useState('');
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [result, setResult] = useState<{ signedLetterUrl?: string | null; uploadUrl?: string; mode?: string } | null>(null);
  // Direct Debit gate: after signing, the contract is only final once GoCardless
  // confirms the mandate is active (arrives via webhook), so the client waits here.
  const [ddPending, setDdPending] = useState(false);
  const [ddFailure, setDdFailure] = useState('');
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [letterHeight, setLetterHeight] = useState(1200);

  // OTP verification gate — a code is sent to the client's email
  const [verifyEmail, setVerifyEmail] = useState('');
  const [verified, setVerified] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpMaskedEmail, setOtpMaskedEmail] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);
  // When the 30-minute verified session runs out (absolute, not sliding).
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);

  // Previous accountant fields
  const [prevFirmName, setPrevFirmName] = useState('');
  const [prevEmail, setPrevEmail] = useState('');
  const [prevPhone, setPrevPhone] = useState('');
  const [prevAddress, setPrevAddress] = useState('');
  const [noPrevAccountant, setNoPrevAccountant] = useState(false);
  // True when we pre-filled the outgoing accountant from our own record.
  const [prevPrefilled, setPrevPrefilled] = useState(false);
  const [prevEditing, setPrevEditing] = useState(false);

  // Director ID document statuses
  const [docStatus, setDocStatus] = useState<Record<string, string>>({});

  // Declaration + typed signature + e-sign consent
  /* No longer a tick box: the client affirms by signing, exactly as on paper.
     Kept as state because the accept route and the audit record still carry the
     affirmation — it is now derived from the signature instead of collected
     separately. */
  const [authorised, setAuthorised] = useState(false);
  const [esignConsent, setEsignConsent] = useState(false);
  const [signatureName, setSignatureName] = useState('');
  /* The 64-8 tick set as the client leaves it. Seeded from what the engagement
     offered once the link loads; the client may untick, never add — the server
     intersects what comes back with what was offered. */
  const [taxes648, setTaxes648] = useState<Form648Taxes>(EMPTY_648_TAXES);
  /* Three ways to sign, as in Adobe: type it, draw it, or bring an image of a
     wet signature from the desktop. The typed name is ALWAYS captured (it is
     the legal name on the letter and the audit trail); the image, when there is
     one, is what gets rendered above the line. */
  const [signatureMode, setSignatureMode] = useState<'type' | 'draw' | 'upload'>('type');
  const [signatureImage, setSignatureImage] = useState('');   // data: URL (PNG)
  const [signatureImageError, setSignatureImageError] = useState('');
  const restoredEmailRef = useRef('');

  // Direct Debit is set up through GoCardless's own hosted page (Billing
  // Requests). We never touch the client's bank details — GoCardless collects
  // them and tells us only whether the mandate was created. The signature is
  // GATED on ddConfirmed being true (see canSubmit).
  const [ddConfirmed, setDdConfirmed] = useState(false);
  const [ddSetupLoading, setDdSetupLoading] = useState(false);
  const [ddSetupError, setDdSetupError] = useState('');
  const [ddChecking, setDdChecking] = useState(false);
  const [ddVerifying, setDdVerifying] = useState(false); // drop-in closed, confirming with GoCardless

  // Contact preferences (Data Protection section (c))
  const [contactPrefs, setContactPrefs] = useState<Record<string, boolean>>({ email: true });

  const [docsExpanded, setDocsExpanded] = useState(true);

  useEffect(() => {
    fetch(`/api/onboarding/links/${token}`)
      .then((r) => r.json())
      .then((data) => {
        setLink(data);
        if (data?.directorName) setSignatureName(data.directorName);
        // Start the 64-8 from what the engagement offered; the client narrows it.
        if (data?.letterMeta?.taxes648) setTaxes648(read648Taxes(data.letterMeta.taxes648));
        /* Present what we already hold rather than asking for it again. Only
           fills blanks, so a client part-way through never has their own
           typing overwritten by our record. */
        const known = data?.prevAccountant;
        if (known) {
          if (known.firmName) setPrevFirmName((v) => v || known.firmName!);
          if (known.email) setPrevEmail((v) => v || known.email!);
          if (known.phone) setPrevPhone((v) => v || known.phone!);
          if (known.address) setPrevAddress((v) => v || known.address!);
          if (known.firmName && known.email) setPrevPrefilled(true);
        }
      })
      .catch(() => setPageError('Link not found or invalid'))
      .finally(() => setLoading(false));
  }, [token]);

  // While the Direct Debit mandate is being confirmed, poll until the webhook
  // has flipped the link to "accepted" (or recorded a mandate failure).
  useEffect(() => {
    if (!ddPending) return;
    const poll = setInterval(async () => {
      try {
        const res = await fetch(`/api/onboarding/links/${token}/dd-status`);
        const data = await res.json() as {
          confirmed?: boolean; failureReason?: string | null; mandateStatus?: string | null;
          signedLetterUrl?: string | null; uploadUrl?: string;
        };
        if (data.confirmed) {
          setResult((prev) => ({ ...prev, signedLetterUrl: data.signedLetterUrl, uploadUrl: data.uploadUrl, mode: 'engagement' }));
          setDdPending(false);
          setSubmitted(true);
        } else if (data.mandateStatus && data.mandateStatus !== 'active' && data.mandateStatus !== 'pending_submission') {
          setDdFailure(data.failureReason || 'Your bank could not confirm the Direct Debit mandate.');
          setDdPending(false);
        }
      } catch { /* transient network error — keep polling */ }
    }, 4000);
    return () => clearInterval(poll);
  }, [ddPending, token]);

  // Persist the client's form entries across the GoCardless redirect. When they
  // click "Set up Direct Debit" the browser navigates away to GoCardless's
  // hosted page and back, which would otherwise wipe everything they've typed.
  const ddFormKey = `gns_engage_${token}`;
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    try {
      const raw = sessionStorage.getItem(ddFormKey) || localStorage.getItem(ddFormKey);
      if (raw) {
        const s = JSON.parse(raw) as Record<string, unknown>;
        if (typeof s.prevFirmName === 'string') setPrevFirmName(s.prevFirmName);
        if (typeof s.prevEmail === 'string') setPrevEmail(s.prevEmail);
        if (typeof s.prevPhone === 'string') setPrevPhone(s.prevPhone);
        if (typeof s.prevAddress === 'string') setPrevAddress(s.prevAddress);
        if (typeof s.noPrevAccountant === 'boolean') setNoPrevAccountant(s.noPrevAccountant);
        if (s.docStatus && typeof s.docStatus === 'object') setDocStatus(s.docStatus as Record<string, string>);
        if (s.contactPrefs && typeof s.contactPrefs === 'object') setContactPrefs(s.contactPrefs as Record<string, boolean>);
        if (typeof s.signatureName === 'string' && s.signatureName) setSignatureName(s.signatureName);
        if (typeof s.authorised === 'boolean') setAuthorised(s.authorised);
        if (typeof s.esignConsent === 'boolean') setEsignConsent(s.esignConsent);
        if (typeof s.signatureImage === 'string') setSignatureImage(s.signatureImage);
        if (s.signatureMode === 'type' || s.signatureMode === 'draw' || s.signatureMode === 'upload') {
          setSignatureMode(s.signatureMode);
        }
        /* THE EMAIL THE CLIENT VERIFIED WITH MUST SURVIVE THE ROUND TRIP.
           The server refuses a signature whose confirmEmail doesn't match the
           address the link was issued to. Returning from GoCardless we set
           `verified` (they had already passed the OTP), but this value was left
           empty — so every Direct Debit client got
             "Email verification failed — please enter the email address..."
           at the very last step, and retrying the link did it again, because
           the returned URL still carried ?dd=return. */
        if (typeof s.verifyEmail === 'string' && s.verifyEmail) {
          setVerifyEmail(s.verifyEmail);
          restoredEmailRef.current = s.verifyEmail;
        }
      }
    } catch { /* ignore */ }
    // If we've just returned from GoCardless, verify the mandate was created.
    const qp = new URLSearchParams(window.location.search);
    if (qp.get('dd') === 'return' || qp.get('dd') === 'exit') {
      // Skip the OTP gate ONLY if we still hold the address they verified with.
      // Without it the signature would be rejected at the end; better to ask for
      // the code again now than to fail them after they've signed.
      if (restoredEmailRef.current) setVerified(true);
      if (qp.get('dd') === 'return') checkDdStatus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* THE 2FA CODE IS ASKED FOR ONCE, NOT ON EVERY REFRESH.
     Verification used to live only in React state, so a refresh, a back
     button, or the trip out to GoCardless sent the client back to the code
     screen — for a code that had usually already expired. The server now issues
     a signed, httpOnly proof tied to this link AND this network address, good
     for 30 minutes. We ask for it once on load. */
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/onboarding/links/${token}/session`)
      .then((r) => r.json())
      .then((s: { verified?: boolean; email?: string | null; expiresAt?: number | null }) => {
        if (cancelled || !s?.verified) return;
        setVerified(true);
        if (s.email) { setVerifyEmail(s.email); restoredEmailRef.current = s.email; }
        if (s.expiresAt) setSessionExpiresAt(s.expiresAt);
      })
      .catch(() => { /* no session — the code screen is the correct fallback */ });
    return () => { cancelled = true; };
  }, [token]);

  /* Thirty minutes is ABSOLUTE — refreshing does not extend it. When it runs
     out we ask for a code again, keeping everything they have typed so the
     form is exactly as they left it on the other side of the code. */
  useEffect(() => {
    if (!sessionExpiresAt) return;
    const ms = sessionExpiresAt - Date.now();
    if (ms <= 0) return;
    const t = setTimeout(() => {
      persistForm();
      setSessionExpired(true);
      setVerified(false);
      setOtpSent(false);
      setSessionExpiresAt(null);
    }, ms);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionExpiresAt]);

  // Poll GoCardless (via our server) for the billing-request result — used both
  // on return from the hosted flow and while we wait for confirmation.
  const checkDdStatus = async () => {
    setDdChecking(true);
    try {
      const res = await fetch(`/api/onboarding/links/${token}/dd-status`);
      const data = await res.json() as { ddConfirmed?: boolean };
      if (data.ddConfirmed) { setDdConfirmed(true); setDdSetupError(''); }
      // Also believe a NO. The server re-derives this from the live mandate, so
      // a mandate cancelled at GoCardless must take the green tick away again
      // rather than leaving the client looking at a confirmation that is no
      // longer true (and a Sign button the server will refuse anyway).
      else setDdConfirmed(false);
      return Boolean(data.ddConfirmed);
    } catch { return false; }
    finally { setDdChecking(false); }
  };

  /* Re-check whenever the client returns to this tab. The post-setup poll runs
     for a fixed window and then stops; if GoCardless took longer than that to
     finalise the mandate, the page sat on "we could not confirm it yet" until a
     hard refresh, even though it had gone through in the meantime. Coming back
     to the tab is exactly the moment to look again. */
  useEffect(() => {
    if (!verified) return;
    const recheck = () => { if (document.visibilityState === 'visible') void checkDdStatus(); };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verified, token]);

  // Keep checking for a short while after returning, since GoCardless can take
  // a moment to flip the billing request to "fulfilled".
  useEffect(() => {
    const qp = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    if (!qp || qp.get('dd') !== 'return' || ddConfirmed) return;
    let n = 0;
    const iv = setInterval(async () => {
      n += 1;
      const ok = await checkDdStatus();
      if (ok || n >= 15) clearInterval(iv);
    }, 3000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ddConfirmed]);

  const persistForm = () => {
    try {
      const payload = JSON.stringify({
        prevFirmName, prevEmail, prevPhone, prevAddress, noPrevAccountant,
        docStatus, contactPrefs, signatureName, authorised, esignConsent,
        signatureMode, signatureImage,
        // Carried so the signature is still accepted on the way back (above).
        verifyEmail,
      });
      sessionStorage.setItem(ddFormKey, payload);
      /* Also in localStorage: sessionStorage is per-TAB, so a client who opens
         the returned link in a new tab — or copies it out of the address bar,
         which is exactly what happened — arrives with nothing restored. No bank
         details are involved; this is the client's own form, on their own
         device, and it is cleared the moment the letter is signed. */
      localStorage.setItem(ddFormKey, payload);
    } catch { /* ignore */ }
  };

  /* Load the GoCardless drop-in once. It opens the SAME hosted flow, but in a
     modal on top of this page, so the engagement letter stays behind it and the
     client is never thrown out to another website mid-signature. If the script
     is blocked (corporate proxy, ad blocker, offline) this resolves false and
     we fall back to the redirect, which is the behaviour we had before. */
  const loadDropin = (): Promise<boolean> =>
    new Promise((resolve) => {
      const w = window as unknown as { GoCardlessDropin?: unknown };
      if (w.GoCardlessDropin) return resolve(true);
      const src = 'https://pay.gocardless.com/billing/static/dropin/v2/initialise.js';
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        existing.addEventListener('load', () => resolve(Boolean(w.GoCardlessDropin)));
        existing.addEventListener('error', () => resolve(false));
        return;
      }
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => resolve(Boolean(w.GoCardlessDropin));
      s.onerror = () => resolve(false);
      // Don't hang the button forever on a proxy that neither loads nor errors.
      setTimeout(() => resolve(Boolean(w.GoCardlessDropin)), 8000);
      document.head.appendChild(s);
    });

  // Kick off GoCardless Direct Debit setup. Preferred path: the drop-in modal
  // over this page. Fallback: the full-page redirect to GoCardless.
  const startDirectDebit = async () => {
    setDdSetupLoading(true);
    setDdSetupError('');
    persistForm(); // survives the redirect fallback; harmless for the modal

    const redirectTo = (url: string) => { window.location.href = url; };

    try {
      const res = await fetch(`/api/onboarding/links/${token}/dd-start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ embedded: true }),
      });
      const data = await res.json() as {
        billingRequestFlowId?: string; environment?: string;
        authorisationUrl?: string | null; message?: string; error?: string;
        ddConfirmed?: boolean; alreadySetUp?: boolean; inProgress?: boolean;
      };
      if (!res.ok) throw new Error(data.message || data.error || 'Could not start Direct Debit setup.');

      // This client's Direct Debit already exists — unlock rather than sending
      // them into a window that cannot open.
      if (data.alreadySetUp || data.ddConfirmed) {
        setDdConfirmed(true);
        setDdSetupError('');
        setDdSetupLoading(false);
        return;
      }
      // Authorised, mandate still being created at GoCardless. Poll instead of
      // starting again — a second attempt is how a client gets two mandates.
      if (data.inProgress) {
        setDdSetupLoading(false);
        setDdVerifying(true);
        let n = 0;
        const iv = setInterval(async () => {
          n += 1;
          const ok = await checkDdStatus();
          if (ok || n >= 45) {
            clearInterval(iv);
            setDdVerifying(false);
            if (!ok) setDdSetupError('Your Direct Debit is still being confirmed by GoCardless. Please press "I have finished — check again" in a moment.');
          }
        }, 2000);
        return;
      }

      if (data.billingRequestFlowId && (await loadDropin())) {
        const GC = (window as unknown as {
          GoCardlessDropin: {
            create(o: {
              billingRequestFlowID: string;
              environment: string;
              onSuccess: () => void;
              onExit: (err?: unknown) => void;
            }): { open(): void };
          };
        }).GoCardlessDropin;

        const handler = GC.create({
          billingRequestFlowID: data.billingRequestFlowId,
          environment: data.environment === 'sandbox' ? 'sandbox' : 'live',
          onSuccess: () => {
            // GoCardless can take a moment to mark the request fulfilled, so
            // confirm with our server rather than trusting the callback alone.
            setDdSetupLoading(false);
            setDdVerifying(true);
            let n = 0;
            const iv = setInterval(async () => {
              n += 1;
              const ok = await checkDdStatus();
              if (ok || n >= 45) {
                clearInterval(iv);
                setDdVerifying(false);
                if (!ok) setDdSetupError('Your Direct Debit was submitted but we could not confirm it yet. Give it a moment and press "I have finished — check again".');
              }
            }, 2000);
          },
          onExit: (err?: unknown) => {
            setDdSetupLoading(false);
            // A plain close is not an error — say nothing and let them retry.
            const message = (err as { reason?: string } | undefined)?.reason;
            if (message && message !== 'closed_by_user') {
              setDdSetupError('Direct Debit setup was not completed. You can try again.');
            }
            checkDdStatus();
          },
        });
        handler.open();
        return;
      }

      if (data.authorisationUrl) return redirectTo(data.authorisationUrl);
      throw new Error('Could not start Direct Debit setup.');
    } catch (err) {
      setDdSetupError(err instanceof Error ? err.message : 'Could not start Direct Debit setup.');
      setDdSetupLoading(false);
    }
  };

  // Auto-size the letter iframe to its content
  const onLetterLoad = () => {
    try {
      const doc = iframeRef.current?.contentDocument;
      if (doc?.body) setLetterHeight(doc.body.scrollHeight + 60);
    } catch { /* cross-origin never happens (same origin) */ }
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100">
      <div className="text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600 mx-auto mb-4" />
        <p className="text-gray-600">Loading your engagement letter...</p>
      </div>
    </div>
  );

  if (pageError || !link || !link.companyName) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 px-4">
      <div className="max-w-xl w-full bg-white rounded-2xl p-6 sm:p-10 shadow-lg text-center">
        <AlertCircle className="text-red-500 mx-auto mb-4" size={48} />
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Link Not Found</h1>
        <p className="text-gray-600">This onboarding link is invalid or has expired. Please contact us.</p>
      </div>
    </div>
  );

  if (link.status === 'accepted') return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 px-4">
      <div className="max-w-xl w-full bg-white rounded-2xl p-6 sm:p-10 shadow-lg text-center">
        <CheckCircle2 className="text-green-500 mx-auto mb-4" size={48} />
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Already Signed</h1>
        <p className="text-gray-600">
          This engagement letter for <strong>{link.companyName}</strong> has already been signed and completed.
          This link is no longer active. If you need a copy of the signed document, please contact {getFirm(link.firmSlug || 'gns').name}.
        </p>
      </div>
    </div>
  );

  // Signed, but the Direct Debit mandate is still awaiting bank confirmation —
  // reconnect them to the waiting screen rather than offering the form again.
  if (link.status === 'pending_dd' && !ddPending && !ddFailure && !submitted) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 px-4">
      <div className="max-w-xl w-full bg-white rounded-2xl p-6 sm:p-10 shadow-lg text-center">
        <div className="inline-flex mb-6">
          <div className="animate-spin rounded-full h-14 w-14 border-4 border-gray-200 border-b-purple-600" />
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Confirming your Direct Debit…</h1>
        <p className="text-gray-600">
          You&apos;ve already signed for <strong>{link.companyName}</strong>. We&apos;re waiting for your bank to
          confirm the Direct Debit mandate — we&apos;ll email you the moment it&apos;s through. If you think
          something has gone wrong, contact {getFirm(link.firmSlug || 'gns').name}.
        </p>
      </div>
    </div>
  );

  const rawMode = link.letterMeta?.sendMode;
  const mode: 'details_only' | 'proposal_only' | 'engagement' =
    rawMode === 'details_only' ? 'details_only' : rawMode === 'proposal_only' ? 'proposal_only' : 'engagement';
  const isManualPayment = link.letterMeta?.paymentMethod === 'manual';
  /* Staff can exclude professional clearance when they are arranging the
     handover by email themselves. The client is then never asked for their
     previous accountant. Absent = included, so existing letters are unchanged. */
  const includeClearance = link.letterMeta?.includeClearance !== false;
  const askIdDocs = mode !== 'proposal_only' && link.letterMeta?.askIdDocs !== false;
  /* HMRC form 64-8, appended to this contract and covered by this signature.
     Opt-in: a letter issued before this existed reports false and shows
     nothing, so nothing changes for anyone mid-flow. */
  const include648 = link.letterMeta?.include648 === true && mode === 'engagement';
  /* Flagged in the coverage list so a negotiated variation is something the
     client is told about, not something they have to find in the letter. */
  const hasSpecialTerms = Boolean((link.letterMeta?.specialTerms ?? '').trim());
  const firmForGate = getFirm(link.firmSlug || 'gns');

  // ── OTP identity gate: send a verification code to the client's email ──
  const sendOtp = async () => {
    setOtpSending(true);
    setVerifyError('');
    try {
      const res = await fetch(`/api/onboarding/links/${token}/send-otp`, { method: 'POST' });
      const data = await res.json() as { sent?: boolean; email?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to send code');
      setOtpSent(true);
      setOtpMaskedEmail(data.email || '');
      setOtpCooldown(60);
      const timer = setInterval(() => setOtpCooldown((c) => { if (c <= 1) { clearInterval(timer); return 0; } return c - 1; }), 1000);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Failed to send code');
    } finally {
      setOtpSending(false);
    }
  };

  const verifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError('');
    try {
      const res = await fetch(`/api/onboarding/links/${token}/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: otpCode.trim() }),
      });
      const data = await res.json() as { verified?: boolean; error?: string; expiresInMinutes?: number; email?: string };
      if (!res.ok) throw new Error(data.error || 'Verification failed');
      setVerified(true);
      setSessionExpired(false);
      // The real address comes back WITH the verification. The public link
      // endpoint now returns only a masked hint, so that anyone holding a
      // forwarded link cannot read the address and sign as the client.
      setVerifyEmail(data.email || '');
      restoredEmailRef.current = data.email || '';
      // The server has just set the 30-minute proof; mirror its clock so the
      // page knows when to ask again without another round trip.
      setSessionExpiresAt(Date.now() + (data.expiresInMinutes ?? 30) * 60_000);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Verification failed');
    }
  };

  if (!verified) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100 px-4">
        <div className="max-w-md w-full bg-white rounded-2xl p-5 sm:p-8 shadow-lg">
          <div className="text-center mb-6">
            <div className="w-14 h-14 rounded-2xl mx-auto mb-4 flex items-center justify-center" style={{ background: `${firmForGate.accentColor}15` }}>
              <ShieldCheck size={26} style={{ color: firmForGate.accentColor }} />
            </div>
            <h1 className="text-xl font-bold text-gray-900">
              {sessionExpired ? 'Just checking it’s still you' : 'Verify it’s you'}
            </h1>
            {sessionExpired && (
              <p className="mt-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-900">
                Your 30 minutes are up, so we need one more code. <strong>Nothing you filled in has been lost</strong> —
                it will all be here when you come back through.
              </p>
            )}
            <p className="text-sm text-gray-500 mt-2">
              This document for <strong>{link.companyName}</strong> can only be opened by the person it was sent to.
              {otpSent
                ? <> Enter the 6-digit code sent to <strong>{otpMaskedEmail}</strong>.</>
                : ' Click below to receive a verification code by email.'}
            </p>
          </div>

          {!otpSent ? (
            <div className="space-y-4">
              <button
                onClick={sendOtp}
                disabled={otpSending}
                className="w-full py-3 rounded-xl font-bold text-white"
                style={{ background: `linear-gradient(135deg, ${firmForGate.accentColor}, #1e3a8a)` }}
              >
                {otpSending ? 'Sending...' : 'Send Verification Code'}
              </button>
              {verifyError && <p className="text-sm text-red-600 text-center">{verifyError}</p>}
            </div>
          ) : (
            <form onSubmit={verifyOtp} className="space-y-4">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                autoFocus
                required
                className="w-full px-4 py-4 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500 text-center text-2xl font-mono tracking-widest"
              />
              {verifyError && <p className="text-sm text-red-600 text-center">{verifyError}</p>}
              <button
                type="submit"
                disabled={otpCode.length !== 6}
                className={`w-full py-3 rounded-xl font-bold text-white ${otpCode.length === 6 ? '' : 'opacity-50 cursor-not-allowed'}`}
                style={{ background: `linear-gradient(135deg, ${firmForGate.accentColor}, #1e3a8a)` }}
              >
                Verify &amp; Continue
              </button>
              <button
                type="button"
                onClick={sendOtp}
                disabled={otpCooldown > 0 || otpSending}
                className="w-full text-sm text-purple-600 hover:text-purple-800 font-medium disabled:text-gray-400"
              >
                {otpCooldown > 0 ? `Resend code (${otpCooldown}s)` : 'Resend code'}
              </button>
            </form>
          )}

          <p className="text-xs text-gray-400 text-center mt-5">
            Your verification is recorded in the e-Sign Audit Trail.
          </p>
        </div>
      </div>
    );
  }

  const expiresAt = new Date(link.expiresAt);
  const now = new Date();
  const daysLeft = Math.ceil((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  const isExpired = daysLeft <= 0;
  const isExpiringSoon = daysLeft > 0 && daysLeft <= 7;
  const firm = getFirm(link.firmSlug || 'gns');
  const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  // Direct Debit is valid only once GoCardless has confirmed the mandate
  // (ddConfirmed) — this is the hard gate the client cannot sign without.
  const ddValid = isManualPayment || ddConfirmed;

  // With clearance excluded the section is not rendered at all, so it must not
  // hold the signature back — an invisible unmet requirement is an unsignable
  // contract with no explanation on screen.
  /* Either they tick "I don't have one", or the firm name, email AND postal
     address are all given. The address is what the clearance letter is posted
     to, so a request raised without it cannot actually be sent anywhere. */
  const prevOk = !includeClearance || noPrevAccountant
    || (prevFirmName.trim() && prevEmail.trim() && prevAddress.trim());

  const canSubmit = mode === 'details_only'
    ? Boolean(signatureName.trim().length > 1 && prevOk) && !isExpired
    : mode === 'proposal_only'
    ? Boolean(signatureName.trim().length > 1) && !isExpired
    : Boolean(signatureName.trim().length > 1 && prevOk && ddValid) && !isExpired;

  // Keep the Sign button visible/clickable at all times (see below) — when
  // clicked with something missing, scroll the client to the first thing
  // that needs their attention and focus it, rather than leaving them
  // guessing why a greyed-out button won't respond.
  /* ONE definition of "what is still required", so the button, the jump link
     and the progress bar can never disagree with each other about whether the
     form is finished. Each carries a label, because "1 required field
     remaining" is only useful if the client can see WHICH one. */
  const requirements: Array<{ ok: boolean; selector: string; label: string }> = [];
  if (mode !== 'proposal_only' && includeClearance) requirements.push({ ok: Boolean(prevOk), selector: '[data-field="prevAccountant"]', label: 'Previous accountant details' });
  if (mode === 'engagement' && !isManualPayment) requirements.push({ ok: ddValid, selector: '[data-field="directDebit"]', label: 'Direct Debit' });
  requirements.push({ ok: signatureName.trim().length > 1, selector: '[data-field="signatureName"]', label: 'Your signature' });
  const outstanding = requirements.filter((r) => !r.ok);

  /* Take the client TO THE NEXT THING, not merely to the right area.

     This used to scroll to the section and focus its first input, which failed
     in two ways people actually hit. It focused the first field even when that
     one was already filled — so someone missing only the postal address was
     pointed at the firm name. And the Direct Debit section contains no input at
     all, just a button, so focus() found nothing and they were dropped into the
     middle of a long page with no idea what to press.

     Now it picks the first EMPTY required field, falls back to the section's
     button when there is no field to fill, and rings it so the eye lands on it
     after the scroll. */
  const focusFirstError = () => {
    const firstBad = requirements.find((c) => !c.ok);
    if (!firstBad) return;
    const section = document.querySelector(firstBad.selector) as HTMLElement | null;
    if (!section) return;

    const isBlank = (el: HTMLInputElement | HTMLTextAreaElement) =>
      el.type === 'checkbox' ? !(el as HTMLInputElement).checked : !el.value.trim();

    let target: HTMLElement | null = null;
    if (section.matches('input,textarea,select')) {
      target = section;
    } else {
      const fields = Array.from(
        section.querySelectorAll('input:not([type=hidden]), textarea, select'),
      ) as Array<HTMLInputElement | HTMLTextAreaElement>;
      target = fields.find((el) => !el.disabled && isBlank(el))
        ?? fields.find((el) => !el.disabled)
        // No field to fill — the next action is a button (e.g. set up the
        // Direct Debit). That is the case that used to guide them nowhere.
        ?? (section.querySelector('button:not([disabled])') as HTMLElement | null);
    }

    const scrollTo = target ?? section;
    scrollTo.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // After the smooth scroll, so the ring is seen rather than scrolled past.
    window.setTimeout(() => {
      target?.focus({ preventScroll: true });
      const ringed = target ?? section;
      ringed.classList.add('gns-guide');
      window.setTimeout(() => ringed.classList.remove('gns-guide'), 4200);
    }, 450);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) { focusFirstError(); return; }
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch(`/api/onboarding/links/${token}/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prevFirmName: (noPrevAccountant || mode === 'proposal_only') ? null : prevFirmName,
          prevEmail: (noPrevAccountant || mode === 'proposal_only') ? null : prevEmail,
          prevPhone: (noPrevAccountant || mode === 'proposal_only') ? null : prevPhone,
          prevAddress: (noPrevAccountant || mode === 'proposal_only') ? null : prevAddress.trim(),
          noPrevAccountant: mode === 'proposal_only' ? true : noPrevAccountant,
          directorDocs: !askIdDocs ? [] : DIRECTOR_DOCS.map((d) => ({ id: d.id, label: d.label, status: docStatus[d.id] || 'later' })),
          signatureName: signatureName.trim(),
          // Drawn or uploaded ink, when they chose that instead of typing.
          signatureImage: signatureImage || null,
          confirmEmail: verifyEmail.trim(),
          contactPrefs: CONTACT_PREFS.filter((p) => contactPrefs[p.id]).map((p) => p.id),
          // No bank details cross our servers — GoCardless holds them. We only
          // signal that the mandate was confirmed via the hosted flow.
          directDebitConfirmed: (mode === 'engagement' && !isManualPayment) ? ddConfirmed : null,
          authorised: true,
          authorityFor: mode === 'engagement' ? link?.authorityFor ?? null : null,
          /* The 64-8 as the client left it. Sent only when this engagement
             actually offered one, so an older letter cannot post a tick set
             that the server would then have to reason about. */
          ...(include648 ? { taxes648 } : {}),
          esignConsent: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as { error?: string }).error || 'Submission failed');
      setResult(data as { signedLetterUrl?: string | null; uploadUrl?: string; mode?: string });
      try { sessionStorage.removeItem(ddFormKey); localStorage.removeItem(ddFormKey); } catch { /* ignore */ }
      // Direct Debit gate: contract isn't final until the bank confirms the
      // mandate, so hold the client on the waiting screen and poll for it.
      if ((data as { pending?: boolean }).pending) {
        setDdPending(true);
      } else {
        setSubmitted(true);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  // ── Waiting on the bank to confirm the Direct Debit mandate ──────────────
  if (ddPending || ddFailure) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100 px-4 py-10">
        <div className="max-w-xl w-full bg-white rounded-2xl p-6 sm:p-10 shadow-lg text-center">
          {ddFailure ? (
            <>
              <AlertCircle className="text-red-500 mx-auto mb-4" size={56} />
              <h1 className="text-2xl font-bold text-gray-900 mb-3">Direct Debit not confirmed</h1>
              <p className="text-gray-600 mb-6">{ddFailure}</p>
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 text-left mb-6">
                <p className="text-sm text-amber-900">
                  Your signature has been recorded, but your engagement with {firm.legalName} cannot be
                  completed until a valid Direct Debit mandate is in place. Please contact us on{' '}
                  <strong>{firm.phone}</strong> or <strong>{firm.email}</strong> and we&apos;ll set this up with you.
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="inline-flex mb-6">
                <div className="animate-spin rounded-full h-14 w-14 border-4 border-gray-200 border-b-purple-600" />
              </div>
              <h1 className="text-2xl font-bold text-gray-900 mb-3">Confirming your Direct Debit…</h1>
              <p className="text-gray-600 mb-6">
                Thank you, <strong>{signatureName || link.directorName}</strong>. We&apos;ve submitted your
                Direct Debit mandate to your bank and are waiting for confirmation. This usually takes a few
                seconds — please keep this page open.
              </p>
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-5 text-left">
                <p className="text-sm text-blue-900">
                  Your engagement with {firm.legalName} is completed automatically the moment the mandate is
                  confirmed. If this page is still waiting after a few minutes, you can safely close it — we&apos;ll
                  email you as soon as it&apos;s through.
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  if (submitted) {
    const anyReady = askIdDocs && DIRECTOR_DOCS.some((d) => (docStatus[d.id] || 'later') === 'ready');
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100 px-4 py-10">
        <div className="max-w-xl w-full bg-white rounded-2xl p-6 sm:p-10 shadow-lg text-center">
          <div className="inline-flex mb-6">
            <div className="relative">
              <div className="absolute inset-0 bg-green-200 rounded-full animate-ping opacity-40" />
              <CheckCircle2 className="text-green-500 relative" size={72} />
            </div>
          </div>
          <h1 className="text-3xl font-bold text-gray-900 mb-3">
            {mode === 'details_only' ? 'Details Received!' : mode === 'proposal_only' ? 'Proposal Approved!' : 'Contract Signed!'}
          </h1>
          <p className="text-gray-600 mb-6">
            Thank you, <strong>{signatureName || link.directorName}</strong>.
            {mode === 'details_only'
              ? ' We will contact your previous accountant to arrange the professional handover.'
              : mode === 'proposal_only'
              ? ` Your proposal with ${firm.legalName} has been approved. We'll send your engagement letter shortly to formalise the appointment.`
              : ` Your contract with ${firm.legalName} has been signed and confirmed.`}
          </p>
          <div className="bg-purple-50 border border-purple-200 rounded-xl p-5 text-left space-y-2 mb-6">
            <p className="text-sm text-gray-700">✅ Confirmation sent to <strong>{verifyEmail || link.clientEmailHint}</strong></p>
            {includeClearance && !noPrevAccountant && prevEmail && (
              <p className="text-sm text-gray-700">✅ Professional clearance request sent to <strong>{prevEmail}</strong></p>
            )}
            <p className="text-sm text-gray-700">✅ {firm.name} has been notified</p>
          </div>

          {/* The client's own copy of the executed contract. Always offered in
              engagement mode — the URL is derivable from the token, so it must
              not depend on the accept response carrying it back. */}
          {mode === 'engagement' && (
            <a
              href={result?.signedLetterUrl || `/api/onboarding/links/${token}/letter?signed=1&pdf=1`}
              className="flex items-center justify-center gap-2 w-full py-3.5 rounded-xl font-bold text-white mb-3"
              style={{ background: `linear-gradient(135deg, ${firm.accentColor}, #1e3a8a)` }}
            >
              <FileText size={18} /> Download your signed engagement letter (PDF)
            </a>
          )}

          {/* Everything we hold for this engagement, in one file — the signed
              contract, the 64-8 where one applies, and the authority letter
              that goes to the previous accountant in the client's name. That
              last one is addressed to a third party, so without this the
              client would never see a document signed on their behalf. */}
          {mode === 'engagement' && (
            <a
              href={`/api/onboarding/links/${token}/bundle?download=1`}
              className="flex items-center justify-center gap-2 w-full py-3 rounded-xl font-semibold text-purple-700 bg-white border-2 border-purple-300 mb-3 hover:bg-purple-50"
            >
              <FileText size={18} /> Download all your signed documents in one file
            </a>
          )}

          {mode === 'engagement' && (
            <div className="space-y-3">
              {anyReady && result?.uploadUrl && (
                <a
                  href={result.uploadUrl}
                  className="flex items-center justify-center gap-2 w-full py-3.5 rounded-xl font-bold text-white"
                  style={{ background: `linear-gradient(135deg, ${firm.accentColor}, #1e3a8a)` }}
                >
                  <Upload size={18} /> Upload your ID documents now
                </a>
              )}
            </div>
          )}
          <p className="text-sm text-gray-500 mt-5">A member of our team will be in touch within 2 business days.</p>
        </div>
      </div>
    );
  }

  return (
    // Room for the mobile signing pill in the bottom-right corner.
    <div className="min-h-screen bg-gray-200 pt-10 pb-24 px-4">
      <div className={`${mode === 'details_only' ? 'max-w-xl' : 'max-w-4xl'} mx-auto space-y-6`}>

        {/* Expiry banners */}
        {isExpired && (
          <div className="p-4 bg-red-600 text-white rounded-xl flex items-start gap-3">
            <AlertCircle className="flex-shrink-0 mt-0.5" size={20} />
            <div>
              <p className="font-bold">This link has expired</p>
              <p className="text-sm opacity-90 mt-1">Expired on {expiresAt.toLocaleDateString('en-GB')}. Please contact {firm.name} for a new link.</p>
            </div>
          </div>
        )}

        {/* ═══════ MODE: DETAILS ONLY — short form, no contract ═══════ */}
        {mode === 'details_only' ? (
          <form id="engage-form" onSubmit={handleSubmit} className="space-y-6">
            <div data-field="prevAccountant" className="bg-white rounded-2xl p-5 sm:p-8 border border-gray-200 shadow-sm">
              <h1 className="text-xl font-bold text-gray-900 mb-1">Previous Accountant Details</h1>
              <p className="text-sm text-gray-500 mb-6">
                {firm.legalName} needs these details to request professional clearance and the handover of the records
                for <strong>{link.companyName}</strong>.
              </p>

              <label className="flex items-center gap-3 mb-5 cursor-pointer">
                <input type="checkbox" checked={noPrevAccountant} onChange={(e) => setNoPrevAccountant(e.target.checked)} className="w-4 h-4 rounded text-purple-600" />
                <span className="text-sm text-gray-700">I do not have a previous accountant / this is a new business</span>
              </label>

              {!noPrevAccountant && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1">Previous Accountant Firm Name *</label>
                    <input type="text" value={prevFirmName} onChange={(e) => setPrevFirmName(e.target.value)} required
                      className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500" />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1">Their Email Address *</label>
                    <input type="email" value={prevEmail} onChange={(e) => setPrevEmail(e.target.value)} required
                      className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500" />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1">Their Phone Number *</label>
                    <input type="tel" value={prevPhone} onChange={(e) => setPrevPhone(e.target.value)} required
                      className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500" />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1">Their Postal Address *</label>
                    <textarea value={prevAddress} onChange={(e) => setPrevAddress(e.target.value)} required rows={3}
                      placeholder={'Building & Street\nTown / City\nPostcode'}
                      className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500" />
                  </div>
                </div>
              )}
            </div>

            {/* Declaration + e-signature — authority to approach the previous accountant */}
            <div className="bg-gradient-to-br from-purple-50 to-indigo-50 border-2 border-purple-300 rounded-2xl p-5 sm:p-8">
              <div className="flex items-center gap-3 mb-4">
                <Lock className="text-purple-600" size={22} />
                <h2 className="text-lg font-bold text-gray-900">Declaration &amp; Electronic Signature</h2>
              </div>

              <div className="bg-white rounded-xl p-5 mb-5 border border-purple-200">
                <p className="text-gray-800 leading-relaxed text-sm">
                  I, <strong>{signatureName || link.directorName || 'the undersigned'}</strong>, being a Director of{' '}
                  <strong>{link.companyName}</strong> (Company No. {link.companyNumber}), hereby authorise{' '}
                  <strong>{firm.legalName}</strong> to contact my previous accountant to request professional clearance
                  and the handover of my company&apos;s books, records and tax information on my behalf.
                </p>
              </div>

              {/* No tick here either — the declaration sits above the signature
                  and signing adopts it, as on paper. */}
              <div data-field="authorised" className="mb-5">
                <p className="font-bold text-gray-900 flex items-start gap-2">
                  <ShieldCheck size={16} className="text-purple-600 mt-0.5 flex-shrink-0" />
                  <span>
                    By signing below, I authorise {firm.name} to contact my previous accountant on my behalf,
                    and agree to sign this authorisation electronically.
                  </span>
                </p>
                <p className="text-sm text-gray-600 mt-1 pl-6">
                  I understand that signing below constitutes my legal electronic signature, with the same legal
                  effect as a handwritten signature (Electronic Communications Act 2000 / UK eIDAS), and that the date,
                  time and network address will be recorded.
                </p>
              </div>

              <SignaturePad
                label="Sign here to confirm *"
                name={signatureName}
                onNameChange={setSignatureName}
                mode={signatureMode}
                onModeChange={setSignatureMode}
                image={signatureImage}
                onImageChange={setSignatureImage}
                error={signatureImageError}
                onError={setSignatureImageError}
                accentColor={firm.accentColor}
                today={today}
                companyName={link.companyName}
              />
            </div>

            {error && <div className="p-4 bg-red-50 border border-red-200 rounded-xl"><p className="text-sm text-red-700">{error}</p></div>}

            {/* Always visible/clickable — validation errors scroll the client
                to the first thing missing rather than hiding the button. */}
            <button type="submit" disabled={submitting}
              className={`w-full py-4 rounded-xl font-bold text-lg transition-all ${canSubmit ? 'text-white hover:shadow-xl' : 'bg-gray-300 text-gray-600 hover:bg-gray-400'}`}
              style={canSubmit ? { background: `linear-gradient(135deg, ${firm.accentColor}, #1e3a8a)` } : {}}>
              {submitting ? 'Submitting...' : 'Sign & Submit Details'}
            </button>

            {!canSubmit && !isExpired && (
              <p className="text-center text-sm text-gray-500">
                                {signatureName.trim().length <= 1 && 'Type your full name in the signature box. '}
                {!prevOk && 'Fill in your previous accountant details or confirm you have none.'}
              </p>
            )}
          </form>
        ) : (
        <>
        {/* Two heavy banners used to sit here — an amber "three steps" block
            and a green "you can sign" block — pushing the actual letter below
            the fold. The signing guide at the right edge already says what is
            outstanding and takes them to it, so this is one quiet line: the one
            fact a Direct Debit client cannot discover for themselves. */}
        {mode === 'engagement' && !isManualPayment && !ddConfirmed && (
          <p className="text-sm text-gray-500">
            Your Direct Debit is set up further down this page, in a secure window that opens over your letter.
            It must be confirmed before the signature unlocks.
          </p>
        )}

        {/* ═══════ PREVIOUS ACCOUNTANT — ABOVE the letter, on purpose ═══════
            Buried under a multi-page contract this was routinely missed, and
            it is the one section whose answers we act on straight away. It
            sits outside the form element only because of where it renders;
            every field is controlled React state read by handleSubmit, and
            the requirement list below still gates the signature on it. */}
        {mode !== 'proposal_only' && includeClearance && !isExpired && (
            <div data-field="prevAccountant" className="bg-white rounded-xl px-4 py-3 sm:px-5 sm:py-4 border border-gray-200">
              {/* Deliberately compact. This sits above the contract, so anything
                  taller pushes the letter itself off the first screen — and for
                  most clients there is nothing to do here but confirm. */}
              <div>
                <h2 className="text-base font-bold text-gray-900">Previous Accountant</h2>
                <p className="text-xs text-gray-500">So we can request clearance and your records.</p>
              </div>

              {/* A client with no previous accountant faces two required fields
                  they cannot fill. The way out was small grey text in the top
                  corner, which is exactly where it went unnoticed — so it now
                  reads as a real choice, sits in the reading order above the
                  fields, and turns green once taken. */}
              <label className={`flex items-center gap-2.5 mt-3 cursor-pointer rounded-lg border p-3 transition-colors ${
                noPrevAccountant
                  ? 'border-green-400 bg-green-50'
                  : 'border-gray-300 bg-gray-50 hover:border-gray-400 hover:bg-gray-100'
              }`}>
                <input type="checkbox" checked={noPrevAccountant}
                  onChange={(e) => setNoPrevAccountant(e.target.checked)}
                  className="w-5 h-5 rounded text-green-600 flex-shrink-0" />
                <span className="text-sm font-semibold text-gray-800">
                  I don&apos;t have a previous accountant
                  <span className="block text-xs font-normal text-gray-500">
                    New business, or you have not used an accountant before — tick this and the fields below disappear.
                  </span>
                </span>
              </label>

              {!noPrevAccountant && (
                <>
                  {/* Already on file: show it back for a glance, nothing to fill in. */}
                  {prevPrefilled && !prevEditing ? (
                    <div className="mt-3 flex items-start justify-between gap-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2.5">
                      <div className="text-sm text-gray-800 min-w-0">
                        <p className="font-semibold truncate">{prevFirmName}</p>
                        <p className="text-gray-600 truncate">{prevEmail}</p>
                        {prevPhone && <p className="text-gray-600 truncate">{prevPhone}</p>}
                      </div>
                      <button type="button" onClick={() => setPrevEditing(true)}
                        className="text-xs font-semibold text-purple-700 hover:text-purple-900 whitespace-nowrap">
                        Change
                      </button>
                    </div>
                  ) : (
                    <div className="mt-3 grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Firm name *</label>
                        <input type="text" value={prevFirmName} onChange={(e) => setPrevFirmName(e.target.value)}
                          placeholder="e.g. Smith &amp; Associates Ltd"
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Their email *</label>
                        <input type="email" value={prevEmail} onChange={(e) => setPrevEmail(e.target.value)}
                          placeholder="contact@previousfirm.com"
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-500 mb-1">Phone <span className="font-normal">(optional)</span></label>
                        <input type="tel" value={prevPhone} onChange={(e) => setPrevPhone(e.target.value)}
                          placeholder="+44 20 1234 5678"
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Postal address *</label>
                        <textarea value={prevAddress} onChange={(e) => setPrevAddress(e.target.value)} rows={2}
                          placeholder={'Building and street, town, postcode'}
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500" />
                      </div>
                    </div>
                  )}

                  <p className="mt-2 text-[11px] leading-snug text-gray-500">
                    {prevOk
                      ? 'On signing we will contact this firm to request clearance and the handover of your records. Upon your signature, a signed authority letter will also be sent to them, authorising the release of your records to us.'
                      : 'Their firm name, email and postal address are all needed before you can sign — the address is printed on the clearance letter we post to them.'}
                  </p>
                </>
              )}
            </div>
        )}

        {/* ═══════ THE CONTRACT — canonical letter document ═══════ */}
        <div className="bg-white shadow-lg border border-gray-300 rounded-sm overflow-hidden">
          <iframe
            ref={iframeRef}
            src={`/api/onboarding/links/${token}/letter`}
            onLoad={onLetterLoad}
            style={{ width: '100%', height: letterHeight, border: 0 }}
            title="Engagement Letter"
          />
        </div>

        {/* ═══════ ACCEPTANCE / SIGNING ═══════ */}
        {!isExpired && (
          <form id="engage-form" onSubmit={handleSubmit} className="space-y-6">

            {mode === 'proposal_only' && (
              <div className="bg-white rounded-2xl p-5 sm:p-8 border border-gray-200">
                <h2 className="text-lg font-bold text-gray-900 mb-1">Approve this proposal</h2>
                <p className="text-sm text-gray-500">
                  Please review the proposal above. If you are happy to proceed, approve it below and we&apos;ll send your
                  engagement letter to formalise the appointment. No payment details or signature of the contract are
                  needed at this stage.
                </p>
              </div>
            )}

            {mode !== 'proposal_only' && (<>

            {/* Director ID documents, unless we already have them or chose not to ask */}
            {askIdDocs && <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
              <button type="button" onClick={() => setDocsExpanded(!docsExpanded)}
                className="w-full flex items-center justify-between p-6 text-left hover:bg-gray-50 transition-colors">
                <div className="flex items-center gap-3">
                  <FileText className="text-purple-600" size={22} />
                  <div>
                    <h2 className="text-lg font-bold text-gray-900">Your ID Documents</h2>
                    <p className="text-sm text-gray-500">Required for anti-money-laundering (KYC) checks — you don&apos;t need them ready to sign.</p>
                  </div>
                </div>
                {docsExpanded ? <ChevronUp size={20} className="text-gray-400" /> : <ChevronDown size={20} className="text-gray-400" />}
              </button>

              {docsExpanded && (
                <div className="px-6 pb-6 border-t border-gray-100 pt-4">
                  <div className="space-y-3">
                    {DIRECTOR_DOCS.map((doc) => {
                      const st = docStatus[doc.id] || 'later';
                      return (
                        <div key={doc.id} className="p-3 rounded-lg border border-gray-100">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="font-medium text-gray-900 text-sm">{doc.label}</p>
                              <p className="text-xs text-gray-500 mt-0.5">{doc.description}</p>
                            </div>
                            <select value={st} onChange={(e) => setDocStatus((prev) => ({ ...prev, [doc.id]: e.target.value }))}
                              className="flex-shrink-0 text-xs border border-gray-300 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white">
                              {DOC_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          </div>
                          {st === 'ready' && (
                            <p className="text-xs text-green-700 mt-2 flex items-center gap-1">
                              <Upload size={12} /> Great — you&apos;ll be taken to the secure upload page right after signing.
                            </p>
                          )}
                          {st === 'later' && (
                            <p className="text-xs text-amber-700 mt-2">We&apos;ll email you a secure upload link and remind you every 2 days until received.</p>
                          )}
                          {st === 'na' && (
                            <p className="text-xs text-blue-700 mt-2">We&apos;ll request this from your previous accountant as part of professional clearance.</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>}

            {/* Direct Debit — set up securely on GoCardless's hosted page.
                We never see or store bank details; the signature is gated on
                GoCardless confirming the mandate (ddConfirmed). */}
            {!isManualPayment && (
            <div data-field="directDebit" className={`bg-white rounded-2xl p-5 sm:p-8 border-2 ${ddConfirmed ? 'border-green-400' : 'border-gray-300'}`}>
              <h2 className="text-lg font-bold text-gray-900 mb-1">Direct Debit Setup (GoCardless) *</h2>
              <p className="text-sm text-gray-500 mb-5">
                Required to complete the contract. Your fees are collected by Direct Debit, protected by the Direct Debit
                Guarantee. You&apos;ll set this up securely on GoCardless — <strong>{firm.name} never sees your bank details</strong>.
              </p>

              {ddConfirmed ? (
                <div className="flex items-center gap-3 rounded-xl border border-green-300 bg-green-50 px-5 py-4">
                  <CheckCircle2 size={26} className="text-green-600 flex-shrink-0" />
                  <div>
                    <p className="font-bold text-green-800">Direct Debit set up ✓</p>
                    <p className="text-sm text-green-700">Your mandate is confirmed with GoCardless. You can now sign below.</p>
                  </div>
                </div>
              ) : (
                <>
                  {/* Plain, step-by-step instructions. The DD mandate is a hard
                      gate on signing, so the client must understand exactly what
                      to do and that they will be brought back here. */}
                  <div className="mb-4 rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
                    <p className="text-sm font-bold text-amber-900 mb-2">
                      This must be completed before you can sign.
                    </p>
                    <ol className="text-sm text-amber-900 space-y-1 list-decimal list-inside">
                      <li>Click <strong>Set up Direct Debit</strong> below — GoCardless&apos;s secure form opens <strong>on this page</strong>.</li>
                      <li>Enter your bank details there and confirm the mandate.</li>
                      <li>
                        The window closes, this box turns green, and the signature section below unlocks. You stay on your
                        engagement letter the whole time.
                      </li>
                    </ol>
                    <p className="text-xs text-amber-800 mt-2">
                      Everything you have already filled in on this form is kept.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={startDirectDebit}
                    disabled={ddSetupLoading || ddChecking || ddVerifying}
                    className="flex items-center justify-center gap-2 w-full py-4 rounded-xl font-bold text-white text-base shadow-lg hover:shadow-xl transition-shadow disabled:opacity-60"
                    style={{ background: `linear-gradient(135deg, ${firm.accentColor}, #1e3a8a)` }}
                  >
                    {ddSetupLoading
                      ? 'Opening the secure GoCardless form…'
                      : ddVerifying
                      ? 'Confirming your mandate with GoCardless…'
                      : ddChecking
                      ? 'Checking your Direct Debit…'
                      : 'Set up Direct Debit — takes about 2 minutes'}
                  </button>
                  {(ddChecking || ddVerifying) && !ddSetupLoading && (
                    <p className="mt-3 text-sm text-gray-500 flex items-center gap-2">
                      <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-gray-300 border-t-gray-500 animate-spin" />
                      Waiting for GoCardless to confirm your mandate…
                    </p>
                  )}
                  {ddSetupError && (
                    <div className="mt-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
                      <AlertCircle size={18} className="text-red-500 flex-shrink-0" />
                      <p className="text-sm text-red-700">{ddSetupError}</p>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={checkDdStatus}
                    className="mt-3 text-sm text-purple-700 hover:text-purple-900 font-medium"
                  >
                    I have finished — check again
                  </button>
                </>
              )}

              <details className="mt-4 group">
                <summary className="text-xs font-semibold text-purple-700 cursor-pointer select-none list-none flex items-center gap-1">
                  <ChevronRight size={13} className="group-open:rotate-90 transition-transform" />
                  Direct Debit Guarantee
                </summary>
                <div className="text-xs text-gray-600 mt-2 leading-relaxed space-y-2 pl-4">
                  <p>
                    <strong>The Direct Debit Guarantee</strong> — This Guarantee is offered by all banks and building societies
                    that accept instructions to pay Direct Debits. If there are any changes to the amount, date or frequency of
                    your Direct Debit, {firm.name} will notify you in advance. If an error is made in the payment of your Direct
                    Debit, you are entitled to a full and immediate refund from your bank or building society. You can cancel a
                    Direct Debit at any time by contacting your bank or building society.
                  </p>
                </div>
              </details>
            </div>
            )}

            {/* Contact preferences */}
            <div className="bg-white rounded-2xl p-5 sm:p-8 border border-gray-200">
              <h2 className="text-lg font-bold text-gray-900 mb-1">Contact Preferences</h2>
              <p className="text-sm text-gray-500 mb-4">
                From time to time we would like to contact you with details of other services we provide. Select the ways you consent to being contacted:
              </p>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {CONTACT_PREFS.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={!!contactPrefs[p.id]}
                      onChange={(e) => setContactPrefs((prev) => ({ ...prev, [p.id]: e.target.checked }))}
                      className="w-4 h-4 rounded text-purple-600" />
                    <span className="text-sm text-gray-800">{p.label}</span>
                  </label>
                ))}
              </div>
            </div>
            </>)}

            {/* WHAT THIS ONE SIGNATURE COVERS.
                The client signs once, and that signature carries several
                distinct things — the contract, an HMRC authorisation, a
                clearance request to their old accountant, a Direct Debit
                mandate. Listed here immediately above the signature so they
                see all of it in one place before they sign, rather than having
                to infer it from pages of contract. Only what actually applies
                to this engagement is shown. */}
            {/* mode is already narrowed here: details_only never reaches this
                part of the page, so there is nothing further to guard on. */}
            {(
              <div data-field="coverage" className="bg-white border-2 border-gray-200 rounded-2xl p-5 sm:p-6 mb-5">
                <div className="flex items-center gap-3 mb-1">
                  <ShieldCheck className="text-purple-600" size={20} />
                  <h2 className="text-lg font-bold text-gray-900">What your signature covers</h2>
                </div>
                <p className="text-sm text-gray-500 mb-4">
                  You only sign once. That single signature applies to everything listed below.
                </p>

                <ul className="divide-y divide-gray-100">
                  <li className="flex items-start gap-3 py-3">
                    <CheckCircle2 size={18} className="text-green-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-gray-900">
                        {mode === 'proposal_only' ? 'This proposal' : 'The engagement letter and terms of business'}
                      </p>
                      <p className="text-xs text-gray-500">
                        Including the schedule of services, privacy notice and standard terms.
                      </p>
                    </div>
                  </li>

                  {include648 && (
                    <li className="flex items-start gap-3 py-3">
                      <CheckCircle2 size={18} className="text-green-600 mt-0.5 flex-shrink-0" />
                      <div className="w-full">
                        <p className="text-sm font-semibold text-gray-900">
                          HMRC form 64-8 — authorising us to act as your tax agent
                        </p>
                        <p className="text-xs text-gray-500 mb-2">
                          Attached to the end of this contract. Untick any tax you do <strong>not</strong> want us to
                          act on. You do not need to sign it separately — your signature below is applied to it,
                          along with today&apos;s date.
                        </p>
                        <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1 bg-gray-50 border border-gray-200 rounded-lg p-3">
                          {FORM_648_TAX_LABELS.filter((t) => link.letterMeta?.taxes648?.[t.key]).map((t) => (
                            <label key={t.key} className="flex items-start gap-2 text-sm text-gray-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={taxes648[t.key]}
                                onChange={(e) => setTaxes648((prev) => ({ ...prev, [t.key]: e.target.checked }))}
                                className="mt-0.5 w-4 h-4 rounded text-purple-600"
                              />
                              <span>{t.label}</span>
                            </label>
                          ))}
                        </div>
                        {!FORM_648_TAX_LABELS.some((t) => taxes648[t.key]) && (
                          <p className="mt-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
                            You have unticked every tax, so the 64-8 will not authorise us for anything. That is fine
                            if it is what you intend — you can still sign, and we will simply not be appointed as your
                            agent with HMRC.
                          </p>
                        )}
                      </div>
                    </li>
                  )}

                  {hasSpecialTerms && (
                    <li className="flex items-start gap-3 py-3">
                      <CheckCircle2 size={18} className="text-green-600 mt-0.5 flex-shrink-0" />
                      <div>
                        <p className="text-sm font-semibold text-gray-900">Specific terms agreed with you</p>
                        <p className="text-xs text-gray-500">
                          Terms agreed with you individually, set out in their own section just above the signature.
                          They take precedence over the rest of the letter, so please read them before signing.
                        </p>
                      </div>
                    </li>
                  )}

                  {includeClearance && !noPrevAccountant && (
                    <li className="flex items-start gap-3 py-3">
                      <CheckCircle2 size={18} className="text-green-600 mt-0.5 flex-shrink-0" />
                      <div>
                        <p className="text-sm font-semibold text-gray-900">
                          A clearance letter to your previous accountant
                        </p>
                        <p className="text-xs text-gray-500">
                          On signing we will send {prevFirmName.trim() || 'your previous accountant'} a signed authority
                          letter requesting professional clearance and the handover of your records.
                        </p>
                      </div>
                    </li>
                  )}

                  {link.authorityFor && (
                    <li className="flex items-start gap-3 py-3">
                      <CheckCircle2 size={18} className="text-green-600 mt-0.5 flex-shrink-0" />
                      <div>
                        <p className="text-sm font-semibold text-gray-900">Your authority to {link.authorityFor}</p>
                        <p className="text-xs text-gray-500">
                          We have asked {link.authorityFor}, your previous accountant, for your records. By signing you
                          authorise them to release those records to {firm.legalName}, and we will send them a letter
                          saying so with your signature. You will get a copy. If this is not right, tell us before you sign.
                        </p>
                      </div>
                    </li>
                  )}

                  {!isManualPayment && (
                    <li className="flex items-start gap-3 py-3">
                      <CheckCircle2 size={18} className="text-green-600 mt-0.5 flex-shrink-0" />
                      <div>
                        <p className="text-sm font-semibold text-gray-900">Direct Debit instruction</p>
                        <p className="text-xs text-gray-500">
                          Set up separately and securely with GoCardless. We never see or hold your bank details.
                        </p>
                      </div>
                    </li>
                  )}
                </ul>
              </div>
            )}

            {/* Declaration + E-Signature */}
            <div className="bg-gradient-to-br from-purple-50 to-indigo-50 border-2 border-purple-300 rounded-2xl p-5 sm:p-8">
              <div className="flex items-center gap-3 mb-4">
                <Lock className="text-purple-600" size={22} />
                <h2 className="text-lg font-bold text-gray-900">{mode === 'proposal_only' ? 'Proposal Approval' : 'Client Declaration & Electronic Signature'}</h2>
              </div>

              <div className="bg-white rounded-xl p-5 mb-5 border border-purple-200">
                <p className="text-gray-800 leading-relaxed text-sm">
                  {mode === 'proposal_only' ? (
                    <>I, <strong>{signatureName || link.directorName || 'the undersigned'}</strong>, being a Director of{' '}
                    <strong>{link.companyName}</strong> (Company No. {link.companyNumber}), confirm that I have reviewed this
                    proposal and I am happy to proceed. I understand this is an approval of the proposal and that a formal
                    engagement letter will follow for signature.</>
                  ) : (
                    <>I, <strong>{signatureName || link.directorName || 'the undersigned'}</strong>, being a Director of{' '}
                    <strong>{link.companyName}</strong> (Company No. {link.companyNumber}), confirm that I have read this
                    contract to the last page and I am happy to proceed. I hereby authorise <strong>{firm.legalName}</strong> to
                    act as the company&apos;s accountants and to take over all accountancy work with effect from the date of this
                    agreement, and I agree to the terms of this letter, the schedule(s) of services, the privacy notice and the
                    standard terms and conditions.</>
                  )}
                </p>
              </div>

              {/* NO TICK BOX. The signature is the act of agreement, which is
                  how a paper contract has always worked: the declaration sits
                  immediately above the signature and signing adopts it. A tick
                  confirming you are about to sign, followed by signing, asked
                  the client to agree twice. The wording is unchanged — it is
                  simply stated here rather than attached to a checkbox — and
                  the audit trail still records the same affirmation. */}
              <div data-field="authorised" className="mb-5">
                <p className="font-bold text-gray-900 flex items-start gap-2">
                  <ShieldCheck size={16} className="text-purple-600 mt-0.5 flex-shrink-0" />
                  <span>
                    By signing below, I confirm that{' '}
                    {mode === 'proposal_only'
                      ? `I have reviewed this proposal, wish to proceed with ${firm.name}, and agree to approve it electronically.`
                      : `I have read and understood this contract in full, authorise ${firm.name} to take over all my accountancy work, and agree to sign electronically.`}
                  </span>
                </p>
                <div>
                  <details className="group mt-1">
                    <summary className="text-xs font-semibold text-purple-700 cursor-pointer select-none list-none flex items-center gap-1">
                      <ChevronRight size={12} className="group-open:rotate-90 transition-transform" />
                      What signing electronically means (legal note)
                    </summary>
                    <p className="text-sm text-gray-600 mt-1 pl-4">
                      I understand that signing below constitutes my legal electronic signature, with the same legal
                      effect as a handwritten signature (Electronic Communications Act 2000 / UK eIDAS), and that the date,
                      time, network address and a fingerprint of this document will be recorded in a signature certificate.
                    </p>
                  </details>
                </div>
              </div>

              {/* Shown as an EXECUTED signature — the name in script above a rule,
                  with the attribution beneath it — so the client can see what
                  they are actually putting their name to, in the form it will
                  appear on the letter. A plain text box does not read as
                  signing anything. */}
              <SignaturePad
                label="Sign here to confirm you have read this contract to the last page and you are happy to proceed *"
                name={signatureName}
                onNameChange={setSignatureName}
                mode={signatureMode}
                onModeChange={setSignatureMode}
                image={signatureImage}
                onImageChange={setSignatureImage}
                error={signatureImageError}
                onError={setSignatureImageError}
                accentColor={firm.accentColor}
                today={today}
                companyName={link.companyName}
              />
            </div>

            {/* "What is still outstanding" used to live here, in the flow of the
                page — which meant the client only saw it once they had already
                scrolled past everything. It is now the fixed bar pinned to the
                bottom of the screen (see <StickyProgressBar/> at the end of this
                file), so it is on screen the whole way down the letter. */}

            {error && (
              <div className="p-4 bg-red-50 border border-red-200 rounded-xl">
                <p className="text-sm text-red-700">{error}</p>
              </div>
            )}

            {/* Always visible/clickable — validation errors scroll the client
                to the first thing missing rather than hiding the button. */}
            <button type="submit" disabled={submitting}
              className={`w-full py-4 rounded-xl font-bold text-lg transition-all ${
                canSubmit ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white hover:shadow-xl hover:scale-[1.01]' : 'bg-gray-300 text-gray-600 hover:bg-gray-400'
              }`}>
              {submitting ? (mode === 'proposal_only' ? 'Approving...' : 'Signing...') : (mode === 'proposal_only' ? 'Approve Proposal' : 'Sign & Accept Engagement')}
            </button>

            {!canSubmit && !isExpired && (
              <p className="text-center text-sm text-gray-500">
                                {signatureName.trim().length <= 1 && 'Type your full name in the signature box. '}
                {!isManualPayment && !ddValid && 'Set up your Direct Debit with GoCardless above — this must be confirmed before you can sign. '}
                {!prevOk && 'Fill in your previous accountant details or confirm you have none.'}
              </p>
            )}
          </form>
        )}
        </>
        )}
      </div>

      {/* ═══════ THE SIGNING GUIDE ═══════
          A full-width bar across the bottom of every screen was more furniture
          than what it says deserves. This is the same thing, smaller: a quiet
          panel resting against the right edge, translucent so the letter reads
          through it, present on every page of the scroll.

          It carries the WHOLE status — what is left, what is next, and how long
          the link has — so none of that has to shout from a banner above the
          letter. One button, and it goes where the client needs to be. */}
      {!isExpired && (
        <>
          {/* Desktop: tucked in beside the letter rather than out on the right
              edge of the screen. Against the edge it read as a detached badge;
              close to the page it reads as pointing at the thing it is talking
              about. Clamped so it never overlaps the letter on a narrow window
              nor drifts miles away on a very wide one. */}
          {/* Anchored to the right EDGE, not measured in from the middle. The
              letter is max-w-4xl (896px), so its right edge sits at
              50vw + 448px — placing the panel at 50vw + 400px put it 48px
              INSIDE the page, sitting on top of the contract. Anchoring to the
              edge cannot overlap wherever there is margin to sit in. */}
          <div className="hidden lg:block fixed right-4 top-1/2 -translate-y-1/2 z-50 w-60">
            <div className="rounded-2xl border border-gray-200/70 bg-white/75 backdrop-blur-md shadow-lg overflow-hidden">
              <div className="h-1 w-full bg-gray-200/70">
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${Math.round(((requirements.length - outstanding.length) / Math.max(requirements.length, 1)) * 100)}%`,
                    background: canSubmit ? '#16a34a' : `linear-gradient(90deg, ${firm.accentColor}, #1e3a8a)`,
                  }}
                />
              </div>
              <div className="p-3.5">
                {outstanding.length > 0 ? (
                  <>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Still to complete</p>
                    <p className="text-sm font-bold text-gray-900 mt-0.5">
                      {outstanding.length} of {requirements.length} left
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">Next: {outstanding[0]?.label}</p>
                  </>
                ) : (
                  <>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-green-700">All complete</p>
                    <p className="text-sm font-bold text-gray-900 mt-0.5">Ready to sign</p>
                  </>
                )}

                {/* The Direct Debit is the one prerequisite that cannot be done
                    at the end — the signature stays locked until GoCardless
                    confirms the mandate. Said here, where the client is looking
                    when they wonder why they cannot sign yet. */}
                {mode === 'engagement' && !isManualPayment && !ddConfirmed && (
                  <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] font-semibold leading-snug text-amber-900">
                    Your Direct Debit must be set up before you can sign.
                  </p>
                )}

                {/* The expiry used to be a red slab across the top of the
                    letter. It is information, not an emergency. */}
                {isExpiringSoon && (
                  <p className="text-[11px] text-gray-500 mt-2">
                    Please complete by {expiresAt.toLocaleDateString('en-GB')}
                  </p>
                )}

                {outstanding.length > 0 ? (
                  <button
                    type="button"
                    onClick={focusFirstError}
                    className="mt-3 w-full inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-white text-sm font-semibold shadow-sm hover:shadow-md transition-shadow"
                    style={{ background: `linear-gradient(135deg, ${firm.accentColor}, #1e3a8a)` }}
                  >
                    Take me to signing
                    <ChevronRight size={16} className="flex-shrink-0" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    form="engage-form"
                    disabled={submitting}
                    className="mt-3 w-full rounded-xl px-3 py-2.5 text-white text-sm font-bold shadow-sm bg-gradient-to-r from-purple-600 to-indigo-600 hover:shadow-md disabled:opacity-60"
                  >
                    {submitting
                      ? (mode === 'proposal_only' ? 'Approving…' : 'Signing…')
                      : (mode === 'proposal_only' ? 'Approve Proposal' : 'Sign & Accept')}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Below lg there is no room beside the letter, so it sits in the
              bottom-right corner instead — same panel, same words. */}
          <div className="lg:hidden fixed right-3 z-50" style={{ bottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}>
            {outstanding.length > 0 ? (
              <button
                type="button"
                onClick={focusFirstError}
                className="inline-flex items-center gap-2 rounded-full pl-4 pr-3 py-3 text-white text-sm font-semibold shadow-lg"
                style={{ background: `linear-gradient(135deg, ${firm.accentColor}, #1e3a8a)`, opacity: 0.94 }}
              >
                <span>Take me to signing</span>
                <span className="rounded-full bg-white/25 px-2 py-0.5 text-xs font-bold">{outstanding.length}</span>
              </button>
            ) : (
              <button
                type="submit"
                form="engage-form"
                disabled={submitting}
                className="rounded-full px-5 py-3 text-white text-sm font-bold shadow-lg bg-gradient-to-r from-purple-600 to-indigo-600 disabled:opacity-60"
              >
                {submitting ? 'Signing…' : 'Sign & Accept'}
              </button>
            )}
          </div>
        </>
      )}

    </div>
  );
}
