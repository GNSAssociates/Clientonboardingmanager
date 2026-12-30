'use client';
import { StatusPicker } from '@/components/status-picker';
import { ID_DOCS_OPTIONS, isIdDocsMode, type IdDocsMode } from '@/lib/id-docs-mode';
import { showNotice } from '@/lib/notice';
import { useState, Suspense, useEffect, useRef, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Loader2, ChevronDown, ChevronUp, Plus, Trash2, Check, Search, AlertTriangle, Building2, CheckCircle2, FileText } from 'lucide-react';
import { DEFAULT_SCOPE_ROWS, type ScopeRow } from '@/lib/letter-html';
import { saveWizardDraft, loadWizardDraft } from '@/lib/wizard-draft';
import {
  FIRMS_WITH_648,
  FORM_648_TAX_LABELS,
  EMPTY_648_TAXES,
  default648Taxes,
  type Form648Taxes,
} from '@/lib/form-648-shared';
import { OnboardingHeader } from '../_onboarding-header';

type Frequency = 'monthly' | 'quarterly' | 'annually';
type PaymentMethod = 'dd' | 'manual';
interface SoftwareItem { name: string; price: number }
interface CustomFee { title: string; description: string; price: number; frequency: 'one-off' | Frequency }

// Client types that do NOT require a Companies House number
const NON_CH_TYPES = new Set(['btl', 'sole_trader', 'individual', 'partnership']);

// Which client types can see each service
const SERVICE_VISIBILITY: Record<string, Set<string>> = {
  annual_accounts: new Set(['limited', 'llp']),
  confirmation_statement: new Set(['limited', 'llp']),
  registered_office: new Set(['limited', 'llp']),
  bookkeeping_vat: new Set(['limited', 'llp', 'sole_trader', 'partnership']),
  paye: new Set(['limited', 'llp', 'sole_trader', 'partnership']),
  cis: new Set(['limited', 'llp', 'sole_trader', 'partnership']),
  self_assessment: new Set(['limited', 'llp', 'sole_trader', 'btl', 'individual', 'partnership']),
  software_subscription: new Set(['limited', 'llp', 'sole_trader', 'btl', 'individual', 'partnership']),
};

// Labels that change per client type
const CLIENT_TYPE_LABELS: Record<string, { contactLabel: string; emailHint: string }> = {
  limited: { contactLabel: 'Primary Director Email *', emailHint: 'The engagement letter will be sent to this email address' },
  llp: { contactLabel: 'Designated Member Email *', emailHint: 'The engagement letter will be sent to this email address' },
  sole_trader: { contactLabel: 'Proprietor Email *', emailHint: 'The engagement letter will be sent to this email address' },
  btl: { contactLabel: 'Client Email *', emailHint: 'The engagement letter will be sent to this email address' },
  partnership: { contactLabel: 'Primary Partner Email *', emailHint: 'The engagement letter will be sent to this email address' },
  individual: { contactLabel: 'Client Email *', emailHint: 'The engagement letter will be sent to this email address' },
};

interface CHCompany {
  name: string;
  number: string;
  status: string;
  address: string;
  officers: { name: string }[];
  incorporationDate?: string | null;
  aaDue?: string | null;
  csDue?: string | null;
}

interface DuplicateResult {
  token: string;
  companyName: string;
  companyNumber: string;
  status: string;
  sentAt: string;
}

const SERVICES = [
  {
    id: 'annual_accounts',
    name: 'Annual Accounts & Corporation Tax',
    basePrice: 150,
    description: 'Statutory accounts, CT600 and Companies House filings',
    threshold: 'Turnover ≤ £200,000/year',
    excess: 'To be agreed later',
  },
  {
    id: 'bookkeeping_vat',
    name: 'Bookkeeping & Quarterly VAT Returns',
    basePrice: 200,
    description: 'Monthly bookkeeping and MTD-compliant VAT return filing',
    threshold: '300 transactions/quarter (bank lines + invoices)',
    excess: '£0.95 + VAT per extra transaction',
  },
  {
    id: 'paye',
    name: 'PAYE & Pension',
    basePrice: 75,
    description: 'Payroll processing, RTI filings and auto-enrolment',
    threshold: '2 persons including directors',
    excess: 'Setup: £10+VAT · Ongoing: £10+VAT per staff per pay run',
  },
  {
    id: 'cis',
    name: 'CIS Compliance',
    basePrice: 80,
    description: 'Construction Industry Scheme monthly returns',
    threshold: 'N/A',
    excess: '£10+VAT per subcontractor per month',
  },
  {
    id: 'self_assessment',
    name: 'Self-Assessment',
    basePrice: 50,
    description: "Director's personal tax return filing",
    threshold: '2 persons including directors',
    excess: '£200+VAT per year per additional person',
  },
  {
    id: 'confirmation_statement',
    name: 'Confirmation Statement',
    basePrice: 50,
    description: 'Annual filing to Companies House',
    threshold: 'Once a year',
    excess: '£50+VAT for additional filing',
  },
  {
    id: 'management_fees',
    name: 'Management Accounts',
    basePrice: 0,
    description: 'Management accounts — added to the monthly recurring total',
    threshold: 'As agreed with the client',
    excess: '—',
  },
  // Subscription based services (Annex A — SSC)
  {
    id: 'registered_office',
    name: 'Registered Office Address',
    basePrice: 20,
    description: 'Use our address as your company registered office',
    threshold: 'Subscription — £20+VAT monthly',
    excess: '—',
  },
  {
    id: 'software_subscription',
    name: 'Software Subscription',
    basePrice: 25,
    description: 'Accounting software (QuickBooks, Xero, Dext, etc.)',
    threshold: 'Subscription — £25+VAT monthly',
    excess: '—',
  },
];

// Services that carry a Companies House disbursement (a fee paid to Companies
// House on the client's behalf, NOT subject to VAT). These get a second
// "Companies House fee (no VAT)" box alongside the GNS fee in the builder.
const CH_FEE_SERVICES = new Set(['confirmation_statement']);

/* What we recharge the client for the Companies House filing, per service.
 *
 * This box used to start EMPTY, so unless someone remembered to type a figure
 * the letter quoted our fee and left the Companies House fee out entirely — the
 * quote was short by the whole disbursement. It is pre-filled now and still
 * editable.
 *
 * NOTE the £50: Companies House itself charges £34 for a confirmation statement
 * (it was £13 until 1 May 2024). £50 is the rate on the firm's own Annex A
 * schedule and was confirmed as intended, so it is a recharge at the firm's
 * published rate rather than at cost. If that ever changes, this is the one
 * place to change it — and the client-facing wording next to the box, which
 * currently says "Recharged at cost", should change with it. */
const CH_RECHARGE_FEE: Record<string, number> = { confirmation_statement: 50 };

/* A Confirmation Statement is filed once a year, so it must not default to a
 * monthly line — £50 a month is a twelvefold error in a client's favour or
 * against it, depending on which way it lands. */
const DEFAULT_FREQUENCY: Record<string, Frequency> = { confirmation_statement: 'annually' };

// One-off / ad-hoc services (Annex A — Schedule of Service Charges).
// Prices are the total client-facing fee (inc. VAT where applicable).
const ONEOFF_GROUPS: { group: string; items: { id: string; name: string; basePrice: number; note?: string }[] }[] = [
  {
    group: 'Self-Assessment Tax Return',
    items: [
      { id: 'sa_btl', name: 'Buy to Let SA Filing', basePrice: 250, note: 'Single (£350 couple) + VAT' },
      { id: 'sa_director', name: 'Director / other SA (Salary, Dividend)', basePrice: 200, note: 'Single (£375 couple) + VAT' },
      { id: 'sa_sole_trader', name: 'Sole Trader (GNS bookkeeping)', basePrice: 350, note: '+ VAT' },
      { id: 'sa_boc', name: 'Change of Beneficial Ownership (Rental)', basePrice: 500, note: 'New £500 / Existing £400 + VAT' },
      { id: 'sa_mtd_quarterly', name: 'MTD SA — Quarterly', basePrice: 75, note: 'Single (£150 couple) + VAT per quarter' },
    ],
  },
  {
    group: 'Compliance & Tax Registration',
    items: [
      { id: 'reg_company', name: 'Company Registration', basePrice: 250, note: 'inc. CH fee & VAT' },
      { id: 'reg_company_sameday', name: 'Company Registration — Same Day', basePrice: 396, note: 'inc. CH fee & VAT' },
      { id: 'reg_change_name', name: 'Change of Name', basePrice: 110, note: 'inc. CH fee & VAT' },
      { id: 'reg_change_name_sameday', name: 'Same Day Change of Name', basePrice: 265, note: 'inc. CH fee & VAT' },
      { id: 'reg_conf_stmt', name: 'Confirmation Statement Filing', basePrice: 110, note: 'inc. CH fee & VAT' },
      { id: 'reg_strike_off', name: 'Voluntary Strike Off (DS01)', basePrice: 134, note: 'inc. CH fee & VAT' },
      { id: 'reg_charge', name: 'Charge Registration', basePrice: 75, note: 'inc. CH fee & VAT' },
      { id: 'reg_good_standing', name: 'Certificate of Good Standing', basePrice: 75, note: 'inc. CH fee & VAT' },
      { id: 'reg_good_standing_express', name: 'Certificate of Good Standing — Express', basePrice: 140, note: 'inc. CH fee & VAT' },
      { id: 'reg_shareholding', name: 'Shareholding Changes', basePrice: 60, note: 'inc. VAT' },
      { id: 'reg_director', name: 'Director Appointment / Termination', basePrice: 60, note: 'inc. VAT' },
      { id: 'reg_address', name: 'Company / Director Address Changes', basePrice: 60, note: 'inc. VAT' },
      { id: 'reg_id_verification', name: 'Companies House Identity Verification', basePrice: 90, note: 'inc. VAT' },
      { id: 'reg_reference', name: 'Reference Letters and Forms', basePrice: 120, note: 'inc. VAT' },
      { id: 'reg_paye', name: 'PAYE Registration', basePrice: 120, note: 'inc. VAT' },
      { id: 'reg_vat', name: 'VAT Registration', basePrice: 90, note: 'inc. VAT' },
      { id: 'reg_sa', name: 'Self-Assessment Registration', basePrice: 120, note: 'inc. VAT' },
    ],
  },
];

