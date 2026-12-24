/**
 * Three clauses every engagement letter carries, for all three practices:
 *
 *   1. Who will carry out the work: the practices share staff and systems, and
 *      some work is done by the associated company, GNS Associates Private
 *      Limited. The contracting practice stays responsible.
 *   2. How we look after your data: the UK GDPR Article 13 points the older
 *      Data Protection text did not cover (controller and contact, recipients,
 *      the transfer to Nepal and its safeguard, why the data is needed, no
 *      automated decisions, retention, rights, complaints to the ICO).
 *   3. Identity checks: the Money Laundering Regulations 2017 duties.
 *
 * Written plainly and calmly, as routine practice, so clients are informed
 * without being alarmed (agreed with the partners, 26 Nov 2026). Nepal is
 * named once, where the law expects it: in the transfer paragraph.
 *
 * One source for both renderings (letter-html.ts and engagement-pdf.ts), so
 * the online letter and the PDF can never say different things. Pure: tested
 * by scripts/test-letter-clauses.mts.
 */
import type { FirmConfig } from "./firms";

export const ASSOCIATED_COMPANY = "GNS Associates Private Limited";
/** Anti-money laundering supervisor of all three practices (partners, 24 Dec 2026). */
export const AML_SUPERVISOR = "the Association of Chartered Certified Accountants (ACCA)";
/** The Nepal company's correct name (partners, 24 Dec 2026), used from version 4. Issued letters keep the name they were sent with. */
export const NEPAL_COMPANY = "G.N.S. Associates Pvt. Ltd.";

/** The three UK practices, by legal name, as clients know them. */
const PRACTICES: Record<string, string> = {
  gns: "GNS Associates Limited",
  llp: "GNS Associates UK LLP",
  galaxy: "Galaxy GNS Accountants Ltd",
};

/**
 * The other two practices, for a practice known only by its legal name (the
 * terms of business and privacy notice are built from the legal name, which
 * may be in capitals, e.g. "GALAXY GNS ACCOUNTANTS LTD").
 */
export function otherPractices(legalName: string): string[] {
  const key = legalName.trim().toLowerCase();
  return Object.values(PRACTICES).filter((n) => n.toLowerCase() !== key);
}

/** "A and B" for the terms of business and privacy notice. */
export function otherPracticesText(legalName: string): string {
  return andList(otherPractices(legalName));
}

/** Records are kept this long after the engagement ends (HMRC enquiry and limitation periods). */
export const RETENTION_YEARS = 6;

/**
 * What a letter says about the Nepal office, fixed when the letter is issued
 * and kept in letterMeta. PDFs are rebuilt on every download, so without this a
 * change of wording would rewrite letters clients have already read or signed.
 * No dataTerms = a letter from before 24 Dec 2026, which keeps its old wording.
 */
export interface DataTerms {
  /**
   * 2 = letters issued on the morning of 24 Dec 2026 only; 3 = the partners' own Nepal paragraph;
   * 4 = the required minimum, said once: "Who will carry out the work" in the letter and the
   * privacy notice for the rest, a short identity clause, and data processing terms for business
   * clients. Follows the AML/GDPR consultant's templates (Nov 2026) in calmer words.
   * 5 = version 4 without "cannot download or copy": staff in Nepal do download, but on the UK server only (partners, 24 Dec 2026).
   * 6 = version 5 with a schedule for every service that can be ticked (Management Accounts and Software Subscription had none).
   */
  v: 2 | 3 | 4 | 5 | 6;
  /** The day the ICO's International Data Transfer Agreement was signed, once all three documents are recorded. Before version 4, absent = the letter must not claim it. */
  idtaSignedOn?: string;
  /** ICO number recorded in the Engagement Hub, for a practice whose settings have none. */
  icoNumber?: string;
}

/** The law's name: "UK GDPR" since 1 January 2021. Letters before version 4 keep the older name they were sent with. */
export function gdprName(terms?: DataTerms): { full: string; short: string } {
  return isMinimum(terms)
    ? { full: "UK General Data Protection Regulation (UK GDPR)", short: "UK GDPR" }
    : { full: "General Data Protection Regulation (GDPR)", short: "GDPR" };
}

/** The terms stored on an issued letter, or undefined for an older letter. */
export function readDataTerms(meta: unknown): DataTerms | undefined {
  const t = (meta as { dataTerms?: DataTerms } | null | undefined)?.dataTerms;
  return t?.v === 2 || t?.v === 3 || t?.v === 4 || t?.v === 5 || t?.v === 6 ? t : undefined;
}

/** Version 4 letters and later. */
export const isMinimum = (terms?: DataTerms): boolean => (terms?.v ?? 0) >= 4;

/** Letters that print a schedule for every ticked service (version 6 on). */
export const hasAllSchedules = (terms?: DataTerms): boolean => (terms?.v ?? 0) >= 6;

const ukDate = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/**
 * The transfer statement UK GDPR Article 13(1)(f) requires: whether the country
 * is approved by UK regulations, the safeguard relied on, and how to get a copy.
 * Printed in the privacy notice (version 2 letters: in the data clause too).
 * Empty until the agreement is signed: a letter never claims it early.
 */
