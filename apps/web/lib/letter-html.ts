/**
 * Canonical engagement letter engine.
 *
 * Produces the complete, print-ready GNS "Contract for Services" as a
 * standalone HTML document, reproducing the firm's Word template. This single
 * output is used everywhere the letter appears:
 *   - staff preview before sending
 *   - the client signing page (embedded in an iframe)
 *   - the archived copy saved on send (DB + Dropbox)
 *   - the signed copy (this HTML + e-signature audit certificate appended)
 */
import type { FirmConfig } from './firms';
import { whoDoesTheWork, howWeLookAfterYourData, gdprName, hasAllSchedules, identityChecks, isMinimum, rightToCancel, type Clause, type DataTerms } from './letter-clauses';
import { adviceFeeLines, adviceTotal, adviceTitle, adviceIntroHtml, advicePaymentText, adviceBasisHtml, adviceScheduleHtml, adviceAcceptanceText } from './letter-advice';
import { GNS_LOGO_DATA_URI, GNS_SIGNATURE_DATA_URI } from './brand-assets';
import { SG_SIGNATURE_DATA_URI } from './sg-signature';
import { MG_SIGNATURE_DATA_URI } from './mg-signature';

const PARTNER_SIGNATURES: Record<string, string> = {
  'Lekh Nath Ghimire': GNS_SIGNATURE_DATA_URI,
  'Subash Ghimire': SG_SIGNATURE_DATA_URI,
  'Mahesh Giri': MG_SIGNATURE_DATA_URI,
};
import { buildSchedulesHtml } from './service-schedules';
import { buildTermsOfBusinessHtml, buildPrivacyNoticeHtml } from './terms-of-business';
// Pure (no DB) — safe to import from client components. DB-backed override
// loading happens in the API routes via template-overrides.server.ts, which
// pass the resolved text in via LetterData.introOverrideHtml/closingOverrideHtml.
import { renderVars, templateDef } from './email-templates-lib';

export type LetterFrequency = 'monthly' | 'quarterly' | 'annually';
// price = the GNS fee (VATable). chFee = a Companies House disbursement paid to
// Companies House on the client's behalf — NOT subject to VAT, shown separately.
/** One product inside the software subscription line. */
export interface SoftwareItem { name: string; price: number }

export interface LetterService { id?: string; name: string; price: number; oneoff?: boolean; frequency?: LetterFrequency; chFee?: number }
export interface CustomFee { description: string; price: number; frequency?: 'one-off' | LetterFrequency }
export interface ScopeRow { service: string; threshold: string; excess: string }

export interface ChDetails {
  number?: string;
  status?: string;
  address?: string;
  incorporationDate?: string | null;
  aaDue?: string | null;
  csDue?: string | null;
  natureOfBusiness?: string | null;
  /** All active directors at Companies House. */
  directors?: string[];
  /** The one who signs — the others are on file, not on the signature block. */
  primaryDirector?: string;
}

export interface LetterData {
  firm: FirmConfig;
  companyName: string;
  companyNumber?: string;
  clientAddress?: string;
  directorName?: string;
  partnerName?: string; // acting partner — overrides firm default
  services: LetterService[];
  customFees?: CustomFee[];
  scopeRows?: ScopeRow[];
  ch?: ChDetails | null;
  dateStr: string;
  appUrl?: string; // absolute base for images; relative paths used when absent
  regBody?: string; // ACCA | ICAEW — overrides the firm default for the letter body
  paymentMethod?: string; // 'dd' (default) | 'manual' — manual invoices instead of Direct Debit
  // Direct Debit clause is OPT-IN: the arrangement is normally handled outside the
  // letter, so the clause appears only when the fee-earner asks for it.
  includeDdClause?: boolean;
  ddClauseNote?: string;
  /**
   * Terms agreed with THIS client specifically — whatever they asked for that
   * the standard letter does not say.
   *
   * Per engagement, unlike the intro/closing overrides in /staff/templates
   * which apply to every client of a firm. It prints as its own clause rather
   * than being folded into an existing paragraph, because a bespoke variation
   * that a reader has to hunt for is a variation waiting to be disputed.
   */
  specialTerms?: string;
  workDescription?: string;
  /** One-off advice engagement (lib/letter-advice.ts): fixed fee, Schedule A, no recurring-fee or tax-return sections. */
  adviceMode?: boolean;
  /** The instruction, completing "We are pleased to accept your instruction to …". */
  adviceSummary?: string;
  includeAnnexA?: boolean; // default true; when false the SSC annex is omitted
  clientType?: string; // 'limited' | 'llp' | 'sole_trader' | 'btl' | 'partnership' | 'individual'
  clientName?: string; // client / business / trading name (for non-company types)
  utr?: string; // Unique Taxpayer Reference (self-assessment / non-company clients)
  /** Data protection wording fixed when the letter was issued (lib/letter-clauses.ts). */
  dataTerms?: DataTerms;
  /** The individual packages behind the software subscription line. */
  softwareItems?: SoftwareItem[];
  /** Staff-editable text blocks (/staff/templates) — raw {variable} text as
   * saved by staff, resolved by the caller via
   * template-overrides.server.ts's loadEngagementLetterOverrides(). Falls
   * back to the code default (doc_engagement_intro / doc_engagement_closing
   * in email-templates-lib.ts) when omitted/null. */
  introOverrideHtml?: string | null;
  closingOverrideHtml?: string | null;
}

// Terminology + entity wording per client type, so the letter reads correctly
// for sole traders, partnerships, individuals etc. (not just limited companies).
export const CLIENT_TYPE_TERMS: Record<string, { entity: string; principals: string; heading: string; actFor: string }> = {
  limited:     { entity: 'company',     principals: 'The directors',  heading: 'Director',   actFor: 'your company' },
  llp:         { entity: 'LLP',         principals: 'The members',    heading: 'Member',     actFor: 'your LLP' },
  sole_trader: { entity: 'business',    principals: 'The proprietor', heading: 'Proprietor', actFor: 'your business' },
  btl:         { entity: 'rental business', principals: 'The client', heading: 'Client',     actFor: 'you' },
  partnership: { entity: 'partnership', principals: 'The partners',   heading: 'Partner',    actFor: 'your partnership' },
  individual:  { entity: 'tax affairs', principals: 'The client',     heading: 'Client',     actFor: 'you' },
};

export interface AuditData {
  signatureName: string;
  /** PNG data URL when the client drew their signature or uploaded an image of
   *  one. Rendered above the rule in place of the script-font name; the typed
   *  legal name still appears beneath it either way. Validated at the API
   *  boundary (data:image/png only) — never interpolate an untrusted string. */
  signatureImage?: string | null;
  signedAtIso: string;
  signerEmail: string;
  companyName: string;
  companyNumber?: string;
  ipAddress?: string;
  userAgent?: string;
  documentSha256?: string;
  contactPrefs?: string[];
  ddSummary?: string | null; // masked, e.g. "S Chaulagain · ******78 · 20-**-**"
  token?: string;
  // Agreement history (Adobe Sign-style audit report)
  firmName?: string;
  firmEmail?: string;
  createdAtIso?: string | null;   // when the letter was issued
  emailedAtIso?: string | null;   // when it was emailed to the client
  firstViewedAtIso?: string | null;
  firstViewIp?: string | null;
}

// Acting partners selectable when issuing a letter
export const LETTER_PARTNERS = ['Lekh Nath Ghimire', 'Subash Ghimire', 'Mahesh Giri'];

// Post-nominal DESIGNATIONS (the qualification earned), not the membership body.
// The professional bodies themselves (ACCA / ICAEW / CIOT) are represented by
// the logo badges, so the signature line carries the individual's certifications:
//   ACCA  -> FCCA (Fellow Chartered Certified Accountant)
//   ICAEW -> ACA  (Associate Chartered Accountant)
//   CIOT  -> CTA  (Chartered Tax Adviser)
const PARTNER_DESIGNATIONS: Record<string, string> = {
  'Lekh Nath Ghimire': 'FCCA, ACA, CTA, MBA',
  'Subash Ghimire': 'FCCA, MBA',
  'Mahesh Giri': 'FCCA, MA',
};

export const DEFAULT_SCOPE_ROWS: ScopeRow[] = [
  { service: 'Annual Accounts and Corporation Tax', threshold: 'Yearly Turnover ≤ £200,000', excess: 'To be agreed later' },
  { service: 'Bookkeeping and Quarterly VAT Returns Filing', threshold: 'Turnover: As Above · Volume: 300 transactions per quarter (total of Bank Statement Lines + Purchase Bills + Sales Invoices)', excess: '£0.95 per transaction' },
  { service: 'PAYE and Pension', threshold: '2 persons including directors', excess: 'One off Setup: £10+VAT per staff · Ongoing: £10+VAT per staff per pay run' },
  { service: 'CIS', threshold: 'NA', excess: '£10+VAT per subcontractor per month' },
  { service: 'Self-Assessment (Excluding: Buy-to-Let)', threshold: '2 persons including directors', excess: '£200+VAT per year for additional person · Rental Property: To be Agreed Later' },
  { service: 'Confirmation Statement Filing to Companies House', threshold: 'Once a Year', excess: '£50+VAT for each additional filing, plus any other Companies House fees applicable at the time' },
  { service: 'Management Accounts', threshold: 'Prepared at the intervals agreed', excess: 'Additional reports or analysis to be agreed separately' },
];