const ALL_ONEOFF = ONEOFF_GROUPS.flatMap((g) => g.items);

// Which contract Scope-of-Services row each monthly service edits (index into DEFAULT_SCOPE_ROWS)
const SCOPE_MAP: Record<string, number> = {
  annual_accounts: 0,
  bookkeeping_vat: 1,
  paye: 2,
  cis: 3,
  self_assessment: 4,
  confirmation_statement: 5,
  management_fees: 6,
};

/**
 * Send professional clearance for the client already entered on this step,
 * before the engagement letter goes anywhere.
 *
 * Attaches to the draft the wizard is autosaving, so clearance and the eventual
 * engagement letter are the same client record rather than two entries of the
 * same company. Sends our clearance letter only — the client authority letter
 * carries the client's signature, and nothing has been signed at this point.
 */
function ClearanceNowPanel({
  companyLabel,
  getToken,
  onSent,
}: {
  companyLabel: string;
  getToken: () => Promise<string | null>;
  onSent: (sentAtIso: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [firmName, setFirmName] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const ready = firmName.trim().length > 1 && /\S+@\S+\.\S+/.test(email.trim());

  const send = async () => {
    setSending(true); setMsg(null);
    try {
      const token = await getToken();
      if (!token) throw new Error('Could not save this client yet — try again in a moment.');
      const res = await fetch(`/api/onboarding/links/${token}/clearance-send`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prevFirmName: firmName.trim(),
          prevFirmEmail: email.trim(),
          prevFirmAddress: address.trim() || undefined,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not send the clearance request');
      setMsg({ text: `Clearance request sent to ${j.sentTo}. Carry on with the engagement letter below.`, ok: true });
      onSent(new Date().toISOString());
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Could not send', ok: false });
    } finally { setSending(false); }
  };

  const field = "w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500";

  if (!open) {
    return (
      <div className="mb-8">
        <button type="button" onClick={() => { setOpen(true); setMsg(null); }}
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-amber-400 text-amber-800 hover:bg-amber-50">
          Request professional clearance now — without waiting for the engagement letter
        </button>
      </div>
    );
  }

  return (
    <div className="mb-8 rounded-xl border border-amber-300 bg-amber-50/60 p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-bold text-gray-900 text-sm">Request clearance for {companyLabel || 'this client'}</p>
          <p className="text-xs text-gray-600 mt-0.5">
            Goes to the outgoing accountant now. The engagement letter continues below and stays with this same client.
          </p>
        </div>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-gray-500 hover:text-gray-700">Close</button>
      </div>

      <div className="grid sm:grid-cols-2 gap-3 mt-3">
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Previous accountant firm *</label>
          <input value={firmName} onChange={(e) => setFirmName(e.target.value)} placeholder="e.g. Smith &amp; Associates Ltd" className={field} />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Their email *</label>
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="contact@previousfirm.com" className={field} />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-gray-500 mb-1">Their postal address <span className="font-normal">(optional — printed on the letter)</span></label>
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street, town, postcode" className={field} />
        </div>
      </div>

      <p className="mt-3 text-xs text-gray-700 bg-white border border-amber-200 rounded-lg px-3 py-2">
        <strong>Only our clearance letter is sent.</strong> The client authority letter is not included — it carries the
        client&apos;s signature, and nothing has been signed yet. It follows automatically if they sign later, and the
        outgoing firm will not be emailed twice.
      </p>

      {msg && <p className={`mt-2 text-xs font-semibold ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.text}</p>}

      <div className="flex items-center gap-2 mt-3">
        <button type="button" onClick={send} disabled={!ready || sending}
          className="px-3 py-2 rounded-lg text-xs font-bold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-40">
          {sending ? 'Sending…' : 'Send clearance request'}
        </button>
        {!ready && <span className="text-xs text-gray-500">Firm name and a valid email are needed.</span>}
      </div>
    </div>
  );
}

function ServicesPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [firmSlug, setFirmSlug] = useState(searchParams.get('firm') || 'gns');
  const firm = firmSlug;

  // Draft autosave/resume: token lives in the URL (?draft=) so a refresh or a
  // dashboard "Resume" click restores exactly where the staff member left off.
  const [draftToken, setDraftToken] = useState<string | null>(searchParams.get('draft'));
  /* Reopening a SENT engagement to re-price it, rather than building a new
     one. The wizard is otherwise identical; what changes is that there is
     already a client holding this link, so it saves back to that engagement
     instead of creating another. */
  const editToken = searchParams.get('edit');
  const editMode = Boolean(editToken);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const hydrated = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [selected, setSelected] = useState<string[]>([]);
  const [selectedOneoff, setSelectedOneoff] = useState<string[]>([]);
  const [prices, setPrices] = useState<Record<string, number>>(
    Object.fromEntries([...SERVICES, ...ALL_ONEOFF].map((s) => [s.id, s.basePrice]))
  );
  // Prefilled from a client profile's "New Engagement" link. These params were
  // already being passed but were ignored here, so a repeat engagement for an
  // existing client had to be re-keyed from scratch.
  const [companyNumber, setCompanyNumber] = useState(searchParams.get('companyNumber') || '');
  const [directorEmail, setDirectorEmail] = useState(searchParams.get('directorEmail') || '');
  const [loading, setLoading] = useState(false);
  const [oneoffExpanded, setOneoffExpanded] = useState(false);

  // Custom catch-up / ad-hoc fee lines (renamable boxes with title, description, price, frequency)
  const [customFees, setCustomFees] = useState<CustomFee[]>([]);

  // Billing frequency per service
  const [frequencies, setFrequencies] = useState<Record<string, Frequency>>({ ...DEFAULT_FREQUENCY });

  // Companies House disbursement per service (paid to Companies House, NOT
  // subject to VAT). Shown as a second box for CH-filing services so the CH
  // portion is billed separately from the (VATable) GNS fee.
  const [chFees, setChFees] = useState<Record<string, number>>({});

  // Payment method toggle
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('dd');

  // Include in engagement letter per service
  const [includeInLetter, setIncludeInLetter] = useState<Record<string, boolean>>({});

  // Include Annex A schedule of charges
  const [includeAnnexA, setIncludeAnnexA] = useState(true);
  /* HMRC form 64-8, appended to the contract and covered by the same signature.
     ON by default, but only offered for firms whose HMRC agent codes we hold —
     a 64-8 without them authorises nothing and would have to be re-signed. */
  const firmCan648 = FIRMS_WITH_648.has(firmSlug);
  const [include648, setInclude648] = useState(true);
  /* Which taxes the 64-8 authorises. Seeded from the services being sold, then
     staff adjust here; the client can still untick any of them before signing. */
  const [taxes648, setTaxes648] = useState<Form648Taxes>(EMPTY_648_TAXES);
  /* Staff must not silently overwrite their own edits when the service
     selection changes, so the seed only applies until they touch the list. */
  const [taxes648Touched, setTaxes648Touched] = useState(false);
  const [preview648Busy, setPreview648Busy] = useState(false);
  /* Anything agreed with this client that the standard letter does not say.
     Per client — the /staff/templates intro and closing apply to every client
     of a firm, so they are the wrong place for one client's negotiation. */
  const [specialTerms, setSpecialTerms] = useState('');
  const [workDescription, setWorkDescription] = useState('');
  /* One-off advice letter (lib/letter-advice.ts): a fixed fee for a single
     piece of work, e.g. a VAT position review. No recurring services. */
  const [adviceMode, setAdviceMode] = useState(false);
  const [adviceSummary, setAdviceSummary] = useState('');
  // Professional clearance: ON unless staff deliberately exclude it (some
  // handovers are arranged by email outside the app).
  const [includeClearance, setIncludeClearance] = useState(true);
  /* Set once clearance has actually been sent for this client — from this page
     or from their profile. The toggle below then turns itself off and locks:
     leaving it on would queue a SECOND clearance request to the same outgoing
     accountant when the client signs. */
  const [clearanceSentAt, setClearanceSentAt] = useState<string | null>(null);
  /* How clearance is handled for this client. Replaces a yes/no toggle that
     could not express "we are sending it ourselves" — which is what staff were
     actually doing, and why clearance kept being raised in two places without
     either knowing about the other.
       client = the letter asks them for their previous accountant
       firm   = we send it from here; the client is never asked
       none   = not required (handled outside the app entirely) */
  const [clearanceMode, setClearanceMode] = useState<'client' | 'firm' | 'none'>('client');
  // Optional: staff already know the outgoing accountant, so the client only confirms.
  const [prefillPrevFirm, setPrefillPrevFirm] = useState('');
  const [prefillPrevEmail, setPrefillPrevEmail] = useState('');
  // Direct Debit clause in the contract — OPT-IN. Most engagements do not spell
  // the DD arrangement out in the letter, so this stays OFF unless the fee-earner
  // deliberately turns it on and (optionally) adds a note.
  const [includeDdClause, setIncludeDdClause] = useState(false);
  const [ddClauseNote, setDdClauseNote] = useState('');
  const [idDocsMode, setIdDocsMode] = useState<IdDocsMode>('ask');

  // Software subscription items
  const [softwareItems, setSoftwareItems] = useState<SoftwareItem[]>([{ name: 'QuickBooks', price: 25 }]);

  // Scope descriptions for one-off services
  const [oneoffScopes, setOneoffScopes] = useState<Record<string, string>>({});

  // Unique Taxpayer Reference (self-assessment / non-company clients)
  const [utr, setUtr] = useState('');

  // Client type
  const [clientType, setClientType] = useState(searchParams.get('clientType') || 'limited');
  /* Keep the 64-8 tick set in step with the services being sold, until staff
     edit it themselves — after which their choice stands, because a tick here
     is an authorisation over the client's tax affairs and must not be moved
     by a later, unrelated change to the fee list. */
  useEffect(() => {
    if (taxes648Touched) return;
    setTaxes648(default648Taxes({ clientType, services: selected }));
  }, [clientType, selected, taxes648Touched]);

  // Contract Scope-of-Services rows — edited inline within each service card
  const [scopeRows, setScopeRows] = useState<ScopeRow[]>(DEFAULT_SCOPE_ROWS.map((r) => ({ ...r })));

  // Client / business name (for all types — auto-filled from CH for companies)
  const [clientName, setClientName] = useState(searchParams.get('clientName') || '');
  // Registered business address (for all types — auto-filled from CH for companies)
  const [businessAddress, setBusinessAddress] = useState(searchParams.get('businessAddress') || '');

  // Companies House live lookup state
  const [chLoading, setChLoading] = useState(false);
  const [chCompany, setChCompany] = useState<CHCompany | null>(null);
  const [chError, setChError] = useState('');

  // CH name search state
  const [chSearchQuery, setChSearchQuery] = useState('');
  const [chSearchResults, setChSearchResults] = useState<Array<{ companyNumber: string; name: string; status: string; address: string }>>([]);
  const [chSearchLoading, setChSearchLoading] = useState(false);
  const [chSearchOpen, setChSearchOpen] = useState(false);
  const chSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Duplicate detection state
  const [duplicates, setDuplicates] = useState<DuplicateResult[]>([]);
  const [dupChecked, setDupChecked] = useState(false);

  const needsCH = !NON_CH_TYPES.has(clientType);
  const labels = CLIENT_TYPE_LABELS[clientType] ?? CLIENT_TYPE_LABELS['limited']!;

  // ── CH lookup + duplicate check ──────────────────────────────────────────
  const lookupCH = useCallback(async (num: string) => {
    if (num.length < 6) { setChCompany(null); setChError(''); setDuplicates([]); setDupChecked(false); return; }
    setChLoading(true);
    setChError('');
    try {
      const [chRes, dupRes] = await Promise.all([
        fetch(`/api/companies-house/${encodeURIComponent(num)}`),
        fetch(`/api/onboarding/links/check-duplicate?companyNumber=${encodeURIComponent(num)}`),
      ]);
      if (chRes.ok) {
        const data = await chRes.json() as CHCompany;
        setChCompany(data);
        if (data.name) setClientName(data.name);
        if (data.address) setBusinessAddress(data.address);
      } else {
        setChCompany(null);
        setChError(chRes.status === 404 ? 'Company not found on Companies House' : 'Could not verify company number');
      }
      if (dupRes.ok) {
        const dupData = await dupRes.json() as { duplicates?: DuplicateResult[] };
        setDuplicates(dupData.duplicates || []);
      }
      setDupChecked(true);
    } catch {
      setChError('Failed to connect to Companies House');
    } finally {
      setChLoading(false);
    }
  }, []);

  // Debounced auto-lookup when CH number changes
  useEffect(() => {
    if (!needsCH) return;
    if (chTimer.current) clearTimeout(chTimer.current);
    if (companyNumber.length < 6) { setChCompany(null); setChError(''); setDuplicates([]); setDupChecked(false); return; }
    chTimer.current = setTimeout(() => lookupCH(companyNumber), 600);
    return () => { if (chTimer.current) clearTimeout(chTimer.current); };
  }, [companyNumber, needsCH, lookupCH]);

  // Debounced CH name search
  useEffect(() => {
    if (!needsCH) return;
    if (chSearchTimer.current) clearTimeout(chSearchTimer.current);
    if (chSearchQuery.length < 2) { setChSearchResults([]); return; }
    setChSearchLoading(true);
    chSearchTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/companies-house/search?q=${encodeURIComponent(chSearchQuery)}`);
        if (res.ok) {
          const data = await res.json() as { items: Array<{ companyNumber: string; name: string; status: string; address: string }> };
          setChSearchResults(data.items || []);
        } else if (res.status !== 401) showNotice('Companies House search is not answering. Try again, or type the company number.');
      } catch { showNotice('Companies House search is not answering. Try again, or type the company number.'); }
      setChSearchLoading(false);
    }, 400);
    return () => { if (chSearchTimer.current) clearTimeout(chSearchTimer.current); };
  }, [chSearchQuery, needsCH]);

  // When client type changes to a non-CH type, clear CH state and remove company-only services
  useEffect(() => {
    if (NON_CH_TYPES.has(clientType)) {
      setChCompany(null);
      setChError('');
      setDuplicates([]);
      setDupChecked(false);
      // Remove any selected company-only services
      setSelected((prev) => prev.filter((id) => {
        const vis = SERVICE_VISIBILITY[id];
        return !vis || vis.has(clientType);
      }));
    }
  }, [clientType]);

  // ── Resume a saved draft on mount ──────────────────────────────────────────
  useEffect(() => {
    const t = searchParams.get('draft');
    const e = searchParams.get('edit');
    if (!t && !e) { hydrated.current = true; return; }
    (async () => {
      /* Edit mode reads the engagement itself. The wizard draft blob does not
         survive sending, so the state is rebuilt from the engagement; the
         endpoint returns the same shape, so the hydration below is shared. */
      let d: Awaited<ReturnType<typeof loadWizardDraft>> = null;
      if (e) {
        const res = await fetch(`/api/onboarding/links/${e}/edit`);
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          setEditError(j.error || 'This engagement cannot be edited.');
          hydrated.current = true;
          return;
        }
        d = (await res.json()) as Awaited<ReturnType<typeof loadWizardDraft>>;
      } else {
        d = await loadWizardDraft(t!);
        // Already sent (Back button, old link): show the client, not the form.
        if (d && d.status !== 'draft') { router.replace(`/staff/clients/${d.token}`); return; }
      }
      if (d) {
        if (d.firmSlug) setFirmSlug(d.firmSlug);
        setCompanyNumber(d.companyNumber || '');
        setDirectorEmail(d.directorEmail || '');
        const svc = d.services || [];
        setSelected(svc.filter((s) => !s.oneoff).map((s) => s.id));
        setSelectedOneoff(
          d.selectedOneoff?.length ? d.selectedOneoff : svc.filter((s) => s.oneoff).map((s) => s.id),
        );
        if (d.prices && Object.keys(d.prices).length) setPrices((prev) => ({ ...prev, ...d.prices }));
        if (d.customFees?.length) setCustomFees(d.customFees as CustomFee[]);
        if (d.scopeRows?.length) setScopeRows(d.scopeRows);
        if (d.frequencies) setFrequencies(d.frequencies as Record<string, Frequency>);
        if (d.chFees) setChFees(d.chFees as Record<string, number>);
        if (d.paymentMethod) setPaymentMethod(d.paymentMethod as PaymentMethod);
        if (d.includeInLetter) setIncludeInLetter(d.includeInLetter as Record<string, boolean>);
        if (d.includeAnnexA !== undefined) setIncludeAnnexA(d.includeAnnexA as boolean);
        if (d.include648 !== undefined) setInclude648(d.include648 as boolean);
        if (d.specialTerms !== undefined) setSpecialTerms((d.specialTerms as string) ?? '');
        if (d.workDescription !== undefined) setWorkDescription((d.workDescription as string) ?? '');
        if (d.adviceMode !== undefined) setAdviceMode(d.adviceMode === true);
        if (d.adviceSummary !== undefined) setAdviceSummary((d.adviceSummary as string) ?? '');
        if (d.taxes648 !== undefined) {
          setTaxes648({ ...EMPTY_648_TAXES, ...(d.taxes648 as Partial<Form648Taxes>) });
          // A saved tick set is a deliberate choice; do not re-seed over it.
          setTaxes648Touched(true);
        }
        if (d.includeClearance !== undefined) setIncludeClearance(d.includeClearance as boolean);
        if (d.clearanceMode) { const m = d.clearanceMode as 'client'|'firm'|'none'; setClearanceMode(m); setIncludeClearance(m === 'client'); }
        if (d.prevFirmName) setPrefillPrevFirm(d.prevFirmName as string);
        if (d.prevFirmEmail) setPrefillPrevEmail(d.prevFirmEmail as string);
        if (d.clearanceSentAt) { setClearanceSentAt(d.clearanceSentAt as string); setIncludeClearance(false); setClearanceMode('firm'); }
        if (d.includeDdClause !== undefined) setIncludeDdClause(d.includeDdClause as boolean);
        if (typeof d.ddClauseNote === 'string') setDdClauseNote(d.ddClauseNote);
        if (isIdDocsMode(d.idDocsMode)) setIdDocsMode(d.idDocsMode);
        if (d.softwareItems?.length) setSoftwareItems(d.softwareItems as SoftwareItem[]);
        if (d.clientType) setClientType(d.clientType as string);
        if (d.clientName) setClientName(d.clientName);
        if (d.businessAddress) setBusinessAddress(d.businessAddress);
        if (d.oneoffScopes) setOneoffScopes(d.oneoffScopes as Record<string, string>);
        if (d.utr) setUtr(d.utr);
        setDraftToken(d.token);
        if (d.savedAt) setSavedAt(new Date(d.savedAt));
      }
      hydrated.current = true;
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Debounced autosave whenever the wizard state changes ────────────────────
  useEffect(() => {
    if (!hydrated.current) return;
    /* No draft autosave when re-pricing a sent engagement: the draft blob
       would be written into a live engagement letterMeta, and the changes are
       saved deliberately instead, so a half-typed fee never reaches a client
       who is holding the link right now. */
    if (editMode) return;
    const hasContent = selected.length || selectedOneoff.length || customFees.length || companyNumber || directorEmail;
    if (!hasContent) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const selectedServices = [
        ...selected.map((id) => ({ id, name: SERVICES.find((s) => s.id === id)?.name || id, price: prices[id] || 0, oneoff: false })),
        ...selectedOneoff.map((id) => ({ id, name: ALL_ONEOFF.find((s) => s.id === id)?.name || id, price: prices[id] || 0, oneoff: true })),
      ];
      const token = await saveWizardDraft({
        token: draftToken,
        firmSlug,
        step: 'services',
        companyNumber,
        companyName: chCompany?.name || clientName || undefined,
        directorEmail,
        services: selectedServices,
        prices,
        selectedOneoff,
        customFees: customFees.filter((c) => c.description.trim() || c.title?.trim() || c.price),
        scopeRows,
        frequencies,
        paymentMethod,
        includeInLetter,
        includeAnnexA,
        include648,
        taxes648: taxes648Touched ? taxes648 : undefined,
        specialTerms,
        workDescription,
        adviceMode,
        adviceSummary,
        includeClearance,
        clearanceMode,
        prevFirmName: prefillPrevFirm,
        prevFirmEmail: prefillPrevEmail,
        includeDdClause,
        ddClauseNote,
        idDocsMode,
        softwareItems,
        clientType,
        clientName,
        businessAddress,
        oneoffScopes,
        utr,
      });
      if (token) {
        setSavedAt(new Date());
        if (token !== draftToken) {
          setDraftToken(token);
          const sp = new URLSearchParams(Array.from(searchParams.entries()));
          sp.set('draft', token);
          sp.set('firm', firmSlug);
          router.replace(`/onboarding/services?${sp.toString()}`);
        }
      }
    }, 1200);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, selectedOneoff, prices, customFees, scopeRows, companyNumber, directorEmail, firmSlug, draftToken, frequencies, paymentMethod, includeInLetter, includeAnnexA, includeClearance, includeDdClause, ddClauseNote, softwareItems, clientType, clientName, businessAddress, oneoffScopes, utr, include648, taxes648, specialTerms, workDescription, adviceMode, adviceSummary, clearanceMode, prefillPrevFirm, prefillPrevEmail, idDocsMode]);

  /* Clearance has to attach to a saved record. The wizard autosaves a draft,
     but on a debounce — so a user who fills the company in and immediately asks
     for clearance can get here before the first save has landed. Force one and
     return its token rather than failing on a race the user cannot see. */
  const ensureDraft = useCallback(async (): Promise<string | null> => {
    if (draftToken) return draftToken;
    const token = await saveWizardDraft({
      token: null,
      firmSlug,
      step: 'services',
      companyNumber,
      companyName: chCompany?.name || clientName || undefined,
      directorEmail,
      services: [],
      prices,
      clientType,
      clientName,
      businessAddress,
      utr,
    });
    if (token) {
      setDraftToken(token);
      const sp = new URLSearchParams(Array.from(searchParams.entries()));
      sp.set('draft', token);
      sp.set('firm', firmSlug);
      router.replace(`/onboarding/services?${sp.toString()}`);
    }
    return token ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftToken, firmSlug, companyNumber, chCompany, clientName, directorEmail, clientType, businessAddress, utr]);

  const updateScope = (i: number, field: keyof ScopeRow, value: string) =>
    setScopeRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)));

  const toggleService = (id: string) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((s) => s !== id);
      // Selecting a service that carries a Companies House fee brings that fee
      // with it. Staff can still set it to zero — but they now have to MEAN it,
      // rather than lose it by not noticing the box.
      const statutory = CH_RECHARGE_FEE[id];
      if (statutory !== undefined) {
        setChFees((f) => (f[id] === undefined ? { ...f, [id]: statutory } : f));
      }
      return [...prev, id];
    });
  };

  const toggleOneoff = (id: string) => {
    setSelectedOneoff((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
    );
  };

  const updatePrice = (id: string, value: string) => {
    const num = parseInt(value) || 0;
    setPrices((prev) => ({ ...prev, [id]: Math.max(0, num) }));
  };

  // Filter services by client type
  const visibleServices = SERVICES.filter((s) => {
    const vis = SERVICE_VISIBILITY[s.id];
    return !vis || vis.has(clientType);
  });

  const toMonthly = (price: number, freq: Frequency | undefined): number => {
    if (freq === 'annually') return price / 12;
    if (freq === 'quarterly') return price / 3;
    return price;
  };
  const toAnnual = (price: number, freq: Frequency | undefined): number => {
    if (freq === 'annually') return price;
    if (freq === 'quarterly') return price * 4;
    return price * 12;
  };

  // Software Subscription is priced by summing its dynamic item boxes; when any
  // item has a price, that sum is the service fee (overrides the single input).
  const softwareTotal = softwareItems.reduce((s, x) => s + (x.price || 0), 0);
  const effPrice = (id: string) => id === 'software_subscription' && softwareTotal > 0 ? softwareTotal : (prices[id] || 0);
  const totalMonthly = selected.reduce((sum, id) => sum + toMonthly(effPrice(id), frequencies[id]), 0);
  const totalAnnual = selected.reduce((sum, id) => sum + toAnnual(effPrice(id), frequencies[id]), 0);
  const total = totalMonthly;
  const customTotal = customFees.reduce((sum, c) => {
    if (c.frequency === 'one-off') return sum + (c.price || 0);
    return sum + toMonthly(c.price || 0, c.frequency as Frequency | undefined);
  }, 0);
  const oneoffTotal = selectedOneoff.reduce((sum, id) => sum + (prices[id] || 0), 0)
    + customFees.filter((c) => c.frequency === 'one-off').reduce((s, c) => s + (c.price || 0), 0);

  // Recurring additional (custom) service lines — their monthly/annual equivalents
  // must roll into the package total, not just show as a separate figure.
  const recurringCustom = customFees.filter((c) => c.frequency && c.frequency !== 'one-off');
  const customMonthly = recurringCustom.reduce((s, c) => s + toMonthly(c.price || 0, c.frequency as Frequency), 0);
  const customAnnual = recurringCustom.reduce((s, c) => s + toAnnual(c.price || 0, c.frequency as Frequency), 0);
  // Companies House disbursements (no VAT) — added to the ANNUAL package total.
  const chAnnual = selected.reduce((s, id) => s + (chFees[id] || 0), 0);
  // Full package figures shown on the quote (recurring services + recurring
  // additional lines; annual also includes the non-VAT CH disbursements).
  const packageMonthly = totalMonthly + customMonthly;
  const packageAnnual = totalAnnual + customAnnual + chAnnual;

  /* An advice letter has no recurring services: it needs a priced line (a
     one-off service or an additional fee) and the instruction instead. */
  const hasAdviceFee = selectedOneoff.length > 0 || customFees.some((c) => c.description.trim() && Number(c.price) > 0) || selected.length > 0;
  const canContinue = (adviceMode ? hasAdviceFee && adviceSummary.trim().length > 0 : selected.length > 0)
    && directorEmail && clientName.trim() && (needsCH ? companyNumber : true);

  const handleContinue = async () => {
    if (!canContinue) return;
    setLoading(true);
    const monthlyServices = selected.map((id) => ({
      id,
      name: SERVICES.find((s) => s.id === id)?.name || id,
      price: effPrice(id),
      frequency: frequencies[id] || 'monthly',
      oneoff: false,
      chFee: chFees[id] || 0,
    }));
    const oneoffServices = selectedOneoff.map((id) => ({
      id,
      name: ALL_ONEOFF.find((s) => s.id === id)?.name || id,
      price: prices[id] || 0,
      oneoff: true,
    }));
    const selectedServices = [...monthlyServices, ...oneoffServices];
    // Only pass scope rows that were actually changed from the defaults
    const scopeChangedForSave = JSON.stringify(scopeRows) !== JSON.stringify(DEFAULT_SCOPE_ROWS);
    const scopeChanged = scopeChangedForSave;
    const cleanCustomFees = customFees.filter((c) => c.description.trim());

    /* EDIT MODE: save back to the engagement the client already holds.
       No new link, no new token, nothing re-emailed — the stored letter is
       rebuilt so the client opens the corrected fees on the same URL. The
       server re-checks that the client has still committed to nothing, so a
       Direct Debit set up while this page was open cannot be overtaken. */
    if (editMode && editToken) {
      setSavingEdit(true);
      setEditError(null);
      try {
        const res = await fetch(`/api/onboarding/links/${editToken}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            services: selectedServices,
            customFees: cleanCustomFees,
            scopeRows: scopeChangedForSave ? scopeRows : undefined,
            softwareItems,
            paymentMethod,
            includeClearance,
            clearanceMode,
            specialTerms,
            workDescription,
            adviceSummary,
          }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) {
          setEditError(j.error || 'Could not save the changes.');
          return;
        }
        router.push(`/staff/clients/${editToken}?updated=1`);
      } finally {
        setSavingEdit(false);
      }
      return;
    }



    const token = await saveWizardDraft({
      token: draftToken,
      firmSlug,
      step: 'company',
      companyNumber,
      directorEmail,
      services: selectedServices,
      prices,
      selectedOneoff,
      customFees: cleanCustomFees,
      scopeRows,
      frequencies,
      chFees,
      paymentMethod,
      includeInLetter,
      includeAnnexA,
      include648,
      taxes648: taxes648Touched ? taxes648 : undefined,
      specialTerms,
      workDescription,
      adviceMode,
      adviceSummary,
      includeClearance,
      clearanceMode,
      prevFirmName: prefillPrevFirm,
      prevFirmEmail: prefillPrevEmail,
      includeDdClause,
      ddClauseNote,
      idDocsMode,
      softwareItems,
      clientType,
      clientName,
      businessAddress,
      oneoffScopes,
      utr,
    });
    const dt = token || draftToken;

    const q = new URLSearchParams();
    q.set('firm', firmSlug);
    q.set('services', selected.join(','));
    q.set('prices', JSON.stringify(prices));
    q.set('serviceDetails', JSON.stringify(selectedServices));
    q.set('companyNumber', companyNumber);
    q.set('directorEmail', directorEmail);
    q.set('customFees', JSON.stringify(cleanCustomFees));
    if (scopeChanged) q.set('scopeRows', JSON.stringify(scopeRows));
    q.set('paymentMethod', paymentMethod);
    q.set('includeAnnexA', includeAnnexA ? '1' : '0');
    if (specialTerms.trim()) q.set('specialTerms', specialTerms.trim());
    if (workDescription.trim()) q.set('workDescription', workDescription.trim());
    if (adviceMode) q.set('adviceMode', '1');
    if (adviceMode && adviceSummary.trim()) q.set('adviceSummary', adviceSummary.trim());
    /* Always sent explicitly, never left to a default on the far side: a
       missing flag has to keep meaning "no 64-8" so existing engagements are
       untouched, which only works if new ones always say what they want. */
    const want648 = firmCan648 && include648;
    q.set('include648', want648 ? '1' : '0');
    if (want648) q.set('taxes648', JSON.stringify(taxes648));
    q.set('includeClearance', includeClearance ? '1' : '0');
    if (prefillPrevFirm.trim()) q.set('prevFirmName', prefillPrevFirm.trim());
    if (prefillPrevEmail.trim()) q.set('prevFirmEmail', prefillPrevEmail.trim());
    q.set('includeDdClause', includeDdClause ? '1' : '0');
    if (includeDdClause && ddClauseNote.trim()) q.set('ddClauseNote', ddClauseNote.trim());
    q.set('idDocsMode', idDocsMode);
    q.set('frequencies', JSON.stringify(frequencies));
    q.set('softwareItems', JSON.stringify(softwareItems));
    q.set('includeInLetter', JSON.stringify(includeInLetter));
    q.set('clientType', clientType);
    q.set('clientName', clientName);
    q.set('businessAddress', businessAddress);
    if (utr.trim()) q.set('utr', utr.trim());
    if (Object.keys(oneoffScopes).length) q.set('oneoffScopes', JSON.stringify(oneoffScopes));
    if (dt) q.set('draft', dt);
    router.push(`/onboarding/company?${q.toString()}`);
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-12">
      <OnboardingHeader />

      {/* Re-pricing a live engagement is not the same as building a new one,
          and the page otherwise looks identical — so it says so. */}
      {editMode && (
        <div className="max-w-6xl mx-auto px-4 pt-4">
          <div
            className={`rounded-xl border px-4 py-3 text-sm ${
              editError ? 'bg-red-50 border-red-300 text-red-800' : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            {editError ? (
              <><strong>This engagement cannot be edited.</strong> {editError}</>
            ) : (
              <>
                <strong>Editing a contract that has already been sent.</strong> Saving rewrites the fees the client
                sees on their existing link — same link, nothing re-emailed. If they have already read it, tell them
                what changed.
              </>
            )}
          </div>
        </div>
      )}
      <div className="w-full max-w-3xl">
        {/* Progress indicator */}
        <div className="mb-8">
          <div className="flex items-center justify-between gap-2 text-sm text-gray-600">
            <div className="flex items-center gap-2">
              <span className="text-purple-600 font-semibold">Step 2</span>
              <span>Services & Company</span>
            </div>
            {savedAt && (
              <span className="flex items-center gap-1 text-xs text-green-600 font-medium" aria-live="polite">
                <Check size={13} aria-hidden="true" />
                Progress saved {savedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>
          <div className="mt-2 h-1 bg-gray-200 rounded-full">
            <div className="h-full bg-gradient-to-r from-purple-500 to-indigo-500 rounded-full w-1/3" />
          </div>
        </div>

        {/* Header */}
        <div className="mb-12">
          <h1 className="text-3xl md:text-4xl font-bold text-gray-900 mb-2">
            Services & Company Details
          </h1>
          <p className="text-gray-600">
            Select services and enter your company number. You can adjust pricing per service.
          </p>
        </div>

        {/* Client type + Payment method + Annex A toggles — MOVED BEFORE company details */}
        <div className="gns-reveal mb-8 p-5 bg-white border border-gray-200 rounded-xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-gray-700">Client Type</p>
              <p className="text-xs text-gray-500">Determines required fields and available services</p>
            </div>
            <select
              value={clientType}
              onChange={(e) => setClientType(e.target.value)}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
            >
              <option value="limited">Limited Company</option>
              <option value="sole_trader">Sole Trader (self-employed)</option>
              <option value="btl">Buy-to-Let landlord</option>
              <option value="partnership">Partnership</option>
              <option value="llp">LLP</option>
              <option value="individual">Individual (salaried, pension or other income)</option>
            </select>
          </div>
          {/* Ongoing services or a single piece of advice for a fixed fee. */}
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-gray-700">One-off advice letter</p>
              <p className="text-xs text-gray-500">
                A single piece of work for a fixed fee, e.g. a VAT position review. The letter shows one fee table,
                the work as Schedule A and no monthly fees. Payment is by invoice; Annex A is left out.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer flex-shrink-0 mt-1">
              <input
                type="checkbox"
                checked={adviceMode}
                onChange={(e) => {
                  const on = e.target.checked;
                  setAdviceMode(on);
                  if (on) { setPaymentMethod('manual'); setIncludeAnnexA(false); }
                }}
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-purple-400 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-purple-600" />
            </label>
          </div>
          {adviceMode && (
            <div className="rounded-lg bg-purple-50 border border-purple-100 p-3 space-y-2">
              <label className="block text-xs font-semibold text-gray-700">
                The instruction: &ldquo;We are pleased to accept your instruction to &hellip;&rdquo;
              </label>
              <input
                type="text"
                value={adviceSummary}
                onChange={(e) => setAdviceSummary(e.target.value)}
                placeholder="review the VAT position of your income streams"
                className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
              />
              <p className="text-xs text-gray-600">
                Then add the fee under <strong>Additional fees</strong> (one-off), or tick a one-off service, and write
                the work in <strong>Description of the work</strong>: it prints as Schedule A. Its first fee line
                names the schedule.
              </p>
            </div>
          )}
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-gray-700">Payment Method</p>
              <p className="text-xs text-gray-500">How the client pays their monthly fees</p>
            </div>
            <div className="flex items-center gap-2 bg-gray-100 rounded-lg p-1">
              <button type="button" onClick={() => setPaymentMethod('dd')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${paymentMethod === 'dd' ? 'bg-purple-600 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-200'}`}>
                Direct Debit
              </button>
              <button type="button" onClick={() => setPaymentMethod('manual')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${paymentMethod === 'manual' ? 'bg-purple-600 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-200'}`}>
                Manual Invoice
              </button>
            </div>
          </div>
          {/* Direct Debit terms in the contract — OPT-IN, sitting directly under
              Payment Method so the decision is made in the same breath as choosing
              DD. Default OFF: the DD arrangement is normally handled outside the
              engagement letter, so it is NOT part of the scope unless asked for. */}
          {paymentMethod === 'dd' && (
            <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  {/* The clause itself is no longer optional. Direct Debit is
                      compulsory for these clients — they cannot sign until a
                      mandate is confirmed — so a contract that never mentions
                      it was silent about the one payment method it enforces.
                      It is now always in the letter, and this toggle adds a
                      note of your own beneath it. */}
                  <p className="text-sm font-semibold text-gray-700">Add your own note to the Direct Debit clause</p>
                  <p className="text-xs text-gray-500">
                    The Direct Debit clause is always included for Direct Debit clients. Turn this on to
                    add a line of your own beneath it (e.g. the collection date).
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer flex-shrink-0">
                  <input type="checkbox" checked={includeDdClause}
                    onChange={(e) => setIncludeDdClause(e.target.checked)} className="sr-only peer" />
                  <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-purple-400 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-purple-600" />
                </label>
              </div>
              {includeDdClause && (
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    Note to appear in the agreement (optional)
                  </label>
                  <textarea
                    value={ddClauseNote}
                    onChange={(e) => setDdClauseNote(e.target.value)}
                    rows={2}
                    placeholder="e.g. Fees are collected on the 1st of each month by Direct Debit."
                    className="w-full px-3 py-2 border border-purple-300 rounded text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                  <p className="text-[11px] text-gray-400 mt-1">
                    Printed in the Direct Debit section of the engagement letter.
                  </p>
                </div>
              )}
            </div>
          )}
          {/* Set on the client's page once the letter has gone out. */}
          {!editMode && (
            <div>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-sm font-semibold text-gray-700">ID Documents</p>
                <StatusPicker value={idDocsMode} options={ID_DOCS_OPTIONS} onPick={setIdDocsMode} compact={false} ariaLabel="ID documents" />
              </div>
              <p className="text-xs text-gray-500 mt-1">{ID_DOCS_OPTIONS.find((o) => o.value === idDocsMode)?.hint}</p>
            </div>
          )}
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-gray-700">Include Annex A (Schedule of Service Charges)</p>
              <p className="text-xs text-gray-500">Append the full SSC pricing schedule to the engagement letter</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" checked={includeAnnexA} onChange={(e) => setIncludeAnnexA(e.target.checked)} className="sr-only peer" />
              <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-purple-400 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-purple-600" />
            </label>
          </div>

          {/* A plain description of the work, for a client whose work does not
              fit the standard list (property owners, arrangements settled by
              email). Prints with the scope of services; it does not override
              the letter, unlike the specific terms below. */}
          <div className="pt-4 mt-4 border-t border-purple-100">
            <p className="text-sm font-semibold text-gray-700">Description of the work</p>
            <p className="text-xs text-gray-500 mb-2">
              What was discussed with the client, in your own words, when their work does not fit the standard
              services. Prints under &ldquo;Scope of services&rdquo; as &ldquo;Description of the work&rdquo;. It does not override
              anything else in the letter. Leave blank if there is nothing.
            </p>
            <textarea
              value={workDescription}
              onChange={(e) => setWorkDescription(e.target.value)}
              rows={4}
              placeholder={'e.g. Rental income and expenses for the two let properties, and the self-assessment return each year, as discussed in our emails of 12 November.\n\nLeave a blank line between points to start a new paragraph.'}
              className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
            />
            {workDescription.trim().length > 0 && (
              <p className="mt-1 text-xs text-gray-500">
                This will appear in the contract and can still be changed later, up until the client signs.
              </p>
            )}
          </div>

          {/* Anything this client negotiated. Kept here beside the other
              per-client choices rather than in /staff/templates, which would
              change the wording for every client of the firm. */}
          <div className="pt-4 mt-4 border-t border-purple-100">
            <p className="text-sm font-semibold text-gray-700">Specific terms agreed with this client</p>
            <p className="text-xs text-gray-500 mb-2">
              Anything agreed that the standard letter does not cover. Prints as its own clause just above the
              signature, and takes precedence over anything else in the letter. Leave blank if there is nothing.
            </p>
            <textarea
              value={specialTerms}
              onChange={(e) => setSpecialTerms(e.target.value)}
              rows={4}
              placeholder={'e.g. The first quarter’s bookkeeping fee is waived.\n\nLeave a blank line between points to start a new paragraph.'}
              className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
            />
            {specialTerms.trim().length > 0 && (
              <p className="mt-1 text-xs text-gray-500">
                This will appear in the contract and can still be changed later, up until the client signs.
              </p>
            )}
          </div>

          {/* HMRC form 64-8. Appended to the contract and covered by the same
              signature, so the client signs once. Hidden entirely for a firm
              whose agent codes we do not hold — offering it there would produce
              an authorisation that authorises nothing. */}
          {firmCan648 ? (
            <div className="pt-4 mt-4 border-t border-purple-100">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-gray-700">Include HMRC form 64-8 (agent authorisation)</p>
                  <p className="text-xs text-gray-500">Appended to the contract and covered by the client&rsquo;s signature</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" checked={include648} onChange={(e) => setInclude648(e.target.checked)} className="sr-only peer" />
                  <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-purple-400 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-purple-600" />
                </label>
              </div>

              {include648 && (
                <div className="mt-3">
                  <p className="text-xs text-gray-600 mb-2">
                    Taxes we will be authorised to act on. Seeded from the services above — adjust before sending.
                    The client can also untick any of these before they sign.
                  </p>
                  <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5">
                    {FORM_648_TAX_LABELS.map((t) => (
                      <label key={t.key} className="flex items-start gap-2 text-sm text-gray-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={taxes648[t.key]}
                          onChange={(e) => {
                            setTaxes648Touched(true);
                            setTaxes648((prev) => ({ ...prev, [t.key]: e.target.checked }));
                          }}
                          className="mt-0.5 h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-400"
                        />
                        <span>
                          {t.label}
                          {t.hint ? <span className="block text-[11px] text-gray-400">{t.hint}</span> : null}
                        </span>
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setPreview648Busy(true);
                      try {
                        const res = await fetch('/api/forms/648/preview', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            firmSlug,
                            clientName: clientName || chCompany?.name || '',
                            companyName: chCompany?.name || clientName || '',
                            companyNumber,
                            address: businessAddress || chCompany?.address || '',
                            utr,
                            taxes: taxes648,
                          }),
                        });
                        if (!res.ok) {
                          const e = await res.json().catch(() => ({}));
                          showNotice(e.error || 'The preview could not be built.');
                          return;
                        }
                        /* Opened as a blob rather than a link because the
                           preview is a POST of the current, unsaved form
                           state — there is no URL that represents it. */
                        const url = URL.createObjectURL(await res.blob());
                        window.open(url, '_blank');
                        setTimeout(() => URL.revokeObjectURL(url), 60_000);
                      } finally {
                        setPreview648Busy(false);
                      }
                    }}
                    disabled={preview648Busy}
                    className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-purple-700 border border-purple-300 rounded-lg px-3 py-1.5 hover:bg-purple-50 disabled:opacity-60"
                  >
                    {preview648Busy ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}
                    Preview the 64-8 as the client will see it
                  </button>

                  {!FORM_648_TAX_LABELS.some((t) => taxes648[t.key]) && (
                    <p className="mt-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
                      Nothing ticked — the 64-8 would authorise nothing. Tick at least one tax, or turn the form off.
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="pt-4 mt-4 border-t border-purple-100">
              <p className="text-sm font-semibold text-gray-400">HMRC form 64-8 — not available for this firm</p>
              <p className="text-xs text-gray-400">This firm&rsquo;s HMRC agent codes have not been set up, so a 64-8 cannot be issued from here.</p>
            </div>
          )}

          {/* Professional clearance. Off = the whole chain is skipped, so staff
              can see exactly what they are turning off before they do it.
              Locked off entirely once clearance has already gone out for this
              client — otherwise signing would send the same outgoing accountant
              a second request. */}
          <div className={`pt-4 mt-4 border-t border-purple-100 ${clearanceSentAt ? 'opacity-70' : ''}`}>
            <p className="text-sm font-semibold text-gray-700">Professional Clearance</p>
            <p className="text-xs text-gray-500 mb-3">How the handover is requested from the outgoing accountant</p>

            {clearanceSentAt ? (
              <p className="text-xs text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                <strong>Already sent</strong> on {new Date(clearanceSentAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.
                Locked, so the outgoing accountant is not sent a second request when this client signs.
                The client&apos;s signed authority letter goes to them when the client signs online.
              </p>
            ) : (
              <div className="space-y-2">
                {([
                  {
                    v: 'client' as const,
                    t: 'Ask the client in the engagement letter',
                    d: 'They give their previous accountant at signing, and we email that firm once they sign — with their signed authority attached.',
                  },
                  {
                    v: 'firm' as const,
                    t: 'We send it ourselves',
                    d: 'You send clearance from here, now. The client is not asked, and the letter carries no clearance section. Their signed authority follows when they sign online.',
                  },
                  {
                    v: 'none' as const,
                    t: 'Not required',
                    d: 'No clearance at all — new business, or you are arranging the handover outside this system.',
                  },
                ]).map((o) => (
                  <label key={o.v}
                    className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors ${
                      clearanceMode === o.v ? 'border-purple-400 bg-purple-50' : 'border-gray-200 bg-white hover:border-gray-300'
                    }`}>
                    <input type="radio" name="clearanceMode" checked={clearanceMode === o.v}
                      onChange={() => { setClearanceMode(o.v); setIncludeClearance(o.v === 'client'); }}
                      className="w-4 h-4 text-purple-600 mt-0.5 flex-shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-gray-800">{o.t}</span>
                      <span className="block text-xs text-gray-500 mt-0.5">{o.d}</span>
                    </span>
                  </label>
                ))}

                {/* Asked in the letter, but we may already know the firm — then
                    the client only confirms it rather than digging it out. */}
                {clearanceMode === 'client' && (
                  <div className="rounded-lg border border-gray-200 bg-white p-3">
                    <p className="text-xs font-semibold text-gray-700">Already know their previous accountant? <span className="font-normal text-gray-500">(optional)</span></p>
                    <p className="text-[11px] text-gray-500 mb-2">
                      Fill these in and the client just checks them instead of typing them. Leave blank to ask them.
                    </p>
                    <div className="grid sm:grid-cols-2 gap-2">
                      <input value={prefillPrevFirm} onChange={(e) => setPrefillPrevFirm(e.target.value)}
                        placeholder="Previous accountant firm"
                        className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500" />
                      <input value={prefillPrevEmail} onChange={(e) => setPrefillPrevEmail(e.target.value)} type="email"
                        placeholder="Their email"
                        className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500" />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Company / Client Details */}
        <div className="mb-10 p-6 bg-purple-50 border border-purple-200 rounded-xl space-y-4">
          {needsCH && (<>
            {/* CH name search */}
            <div className="relative">
              <label className="block text-sm font-semibold text-gray-700 mb-2">
                Search Companies House by Name
              </label>
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder="Type a company name to search..."
                  value={chSearchQuery}
                  onChange={(e) => { setChSearchQuery(e.target.value); setChSearchOpen(true); }}
                  onFocus={() => chSearchResults.length > 0 && setChSearchOpen(true)}
                  className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white"
                />
                {chSearchLoading && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    <Loader2 size={16} className="animate-spin text-purple-500" />
                  </div>
                )}
              </div>
              {chSearchOpen && chSearchResults.length > 0 && (
                <div className="absolute z-20 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-60 overflow-y-auto">
                  {chSearchResults.map((r) => (
                    <button
                      key={r.companyNumber}
                      type="button"
                      onClick={() => {
                        setCompanyNumber(r.companyNumber);
                        setClientName(r.name);
                        setChSearchQuery(r.name);
                        setChSearchOpen(false);
                        lookupCH(r.companyNumber);
                      }}
                      className="w-full text-left px-4 py-3 hover:bg-purple-50 border-b border-gray-100 last:border-0"
                    >
                      <p className="text-sm font-medium text-gray-900">{r.name}</p>
                      <p className="text-xs text-gray-500">{r.companyNumber} · {r.status}{r.address ? ` · ${r.address}` : ''}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative flex items-center gap-3">
              <div className="flex-1 h-px bg-gray-300" />
              <span className="text-xs text-gray-400 font-medium">or enter company number directly</span>
              <div className="flex-1 h-px bg-gray-300" />
            </div>

            {/* CH number input */}
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">
                Company Registration Number *
              </label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="e.g., 12345678"
                  value={companyNumber}
                  onChange={(e) => setCompanyNumber(e.target.value.toUpperCase())}
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white pr-10"
                  maxLength={10}
                />
                {chLoading && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    <Loader2 size={18} className="animate-spin text-purple-500" />
                  </div>
                )}
                {!chLoading && chCompany && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    <CheckCircle2 size={18} className="text-green-500" />
                  </div>
                )}
                {!chLoading && chError && companyNumber.length >= 6 && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    <AlertTriangle size={18} className="text-amber-500" />
                  </div>
                )}
              </div>
              <p className="text-xs text-gray-500 mt-1">
                We&apos;ll verify this with Companies House automatically (e.g. 08086819 or OC428532)
              </p>

              {/* CH lookup result */}
              {chCompany && (
                <div className="mt-3 p-3 bg-green-50 border border-green-200 rounded-lg">
                  <div className="flex items-start gap-2">
                    <Building2 size={16} className="text-green-600 mt-0.5 flex-shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-green-900">{chCompany.name}</p>
                      <p className="text-xs text-green-700 mt-0.5">
                        {chCompany.number} · Status: <span className="font-medium">{chCompany.status}</span>
                      </p>
                      {chCompany.address && (
                        <p className="text-xs text-green-600 mt-0.5">{chCompany.address}</p>
                      )}
                      {chCompany.officers?.length > 0 && (
                        <p className="text-xs text-green-600 mt-0.5">
                          Directors: {chCompany.officers.map((o) => o.name).join(', ')}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* CH error */}
              {chError && companyNumber.length >= 6 && (
                <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2">
                  <AlertTriangle size={14} className="text-amber-600 flex-shrink-0" />
                  <p className="text-xs text-amber-800">{chError}</p>
                </div>
              )}

              {/* Duplicate warning */}
              {duplicates.length > 0 && (
                <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-lg">
                  <div className="flex items-start gap-2">
                    <AlertTriangle size={14} className="text-red-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <p className="text-xs font-semibold text-red-900">Existing client found with this company number:</p>
                      {duplicates.map((d) => (
                        <p key={d.token} className="text-xs text-red-700 mt-1">
                          {d.companyName} — Status: <span className="font-semibold">{d.status}</span>
                          {d.sentAt ? ` · Sent ${new Date(d.sentAt).toLocaleDateString('en-GB')}` : ''}
                        </p>
                      ))}
                      <p className="text-xs text-red-600 mt-1">You can still proceed if this is intentional.</p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>)}

          {!needsCH && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg flex items-center gap-2">
              <Search size={14} className="text-blue-600 flex-shrink-0" />
              <p className="text-xs text-blue-800">
                {clientType === 'btl' ? 'Buy-to-Let individuals' : clientType === 'sole_trader' ? 'Sole traders' : clientType === 'partnership' ? 'Partnerships' : 'Individuals'} do not require a Companies House registration number.
              </p>
            </div>
          )}

          {/* Client / Business Name — always shown */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">
              {needsCH ? 'Company Name *' : clientType === 'sole_trader' ? 'Business / Trading Name *' : clientType === 'btl' ? 'Client Full Name *' : clientType === 'partnership' ? 'Partnership Name *' : 'Client Full Name *'}
            </label>
            <input
              type="text"
              placeholder={needsCH ? 'Auto-filled from Companies House' : 'e.g., John Smith or Smith Trading'}
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white"
            />
          </div>

          {/* Business Address — always shown */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">
              {needsCH ? 'Registered Office Address' : 'Business / Correspondence Address'}
            </label>
            <input
              type="text"
              placeholder={needsCH ? 'Auto-filled from Companies House' : 'Enter address'}
              value={businessAddress}
              onChange={(e) => setBusinessAddress(e.target.value)}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white"
            />
          </div>

          {/* UTR — most relevant for sole traders / individuals / partnerships / BTL */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">
              {clientType === 'partnership' ? 'Partnership UTR' : 'Unique Taxpayer Reference (UTR)'}
              {needsCH ? ' (optional)' : ''}
            </label>
            <input
              type="text"
              inputMode="numeric"
              placeholder="10-digit HMRC UTR, e.g. 1234567890"
              value={utr}
              onChange={(e) => setUtr(e.target.value.replace(/[^0-9\s]/g, ''))}
              maxLength={13}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white"
            />
            <p className="text-xs text-gray-500 mt-1">
              Shown on the engagement letter for self-assessment and non-company clients.
            </p>
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">
              {labels!.contactLabel}
            </label>
            <input
              type="email"
              placeholder="director@company.com"
              value={directorEmail}
              onChange={(e) => setDirectorEmail(e.target.value)}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white"
            />
            <p className="text-xs text-gray-500 mt-1">
              {labels!.emailHint}
            </p>
          </div>
        </div>

        {/* ═══════ CLEARANCE, FROM THE CLIENT ALREADY IN FRONT OF US ═══════
            Clearance often needs to go before the engagement letter is ready.
            Doing that from the clearance screen meant typing the company in a
            second time, having just pulled it from Companies House here. This
            uses the client on this page and the draft the wizard is already
            autosaving, so it is the same record either way — carry on with the
            letter whenever you like. */}
        {!clearanceSentAt && clearanceMode === 'firm' && (chCompany || clientName.trim()) && (
          <ClearanceNowPanel
            companyLabel={chCompany?.name || clientName.trim()}
            getToken={ensureDraft}
            onSent={(iso) => { setClearanceSentAt(iso); setIncludeClearance(false); }}
          />
        )}

        {/* Services grid — filtered by client type */}
        <div className="grid md:grid-cols-2 gap-4 mb-8">
          {visibleServices.map((service) => (
            <div
              key={service.id}
              onClick={() => toggleService(service.id)}
              className={`p-6 rounded-xl border-2 transition-all text-left group cursor-pointer ${
                selected.includes(service.id)
                  ? 'border-purple-500 bg-purple-50'
                  : 'border-gray-200 bg-white hover:border-purple-300'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1">
                  <h3 className="font-semibold text-gray-900 group-hover:text-purple-600 transition-colors">
                    {service.name}
                  </h3>
                  <p className="text-sm text-gray-500 mt-1">{service.description}</p>
                </div>

                {/* Checkbox */}
                <div
                  className={`flex-shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${
                    selected.includes(service.id)
                      ? 'bg-purple-500 border-purple-500'
                      : 'border-gray-300'
                  }`}
                >
                  {selected.includes(service.id) && (
                    <svg
                      className="w-3 h-3 text-white"
                      fill="currentColor"
                      viewBox="0 0 20 20"
                    >
                      <path
                        fillRule="evenodd"
                        d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                        clipRule="evenodd"
                      />
                    </svg>
                  )}
                </div>
              </div>

              {/* Price + frequency + scope inputs - only show if selected */}
              {selected.includes(service.id) && (
                <div className="mt-4 space-y-3" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center gap-2 flex-wrap">
                    {/* No currency glyph: every figure on this page is GBP, and a
                        floating "£" beside the box was being read as part of the
                        amount. The frequency selector beside it labels the field. */}
                    <input
                      type="number"
                      value={prices[service.id] || ''}
                      onChange={(e) => updatePrice(service.id, e.target.value)}
                      className="w-20 px-3 py-2 border border-purple-300 rounded text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-purple-500"
                      min="0"
                    />
                    <select
                      value={frequencies[service.id] || 'monthly'}
                      onChange={(e) => setFrequencies((prev) => ({ ...prev, [service.id]: e.target.value as Frequency }))}
                      className="px-2 py-2 border border-purple-300 rounded text-xs font-medium focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white"
                    >
                      <option value="monthly">Monthly</option>
                      <option value="quarterly">Quarterly</option>
                      <option value="annually">Annually</option>
                    </select>
                  </div>
                  {CH_FEE_SERVICES.has(service.id) && (() => {
                    /* Two ways to quote this, stated outright rather than left
                       to whether anyone filled in a box. The Companies House
                       fee is a disbursement: it is paid to CH on the client's
                       behalf and carries NO VAT, so it is never inside our fee
                       and never inside the 20%. */
                    const chFee = chFees[service.id] ?? 0;
                    const statutory = CH_RECHARGE_FEE[service.id] ?? 0;
                    const gnsAnnual = toAnnual(effPrice(service.id), frequencies[service.id] || 'monthly');
                    const vat = gnsAnnual * 0.2;
                    return (
                      <div className="border-t border-purple-100 pt-3 space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                          {/* Our fee — the box above sets it; repeated here so
                              the two halves of the year are side by side and
                              nobody has to remember which one carries VAT. */}
                          <div>
                            <span className="block text-[10px] font-semibold text-purple-600 uppercase tracking-wide mb-1">
                              Our fee (+ VAT)
                            </span>
                            <input
                              type="number"
                              value={prices[service.id] || ''}
                              onChange={(e) => updatePrice(service.id, e.target.value)}
                              className="w-full px-3 py-2 border border-purple-300 rounded text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-purple-500"
                              min="0" placeholder="50"
                            />
                            <span className="block text-[10px] text-gray-500 mt-1">VATable. Set 0 if not charged.</span>
                          </div>

                          {/* Companies House fee — a disbursement, so it never
                              carries VAT and is never inside our fee. */}
                          <div>
                            <span className="block text-[10px] font-semibold text-purple-600 uppercase tracking-wide mb-1">
                              Companies House fee (no VAT)
                            </span>
                            <input
                              type="number"
                              value={chFees[service.id] ?? ''}
                              onChange={(e) => setChFees((prev) => ({ ...prev, [service.id]: Math.max(0, parseInt(e.target.value) || 0) }))}
                              className="w-full px-3 py-2 border border-purple-300 rounded text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-purple-500"
                              min="0" placeholder={String(statutory)}
                            />
                            <span className="block text-[10px] text-gray-500 mt-1">Recharged at cost. Set 0 if not charged.</span>
                          </div>
                        </div>

                        {/* The whole year, spelled out, so nobody has to trust
                            that the pieces added up somewhere else. */}
                        <p className="text-[11px] text-gray-600 bg-purple-50 rounded px-3 py-2">
                          Client pays per year: our fee £{gnsAnnual.toFixed(2)} + VAT £{vat.toFixed(2)}
                          {chFee > 0 ? <> + Companies House £{chFee.toFixed(2)} (no VAT)</> : null}
                          {' = '}
                          <strong>£{(gnsAnnual + vat + chFee).toFixed(2)}</strong>
                        </p>
                      </div>
                    );
                  })()}
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={includeInLetter[service.id] !== false}
                      onChange={(e) => setIncludeInLetter((prev) => ({ ...prev, [service.id]: e.target.checked }))}
                      className="w-3.5 h-3.5 rounded text-purple-600" />
                    <span className="text-[10px] font-semibold text-gray-600 uppercase tracking-wide">Include in engagement letter</span>
                  </label>
                  {SCOPE_MAP[service.id] !== undefined && (
                    <div className="space-y-2 border-t border-purple-100 pt-3">
                      <div>
                        <label className="block text-[10px] font-semibold text-purple-600 uppercase tracking-wide mb-1">
                          Included in scope (shown on contract)
                        </label>
                        <input
                          type="text"
                          value={scopeRows[SCOPE_MAP[service.id]!]!.threshold}
                          onChange={(e) => updateScope(SCOPE_MAP[service.id]!, 'threshold', e.target.value)}
                          className="w-full px-3 py-1.5 border border-purple-200 rounded text-xs focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-purple-600 uppercase tracking-wide mb-1">
                          Fee exceeding scope
                        </label>
                        <input
                          type="text"
                          value={scopeRows[SCOPE_MAP[service.id]!]!.excess}
                          onChange={(e) => updateScope(SCOPE_MAP[service.id]!, 'excess', e.target.value)}
                          className="w-full px-3 py-1.5 border border-purple-200 rounded text-xs focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white"
                        />
                      </div>
                    </div>
                  )}
                  {service.id === 'software_subscription' && (
                    <div className="space-y-2 border-t border-purple-100 pt-3">
                      <label className="block text-[10px] font-semibold text-purple-600 uppercase tracking-wide mb-1">Software Items</label>
                      {softwareItems.map((sw, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <input type="text" value={sw.name} onChange={(e) => setSoftwareItems((prev) => prev.map((x, xi) => xi === i ? { ...x, name: e.target.value } : x))}
                            placeholder="e.g. QuickBooks" className="flex-1 px-2 py-1.5 border border-purple-200 rounded text-xs focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white" />
                          <span className="text-xs text-gray-500">£</span>
                          <input type="number" value={sw.price} onChange={(e) => setSoftwareItems((prev) => prev.map((x, xi) => xi === i ? { ...x, price: Math.max(0, parseInt(e.target.value) || 0) } : x))}
                            className="w-16 px-2 py-1.5 border border-purple-200 rounded text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-purple-500" min="0" />
                          {softwareItems.length > 1 && (
                            <button type="button" onClick={() => setSoftwareItems((prev) => prev.filter((_, xi) => xi !== i))} className="text-gray-400 hover:text-red-500"><Trash2 size={12} /></button>
                          )}
                        </div>
                      ))}
                      <button type="button" onClick={() => setSoftwareItems((prev) => [...prev, { name: '', price: 0 }])}
                        className="flex items-center gap-1 text-[10px] font-semibold text-purple-600 hover:text-purple-800"><Plus size={11} /> Add software</button>
                      <p className="text-xs text-gray-500 font-medium">Total: £{softwareItems.reduce((s, x) => s + x.price, 0)}/month</p>
                    </div>
                  )}
                </div>
              )}

              {/* Default price - show if not selected */}
              {!selected.includes(service.id) && (
                <div className="mt-3 text-sm text-gray-600">
                  <span className="font-semibold text-gray-900">£{service.basePrice}</span>
                  <span className="text-gray-500">/month</span>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* One-off / ad-hoc services (Annex A — SSC) — always-editable prices */}
        <div className="mb-8 border border-gray-200 rounded-xl overflow-hidden bg-white">
          <button
            type="button"
            onClick={() => setOneoffExpanded(!oneoffExpanded)}
            className="w-full flex items-center justify-between p-5 text-left hover:bg-gray-50 transition-colors"
          >
            <div>
              <h3 className="font-semibold text-gray-900">Additional / One-off Services</h3>
              <p className="text-sm text-gray-500 mt-0.5">
                Ad-hoc services from our Schedule of Service Charges (Annex A){selectedOneoff.length > 0 ? ` · ${selectedOneoff.length} added` : ''}
              </p>
            </div>
            {oneoffExpanded ? <ChevronUp size={20} className="text-gray-400" /> : <ChevronDown size={20} className="text-gray-400" />}
          </button>

          {oneoffExpanded && (
            <div className="px-5 pb-5 border-t border-gray-100 pt-4 space-y-6">
              {ONEOFF_GROUPS.map((grp) => (
                <div key={grp.group}>
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">{grp.group}</p>
                  <div className="space-y-2">
                    {grp.items.map((item) => {
                      const isSel = selectedOneoff.includes(item.id);
                      return (
                        <div
                          key={item.id}
                          className={`p-3 rounded-lg border transition-all ${
                            isSel ? 'border-purple-400 bg-purple-50' : 'border-gray-200 hover:border-purple-200'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => toggleOneoff(item.id)}
                              className={`flex-shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${
                                isSel ? 'bg-purple-500 border-purple-500' : 'border-gray-300'
                              }`}
                            >
                              {isSel && (
                                <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                                  <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                                </svg>
                              )}
                            </button>
                            <div className="flex-1 min-w-0 cursor-pointer" onClick={() => toggleOneoff(item.id)}>
                              <p className="text-sm font-medium text-gray-900">{item.name}</p>
                              {item.note && <p className="text-xs text-gray-500">{item.note}</p>}
                            </div>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <input
                                type="number"
                                value={prices[item.id] || ''}
                                onChange={(e) => updatePrice(item.id, e.target.value)}
                                className={`w-20 px-2 py-1.5 border rounded text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-purple-500 ${
                                  isSel ? 'border-purple-300 bg-white' : 'border-gray-200 bg-gray-50'
                                }`}
                                min="0"
                                onClick={(e) => e.stopPropagation()}
                              />
                            </div>
                          </div>
                          {isSel && (
                            <div className="mt-2 pl-8">
                              <input
                                type="text"
                                placeholder="Scope of work (e.g., single property, 2024/25 tax year)"
                                value={oneoffScopes[item.id] || ''}
                                onChange={(e) => setOneoffScopes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                                className="w-full px-3 py-1.5 border border-purple-200 rounded text-xs focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white"
                                onClick={(e) => e.stopPropagation()}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Custom / additional fee boxes */}
        <div className="mb-8 border border-gray-200 rounded-xl bg-white p-5">
          <div className="flex items-start justify-between gap-3 mb-1">
            <div>
              <h3 className="font-semibold text-gray-900">Additional Fees</h3>
              <p className="text-sm text-gray-500 mt-0.5">
                Catch-up work, bespoke services, or any additional charges — fully customisable boxes with editable titles and descriptions.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCustomFees((prev) => [...prev, { title: '', description: '', price: 0, frequency: 'one-off' }])}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 flex-shrink-0"
            >
              <Plus size={15} /> Add fee
            </button>
          </div>
          {customFees.length > 0 && (
            <div className="mt-4 space-y-3">
              {customFees.map((c, i) => (
                <div key={i} className="p-3 border border-gray-200 rounded-lg space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-gray-400 w-6 text-right flex-shrink-0">{i + 1}.</span>
                    <input
                      type="text"
                      value={c.title || ''}
                      onChange={(e) => setCustomFees((prev) => prev.map((x, xi) => xi === i ? { ...x, title: e.target.value } : x))}
                      placeholder="Fee title (e.g., Catch-up Bookkeeping)"
                      className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-purple-500"
                    />
                    <button type="button" onClick={() => setCustomFees((prev) => prev.filter((_, xi) => xi !== i))}
                      className="p-2 text-gray-400 hover:text-red-500 flex-shrink-0">
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <div className="pl-8">
                    <textarea
                      value={c.description}
                      onChange={(e) => setCustomFees((prev) => prev.map((x, xi) => xi === i ? { ...x, description: e.target.value } : x))}
                      placeholder="Description (optional) — shown on the engagement letter"
                      rows={2}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none"
                    />
                    <div className="flex items-center gap-3 mt-2">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          value={c.price || ''}
                          onChange={(e) => setCustomFees((prev) => prev.map((x, xi) => xi === i ? { ...x, price: Math.max(0, parseInt(e.target.value) || 0) } : x))}
                          className="w-24 px-2 py-1.5 border border-gray-300 rounded text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-purple-500"
                          min="0" placeholder="0"
                        />
                      </div>
                      <select value={c.frequency || 'one-off'}
                        onChange={(e) => setCustomFees((prev) => prev.map((x, xi) => xi === i ? { ...x, frequency: e.target.value as CustomFee['frequency'] } : x))}
                        className="px-2 py-1.5 border border-gray-300 rounded text-xs focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white">
                        <option value="one-off">One-off</option>
                        <option value="monthly">Monthly</option>
                        <option value="quarterly">Quarterly</option>
                        <option value="annually">Annually</option>
                      </select>
                    </div>
                  </div>
                </div>
              ))}
              <p className="text-right text-sm font-semibold text-gray-700 pt-1">Additional fees total: £{customTotal.toLocaleString('en-GB')}</p>
            </div>
          )}
        </div>

        {/* Price summary */}
        <div className="bg-gradient-to-r from-purple-50 to-indigo-50 border border-purple-200 rounded-xl p-6 mb-8">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-600">Monthly Services</p>
              <p className="text-2xl font-bold text-gray-900">
                {packageMonthly.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                <span className="text-lg text-gray-500 ml-1">/month</span>
              </p>
              <p className="text-xs text-gray-500 mt-1">
                {selected.length} service{selected.length !== 1 ? 's' : ''} · {paymentMethod === 'dd' ? 'Direct Debit' : 'Manual invoice'}{chAnnual > 0 ? ' · incl. CH fee (no VAT)' : ''}
              </p>
            </div>
            <div className="text-right">
              {/* The annual total is always shown. It used to be replaced by the
                  one-off figure whenever a one-off fee existed, so the recurring
                  annual total silently disappeared. */}
              <p className="text-xs text-gray-500 mb-2">Total per annum</p>
              <p className="text-2xl font-bold text-purple-600">
                {packageAnnual.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
              <p className="text-xs text-purple-600">+ VAT{chAnnual > 0 ? ' (excl. CH fee)' : ''}</p>
              {oneoffTotal > 0 && (
                <p className="text-xs text-gray-500 mt-2">
                  One-off / additional: {oneoffTotal.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Navigation */}
        <div className="flex items-center justify-between gap-4">
          <button
            onClick={() => router.back()}
            className="flex items-center gap-2 px-6 py-3 text-gray-700 hover:text-gray-900 font-semibold transition-colors"
          >
            <ChevronLeft size={20} />
            Back
          </button>

          <button
            onClick={handleContinue}
            disabled={!canContinue || loading || savingEdit}
            className={`flex items-center gap-2 px-8 py-3 rounded-lg font-semibold transition-all ${
              !canContinue
                ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                : 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white hover:shadow-lg hover:scale-105'
            }`}
          >
            {loading || savingEdit ? <Loader2 size={18} className="animate-spin" /> : null}
            {editMode ? 'Save changes' : 'Continue'}
            {editMode ? null : <ChevronRight size={20} />}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ServicesPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="animate-spin text-purple-600" size={32} />
      </div>
    }>
      <ServicesPageInner />
    </Suspense>
  );
}