export function transferSafeguardText(terms: DataTerms, email: string): string {
  if (terms.v >= 4) {
    // The partners confirmed on 24 Dec 2026 that all three practices have signed the transfer agreement.
    // The other two documents are named only once recorded in the Engagement Hub.
    return terms.idtaSignedOn
      ? `This is covered by a data processing agreement, the Information Commissioner's International Data Transfer Agreement and a transfer risk assessment. You can ask us for a copy of the safeguards at ${email}.`
      : `This is covered by a signed International Data Transfer Agreement, the safeguard set by the Information Commissioner's Office. You can ask us for a copy at ${email}.`;
  }
  if (terms.v === 3) {
    return terms.idtaSignedOn
      ? `Nepal is not covered by UK adequacy regulations, so this access is protected by the International Data Transfer Agreement issued by the Information Commissioner's Office. You can ask for a copy at ${email}.`
      : "";
  }
  const lead = "The UK government has not made regulations approving transfers of personal data to Nepal, so UK law requires a written safeguard.";
  return terms.idtaSignedOn
    ? `${lead} We use the International Data Transfer Agreement issued by the Information Commissioner's Office, which we signed with that company on ${ukDate(terms.idtaSignedOn)}, together with a written assessment of the risks. You can ask for a copy at ${email}.`
    : `${lead} We are putting in place the International Data Transfer Agreement issued by the Information Commissioner's Office with that company. You can ask us about it at ${email}.`;
}

/** The right to complain to us first (Data Protection Act 2018, section 164A). */
export function complaintText(email: string): string {
  return `If you are unhappy with how we handle your information, you can complain to us at ${email}. We will acknowledge your complaint within 30 days and tell you the outcome without undue delay.`;
}

export interface Para {
  /** Optional bold lead-in, e.g. "Who is responsible." */
  lead?: string;
  text: string;
}

export interface Clause {
  heading: string;
  paras: Para[];
}

/** "A and B" / "A, B and C". */
function andList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function contracting(firm: FirmConfig): string {
  return PRACTICES[firm.slug] ?? firm.legalName;
}

/** Clause 1: printed after "Period of engagement". */
export function whoDoesTheWork(firm: FirmConfig, terms?: DataTerms): Clause {
  const us = contracting(firm);
  const others = Object.entries(PRACTICES).filter(([slug]) => slug !== firm.slug).map(([, n]) => n);
  if (isMinimum(terms)) {
    return {
      heading: "Who will carry out the work",
      paras: [{
        text: `Your engagement is with ${us}, which is responsible to you for all the work. We share staff, offices, servers, software and other resources with our associated practices, ${andList(others)}, and with our associated company in Nepal, ${NEPAL_COMPANY}, so their staff may work on your affairs. Access is through a secure VPN with multi-factor authentication, and each practice's records are kept separate. Our team in Nepal are named, trained staff who ${terms?.v === 4 ? "cannot download or copy your information" : "work only through our secure UK server, so your information is not kept on computers in Nepal"}.`,
      }],
    };
  }
  return {
    heading: "Who will carry out the work",
    paras: [
      {
        text: `This engagement is with ${us}. We work closely with our associated practices, ${andList(others)}, and share staff, offices and systems with them, so their staff may work on your affairs and access your information for that purpose. Whoever carries out the work, ${us} remains responsible to you for it.`,
      },
      {
        text: `Some of the work, such as bookkeeping and the preparation of accounts and returns, may be carried out by our associated company, ${ASSOCIATED_COMPANY}. Its team works on our instructions and under our supervision and review, to the same standards of confidentiality and care as our own staff.`,
      },
    ],
  };
}

/** The partners' own wording (24 Dec 2026), the same as in the privacy notice. */
export const NEPAL_WORK = `Some of the work we carry out for you is performed outside the UK. Our operations team at ${ASSOCIATED_COMPANY} in Kathmandu, Nepal — a separate company that works solely on our instructions and for no other purpose — accesses our systems remotely in order to process client records.`;