/** How letters before version 6 described the management accounts row. */
const OLD_MANAGEMENT_ROW: ScopeRow = { service: 'Management / Advisory Support', threshold: 'Ongoing management and advisory support as agreed', excess: 'Additional project work to be agreed separately' };

// Which scope row belongs to which purchasable service. Rows for services the
// client has NOT selected are excluded from the contract — showing coverage
// for unpurchased services would contractually include them by mistake.
const SCOPE_ROW_SERVICE: Array<string | null> = [
  'annual_accounts',
  'bookkeeping_vat',
  'paye',
  'cis',
  'self_assessment',
  'confirmation_statement',
  'management_fees',
];

/**
 * Scope rows restricted to the services actually selected. NOTE: these rows
 * are display-only coverage/threshold text for the "Scope of Services" table
 * — they are never a chargeable fee and are never added into totalMonthly /
 * totalOneoff (see buildLetterHtml). The "References and Letters" row has no
 * single purchasable service behind it (`null` above), so it only appears
 * when the client has at least one substantive monthly service selected —
 * never on an empty selection, so it can't show as a standalone/phantom line
 * with nothing else on the contract.
 */
export function scopeRowsForServices(serviceIds: string[], rows?: ScopeRow[] | null, terms?: DataTerms): ScopeRow[] {
  const last = DEFAULT_SCOPE_ROWS.length - 1, now = DEFAULT_SCOPE_ROWS[last]!, was = OLD_MANAGEMENT_ROW;
  const saved = rows?.length === DEFAULT_SCOPE_ROWS.length ? rows : null;
  // Letters already issued keep the old row; a new letter from an older draft gets the new
  // one, except for any part the staff typed themselves.
  // The PDF font has no "≤" or "≥" and dropped them, so new letters say it in words.
  const words = (s: string) => String(s ?? '').replace(/≤\s*/g, 'up to ').replace(/≥\s*/g, 'at least ');
  const source = (saved ?? DEFAULT_SCOPE_ROWS).map((r, i) => {
    if (!hasAllSchedules(terms)) return i === last && !saved ? was : r;
    if (i !== last) return { ...r, threshold: words(r.threshold), excess: words(r.excess) };
    return {
      service: r.service === was.service ? now.service : r.service,
      threshold: r.threshold === was.threshold ? now.threshold : words(r.threshold),
      excess: r.excess === was.excess ? now.excess : words(r.excess),
    };
  });
  return source.filter((_, i) => {
    const svc = SCOPE_ROW_SERVICE[i];
    if (svc === null) return serviceIds.length > 0;
    return serviceIds.includes(svc ?? '');
  });
}

const esc = (s: unknown): string =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

import { fmtGBP } from './format';
const gbp = fmtGBP;

const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : null;

/**
 * Statutory responsibilities for clients who are NOT a company or LLP (sole
 * trader, landlord, partnership, individual). Exported so the PDF prints the
 * same words; it used to print the Companies Act block for every client.
 */
export function nonCompanyDutiesHtml(clientType?: string): string {
  const recordsSubject =
    (clientType ?? '') === 'btl' ? 'rental income and allowable expenses for each let property'
    : (clientType ?? '') === 'sole_trader' ? 'business income and expenses'
    : (clientType ?? '') === 'partnership' ? 'the partnership\'s income and expenses'
    : 'income and expenses relevant to your tax return';

  const partnershipExtra = (clientType ?? '') === 'partnership'
    ? '<p>In addition to the partnership return, each partner remains personally responsible for including their share of the partnership profits on their own Self Assessment return and for paying the tax due on it.</p>'
    : '';

  return `
  <h3>Your statutory responsibilities</h3>
  <p>You are legally responsible for:</p>
  <ul>
    <li>ensuring that your Self Assessment tax return is correct and complete;</li>
    <li>filing it by the due date — normally 31 January following the end of the tax year; and</li>
    <li>paying the tax due on time.</li>
  </ul>
  <p>Failure to do so may result in automatic penalties, surcharges and interest. The taxpayer who signs the return cannot delegate this legal responsibility to anyone else, including us. You are therefore responsible for the accuracy of the information you provide to us, and for reviewing and approving the return before it is submitted on your behalf.</p>
  <p>It is your responsibility to keep complete and accurate records of ${recordsSubject}, and to retain them for at least five years after the 31 January submission deadline for the tax year concerned. HMRC treats the letting of property as a trade for record-keeping purposes, so this longer retention period applies to rental records as well as to trading records.</p>
  <p>You are also responsible for telling us about all sources of income, gains and reliefs that need to be reported. We can only prepare your return from the records and information you give us; where information is incomplete or provided late we may be unable to file by the deadline, and any resulting penalties or interest will remain your responsibility.</p>
  <p>Where your qualifying income from self-employment and property exceeds the Making Tax Digital for Income Tax threshold, you are required to keep digital records and to submit quarterly updates to HMRC using compatible software. We will tell you if we believe this applies to you and can agree the additional work separately, but the obligation to comply rests with you.</p>
  ${partnershipExtra}
  <h3>Our service to you</h3>
  <p>We will prepare your Self Assessment tax return, and the supporting schedules, from the books, records and information you provide. Our work is not an audit and we will not independently verify the accuracy or completeness of what you give us. Accordingly, our work will not provide any assurance that your records are free from misstatement, irregularity or error, and we cannot undertake to discover any such matters.</p>
  <p>We will send the return to you for your approval before submitting it to HMRC. Nothing will be filed without your authority.</p>
  `;
}

/** One shared clause (lib/letter-clauses.ts) as HTML; all text escaped. */
function clauseHtml(c: Clause, level: 'h2' | 'h3'): string {
  return `<${level}>${esc(c.heading)}</${level}>
  ${c.paras.map((p) => `<p>${p.lead ? `<strong>${esc(p.lead)}</strong> ` : ''}${esc(p.text)}</p>`).join('\n  ')}`;
}

export function buildLetterHtml(d: LetterData): string {
  const f = d.firm;
  const partner = d.partnerName || f.partnerName;
  const regBody = d.regBody || f.regBody; // ACCA or ICAEW letter body
  const isManual = d.paymentMethod === 'manual'; // manual invoicing vs Direct Debit
  const advice = d.adviceMode === true;          // one-off advice letter (lib/letter-advice.ts)
  const showAnnexA = d.includeAnnexA !== false && !advice;  // annex included unless turned off; never on an advice letter
  const terms = CLIENT_TYPE_TERMS[d.clientType ?? 'limited'] ?? CLIENT_TYPE_TERMS.limited!;
  // Only a company or LLP carries the Companies Act obligations set out in the
  // "Statutory responsibilities" and "Our service to you" sections. Sending
  // those to a buy-to-let landlord or a sole trader states duties they do not
  // have, so the block is omitted for them.
  const isCompanyClient = (d.clientType ?? 'limited') === 'limited' || (d.clientType ?? 'limited') === 'llp';

  /**
   * Statutory responsibilities for clients who are NOT a company or LLP.
   *
   * The Companies Act block above states directors' duties, s477 audit exemption
   * and AGM obligations — none of which a landlord, sole trader, partnership or
   * individual has. Rather than leave those clients with no statement of their
   * duties at all, this sets out the ones that genuinely apply.
   *
   * Sourced from:
   *  - ACCA / Joint Professional Bodies engagement letters: the taxpayer is
   *    legally responsible for the return being correct and complete, for filing
   *    by the due date and for paying on time.
   *  - HMRC CH14550: "for the purposes of the record keeping requirement, 'trade'
   *    includes the letting of property" — so a landlord keeps records for the
   *    BUSINESS period (5 years after the 31 January deadline), NOT the 22 months
   *    that applies to ordinary personal income. Getting this wrong understates
   *    the client's obligation.
   *  - HMRC Making Tax Digital for Income Tax: mandatory from April 2026 where
   *    qualifying income (gross self-employment + property income, before
   *    expenses) exceeds £50,000; £30,000 from April 2027; £20,000 from April 2028.
   */
  const nonCompanyDuties = nonCompanyDutiesHtml(d.clientType);


  // Staff-editable text blocks (/staff/templates) — intro paragraphs and the
  // "Agreement of terms" closing clauses. The caller resolves the DB override
  // (template-overrides.server.ts) and passes the raw text in; falls back to
  // the code default here when not provided.
  const docVars = { actFor: terms.actFor, companyName: d.companyName, firmName: f.name };
  const introHtml = renderVars(d.introOverrideHtml || templateDef('doc_engagement_intro')!.defaultBody, docVars);
  const closingHtml = renderVars(d.closingOverrideHtml || templateDef('doc_engagement_closing')!.defaultBody, docVars);
  /* Terms agreed with this client specifically. Placed immediately before the
     agreement clause so it is the last thing read before signing, and given
     its own heading so a negotiated variation is never buried mid-paragraph.
     Escaped and split on blank lines — staff type plain text, so no markup
     from a free-text box can reach the contract. */
  const specialTermsText = (d.specialTerms ?? '').trim();
  const specialTermsHtml = specialTermsText
    ? `<h2>Specific terms agreed with you</h2>
  <p>The following has been agreed with you and forms part of this engagement. Where it differs from anything stated elsewhere in this letter, the following applies.</p>
  ${specialTermsText
    .split(/\n\s*\n/)
    .map((para) => `<p>${esc(para.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('\n  ')}`
    : '';
  /* A plain description of the work, in the staff member's own words: what
     was discussed by email for a client whose work does not fit the standard
     list (property owners, one-off arrangements). Printed with the scope of
     services as part of the instructions, NOT as a term that overrides the
     letter: that is what "Specific terms agreed with you" is for. Escaped and
     split on blank lines, like the specific terms. */
  const workDescriptionText = (d.workDescription ?? '').trim();
  const workDescriptionHtml = workDescriptionText
    ? `<h3>Description of the work</h3>
  <p>As discussed with you, the work we will carry out is as follows.</p>
  ${workDescriptionText
    .split(/\n\s*\n/)
    .map((para) => `<p>${esc(para.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('\n  ')}`
    : '';
  const payModeLabel = isManual ? 'Monthly Invoice' : 'Monthly DD';
  const monthly = d.services.filter((s) => !s.oneoff);
  const oneoff = d.services.filter((s) => s.oneoff);
  const customFees = (d.customFees ?? []).filter((c) => c.description.trim());
  // Additional/custom fees carry their own frequency. Recurring ones (monthly/
  // quarterly/annually) join the recurring totals like any other service; only
  // genuine one-offs sit in the upfront total. (Previously ALL custom fees were
  // dumped into the one-off total, so a recurring extra fee never reached the
  // monthly/annual figures.)
  const customRecurring = customFees.filter((c) => c.frequency && c.frequency !== 'one-off');
  const customOneoff = customFees.filter((c) => !c.frequency || c.frequency === 'one-off');
  const svcToMonthly = (s: LetterService) => {
    if (s.frequency === 'annually') return s.price / 12;
    if (s.frequency === 'quarterly') return s.price / 3;
    return s.price;
  };
  const svcToAnnual = (s: LetterService) => {
    if (s.frequency === 'annually') return s.price;
    if (s.frequency === 'quarterly') return s.price * 4;
    return s.price * 12;
  };
  const cfToMonthly = (c: CustomFee) => c.frequency === 'annually' ? c.price / 12 : c.frequency === 'quarterly' ? c.price / 3 : c.price;
  const cfToAnnual = (c: CustomFee) => c.frequency === 'annually' ? c.price : c.frequency === 'quarterly' ? c.price * 4 : c.price * 12;
  // Fee totals — kept strictly separate: totalMonthly/totalAnnual are the
  // recurring charge, totalOneoff is what's payable upfront. Both are driven
  // only by d.services (selected + priced by staff) and d.customFees — never
  // by DEFAULT_SCOPE_ROWS, which is coverage/threshold text for the "Scope of
  // Services" table, not a chargeable fee, and must never be counted here.
  const totalMonthly = monthly.reduce((s, x) => s + svcToMonthly(x), 0) + customRecurring.reduce((s, c) => s + cfToMonthly(c), 0);
  const totalAnnual = monthly.reduce((s, x) => s + svcToAnnual(x), 0) + customRecurring.reduce((s, c) => s + cfToAnnual(c), 0);
  const totalOneoff = oneoff.reduce((s, x) => s + x.price, 0) + customOneoff.reduce((s, c) => s + c.price, 0);

  // Only the scope rows for services the client actually selected appear on
  // the contract — unselected coverage clauses must never be shown.
  const monthlyIds = monthly.map((s) => s.id ?? '');
  const scopeRows = scopeRowsForServices(monthlyIds, d.scopeRows, d.dataTerms);

  // Dynamic Schedule of Services — per-service responsibilities wording
  const minimum = isMinimum(d.dataTerms);
  const gdpr = gdprName(d.dataTerms);
  const cancel = rightToCancel(f, d.clientType, d.dataTerms);
  const schedulesHtml = buildSchedulesHtml({
    minimum,
    allSchedules: hasAllSchedules(d.dataTerms),
    clientType: d.clientType,
    serviceIds: monthlyIds,
    hasOneoff: oneoff.length > 0 || customOneoff.length > 0,
    firmName: f.name,
    regBody: f.regBody,
  });

  const adviceLines = advice ? adviceFeeLines(d.services, d.customFees ?? []) : [];
  const adviceFee = adviceTotal(adviceLines);
  const adviceFeesHtml = `<table class="fees sans">
    <thead><tr><th>Service</th><th style="width:150px;text-align:right">Fee</th></tr></thead>
    <tbody>
      ${adviceLines.map((l) => `<tr><td>${esc(l.name)}</td><td class="r">${gbp(l.price)}+VAT</td></tr>`).join('\n      ')}
      <tr class="total"><td>Total fixed fee</td><td class="r">${gbp(adviceFee)}+VAT</td></tr>
    </tbody>
  </table>
  <p class="vatnote sans">Note: 20% VAT applies to the fees above.</p>
  <div class="dd sans">
    <div class="t">Payment</div>
    <p style="text-align:left">${esc(advicePaymentText(adviceFee))}</p>
  </div>`;

  const tobOpts = { firmName: f.name, firmLegalName: f.legalName, firmAddress: `${f.address}, ${f.city} ${f.postcode}`, regBody, firmEmail: f.email };
  const termsHtml = buildTermsOfBusinessHtml({ ...tobOpts, dataTerms: d.dataTerms });
  const privacyHtml = buildPrivacyNoticeHtml({ ...tobOpts, companyNumber: f.companyNumber, icoNumber: f.icoNumber || d.dataTerms?.icoNumber, dataTerms: d.dataTerms });

  const chBox = d.ch && d.ch.number ? `
  <div class="chbox">
    <div class="chbox-h">Company Details — verified with Companies House</div>
    <div class="chbox-b">
      <p><span>Company No:</span> <strong>${esc(d.ch.number)}</strong></p>
      ${d.ch.status ? `<p><span>Status:</span> <strong style="text-transform:capitalize">${esc(d.ch.status)}</strong></p>` : ''}
      ${d.ch.address ? `<p class="w"><span>Registered Office:</span> ${esc(d.ch.address)}</p>` : ''}
      ${d.ch.incorporationDate ? `<p><span>Incorporated:</span> ${esc(fmtDate(d.ch.incorporationDate))}</p>` : ''}
      ${d.ch.natureOfBusiness ? `<p><span>SIC Code(s):</span> ${esc(d.ch.natureOfBusiness)}</p>` : ''}
      ${(d.ch.directors ?? []).length ? `<p class="w"><span>Director${(d.ch.directors ?? []).length === 1 ? '' : 's'}:</span> ${(d.ch.directors ?? []).map((x) => esc(x) + (x === d.ch?.primaryDirector ? ' (signing)' : '')).join(', ')}</p>` : ''}
      ${d.ch.aaDue ? `<p><span>Accounts due:</span> ${esc(fmtDate(d.ch.aaDue))}</p>` : ''}
      ${d.ch.csDue ? `<p><span>Confirmation statement due:</span> ${esc(fmtDate(d.ch.csDue))}</p>` : ''}
    </div>
  </div>` : '';

  const monthlyRows = [
    ...monthly.map((s) => ({ name: s.name, monthly: svcToMonthly(s), annual: svcToAnnual(s) })),
    ...customRecurring.map((c) => ({ name: c.description, monthly: cfToMonthly(c), annual: cfToAnnual(c) })),
  ].map((r) => `
    <tr class="sub"><td>• ${esc(r.name)}</td><td class="r">${gbp(r.annual)}</td><td></td><td class="r">${gbp(r.monthly)}</td><td></td></tr>`).join('');

  /* The software subscription is ONE line on the letter — "Software
     Subscription £25" — but it is several products underneath, each priced
     separately when the letter was built. The client saw the total and had no
     way to know what they were paying for. These sub-rows say so. */
  /* ONLY when the software subscription is actually on this engagement.
     The wizard seeds softwareItems with QuickBooks by default and forwards it
     whatever was selected, so without this a client who bought only bookkeeping
     got a "£25.00 / month" line for software they never asked for, sitting above
     a total that excluded it and referring to a subscription "above" that was
     not there. The PDF already carried this guard; the letter did not, so the
     two copies of the contract disagreed. */
  const hasSoftwareLine = monthly.some((s) => (s.id ?? '') === 'software_subscription');
  const softwareItems = hasSoftwareLine
    ? (d.softwareItems ?? []).filter((x) => x && x.name?.trim())
    : [];
  const softwareRows = softwareItems.length ? `
      <tr class="sectnote"><td colspan="5">The software subscription above covers the following:</td></tr>
      ${softwareItems.map((x) => `<tr class="sub"><td>&nbsp;&nbsp;— ${esc(x.name)}</td><td class="r">${gbp((x.price || 0) * 12)}</td><td></td><td class="r">${gbp(x.price || 0)}</td><td></td></tr>`).join('')}` : '';

  const oneoffHeader = (oneoff.length || customOneoff.length) ? `
    <tr class="sect"><td colspan="5">Additional and Ad-hoc Fees</td></tr>
    <tr class="sectnote"><td colspan="5">Fees for past due filings, catch-up work and any other additional or ad-hoc work agreed. Charged once, payable upfront. The scope of this work is set out in the Schedule of Services.</td></tr>` : '';

  const oneoffRows = [
    ...oneoff.map((s) => ({ name: s.name, price: s.price })),
    ...customOneoff.map((c) => ({ name: c.description, price: c.price })),
  ].map((s, i) => `
    <tr class="sub"><td>${i + 1}. ${esc(s.name)}</td><td></td><td class="r">${gbp(s.price)}</td><td></td><td>One off upfront</td></tr>`).join('');

  // Companies House disbursements — the CH filing fee is paid TO Companies House
  // on the client's behalf and is NOT subject to VAT, so it is shown on its own
  // line separate from the (VATable) GNS fees.
  const chServices = [...monthly, ...oneoff].filter((s) => (s.chFee || 0) > 0);
  const chDisbursements = chServices.reduce((s, x) => s + (x.chFee || 0), 0);
  const chRows = chServices.length ? `
      <tr class="sect"><td colspan="5">Companies House Fees (Disbursements)</td></tr>
      <tr class="sectnote"><td colspan="5">In addition to our fees above, a separate annual fee payable to Companies House is payable as under. Please note that the Companies House fee is a disbursement and no VAT shall be applicable. The details of Companies House fee is as under</td></tr>
      ${chServices.map((s) => `<tr class="sub"><td>• Companies House filing fee — ${esc(s.name)}</td><td class="r">${gbp(s.chFee!)}</td><td></td><td></td><td>Disbursement (no VAT)</td></tr>`).join('')}
` : '';

  const scopeRowsHtml = scopeRows.map((r, i) => `
    <tr${i % 2 ? ' class="alt"' : ''}><td><strong>${esc(r.service)}</strong></td><td>${esc(r.threshold)}</td><td>${esc(r.excess)}</td></tr>`).join('');

  const ssc3 = (rows: string[][]) => rows.map((r, i) =>
    `<tr${i % 2 ? ' class="alt"' : ''}>${r.map((c, j) => `<td${j > 0 ? ' class="r"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Engagement Letter — ${esc(d.companyName)} — ${esc(f.legalName)}</title>
<style>
  /* Generous top/bottom margins reserve a band on every page for the running
     header and footer, so page content can never flow underneath them. */
  /* top | right | bottom | left — right trimmed to 40% of the old 16mm so the
     printed text block sits evenly rather than drifting left. */
  @page { size: A4; margin: 30mm 6.4mm 26mm 16mm; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #fff; color: #24292f; font-family: Georgia, 'Times New Roman', serif;
         font-size: 18.75px; line-height: 1.75; -webkit-font-smoothing: antialiased; }
  /* Right padding cut to 40% of its old 44px — it sat noticeably wider than
     the 30px left edge, which read as a lopsided right margin on screen and
     in print. */
  .page { max-width: 820px; margin: 0 auto; padding: 48px 18px 40px 30px; }
  @media (max-width: 700px) { .page { padding: 24px 18px; } }

  /* Running header/footer — repeat on every printed (or PDF) page. Chrome and
     Edge honour position:fixed on each page when printing / saving to PDF. */
  .print-header, .print-footer { display: none; }
  @media print {
    /* Chrome and Edge drop every background colour unless this is set (their
       "Background graphics" option is off by default), which silently removed
       the accent rule, table fills and the highlight panels from the PDF. */
    html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .page { padding: 0 !important; max-width: none !important; }
    /* Keep tables (esp. the fees/scope tables) whole so they move to the next
       page intact rather than straddling a break into the header/footer band. */
    table, tr, .fees, .scope, .ssc, .imp, .dd, .chbox, .sig, .parties-panel { page-break-inside: avoid; break-inside: avoid; }
    /* Do not repeat table headers at the top of each page — that dark header row
       was landing on top of the running letterhead. */
    thead { display: table-row-group; }
    h1, h2, h3 { page-break-after: avoid; }
    /* Branding moves into the running header, but the date and the
       confidentiality marking belong to the document and must stay visible. */
    .lh, .rule, .rule2 { display: none !important; }
    .meta { display: flex !important; margin-top: 0 !important; }
    /* Header and footer sit INSIDE the reserved page margins (positive offsets),
       so they never land on top of body content — the previous negative offsets
       could drop the footer onto a table near a page break. */
    .print-header {
      display: flex; position: fixed; top: 8mm; left: 0; right: 0; height: 13mm;
      justify-content: space-between; align-items: center;
      border-bottom: 2px solid ${f.accentColor}; padding-bottom: 3px;
      font-family: 'Segoe UI', Arial, sans-serif;
    }
    .print-header img { height: 9mm; }
    .print-header .n { font-weight: 700; font-size: 15px; letter-spacing: 1px; text-transform: uppercase; color: #1a1f2b; }
    .print-footer {
      display: flex; position: fixed; bottom: 8mm; left: 0; right: 0; height: 11mm;
      justify-content: space-between; align-items: flex-start;
      border-top: 1px solid #d7dbe0; padding-top: 3px;
      font-family: 'Segoe UI', Arial, sans-serif; font-size: 11.25px; color: #8a919c;
      background: #fff;
    }
  }
  .sans { font-family: 'Segoe UI', Arial, Helvetica, sans-serif; }

  h1 { font-family: 'Segoe UI', Arial, sans-serif; font-size: 22.5px; text-align: center;
       letter-spacing: 2.5px; text-transform: uppercase; color: #1a1f2b; margin: 38px 0 20px; font-weight: 600; }
  h2 { font-family: 'Segoe UI', Arial, sans-serif; font-size: 18px; letter-spacing: 1.6px; text-transform: uppercase;
       color: ${f.accentColor}; margin: 38px 0 13px; padding-bottom: 6px; border-bottom: 1px solid #e3e6ea; font-weight: 700; }
  h3 { font-family: 'Segoe UI', Arial, sans-serif; font-size: 18px; color: #1a1f2b; margin: 23px 0 8px; font-weight: 700; }

  /* Number the main clauses so they can be cross-referenced ("clause 5, Data
     Protection"). The annex and the signed-copy panels carry inline styling and
     are excluded; the terms of business keep their own 1-16 numbering. */
  .page { counter-reset: clause-section; }
  h2:not([style]):not(.sans) { counter-increment: clause-section; }
  h2:not([style]):not(.sans)::before { content: counter(clause-section) ". "; }
  p { margin: 0 0 14px; text-align: justify; }

  /* Auto-numbered paragraphs within schedule sections */
  .schedule-body { counter-reset: clause; }
  .schedule-body h3 { counter-reset: clause; }
  .schedule-body > p { counter-increment: clause; }
  .schedule-body > p::before { content: counter(clause) ". "; font-weight: 600; color: #374151; }
  ul { margin: 0 0 14px; padding-left: 28px; }
  li { margin-bottom: 5px; }

  /* Letterhead */
  .lh { display: flex; justify-content: space-between; align-items: center; gap: 20px; padding-bottom: 20px; }
  .lh img { height: 68px; }
  .lh .fd { text-align: right; font-family: 'Segoe UI', Arial, sans-serif; font-size: 15.75px; color: #5b6472; line-height: 1.7; }
  .lh .fd .n { font-weight: 700; color: #1a1f2b; font-size: 18px; letter-spacing: 0.8px; text-transform: uppercase; }
  .rule { height: 3px; background: ${f.accentColor}; }
  .rule2 { height: 1px; background: #d7dbe0; margin-top: 2px; }
  .meta { display: flex; justify-content: space-between; margin-top: 14px; font-size: 15px;
          font-family: 'Segoe UI', Arial, sans-serif; color: #6b7280; }
  .meta .pc { letter-spacing: 2.5px; font-weight: 700; text-transform: uppercase; }

  /* Parties panel */
  .doc-title { text-align: center; margin-top: 40px; }
  .doc-title .kicker { font-family: 'Segoe UI', Arial, sans-serif; font-size: 15px; letter-spacing: 4px;
                       text-transform: uppercase; color: ${f.accentColor}; font-weight: 700; }
  .doc-title .main { font-family: Georgia, serif; font-size: 31.5px; color: #1a1f2b; margin: 8px 0 0; }
  .parties-panel { border: 1px solid #d7dbe0; border-top: 3px solid ${f.accentColor}; padding: 22px 30px 17px; margin: 24px 0 10px; }
  .parties-panel .lbl { font-family: 'Segoe UI', Arial, sans-serif; font-size: 14.25px; letter-spacing: 2.5px;
                        color: #9aa1ab; text-transform: uppercase; font-weight: 700; margin-bottom: 2px; text-align: left; }
  .parties-panel .pty { font-size: 19.5px; margin: 0 0 12px; text-align: left; line-height: 1.55; }
  .integral { text-align: center; font-style: italic; color: #6b7280; font-size: 16.5px; margin: 10px 0 24px; }

  /* Companies House verification panel */
  .chbox { border: 1px solid #d7dbe0; margin: 0 0 24px; }
  .chbox-h { font-family: 'Segoe UI', Arial, sans-serif; padding: 8px 16px; background: #f6f7f9; border-bottom: 1px solid #e3e6ea;
             font-weight: 700; font-size: 15px; color: #3b4453; letter-spacing: 1.5px; text-transform: uppercase; }
  .chbox-b { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 26px; padding: 12px 16px;
             font-family: 'Segoe UI', Arial, sans-serif; font-size: 16.5px; color: #374151; }
  .chbox-b p { margin: 0; text-align: left; }
  .chbox-b span { color: #8a919c; }
  .chbox-b .w { grid-column: 1 / -1; }

  /* Tables */
  table { width: 100%; border-collapse: collapse; margin: 0 0 8px; font-family: 'Segoe UI', Arial, sans-serif; }
  .fees th { background: #1a1f2b; color: #fff; font-size: 15px; letter-spacing: 0.8px; text-transform: uppercase;
             padding: 11px 13px; text-align: left; font-weight: 600; }
  .fees td { border-bottom: 1px solid #e8eaee; padding: 10px 13px; font-size: 17.25px; color: #24292f; }
  .fees .r { text-align: right; font-variant-numeric: tabular-nums; }
  .fees .sub td { color: #5b6472; font-size: 16.5px; border-bottom: 1px solid #f1f2f5; }
  .fees .sect td { background: #f6f7f9; font-weight: 700; font-size: 15.75px; letter-spacing: 0.5px; text-transform: uppercase; color: #3b4453; }
  /* Explanatory sentences introducing a group of rows. Same tinted band as
     .sect, but deliberately NOT uppercase or letter-spaced — .sect is built for
     two- or three-word headings, and prose set in it comes out shouting. */
  .fees .sectnote td { background: #f6f7f9; font-weight: 400; font-size: 15.75px; color: #3b4453; line-height: 1.55; }
  .fees .total td { background: #f6f7f9; font-weight: 700; border-top: 2px solid #1a1f2b; border-bottom: 2px solid #1a1f2b; font-size: 18px; }
  .vatnote { font-family: 'Segoe UI', Arial, sans-serif; font-weight: 600; font-size: 15.75px; color: #5b6472;
             margin: 4px 0 26px; text-align: right; }

  /* Callouts */
  .imp { border-left: 4px solid ${f.accentColor}; background: #fbf7f7; padding: 15px 22px; margin: 0 0 30px;
         font-family: 'Segoe UI', Arial, sans-serif; font-size: 17.25px; }
  .imp .t { color: ${f.accentColor}; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; font-size: 15.75px; margin-bottom: 5px; }
  .imp p, .dd p { text-align: left; margin: 0; line-height: 1.65; }
  .dd { border-left: 4px solid #3b4453; background: #f6f7f9; padding: 15px 22px; margin: 0 0 30px;
        font-family: 'Segoe UI', Arial, sans-serif; font-size: 17.25px; }
  .dd .t { font-weight: 700; letter-spacing: 1px; text-transform: uppercase; font-size: 15.75px; color: #3b4453; margin-bottom: 4px; }

  .scope th { background: #1a1f2b; color: #fff; font-size: 15px; letter-spacing: 0.8px; text-transform: uppercase;
              padding: 11px 13px; text-align: left; font-weight: 600; }
  .scope td { border-bottom: 1px solid #e8eaee; padding: 10px 13px; font-size: 16.5px; vertical-align: top; color: #374151; }
  .scope .alt td { background: #fafbfc; }
  .scope strong { color: #1a1f2b; }

  .ssc th { background: #f6f7f9; font-size: 15px; letter-spacing: 0.6px; text-transform: uppercase; color: #3b4453;
            padding: 8px 12px; border-bottom: 2px solid #d7dbe0; text-align: left; font-weight: 700; }
  .ssc td { border-bottom: 1px solid #eceef1; padding: 7px 12px; font-size: 15.75px; color: #374151; }
  .ssc .r { text-align: right; font-variant-numeric: tabular-nums; }
  .ssc .alt td { background: #fafbfc; }
  .ssc-h { font-family: 'Segoe UI', Arial, sans-serif; font-size: 15.75px; font-weight: 700; text-transform: uppercase;
           letter-spacing: 1.2px; color: ${f.accentColor}; margin: 20px 0 6px; }

  /* Signature */
  .sig { margin: 26px 0; }
  .sig img { height: 62px; display: block; margin-bottom: 3px; }
  .sig .line { width: 240px; border-top: 1px solid #9aa1ab; margin: 5px 0 7px; }
  .sig .n { font-weight: bold; font-size: 19.5px; }
  .sig .r { color: #5b6472; font-size: 16.5px; font-family: 'Segoe UI', Arial, sans-serif; }

  .divider { border: 0; border-top: 1px solid #d7dbe0; margin: 42px 0 30px; position: relative; }
  .foot { border-top: 1px solid #e3e6ea; margin-top: 46px; padding-top: 17px; font-size: 13.5px; color: #9aa1ab;
          font-family: 'Segoe UI', Arial, sans-serif; text-align: center; line-height: 1.7; }
  .center { text-align: center; }
</style>
</head>
<body>
<div class="print-header">
  <img src="${GNS_LOGO_DATA_URI}" alt="">
  <span class="n">${esc(f.legalName)}</span>
</div>
<div class="print-footer">
  <span>${esc(f.address)}, ${esc(f.city)}, ${esc(f.postcode)} · ${esc(f.email)} · ${esc(f.phone)}</span>
  <span>${esc(f.regBody)} Regulated</span>
</div>
<div class="page">

  <div class="lh">
    <img src="${GNS_LOGO_DATA_URI}" alt="${esc(f.name)}">
    <div class="fd">
      <div class="n">${esc(f.legalName)}</div>
      ${esc(f.address)} · ${esc(f.city)} ${esc(f.postcode)}<br>
      ${esc(f.phone)} · ${esc(f.email)}<br>
      ${esc(f.website)}
    </div>
  </div>
  <div class="rule"></div>
  <div class="rule2"></div>
  <div class="meta">
    <span class="pc">Private &amp; Confidential</span>
    <span>Date: <strong>${esc(d.dateStr)}</strong></span>
  </div>

  <div class="doc-title">
    <div class="kicker">Letter of Engagement</div>
    <div class="main">Contract for Services</div>
  </div>

  <div class="parties-panel">
    <p class="lbl">Between</p>
    <p class="pty"><strong>${esc(f.legalName.toUpperCase())}</strong> of ${esc(f.address)}, ${esc(f.city)} ${esc(f.postcode)} (‘The Accountants’)</p>
    <p class="lbl">And</p>
    <p class="pty" style="margin-bottom:2px"><strong>${esc(d.companyName.toUpperCase())}</strong>${d.clientAddress ? ` of ${esc(d.clientAddress)}` : ''}${d.companyNumber ? ` (Company No. ${esc(d.companyNumber)})` : ''} (‘The Client’)</p>
  </div>
  <p class="integral">This fee structure and quotation is an integral part of the engagement letter.</p>

  ${chBox}

  ${advice ? adviceFeesHtml : `<table class="fees sans">
    <thead>
      <tr><th>Fees</th><th style="width:110px;text-align:right">Annual Equivalent £</th><th style="width:92px;text-align:right">Fees Upfront £</th><th style="width:78px;text-align:right">Monthly £</th><th style="width:96px">Payment Mode</th></tr>
    </thead>
    <tbody>
      <tr class="sect"><td colspan="5">Recurring Fees Agreed</td></tr>
      ${monthlyRows}
      ${softwareRows}
      ${oneoffHeader}
      ${oneoffRows}
      ${chRows}
      <!-- EVERY TOTAL, TOGETHER, AT THE END.
           "Total Fees" used to be printed immediately after the ad-hoc rows,
           where it read as though it totalled them — it does not; it is the
           recurring total only. The sections are now listed first and the
           totals gathered underneath, each saying plainly what it totals. -->
      <tr class="sect"><td colspan="5">Summary of Fees</td></tr>
      <tr class="total"><td>Total recurring fees</td><td class="r">${gbp(totalAnnual)}</td><td class="r">—</td><td class="r">${gbp(totalMonthly)}</td><td style="font-size:10.5px">${payModeLabel}</td></tr>
      ${totalOneoff > 0 ? `<tr class="total"><td>Total additional and ad-hoc fees (payable upfront)</td><td class="r">—</td><td class="r">${gbp(totalOneoff)}</td><td class="r">—</td><td style="font-size:10.5px">One off Upfront</td></tr>` : ''}
      ${chDisbursements > 0 ? `<tr class="total"><td>Total Companies House fees (no VAT)</td><td class="r">${gbp(chDisbursements)}</td><td class="r">—</td><td class="r">—</td><td style="font-size:10.5px">Payable to CH</td></tr>` : ''}
    </tbody>
  </table>
  <p class="vatnote sans">Note: 20% VAT applies to the GNS fees above. Companies House filing fees are disbursements paid to Companies House and are <strong>not</strong> subject to VAT. The Monthly and One-off columns are separate totals — they are not added together.</p>

  ${isManual ? `
  <div class="dd sans">
    <div class="t">Payment — Monthly Invoice</div>
    <p style="text-align:left">The Client's fees are invoiced monthly and are payable within 14 days of the invoice date.
    Fees for one-off and ad-hoc work are invoiced on completion and payable upfront. No Direct Debit mandate is
    required for this engagement.</p>
  </div>` : `
  <div class="dd sans">
    <div class="t">Direct Debit — GoCardless Mandate</div>
    <p style="text-align:left">The Client's fees are collected by GoCardless Direct Debit. By signing this contract the Client authorises
    ${esc(f.name)} to collect fees using GoCardless direct debit. The mandate is set up by the Client directly with
    GoCardless, who hold the bank details; ${esc(f.name)} never receives or stores them. Payments are protected by the
    Direct Debit Guarantee.</p>
    ${d.ddClauseNote ? `<p style="text-align:left">${esc(d.ddClauseNote)}</p>` : ''}
  </div>`}`}

  <div class="imp sans">
    <div class="t">Important!</div>
    Please read the contract to the last page and return to the signature section. <strong>Do not sign unless you have
    read and understood the contract in its entirety.</strong>
  </div>

  ${advice ? '' : `<p class="sans" style="font-weight:bold;font-size:12px">Services not covered below will be as per our Schedule of Service Charges (SSC) included in Annex A of this contract (last page).</p>
  <table class="scope sans">
    <thead><tr><th style="width:31%">Scope of Services</th><th style="width:36%">Coverage Threshold (What is included?)</th><th>Fee Exceeding Scope</th></tr></thead>
    <tbody>${scopeRowsHtml}</tbody>
  </table>`}

  <hr class="divider">

  <p style="font-weight:bold;margin-bottom:2px">${esc(terms.principals)}</p>
  <p style="font-weight:bold">${esc(d.clientName || d.companyName)}</p>
  ${d.utr ? `<p style="font-size:11px;color:#374151">UTR: <strong>${esc(d.utr)}</strong></p>` : ''}
  <p>Dear Sir/s</p>
  ${advice ? adviceIntroHtml(d.adviceSummary) : introHtml}
  <p>We are bound by the ${regBody === 'ICAEW' ? 'Code of Ethics of the Institute of Chartered Accountants in England and Wales (ICAEW)' : 'ethical guidelines of the Association of Chartered Certified Accountants (ACCA)'} and accept instructions to act for you on the basis that we will act in accordance with those ethical guidelines. A copy of these guidelines can be viewed at our offices on request${regBody === 'ACCA' ? ' or at www.accaglobal.com' : ' or at www.icaew.com'}.</p>

  <h2>Period of engagement</h2>
  <p>This letter is effective from the date signed.</p>
  <p>We will deal with matters arising in respect of periods prior to the above date as appropriate should there be any such requirement.</p>

  ${clauseHtml(whoDoesTheWork(f, d.dataTerms), 'h2')}

  <h2>Scope of services to be provided</h2>
  ${advice ? '<p>The work we will carry out, and our fee for it, are set out in Schedule A.</p>' : workDescriptionHtml}
  <h3>Our responsibility to you</h3>
  <p>We have set out the agreed scope and objectives of your instructions within this letter of engagement. Any subsequent changes will be discussed with you and where appropriate a new letter of engagement will be agreed. We shall proceed on the basis of the instructions we have received from you and will rely on you to tell us as soon as possible if anything occurs which renders any information previously given to us as incorrect or inaccurate. We shall not be responsible for any failure to advise or comment on any matter that falls outside the specific scope of your instructions. We cannot accept any responsibility for any event, loss or situation unless it is one against which it is the expressed purpose of these instructions to provide protection.</p>
  <h3>Your responsibility to us</h3>
  <p>The advice that we give can only be as good as the information on which it is based. In so far as that information is provided by you, or by third parties with your permission, your responsibility arises as soon as possible if any circumstances or facts alter, as any alteration may have a significant impact on the advice given. If the circumstances change therefore or your needs alter, advise us of the alteration as soon as possible in writing.</p>
  ${advice ? adviceBasisHtml() : isCompanyClient ? `
  <!-- Companies Act 2006 obligations. Only a company or LLP has directors,
       an audit exemption under s477, shareholders' meetings or an AGM, so this
       whole block is omitted for a sole trader, landlord, partnership or
       individual — for whom none of it is true. -->
  <h3>Statutory responsibilities</h3>
  <p>As directors of the company, you are required by statute to prepare accounts (financial statements) for each financial year, which give a true and fair view of the state of affairs of the company and of its profit or loss for that period. In preparing those accounts you must:</p>
  <ul>
    <li>Select suitable accounting policies and then apply them consistently.</li>
    <li>Make judgements and estimates that are reasonable and prudent.</li>
    <li>Prepare the accounts on the going concern basis unless it is not appropriate to presume that the company will continue in business.</li>
  </ul>
  <p>You have engaged us to prepare the accounts on your behalf.</p>
  <p>It is your responsibility to keep proper accounting records that disclose with reasonable accuracy at any particular time the financial position of the company. It is also your responsibility to safeguard the assets of the company and to take reasonable steps for the prevention of and detection of fraud and other irregularities with an appropriate system of internal controls.</p>
  <p>You are responsible for determining whether, in respect of the year concerned, the company meets the conditions for exemption from an audit set out in section 477 of the Companies Act 2006, and for determining whether, in respect of the year, the exemption is not available for any of the reasons set out in section 478 of the Companies Act 2006.</p>
  <p>You are also responsible for making available to us, as and when required, all the company's accounting records and all other relevant records and related information, including minutes of management and shareholders' meetings.</p>
  <p>You will also be responsible for:</p>
  <ul>
    <li>Maintaining records of all receipts and payments of cash.</li>
    <li>Maintaining records of invoices issued and received.</li>
    <li>Reconciling balances monthly/annually with the bank statements.</li>
    <li>Preparing details of the following at the year-end: stocks and work in progress; fixed assets; amounts owing to suppliers; amounts owing by customers; and accruals and prepayments.</li>
  </ul>
  <p>Our work will not be an audit of the accounts in accordance with International Standards on Auditing (UK and Ireland). Accordingly, we shall not seek any independent evidence to support the entries in the accounting records, or to prove the existence, ownership or valuation of assets or completeness of income, liabilities or disclosure in the accounts. Nor shall we assess the reasonableness of any estimates or judgements made in the preparation of the accounts. Consequently, our work will not provide any assurance that the accounting records are free from material misstatement, irregularities or error.</p>
  <p>As part of our normal procedures we may request you to provide written confirmation of any oral information and explanations given to us during the course of our work.</p>
  <p>We have a professional duty to compile accounts that conform with generally accepted accounting principles. The accounts of a limited company are required to comply with the disclosure requirements of the Companies Act 2006 and applicable accounting standards. Where we identify that the accounts do not conform to accepted accounting principles or standards, we will inform you and suggest amendments be put through the accounts before being published. We have a professional responsibility not to allow our name to be associated with accounts that may be misleading. In extreme cases, where this matter cannot be resolved, we will withdraw from the engagement and notify you in writing of the reasons.</p>
  <p>Should you instruct us to carry out any alternative report it will be necessary for us to issue a separate letter of engagement.</p>
  <h3>Our service to you</h3>
  <p>We will not be carrying out any audit work as part of this assignment and accordingly will not verify the assets and liabilities of the company, nor the items of expenditure and income. To carry out an audit would entail additional work to comply with International Standards on Auditing so that we could report on the truth and fairness of the financial statements. We would also like to emphasise that we cannot undertake to discover any shortcomings in your systems or irregularities on the part of your employees.</p>
  <p>If an audit of the accounts is required, you will need to notify us in writing. Should our work indicate that the company is not entitled to exemption from an audit of the accounts, we will inform you. If we decide to undertake an audit assignment at your request, a separate engagement letter will be required.</p>
  <p>We will attach to the accounts a report developed by the Consultative Committee of Accountancy Bodies (CCAB) which explains what work has been done by us, the professional requirements we have to fulfil and the standard to which the work has been carried out. To ensure that anyone reading the accounts is aware that we have not carried out an audit, we will attach to the accounts a report stating this fact.</p>
  <p>The intended users of the report are the directors. The report will be addressed to the directors.</p>
  <p>Once we have issued our report we have no further direct responsibility in relation to the accounts for that financial year. However, we expect that you will inform us of any material event occurring between the date of our report and that of the annual general meeting that may affect the accounts.</p>
  ` : nonCompanyDuties}
  <h3>Limitation of liability</h3>
  <p>We specifically draw your attention to the limitation of liability paragraphs in our standard terms and conditions which set out the basis on which we limit our liability to you and to others. You should read this in conjunction with the limitation of third party rights paragraphs in our standard terms and conditions which exclude liability to third parties. These are important provisions which you should read and consider carefully.</p>
  <p>There are no third parties that we have agreed should be entitled to rely on the work done pursuant to this engagement letter.</p>

  <h2>Other services</h2>
  <p>You may request that we provide other services from time to time. If these services will exceed £200, we will issue a separate letter of engagement and scope of work to be performed accordingly.</p>
  <p>Because rules and regulations frequently change you must ask us to confirm any advice already given if a transaction is delayed or a similar transaction is to be undertaken.</p>

  <h2>Electronic signature</h2>
  <p>This contract is executed by electronic signature. In accordance with the Electronic Communications Act 2000, the Electronic Identification and Trust Services for Electronic Transactions Regulations 2016 (UK eIDAS) and the Law Commission's 2019 Statement on the Electronic Execution of Documents, an electronic signature (including a typed name entered with intent to sign) is legally valid and binding in England and Wales. By typing their name in the signature box and submitting, the signatory confirms their intention to be bound by this contract. A tamper-evident audit record (signatory, date and time, network address and document fingerprint) is retained with the signed copy, and a copy of the signed contract is provided to the Client for their records.</p>

  <h2>Data Protection</h2>
  <p>We comply with the provisions of the ${gdpr.full} when processing personal data about you, your directors and employees and your/their family.</p>
  <p>Processing means:</p>
  <ul>
    <li>obtaining, recording or holding personal data; or</li>
    <li>carrying out any operation or set of operations on personal data, including collecting and storage, organising, adapting, altering, using, disclosure (by any means) or removing (by any means) from the records manual and digital.</li>
  </ul>
  <p>The information we obtain, process, use and disclose will be necessary for:</p>
  <ul>
    <li>the performance of the contract</li>
    <li>to comply with our legal and regulatory compliance and crime prevention</li>
    <li>contacting you with details of other services where you have consented to us doing so</li>
    <li>other legitimate interests relating to protection against potential claims and disciplinary action against us.</li>
  </ul>
  <p>This includes, but is not limited to, purposes such as updating and enhancing our client records, analysis for management purposes and statutory returns.</p>
  <p>In regard to our professional obligations we are a member firm of the ${esc(regBody)}. Under the ethical and regulatory rules of ${esc(regBody)}, we are required to allow access to client files and records for the purpose of maintaining our membership of this body.</p>
  <p>Further details on the processing of data are contained in our privacy notice, which should be read alongside these terms and conditions.</p>
  ${minimum ? '' : clauseHtml(howWeLookAfterYourData(f, d.dataTerms), 'h3')}
  <h3>Requirements of the Data Protection Act (DPA) 2018 and the ${gdpr.full}</h3>
  <p>The DPA 2018 and ${gdpr.short} set out a number of requirements in relation to the processing of personal data.</p>
  <p>Here at ${esc(f.name)}, we take your privacy and the privacy of the information we process seriously. We will only use your personal information and the personal information you give us access to under this contract to administer your account and to provide the services you have requested from us. Bank details provided for the Direct Debit mandate are used solely for that purpose and are transmitted securely to our payment provider.</p>
  <h3>(a) Continuity arrangements</h3>
  <p>Please note that we have arrangements in place for an alternate to deal with matters in the event of permanent incapacity or illness. This provides protection to you in the event that we cannot act on your behalf, and in signing this letter you agree to the alternate having access to all of the information we hold in order to make initial contact with you and agree the work to be undertaken during any incapacity. You can choose to appoint another agent at that stage if you wish.</p>
  <h3>(b) Secure communications and transfer of data</h3>
  <p>We will communicate or transfer data using the following:</p>
  <ul>
    <li>Post/hard-copy documents [by normal or recorded delivery]</li>
    <li>Password-protected attachments in emails</li>
    <li>Encrypted emails</li>
    <li>Secure cloud-based software for electronic signature</li>
    <li>Emails *</li>
    <li>Social media – Text, Viber, Whatsapp</li>
  </ul>
  <p>* If you require us to correspond with you by email that is not encrypted or password protected, you also accept the risks associated with this form of communication.</p>
  <h3>(c) Other services — contact preferences</h3>
  <p>From time to time we would like to contact you with details of other services we provide. Your chosen contact preferences are recorded in the acceptance section of this contract.</p>

  ${clauseHtml(identityChecks(f, d.clientType, d.dataTerms), 'h2')}${cancel ? `\n  ${clauseHtml(cancel, 'h2')}` : ''}

  ${specialTermsHtml}
  <h2>Agreement of terms</h2>
  ${closingHtml}

  <p>Yours sincerely,</p>
  <div class="sig">
    <img src="${PARTNER_SIGNATURES[partner] || GNS_SIGNATURE_DATA_URI}" alt="">
    <div class="line"></div>
    <div class="n">${esc(partner)}${PARTNER_DESIGNATIONS[partner] ? `, ${esc(PARTNER_DESIGNATIONS[partner])}` : ''}</div>
    <div class="r">Partner, ${esc(f.legalName)}</div>
  </div>
  <p>I/We confirm that I/we have read and understood the contents of this letter and related terms and conditions and agree that it accurately reflects my/our fair understanding of the services that I/we require you to undertake.</p>
  ${advice ? `<p>${esc(adviceAcceptanceText(adviceFee))}</p>` : ''}
  <!--CLIENT-SIGNATURE-->

  <hr class="divider">

  <h1 style="letter-spacing:1px">SCHEDULE OF SERVICES</h1>
  <p>This section provides a full explanation of the services you have engaged us to carry out, and should be read in conjunction with the engagement letter and the terms and conditions of business. Only the services listed in these schedules are included within the scope of our instructions.</p>
  ${advice ? adviceScheduleHtml({ title: adviceTitle(adviceLines), description: d.workDescription, total: adviceFee, regBody }) : schedulesHtml}
  ${termsHtml}
  ${privacyHtml}
  ${showAnnexA ? `
  <hr class="divider">

  <h2 class="sans" style="font-size:14px">Annex A: Schedule of Service Charges (SSC)</h2>
  <p class="sans" style="font-size:11px;color:#6b7280">Ad-hoc and specialist services not included in your monthly fee are charged as follows:</p>

  <div class="ssc-h sans">Self-Assessment (SA) Tax Return (SATR)</div>
  <table class="ssc sans">
    <thead><tr><th>Service</th><th style="text-align:right">Single</th><th style="text-align:right">Couple</th></tr></thead>
    <tbody>${ssc3([
      ['Buy to Let SA Filing', '£250+VAT', '£350+VAT'],
      ['Director and other SA (Salary, Dividend)', '£200+VAT', '£375+VAT'],
      ['Sole Trader (Self Employed with GNS to do bookkeeping)', '£350+VAT', 'NA'],
      ['Change of Beneficial Ownership for Rental Property Owners', '£500+VAT (New)', '£400+VAT (Existing)'],
    ])}</tbody>
  </table>

  <div class="ssc-h sans">MTD Filing for Self-Assessment and Annual Summary</div>
  <table class="ssc sans">
    <thead><tr><th>Service</th><th style="text-align:right">Single</th><th style="text-align:right">Couple</th></tr></thead>
    <tbody>${ssc3([
      ['Quarterly', '£75+VAT / quarter', '£150+VAT / quarter'],
      ['Annual Summary Filing', 'Free', 'Free'],
      ['BTL / SA Filing (same as above)', '£250+VAT', '£350+VAT'],
      ['Total Fee for SA Filing when MTD comes to full force', '£550+VAT', '£850+VAT'],
    ])}</tbody>
  </table>

  <div class="ssc-h sans">Compliance &amp; Tax Registration Services</div>
  <table class="ssc sans">
    <thead><tr><th>Service</th><th style="text-align:right">Companies House Charges</th><th style="text-align:right">GNS Fee</th><th style="text-align:right">VAT</th><th style="text-align:right">Total</th></tr></thead>
    <tbody>${ssc3([
      ['Company Registration', '£100.00', '£125.00', '£25.00', '£250.00'],
      ['Company Registration — Same Day', '£156.00', '£200.00', '£40.00', '£396.00'],
      ['Change of Name', '£20.00', '£75.00', '£15.00', '£110.00'],
      ['Same Day Change of Name', '£85.00', '£150.00', '£30.00', '£265.00'],
      ['Confirmation Statement Filing', '£50.00', '£50.00', '£10.00', '£110.00'],
      ['Voluntary Strike Off DS01', '£14.00', '£100.00', '£20.00', '£134.00'],
      ['Charge Registration', '£15.00', '£50.00', '£10.00', '£75.00'],
      ['Certificate of Good Standing', '£15.00', '£50.00', '£10.00', '£75.00'],
      ['Certificate of Good Standing — Express', '£50.00', '£75.00', '£15.00', '£140.00'],
      ['Shareholding Changes', '—', '£50.00', '£10.00', '£60.00'],
      ['Director Appointment / Termination', '—', '£50.00', '£10.00', '£60.00'],
      ['Company / Directors’ Address Changes', '—', '£50.00', '£10.00', '£60.00'],
      ['Companies House Identity Verification', '—', '£75.00', '£15.00', '£90.00'],
      ['Reference Letters and Forms', '—', '£100.00', '£20.00', '£120.00'],
      ['PAYE Registration', '—', '£100.00', '£20.00', '£120.00'],
      ['VAT Registration', '—', '£75.00', '£15.00', '£90.00'],
      ['Self-Assessment Registration', '—', '£100.00', '£20.00', '£120.00'],
    ])}</tbody>
  </table>

  <div class="ssc-h sans">Subscription Based Services</div>
  <table class="ssc sans">
    <thead><tr><th>Service</th><th style="text-align:right">Amount</th></tr></thead>
    <tbody>${ssc3([
      ['Registered Office Address', '£20+VAT (Monthly)'],
      ['QuickBooks Subscription', '£25+VAT (Monthly)'],
    ])}</tbody>
  </table>` : ''}

  <div class="foot sans">${esc(f.regStatement)}</div>
</div>
</body>
</html>`;
}

/**
 * E-signature audit report — appended to the letter when the client signs,
 * forming the tamper-evident signed copy (UK eIDAS / ECA 2000 / GDPR).
 * Formatted as a e-Sign Audit Trail with agreement history, matching the
 * industry standard (Adobe Sign) layout the firm previously used.
 */
export function buildAuditCertificate(a: AuditData): string {
  const fmt = (iso: string | null | undefined) => {
    if (!iso) return null;
    const d = new Date(iso);
    return d.toLocaleString('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' (Europe/London)';
  };
  const signedAt = new Date(a.signedAtIso);
  const txId = a.token ? `GNS-${a.token.substring(0, 20).toUpperCase()}` : '—';
  const docName = `Engagement Letter — ${a.companyName}`;

  const event = (title: string, when: string | null | undefined, extra?: string | null) => {
    if (!when) return '';
    return `
    <div style="border-left:3px solid #cbd2da;padding:4px 0 4px 16px;margin:0 0 12px">
      <p style="margin:0;font-size:11.5px;font-weight:bold;color:#1a1f2b">${title}</p>
      <p style="margin:2px 0 0;font-size:10.5px;color:#6b7280">${esc(when)}${extra ? ` — ${esc(extra)}` : ''}</p>
    </div>`;
  };

  const row = (k: string, v: string | null | undefined) =>
    v ? `<tr><td style="border:1px solid #d7dbe0;padding:6px 10px;font-size:10.5px;font-weight:bold;background:#f6f7f9;width:210px">${esc(k)}</td><td style="border:1px solid #d7dbe0;padding:6px 10px;font-size:10.5px;font-family:Consolas,monospace;word-break:break-all">${esc(v)}</td></tr>` : '';

  const firm = a.firmName ?? 'GNS Associates';
  const firmEmail = a.firmEmail ?? '';

  return `
<div class="page" style="max-width:780px;margin:0 auto;padding:56px 72px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;page-break-before:always">
  <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #16a34a;padding-bottom:14px;margin-bottom:18px">
    <div>
      <p style="margin:0;font-size:16px;font-weight:bold;color:#166534">✓ e-Sign Audit Trail</p>
      <p style="margin:2px 0 0;font-size:11px;color:#6b7280">${esc(docName)}</p>
    </div>
    <p style="margin:0;font-size:10.5px;color:#6b7280">${signedAt.toLocaleDateString('en-GB')}</p>
  </div>

  <table style="width:100%;border-collapse:collapse;margin-bottom:20px">
    ${row('Created by', `${firm}${firmEmail ? ` (${firmEmail})` : ''}`)}
    ${row('Status', 'Signed — agreement complete')}
    ${row('Transaction ID', txId)}
    ${row('Document fingerprint (SHA-256)', a.documentSha256)}
  </table>

  <h2 style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#1a1f2b;margin:0 0 4px">Agreement History</h2>
  <p style="font-size:10.5px;color:#6b7280;margin:0 0 14px">The list of events that led to the final signature of this agreement.</p>

  ${event(`Document created by ${esc(firm)}${firmEmail ? ` (${esc(firmEmail)})` : ''}`, fmt(a.createdAtIso))}
  ${event(`Document emailed to ${esc(a.signerEmail)} for signature`, fmt(a.emailedAtIso ?? a.createdAtIso))}
  ${event(`Document viewed by ${esc(a.signerEmail)}`, fmt(a.firstViewedAtIso), a.firstViewIp ? `IP address: ${a.firstViewIp}` : null)}
  ${event(`Document e-signed by ${esc(a.signatureName)} (${esc(a.signerEmail)})`, fmt(a.signedAtIso), a.ipAddress ? `IP address: ${a.ipAddress}` : null)}
  ${event('Agreement completed', fmt(a.signedAtIso))}

  <h2 style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#1a1f2b;margin:22px 0 8px">Signature Details</h2>
  <table style="width:100%;border-collapse:collapse">
    ${row('Signatory (typed signature)', a.signatureName)}
    ${row('Signatory email', a.signerEmail)}
    ${row('Signing on behalf of', `${a.companyName}${a.companyNumber ? ` (Company No. ${a.companyNumber})` : ''}`)}
    ${row('Date & time of signature (UTC)', signedAt.toISOString())}
    ${row('Date & time (UK)', fmt(a.signedAtIso))}
    ${row('Network (IP) address', a.ipAddress)}
    ${row('Browser / device', a.userAgent)}
    ${row('Contact preferences', (a.contactPrefs ?? []).join(', ') || undefined)}
    ${row('Direct Debit mandate', a.ddSummary ?? undefined)}
  </table>

  <p style="font-size:9.5px;color:#8a919c;margin-top:16px;line-height:1.7">
    Legal notice: This document was signed electronically. Under the Electronic Communications Act 2000, the UK eIDAS
    Regulations (SI 2016/696, as amended) and the Law Commission's 2019 Statement on the Electronic Execution of
    Documents, an electronic signature is admissible in evidence and legally valid in England and Wales. The signatory
    confirmed their intention to be bound before signing and verified their email address against the address to which
    the signing link was issued. The document fingerprint above is the SHA-256 hash of the contract as presented at the
    point of signature; any alteration to the document after signing will produce a different fingerprint. Personal
    data in this report is processed for contract performance and legal compliance under UK GDPR Article 6(1)(b) and
    (c) and retained in accordance with the firm's data retention policy.
  </p>
</div>`;
}

/** Insert the audit certificate before </body> of a letter document. */
/**
 * The client's executed signature, dropped into the letter body itself at the
 * <!--CLIENT-SIGNATURE--> marker. Without this the signed copy carried only the
 * audit certificate on a trailing page, so the contract itself still looked
 * blank where the client should have signed.
 *
 * The handwriting face is the same Dancing Script used in the PDFs, served from
 * /fonts/signature.ttf so the stored HTML stays small; the cursive system-font
 * stack behind it keeps it looking signed if the file can't be fetched (offline
 * copy, email client that blocks remote fonts).
 */
/** The mark itself: the client's own drawing/scan when there is one, otherwise
 *  their typed name in the signature face. Re-checks the data URL here rather
 *  than trusting the caller — this string goes into a signed contract. */
function inkFor(a: AuditData): string {
  const img = a.signatureImage;
  if (img && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(img)) {
    return `<img class="drawn" src="${img}" alt="Signature of ${esc(a.signatureName)}" />`;
  }
  return `<div class="ink">${esc(a.signatureName)}</div>`;
}

function buildClientSignatureBlock(a: AuditData): string {
  const signedOn = new Date(a.signedAtIso).toLocaleDateString('en-GB', {
    timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric',
  });
  const company = `${a.companyName}${a.companyNumber ? ` (Company No. ${a.companyNumber})` : ''}`;
  return `
  <style>
    @font-face { font-family: 'GNSSignature'; src: url('/fonts/signature.ttf') format('truetype'); font-display: swap; }
    .client-sig { margin: 26px 0 8px; page-break-inside: avoid; }
    .client-sig .ink { font-family: 'GNSSignature', 'Segoe Script', 'Brush Script MT', cursive;
                       font-size: 34px; line-height: 1.25; color: #1a3fa0; }
    .client-sig .line { width: 260px; border-top: 1px solid #9aa1ab; margin: 2px 0 6px; }
    .client-sig .k { font-size: 13px; color: #4b5563; margin: 0 0 2px; }
    .client-sig .drawn { max-height: 68px; max-width: 260px; display: block; }
  </style>
  <div class="client-sig">
    ${inkFor(a)}
    <div class="line"></div>
    <div class="k">${esc(a.signatureName)}</div>
    <div class="k">For and on behalf of ${esc(company)}</div>
    <div class="k">Date: ${esc(signedOn)}</div>
  </div>`;
}

/**
 * The stored copy for a contract the client signed ON PAPER.
 *
 * Deliberately NOT buildSignedHtml with different words. That function renders
 * the client's name in handwriting and appends an e-signature certificate
 * asserting an IP address, a timestamp and a document fingerprint captured when
 * they signed in the browser. None of that happened here, so none of it is
 * printed. What goes in instead is a plain statement of what did happen, who
 * recorded it, and where the executed document actually is.
 */
export function buildPaperSignedHtml(
  letterHtml: string,
  d: {
    signatureName: string;
    signedAtIso: string;
    companyName: string;
    companyNumber?: string;
    firmName: string;
    recordedBy: string;
    recordedAtIso: string;
  },
): string {
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', {
    timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric',
  });
  const fmtStamp = (iso: string) => new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  }) + ' (Europe/London)';
  const company = `${d.companyName}${d.companyNumber ? ` (Company No. ${d.companyNumber})` : ''}`;

  const block = `
  <div class="paper-sig" style="margin:26px 0 8px;page-break-inside:avoid">
    <p style="margin:0 0 6px;font-size:13px;color:#4b5563">Agreed and accepted for and on behalf of ${esc(company)}:</p>
    <p style="margin:0;font-size:15px;font-style:italic;color:#6b7280">[ Signed by hand on the printed copy ]</p>
    <div style="width:260px;border-top:1px solid #9aa1ab;margin:6px 0"></div>
    <div style="font-size:13px;color:#4b5563">${esc(d.signatureName)}</div>
    <div style="font-size:13px;color:#4b5563">Date signed: ${esc(fmtDate(d.signedAtIso))}</div>
  </div>
  <div style="border:1px solid #9d8d6a;background:#f7f5ee;border-radius:6px;padding:12px 14px;margin:14px 0">
    <p style="margin:0;font-size:13px;font-weight:bold;color:#5a4a1e">Signed on paper — wet-signed original held on file</p>
    <p style="margin:4px 0 0;font-size:12px;color:#6b7280;line-height:1.5">
      ${esc(d.signatureName)} signed a printed copy of this engagement letter on ${esc(fmtDate(d.signedAtIso))}.
      Recorded in this system by ${esc(d.recordedBy)} on ${esc(fmtStamp(d.recordedAtIso))}.
      This copy is ${esc(d.firmName)}&rsquo;s record of that signature; it is not an electronic signature,
      and the signed original is the executed document.
    </p>
  </div>`;

  return letterHtml.includes('<!--CLIENT-SIGNATURE-->')
    ? letterHtml.replace('<!--CLIENT-SIGNATURE-->', block)
    : (letterHtml.includes('</body>') ? letterHtml.replace('</body>', `${block}</body>`) : letterHtml + block);
}

export function buildSignedHtml(letterHtml: string, audit: AuditData): string {
  const cert = buildAuditCertificate(audit);
  const sig = buildClientSignatureBlock(audit);
  // Letters generated before the marker existed simply won't match; they still
  // get the audit certificate, exactly as before.
  const withSig = letterHtml.includes('<!--CLIENT-SIGNATURE-->')
    ? letterHtml.replace('<!--CLIENT-SIGNATURE-->', sig)
    : letterHtml;
  return withSig.includes('</body>')
    ? withSig.replace('</body>', `${cert}</body>`)
    : withSig + cert;
}