/** Clause 2: printed inside "Data Protection", after the privacy-notice paragraph. */
export function howWeLookAfterYourData(firm: FirmConfig, terms?: DataTerms): Clause {
  const us = contracting(firm);
  const others = Object.entries(PRACTICES).filter(([slug]) => slug !== firm.slug).map(([, n]) => n);
  const ico = firm.icoNumber?.trim() || terms?.icoNumber?.trim();
  return {
    heading: "How we look after your information",
    paras: [
      {
        lead: "Who is responsible.",
        text: `${us} is responsible for the personal information we hold about you (the "controller")${ico ? `, and is registered with the Information Commissioner's Office under number ${ico}` : ""}. If you have any questions about your information, please contact us at ${firm.email}.`,
      },
      {
        lead: "Who we share it with.",
        text: `We share your information only where we need to in order to provide our services: with HM Revenue & Customs, Companies House and other authorities; with the software providers we use, which are listed in our privacy notice; with our professional body, as described above; and with our associated practices, ${andList(others)}, whose staff may access it when they work on your affairs for us.`,
      },
      ...(terms ? [
        {
          lead: "Shared systems and security.",
          text: `Our three practices share offices, servers, software and other resources with our associated company, ${ASSOCIATED_COMPANY}. Access is protected by a secure private network connection (VPN) and multi-factor authentication, and each practice's records are kept separate, so staff see only the information they need for the work they are doing.`,
        },
        {
          lead: "Work carried out in Nepal.",
          text: terms.v === 3 ? NEPAL_WORK : `${ASSOCIATED_COMPANY} is based in Nepal. Its team opens our systems from there to work on your records, only on our instructions. ${transferSafeguardText(terms, firm.email)}`,
        },
      ] : [
        {
          lead: "Shared systems and security.",
          text: `Our three practices and our associated company, ${ASSOCIATED_COMPANY}, which has an office in Nepal, share offices, servers, software and other resources. Access is protected by a secure private network connection (VPN) and multi-factor authentication, and each practice's records are kept separate, so staff see only the information they need for the work they are doing. Where your information is accessed from outside the UK, it is protected by the safeguards that UK data protection law requires, including the International Data Transfer Agreement issued by the Information Commissioner's Office. A copy of these safeguards is available on request.`,
        },
      ]),
      {
        lead: "Why we need it.",
        text: "We need your information to provide our services, to meet our legal obligations and to keep proper records; without it we may not be able to act for you. We do not make decisions about you by automated means alone.",
      },
      {
        lead: "How long we keep it.",
        text: `We keep your records for ${RETENTION_YEARS} years after our engagement ends, or longer where the law requires, and then delete them securely.`,
      },
      {
        lead: "Your rights.",
        text: `You can ask for a copy of your information, ask us to correct or delete it, ask us to restrict or stop using it, and withdraw any consent you have given, for example to marketing. ${terms ? complaintText(firm.email) : "If you are unhappy with how we handle your information, please tell us first."} You can also contact the Information Commissioner's Office at ico.org.uk.`,
      },
    ],
  };
}

/** Client types that are usually consumers: they are engaging us personally, not for a trade. */
const CONSUMER_TYPES = new Set(["individual", "btl"]);

/**
 * The 14-day right to cancel, which the Consumer Contracts Regulations 2013
 * require us to explain, with the model form, when a consumer signs online.
 * Version 4 letters to consumers only; null for everyone else.
 */
export function rightToCancel(firm: FirmConfig, clientType?: string, terms?: DataTerms): Clause | null {
  if (!isMinimum(terms) || !CONSUMER_TYPES.has(clientType ?? "")) return null;
  const us = contracting(firm);
  const at = `${firm.address}, ${firm.city} ${firm.postcode}`;
  return {
    heading: "Your right to cancel",
    paras: [
      { text: `You can cancel this agreement within 14 days of signing it, without giving a reason. Just tell us by email at ${firm.email} or by post at ${at}. We will refund anything you have paid within 14 days. If you ask us to start work during that time and then cancel, you pay only for the work done so far. The right ends once all the work you asked us to start has been completed.` },
      { text: `You can use this form if you wish: "To ${us}, ${at}, ${firm.email}: I give notice that I cancel my contract for accountancy services, signed on [date]. Name, address, date, and signature if sent on paper."` },
    ],
  };
}

/** Clause 3: printed after the Data Protection section, before the specific terms and the agreement. */
export function identityChecks(firm: FirmConfig, clientType?: string, terms?: DataTerms): Clause {
  const us = contracting(firm);
  if (isMinimum(terms)) {
    const onRegister = ["limited", "llp"].includes(clientType ?? "limited");
    return {
      heading: "Identity checks",
      paras: [
        { text: `Like all UK accountancy firms, we must check the identity of our clients${clientType === "individual" ? "" : ", and of anyone who owns or controls the business,"} before we start work, and review these checks from time to time. We may ask you for documents and information, and can start or continue work only once we have them. We carry out these checks in the UK and are supervised for this by ${AML_SUPERVISOR}.${onRegister ? " If the details you give us differ from the Companies House register, we may have to let Companies House know." : ""}` },
        { text: "Occasionally the law may require us to report certain matters or to pause our work, and we may not be able to discuss this with you." },
      ],
    };
  }
  return {
    heading: "Identity checks",
    paras: [
      {
        text: "Like all UK accountancy firms, we are required by the Money Laundering Regulations 2017 to confirm the identity of our clients and of the people who own or control them. We do this before we start work and from time to time afterwards. We may ask for photo identification, proof of address and some information about your business, and we may use an electronic identity check.",
      },
      {
        text: `We keep these records for at least five years after our relationship ends. Members of our wider team may help with these checks, but responsibility stays with ${us}.`,
      },
      {
        text: "The law also requires us to report certain matters to the relevant authorities, and in those cases we may not be able to discuss them with you. If we are required to pause work while checks are completed, we will not be responsible for any resulting delay. If we cannot complete these checks, we may not be able to start or continue acting for you.",
      },
    ],
  };
}
